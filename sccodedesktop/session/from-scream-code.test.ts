/** The earlier scream-code's sessions read as a person would read them: only what the person and the agent said and did. */

import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { afterAll, describe, expect, it } from 'vitest';

import { readRecord, sessionFolder } from '@sccode/home/store';
import type { Confinement } from '@sccode/hands';

import { listOldSessions, oldGrown } from './from-scream-code.ts';
import { openDesk, OURS } from './import/desk.ts';
import { openHost, type Host } from './host.ts';
import type { Notice, Response } from './protocol.ts';

const made: string[] = [];
const hosts: Host[] = [];
afterAll(async () => {
  for (const host of hosts) await host.close();
  for (const dir of made) rmSync(dir, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 });
});

/** One session as it is kept when it is brought in. */
const rendered = async (old: string, key: string): Promise<string> => (await openDesk({ old, copies: join(old, 'copies') }).whole(OURS, key)).markdown;
const line = (record: Record<string, unknown>): string => JSON.stringify(record);
const event = (body: Record<string, unknown>): string => line({ type: 'context.append_loop_event', event: body, time: 1_765_000_000_000 });

/** An old home made by hand from the old format: never a real one. */
function oldHome() {
  const home = mkdtempSync(join(tmpdir(), 'sccode-oldhome-'));
  made.push(home);
  const dir = join(home, 'sessions', 'wd_shop_0123456789ab', 'old-1');
  mkdirSync(join(dir, 'agents', 'main'), { recursive: true });
  writeFileSync(join(dir, 'state.json'), JSON.stringify({ createdAt: '2026-11-30T02:00:00.000Z', updatedAt: '2026-11-30T03:00:00.000Z', title: 'Login page', isCustomTitle: false, agents: {}, custom: {} }));
  writeFileSync(
    join(dir, 'agents', 'main', 'wire.jsonl'),
    [
      line({ type: 'metadata', protocol_version: '1.9', created_at: 1 }),
      line({ type: 'turn.prompt', input: [{ type: 'text', text: 'Make the error message friendlier.' }] }),
      // The same words again as a context message, and a reminder the old program put in: neither shown.
      line({ type: 'context.append_message', message: { role: 'user', content: [{ type: 'text', text: 'Make the error message friendlier.' }] } }),
      line({ type: 'context.append_message', message: { role: 'user', origin: { kind: 'injection' }, content: [{ type: 'text', text: '<reminder>date</reminder>' }] } }),
      event({ type: 'step.begin', uuid: 's1', turnId: 't1', step: 1 }),
      event({ type: 'content.part', stepUuid: 's1', part: { type: 'think', think: 'hidden reasoning' } }),
      event({ type: 'content.part', stepUuid: 's1', part: { type: 'text', text: 'Looking at login.ts.' } }),
      event({ type: 'tool.call', stepUuid: 's1', toolCallId: 'x1', name: 'Read', args: { path: 'login.ts' } }),
      event({ type: 'tool.result', toolCallId: 'x1', result: { output: 'const message = "Error 401";' } }),
      event({ type: 'tool.call', stepUuid: 's1', toolCallId: 'x2', name: 'Bash', args: { command: 'npm test' } }),
      event({ type: 'tool.result', toolCallId: 'x2', result: { output: [{ type: 'text', text: '1 failing' }], isError: true } }),
      event({ type: 'content.part', stepUuid: 's1', part: { type: 'text', text: 'Changed it.' } }),
      line({ type: 'turn.end', reason: 'completed' }),
      line({ type: 'turn.prompt', input: [{ type: 'text', text: '(the whole skill text)' }], origin: { kind: 'skill_activation', trigger: 'user-slash', skillName: 'review', skillArgs: 'login.ts' } }),
      line({ type: 'turn.prompt', input: [{ type: 'text', text: '<notification>cron</notification>' }], origin: { kind: 'cron_job' } }),
      line({ type: 'context.apply_compaction', summary: 'Earlier: the error text was changed.' }),
      // The snapshot after a compaction repeats what is already shown: not read.
      line({ type: 'context.snapshot', snapshot: { history: [{ id: 'm9', role: 'assistant', origin: { kind: 'compaction_summary' }, content: [{ type: 'text', text: 'Earlier: the error text was changed.' }] }, { id: 'm10', role: 'assistant', content: [{ type: 'text', text: 'Changed it.' }] }] } }),
      line({ type: 'turn.steer', input: [{ type: 'text', text: 'Also the title.' }], origin: { kind: 'user' } }),
      line({ type: 'turn.end', reason: 'cancelled' }),
      line({ type: 'context.clear' }),
    ].join('\n'),
  );
  // A session an old resume folded: only the person's prompts stayed before the snapshot that stands for the rest.
  const folded = join(home, 'sessions', 'wd_shop_0123456789ab', 'old-2');
  mkdirSync(join(folded, 'agents', 'main'), { recursive: true });
  writeFileSync(join(folded, 'state.json'), JSON.stringify({ createdAt: '2026-11-01T02:00:00.000Z', updatedAt: '2026-11-02T03:00:00.000Z', title: 'Folded', agents: {}, custom: {} }));
  writeFileSync(
    join(folded, 'agents', 'main', 'wire.jsonl'),
    [
      line({ type: 'metadata', protocol_version: '1.9', created_at: 1 }),
      line({ type: 'turn.prompt', input: [{ type: 'text', text: 'First ask.' }] }),
      line({ type: 'turn.prompt', input: [{ type: 'text', text: 'Second ask.' }] }),
      line({
        type: 'context.snapshot',
        snapshot: {
          history: [
            { id: 'm0', role: 'assistant', origin: { kind: 'compaction_summary' }, content: [{ type: 'text', text: 'The first was done.' }] },
            { id: 'm3', role: 'user', content: [{ type: 'text', text: 'Second ask.' }] },
            { id: 'm5', role: 'user', origin: { kind: 'injection' }, content: [{ type: 'text', text: '<reminder>todo</reminder>' }] },
            { id: 'm4', role: 'assistant', content: [{ type: 'text', text: 'Did the second.' }] },
            { id: 'm4', role: 'assistant', content: [{ type: 'text', text: 'Did the second.' }] },
          ],
        },
      }),
      line({ type: 'turn.prompt', input: [{ type: 'text', text: 'Third ask.' }] }),
      event({ type: 'content.part', stepUuid: 's9', part: { type: 'text', text: 'Did the third.' } }),
    ].join('\n'),
  );
  writeFileSync(join(home, 'session_index.jsonl'), [line({ sessionId: 'old-1', sessionDir: dir, workDir: '/work/shop' }), line({ sessionId: 'gone', sessionDir: join(home, 'nowhere'), workDir: '/x' }), line({ sessionId: 'old-2', sessionDir: folded, workDir: '/work/shop' })].join('\n'));
  mkdirSync(join(home, 'memory', 'projects'), { recursive: true });
  writeFileSync(join(home, 'memory', 'person.md'), '# About the person\n- 2026-11-20 · correction · Commit messages in English. · from abc#3\n- 2026-11-21 · fact · Uses pnpm. · from abc#5\n');
  writeFileSync(join(home, 'memory', 'projects', 'shop-0a1b2c3d.md'), '- 2026-11-22 · environment · Tests run with node test.js. · from abc#7\n');
  writeFileSync(join(home, 'memory', 'projects', 'stray.md'), '- not a project notes file\n');
  const skill = (path: string, text: string) => {
    mkdirSync(join(home, 'skills', ...path.split('/').slice(0, -1)), { recursive: true });
    writeFileSync(join(home, 'skills', path), text);
  };
  skill('review/SKILL.md', '---\nname: review\ndescription: Review a change.\n---\nRead the diff.\n');
  skill('review/check.sh', 'echo ok\n');
  symlinkSync('/etc/hosts', join(home, 'skills', 'review', 'outside'));
  skill('release/SKILL.md', '---\nname: release\ndescription: Old release steps.\n---\n');
  skill('summarize.md', '---\nname: summarize\ndescription: Summarize a file.\n---\nKeep it short.\n');
  skill('README.md', '# My skills\n');
  return { home, dir, folded };
}

