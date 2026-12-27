/** Going back and forth between turns, in any order: with nobody else at work, each time all is as it was when that turn ended; and what the person wrote meanwhile does not go unasked. */

import { mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import fc from 'fast-check';
import { afterAll, describe, expect, it } from 'vitest';

import { check } from '@sccode/home/format';
import { openHome } from '@sccode/home/store';
import { real, type Confinement } from '@sccode/hands';
import type { Answer, Model } from '@sccode/kernel';

import { atLeast } from '../limits.ts';

import { APP_SEED, openSession, type Session } from './session.ts';
import { openSnapshots } from './snapshot.ts';
import { posixShell } from './testing.ts';

const made: string[] = [];
const open: Session[] = [];
afterAll(async () => {
  for (const session of open) await session.close();
  for (const dir of made) rmSync(dir, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 });
});

const notShutIn: Confinement = { kind: 'none', working: false, why: 'test', wrap: (argv) => [...argv] };
const FILES = ['a.txt', 'b.txt', 'c.txt'] as const;
type Did = { readonly by: 'hand' | 'command'; readonly file: number; readonly what: 'write' | 'remove' };
type Event = { readonly kind: 'turn'; readonly does: readonly Did[] } | { readonly kind: 'back'; readonly to: number };
const did: fc.Arbitrary<Did> = fc.oneof(
  { weight: 3, arbitrary: fc.record({ by: fc.constant('hand' as const), file: fc.nat(2), what: fc.constant('write' as const) }) },
  { weight: 1, arbitrary: fc.record({ by: fc.constant('command' as const), file: fc.nat(2), what: fc.constantFrom('write' as const, 'remove' as const) }) },
);
const event: fc.Arbitrary<Event> = fc.oneof(
  { weight: 3, arbitrary: fc.array(did, { minLength: 1, maxLength: 2 }).map((does): Event => ({ kind: 'turn', does })) },
  { weight: 3, arbitrary: fc.nat(20).map((to): Event => ({ kind: 'back', to })) },
);

/** A session on a project of its own, whose model does what stands in `answers`. */
function begun(files: Readonly<Record<string, string>>) {
  const root = mkdtempSync(join(tmpdir(), 'sccode-any-'));
  made.push(root);
  const project = real(join(root, 'project'));
  mkdirSync(project);
  for (const [name, text] of Object.entries(files)) writeFileSync(join(project, name), text);
  const answers: Answer[] = [];
  const model: Model = { ask: async () => answers.shift()! };
  const session = openSession({
    home: openHome(join(root, '.sccode'), APP_SEED), project, model, confinement: notShutIn, shell: posixShell, env: process.env, timeZone: 'UTC', mode: 'trust', ask: async () => true,
    snapshots: openSnapshots(join(root, 'snapshots'), project, { firstMs: 60_000, waitMs: 60_000 }),
  });
  open.push(session);
  return { project, answers, session };
}
const writes = (path: string, content: string): Answer => ({ said: [], calls: [{ tool: 'read', args: { path } }, { tool: 'write', args: { path, content } }], cost: {}, finish: 'calls' });
const DONE: Answer = { said: [{ type: 'text', text: 'Done.' }], calls: [], cost: {}, finish: 'end' };

