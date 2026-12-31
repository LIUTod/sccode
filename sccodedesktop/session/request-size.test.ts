/**
 * The size of what every request carries before the conversation: the floor, the app's seed, what is said of the
 * library, the hands' declarations.
 * Kept against a baseline (`request-size.json`): growing past it by more than 5% fails, until the baseline is changed
 * in the same commit, saying why. The model's visible tools do not grow.
 */

import { mkdirSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

import { afterAll, describe, expect, it } from 'vitest';

import type { Confinement } from '@sccode/hands';
import { openHistory, openHome } from '@sccode/home/store';
import type { Answer, Model, Request } from '@sccode/kernel';

import { FLOOR } from './floor.ts';
import { openConnections } from './connect.ts';
import { openSkillBook } from './skillbook.ts';
import { foldersTo } from './prompt.ts';
import { APP_SEED, openSession, type Session } from './session.ts';
import { noServers, posixShell } from './testing.ts';

const made: string[] = [];
const open: Session[] = [];
afterAll(async () => {
  for (const session of open) await session.close();
  for (const dir of made) rmSync(dir, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 });
});

const notShutIn: Confinement = { kind: 'none', working: false, why: 'test', wrap: (argv) => [...argv] };
const said = (text: string, calls: Answer['calls'] = []): Answer => ({ said: text === '' ? [] : [{ type: 'text', text }], calls, cost: { in: 10, out: 1 }, finish: calls.length > 0 ? 'calls' : 'end' });
const bytes = (text: string): number => Buffer.byteLength(text);

describe('what every request carries', () => {
  it('stays within 5% of its baseline: the floor, the app\'s seed, the library and the hands of a lead and a member', async () => {
    const root = mkdtempSync(join(tmpdir(), 'sccode-size-'));
    made.push(root);
    const home = openHome(join(root, '.sccode'), APP_SEED);
    const project = join(root, 'project');
    mkdirSync(project);
    const lead: Request[] = [];
    const member: Request[] = [];
    const model: Model = {
      async ask(request) {
        if (request.messages[0]?.role === 'user' && request.messages[0].who === 'lead') {
          member.push(request);
          return said('Done.');
        }
        lead.push(request);
        return lead.length === 1 ? said('', [{ tool: 'member', args: { task: 'Nothing to do.' } }]) : said('Done.');
      },
    };
    const session = openSession({ home, project, model, confinement: notShutIn, snapshots: false, shell: posixShell, env: process.env, timeZone: 'UTC', servers: noServers, connections: openConnections({ home, confinement: notShutIn, now: () => new Date(), folders: foldersTo, running: () => [], changed: () => undefined, env: process.env }), book: openSkillBook({ home, history: openHistory(home, async () => process.env), confined: false }) });
    open.push(session);
    await session.send('Go.');
    /** From the line on the `sccode` command to the next section: it grew to a third of the request while only the hands were weighed. */
    const library = (request: Request): string => /^- The `sccode` command[\s\S]*?(?=\n\n# )/m.exec(request.system)?.[0] ?? '';
    expect(library(lead[0]!)).toContain('browser.open');
    const now = {
      floor: bytes(FLOOR),
      seed: bytes(APP_SEED.replace(/<!--[\s\S]*?-->/g, '').trim()),
      leadLibrary: bytes(library(lead[0]!)),
      memberLibrary: bytes(library(member[0]!)),
      leadHands: bytes(JSON.stringify(lead[0]!.tools)),
      memberHands: bytes(JSON.stringify(member[0]!.tools)),
    };
    const baseline = JSON.parse(readFileSync(fileURLToPath(new URL('./request-size.json', import.meta.url)), 'utf8')) as Record<string, number>;
    for (const [part, size] of Object.entries(now)) {
      const was = baseline[part];
      expect(was, `request-size.json has no ${part}: it is ${String(size)} bytes now`).toBeDefined();
      expect(size, `${part} grew from ${String(was)} to ${String(size)} bytes: change request-size.json in the same commit and say why`).toBeLessThanOrEqual(Math.floor(was! * 1.05));
    }
  });
});