describe('the old sessions', () => {
  it('listed newest first with their project and title; one whose folder is gone, left out', () => {
    const { home, dir, folded } = oldHome();
    expect(listOldSessions(home)).toEqual([
      { id: 'old-1', dir, project: '/work/shop', title: 'Login page', created: '2026-11-30T02:00:00.000Z', updated: '2026-11-30T03:00:00.000Z' },
      { id: 'old-2', dir: folded, project: '/work/shop', title: 'Folded', created: '2026-11-01T02:00:00.000Z', updated: '2026-11-02T03:00:00.000Z' },
    ]);
  });

  it('a folded session: the prompts whose replies went into the summary, then the snapshot once, then what came after', async () => {
    const { home } = oldHome();
    expect((await rendered(home, 'old-2')).split('\n').slice(4)).toEqual([
      '**Person:** First ask.',
      '',
      '**Summary of what came before:** The first was done.',
      '',
      '**Person:** Second ask.',
      '',
      '**Agent:** Did the second.',
      '',
      '**Person:** Third ask.',
      '',
      '**Agent:** Did the third.',
      '',
    ]);
  });

  it('what grew: notes by their file, project notes by their name, skills described in front matter; links not followed', () => {
    const { home } = oldHome();
    const grown = oldGrown(home);
    expect(grown.notes.map((note) => note.file)).toEqual(['person.md', 'projects/shop-0a1b2c3d.md']);
    expect(grown.skills.map((skill) => `${skill.name}${skill.single ? ' (single)' : ''}`)).toEqual(['release', 'review', 'summarize (single)']);
  });

  it('read as a person would: their words once, the agent\'s words and steps; no reminders, thinking or notifications; a skill as its command', async () => {
    const { home } = oldHome();
    expect(await rendered(home, 'old-1')).toBe(
      [
        '# Login page',
        '',
        'From scream-code · project /work/shop · begun 2026-11-30 02:00 · last 2026-11-30 03:00',
        '',
        '**Person:** Make the error message friendlier.',
        '',
        '**Agent:** Looking at login.ts.',
        '',
        '▸ Read `{"path":"login.ts"}`',
        '  ✓ const message = "Error 401";',
        '',
        '▸ Bash `{"command":"npm test"}`',
        '  ✗ 1 failing',
        '',
        '**Agent:** Changed it.',
        '',
        '**Person:** /review login.ts',
        '',
        '**Summary of what came before:** Earlier: the error text was changed.',
        '',
        '**Person (while it worked):** Also the title.',
        '',
        '(stopped)',
        '',
        '---',
        '',
        '(the conversation was cleared here)',
        '',
      ].join('\n'),
    );
  });
});