describe('back and forth between turns, in any order', () => {
  it('all is as it was when that turn ended, and nothing is left out', async () => {
    await fc.assert(
      fc.asyncProperty(fc.array(event, { minLength: 3, maxLength: 9 }), async (events) => {
        const { project, answers, session } = begun({ 'a.txt': 'first\n' });
        const all = (): Record<string, string> => Object.fromEntries(readdirSync(project).sort().map((name) => [name, readFileSync(join(project, name), 'utf8')]));
        const stood = [all()];
        let turns = 0;
        for (const one of events) {
          if (one.kind === 'turn') {
            turns += 1;
            for (const [n, { by, file, what }] of one.does.entries()) {
              const path = FILES[file]!;
              const text = `turn ${String(turns)}, ${String(n)}`;
              answers.push(by === 'command' ? { said: [], calls: [{ tool: 'shell', args: { command: what === 'remove' ? `rm -f ${path}` : `echo '${text}' > ${path}` } }], cost: {}, finish: 'calls' } : writes(path, `${text}\n`));
            }
            answers.push(DONE);
            await session.send('go on');
            stood.push(all());
          } else {
            const to = one.to % (turns + 1);
            expect([to, (await session.undo(to)).kept, all()]).toEqual([to, [], stood[to]]);
          }
        }
        expect(check(session.lines()).broken).toEqual([]);
        await session.close();
      }),
      { numRuns: 15, interruptAfterTimeLimit: 90_000 },
    );
  }, atLeast(180_000));
});

/** The agent writes in the first three lines of a file, the person in the last three, so neither writes over the other. */
interface Act {
  readonly kind: 'turn' | 'person' | 'part' | 'file' | 'back';
  /** Which line; or which turn, counted round. */
  readonly at: number;
}
const act: fc.Arbitrary<Act> = fc.oneof(
  { weight: 3, arbitrary: fc.nat(2).map((at): Act => ({ kind: 'turn', at })) },
  { weight: 2, arbitrary: fc.nat(2).map((at): Act => ({ kind: 'person', at: at + 3 })) },
  { weight: 2, arbitrary: fc.record({ kind: fc.constantFrom('part' as const, 'file' as const), at: fc.nat(20) }) },
  { weight: 3, arbitrary: fc.nat(20).map((at): Act => ({ kind: 'back', at })) },
);

describe('what the person writes in the same file, puts back, and goes back over', () => {
  it('never goes without a word', async () => {
    await fc.assert(
      fc.asyncProperty(fc.array(act, { minLength: 4, maxLength: 12 }), async (acts) => {
        const { project, answers, session } = begun({ 'a.txt': 'l0\nl1\nl2\nl3\nl4\nl5\n' });
        const path = join(project, 'a.txt');
        const lines = (): string[] => readFileSync(path, 'utf8').split('\n').slice(0, -1);
        const put = (at: number, text: string): string => lines().map((line, n) => `${n === at ? text : line}\n`).join('');
        const theirs = (): string[] => lines().filter((line) => line.startsWith('person'));
        /** What each turn wrote, and over what. */
        const did: { readonly at: number; readonly now: string; readonly was: string }[] = [];
        for (const [n, one] of acts.entries()) {
          const had = theirs();
          let said = false;
          if (one.kind === 'person') {
            writeFileSync(path, put(one.at, `person ${String(n)}`));
            continue;
          }
          if (one.kind === 'turn') {
            did.push({ at: one.at, now: `turn ${String(did.length + 1)}`, was: lines()[one.at]! });
            answers.push(writes('a.txt', put(one.at, did.at(-1)!.now)), DONE);
            await session.send('go on');
          } else if (one.kind === 'back') {
            const to = one.at % (did.length + 1);
            said = (await session.planUndo(to)).files.some((file) => file.kept !== undefined || file.unsure === true);
            await session.undo(to);
          } else if (did.length > 0) {
            const turn = (one.at % did.length) + 1;
            const { at, now, was } = did[turn - 1]!;
            if (one.kind === 'file') await session.takeBack({ path, to: 'before', turn });
            else if (lines()[at] === now) await session.takeBack({ path, part: { at: at + 1, now: `${now}\n`, was: `${was}\n` } });
          }
          expect([n, said ? [] : had.filter((line) => !theirs().includes(line))]).toEqual([n, []]);
        }
        expect(check(session.lines()).broken).toEqual([]);
        await session.close();
      }),
      { numRuns: 15, interruptAfterTimeLimit: 90_000 },
    );
  }, atLeast(180_000));
});
