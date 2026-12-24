/** Bringing a conversation in: kept whole as a document, handed over once by the program, never the person's words. */

import { mkdirSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { afterAll, describe, expect, it } from 'vitest';

import { check } from '@sccode/home/format';
import { openHome, readRecord, sessionFolder } from '@sccode/home/store';
import type { Confinement } from '@sccode/hands';
import type { Answer, Model, Request } from '@sccode/kernel';

import { importConversation } from './importing.ts';
import { APP_SEED, openSession, type Session } from './session.ts';
import { posixShell } from './testing.ts';

const made: string[] = [];
const open: Session[] = [];
afterAll(async () => {
  for (const session of open) await session.close();
  for (const dir of made) rmSync(dir, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 });
});
const notShutIn: Confinement = { kind: 'none', working: false, why: 'test', wrap: (argv) => [...argv] };

const OLD = '# Login page\n\n**Person:** Make the error message friendlier.\n\n**Agent:** Changed it in login.ts.\n';

describe('a conversation brought in', () => {
  it('kept whole, handed over at the start of the first turn by the program, once', async () => {
    const root = mkdtempSync(join(tmpdir(), 'sccode-import-'));
    made.push(root);
    const home = openHome(join(root, '.sccode'), APP_SEED);
    const project = join(root, 'shop');
    mkdirSync(project);
    const id = importConversation(home, { from: 'scream-code', title: 'Login page', project, at: '2026-11-30T02:00:00.000Z', markdown: OLD }, new Date(Date.UTC(2026, 11, 17, 9)));
    const head = readRecord(sessionFolder(home, id)).lines[0];
    expect(head).toMatchObject({ kind: 'session', from: { imported: 'scream-code', title: 'Login page', file: expect.stringMatching(/^files\/[0-9a-f]{64}\.md$/) as unknown, at: '2026-11-30T02:00:00.000Z' } });
    const file = head?.kind === 'session' && head.from !== null && 'imported' in head.from ? head.from.file! : '';
    expect(readFileSync(join(sessionFolder(home, id).dir, file), 'utf8')).toBe(OLD);

    const requests: Request[] = [];
    const answers: Answer[] = [
      { said: [], calls: [{ tool: 'remember', args: { kind: 'fact', about: 'person', note: 'Wants friendlier errors.', quote: 'make the error message friendlier' } }], cost: {}, finish: 'calls' },
      { said: [{ type: 'text', text: 'Carrying on.' }], calls: [], cost: {}, finish: 'end' },
      { said: [{ type: 'text', text: 'Again.' }], calls: [], cost: {}, finish: 'end' },
    ];
    const model: Model = {
      async ask(request) {
        requests.push(request);
        return answers.shift()!;
      },
    };
    const session = openSession({ home, project, model, id, confinement: notShutIn, snapshots: false, shell: posixShell, env: process.env, timeZone: 'UTC' });
    open.push(session);
    await session.send('Carry on with this.');
    await session.send('And more.');
    const said = session.lines().filter((line) => line.kind === 'said');
    expect(said.map((line) => (line.kind === 'said' ? `${line.who}${line.imported === undefined ? '' : ' (imported)'}` : ''))).toEqual(['app (imported)', 'person', 'agent', 'person', 'agent']);
    expect(said[0]).toMatchObject({ file, imported: { from: 'scream-code', at: '2026-11-30T02:00:00.000Z' } });
    // The model sees the document where this computer keeps it, so it can read it.
    expect(requests[0]!.messages[0]).toMatchObject({ role: 'user', who: 'app', parts: [{ type: 'text', text: expect.stringContaining('brought in from scream-code ("Login page")') as unknown }, { type: 'file', path: join(sessionFolder(home, id).dir, file) }] });
    // Words in the old conversation are not the person's words here: memory does not take them.
    expect(session.lines().find((line) => line.kind === 'result')).toMatchObject({ ok: false, text: 'Not kept: the quote is not something the person said in this session.' });
    expect(check(session.lines()).broken).toEqual([]);
  });
});
