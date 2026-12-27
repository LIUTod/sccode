/** Going back and forth between turns, in any order: with nobody else at work, each time all is as it was when that turn ended. */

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

describe('back and forth between turns, in any order', () => {
  it('all is as it was when that turn ended, and nothing is left out', async () => {
    await fc.assert(
      fc.asyncProperty(fc.array(event, { minLength: 3, maxLength: 9 }), async (events) => {
        const root = mkdtempSync(join(tmpdir(), 'sccode-any-'));
        made.push(root);
        const project = real(join(root, 'project'));
        mkdirSync(project);
        writeFileSync(join(project, 'a.txt'), 'first\n');
        const all = (): Record<string, string> => Object.fromEntries(readdirSync(project).sort().map((name) => [name, readFileSync(join(project, name), 'utf8')]));
        const answers: Answer[] = [];
        const model: Model = { ask: async () => answers.shift()! };
        const session = openSession({
          home: openHome(join(root, '.sccode'), APP_SEED), project, model, confinement: notShutIn, shell: posixShell, env: process.env, timeZone: 'UTC', mode: 'trust', ask: async () => true,
          snapshots: openSnapshots(join(root, 'snapshots'), project, { firstMs: 60_000, waitMs: 60_000 }),
        });
        open.push(session);
        const stood = [all()];
        let turns = 0;
        for (const one of events) {
          if (one.kind === 'turn') {
            turns += 1;
            for (const [n, { by, file, what }] of one.does.entries()) {
              const path = FILES[file]!;
              const text = `turn ${String(turns)}, ${String(n)}`;
              const calls = by === 'command' ? [{ tool: 'shell', args: { command: what === 'remove' ? `rm -f ${path}` : `echo '${text}' > ${path}` } }] : [{ tool: 'read', args: { path } }, { tool: 'write', args: { path, content: `${text}\n` } }];
              answers.push({ said: [], calls, cost: {}, finish: 'calls' });
            }
            answers.push({ said: [{ type: 'text', text: 'Done.' }], calls: [], cost: {}, finish: 'end' });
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