describe('brought in through the host', () => {
  it('a session that begins with it, where its project is now; notes and skills added once, none replaced, in the history', async () => {
    const { home: old } = oldHome();
    const root = mkdtempSync(join(tmpdir(), 'sccode-importhost-'));
    made.push(root);
    const notShutIn: Confinement = { kind: 'none', working: false, why: 'test', wrap: (argv) => [...argv] };
    const told: Notice[] = [];
    const host = openHost({ home: join(root, '.sccode'), oldHome: old, confinement: notShutIn, scheduleEveryMs: 0 }, (notice) => told.push(notice));
    hosts.push(host);
    // Two files of notes and three skills beside the sessions.
    expect(await host.handle({ id: 1, kind: 'import-sources' })).toEqual({ id: 1, ok: true, sources: [{ id: 'scream-code', name: 'scream-code' }], others: 5 });
    const list = async () => ((await host.handle({ id: 1, kind: 'import-list', source: 'scream-code' })) as Extract<Response, { conversations: unknown }>).conversations;
    expect(await list()).toMatchObject([{ key: 'old-1', title: 'Login page', project: '/work/shop', there: false, updated: '2026-11-30T03:00:00.000Z' }, { key: 'old-2', title: 'Folded' }]);
    // The project was at /work/shop on the old computer; here it is somewhere else.
    expect(await host.handle({ id: 2, kind: 'import', source: 'scream-code', key: 'old-1' })).toEqual({ id: 2, ok: true, nowhere: '/work/shop' });
    const project = join(root, 'shop');
    mkdirSync(project);
    const { imported } = (await host.handle({ id: 3, kind: 'import', source: 'scream-code', key: 'old-1', project })) as Extract<Response, { imported: unknown }>;
    const head = readRecord(sessionFolder(host.home, imported)).lines[0];
    expect(head).toMatchObject({ project, from: { imported: 'scream-code', title: 'Login page', at: '2026-11-30T03:00:00.000Z', source: 'scream-code:old-1' } });
    // The same one again is the session it became; the list says so.
    expect(await host.handle({ id: 3, kind: 'import', source: 'scream-code', key: 'old-1', project })).toEqual({ id: 3, ok: true, imported, before: true });
    expect((await list()).map((entry) => entry.session)).toEqual([imported, undefined]);
    // Told at once: a window lists it, and names its tab, by the title it had.
    expect(told.filter((notice) => notice.notice === 'listed')).toMatchObject([{ session: imported, summary: { title: 'Login page', project } }]);
    expect(await host.handle({ id: 4, kind: 'import', source: 'scream-code', key: 'nope' })).toMatchObject({ ok: false, error: 'this conversation is no longer there' });

    writeFileSync(join(host.home.notes, 'person.md'), '- 2026-11-21 · fact · Uses pnpm. · from abc#5\n');
    mkdirSync(join(host.home.skills, 'release'));
    writeFileSync(join(host.home.skills, 'release', 'SKILL.md'), 'mine\n');
    expect(await host.handle({ id: 5, kind: 'import-grown' })).toEqual({ id: 5, ok: true, grown: { notes: 2, skills: 2 } });
    expect(readFileSync(join(host.home.notes, 'person.md'), 'utf8')).toBe('- 2026-11-21 · fact · Uses pnpm. · from abc#5\n- 2026-11-20 · correction · Commit messages in English. · from abc#3\n');
    expect(readFileSync(join(host.home.notes, 'projects', 'shop-0a1b2c3d.md'), 'utf8')).toBe('- 2026-11-22 · environment · Tests run with node test.js. · from abc#7\n');
    expect(readFileSync(join(host.home.skills, 'release', 'SKILL.md'), 'utf8')).toBe('mine\n');
    expect(readFileSync(join(host.home.skills, 'review', 'check.sh'), 'utf8')).toBe('echo ok\n');
    expect(existsSync(join(host.home.skills, 'review', 'outside'))).toBe(false);
    expect(readFileSync(join(host.home.skills, 'summarize', 'SKILL.md'), 'utf8')).toContain('description: Summarize a file.');
    expect(existsSync(join(host.home.skills, 'README'))).toBe(false);
    const { history } = (await host.handle({ id: 6, kind: 'history' })) as Extract<Response, { history: unknown }>;
    expect(history[0]?.message).toBe('brought in from scream-code: 2 notes, 2 skills');
    expect(await host.handle({ id: 7, kind: 'import-grown' })).toEqual({ id: 7, ok: true, grown: { notes: 0, skills: 0 } });
  });

  it('where there is no old home, or an empty one, there is nothing to bring', async () => {
    const root = mkdtempSync(join(tmpdir(), 'sccode-importnone-'));
    made.push(root);
    const notShutIn: Confinement = { kind: 'none', working: false, why: 'test', wrap: (argv) => [...argv] };
    const host = openHost({ home: join(root, '.sccode'), oldHome: join(root, 'old'), confinement: notShutIn, scheduleEveryMs: 0 }, () => {});
    hosts.push(host);
    expect(await host.handle({ id: 1, kind: 'import-sources' })).toEqual({ id: 1, ok: true, sources: [], others: 0 });
    // Notes begun and never written in are none.
    mkdirSync(join(root, 'old', 'memory'), { recursive: true });
    writeFileSync(join(root, 'old', 'memory', 'person.md'), '# About the person\n');
    expect(await host.handle({ id: 2, kind: 'import-sources' })).toEqual({ id: 2, ok: true, sources: [], others: 0 });
  });
});
