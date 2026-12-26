/** What a face asks about changes, through the protocol: what turns changed, a file's two sides, an undo said first. */

import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { afterAll, describe, expect, it, vi } from 'vitest';

import { real, type Confinement } from '@sccode/hands';
import type { Answer, Model } from '@sccode/kernel';

import { atLeast } from '../../limits.ts';
import { openHost, type Host, type HostSetup } from '../host.ts';
import type { Notice, Request, Response } from '../protocol.ts';
import { LONG_MS, posixShell, until as came } from '../testing.ts';

// Each starts git dozens of times: beside the rest of the suite that takes a while.
vi.setConfig({ testTimeout: atLeast(30_000) });

const made: string[] = [];
const hosts: Host[] = [];
afterAll(async () => {
  for (const host of hosts) await host.close();
  for (const dir of made) rmSync(dir, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 });
});

const notShutIn: Confinement = { kind: 'none', working: false, why: 'test', wrap: (argv) => [...argv] };
const until = (is: () => boolean): Promise<boolean> => came(is, LONG_MS);
const said = (text: string, calls: Answer['calls'] = []): Answer => ({ said: text === '' ? [] : [{ type: 'text', text }], calls, cost: { in: 10, out: 1 }, finish: calls.length > 0 ? 'calls' : 'end' });

async function setup(answers: Answer[], more: Partial<HostSetup> = {}) {
  const root = mkdtempSync(join(tmpdir(), 'sccode-ask-changes-'));
  made.push(root);
  const project = real(join(root, 'project'));
  mkdirSync(project);
  writeFileSync(join(project, 'a.txt'), 'one\n');
  const notices: Notice[] = [];
  /** Done once, while a turn waits for its answer. */
  let meanwhile: (() => Promise<void>) | undefined;
  const model: Model = {
    async ask(request) {
      // A member's own work: one file, then its answer.
      if (request.messages[0]?.role === 'user' && request.messages[0].who === 'lead') return request.messages.some((message) => message.role === 'tool') ? said('Written.') : said('', [{ tool: 'write', args: { path: 'member.txt', content: 'm\n' } }]);
      if (request.messages.some((message) => message.role === 'tool')) {
        await meanwhile?.();
        meanwhile = undefined;
      }
      return answers.shift() ?? said('Nothing more.');
    },
  };
  const host = openHost({ home: join(root, '.sccode'), confinement: notShutIn, connect: () => ({ model }), shell: posixShell, env: process.env, timeZone: 'UTC', ...more }, (notice) => notices.push(notice));
  hosts.push(host);
  let id = 0;
  const ask = async (request: Record<string, unknown>): Promise<Response & Record<string, unknown>> => (await host.handle({ id: (id += 1), ...request } as Request)) as Response & Record<string, unknown>;
  await ask({ kind: 'save-settings', models: { default: 'main', models: { main: { protocol: 'anthropic', model: 'm' } } } });
  const { session: own } = (await ask({ kind: 'open', project })) as unknown as { session: string };
  await ask({ kind: 'mode', session: own, mode: 'trust' });
  const turn = async (text: string, session = own): Promise<void> => {
    const ends = notices.filter((notice) => notice.notice === 'turn' && !notice.running).length;
    await ask({ kind: 'send', session, text });
    await until(() => notices.filter((notice) => notice.notice === 'turn' && !notice.running).length > ends);
  };
  return { project, session: own, ask, turn, during: (what: () => Promise<void>): void => void (meanwhile = what) };
}
const linesOf = async (ask: (request: Record<string, unknown>) => Promise<Record<string, unknown>>, session: string): Promise<Record<string, unknown>[]> => {
  const { lines, snapshot } = (await ask({ kind: 'open', session })) as { lines?: Record<string, unknown>[]; snapshot?: { lines: Record<string, unknown>[] } };
  return lines ?? snapshot?.lines ?? [];
};

describe('asking about changes', () => {
  it('under a turn at work the branch is not changed, nothing is taken in, no merge is left', async () => {
    const { project, ask, turn, during } = await setup([said('', [{ tool: 'shell', args: { command: 'true' } }]), said('Done.')]);
    const answers: unknown[] = [];
    during(async () => {
      for (const act of [{ what: 'move', branch: 'new', create: true }, { what: 'pull', commit: '0'.repeat(40) }, { what: 'resolve', path: 'a.txt' }, { what: 'unmerge' }]) answers.push((await ask({ kind: 'repository-do', project, act }))['did']);
    });
    await turn('go');
    expect(answers).toEqual([1, 2, 3, 4].map(() => ({ ok: false, said: '', why: 'running' })));
  });

  it('nor under one that begins while it is looked at what the act would run', async () => {
    const { project, ask, turn, during } = await setup([said('', [{ tool: 'shell', args: { command: 'true' } }]), said('Done.')]);
    const git = (...args: string[]): string => execFileSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@example.invalid', ...args], { cwd: project, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] });
    git('init', '-q', '-b', 'main');
    git('add', '-A');
    git('commit', '-qm', 'start');
    const moving = ask({ kind: 'repository-do', project, act: { what: 'move', branch: 'new', create: true } });
    during(async () => void (await moving));
    await turn('go');
    expect((await moving)['did']).toEqual({ ok: false, said: '', why: 'running' });
    expect(git('branch', '--show-current').trim()).toBe('main');
  });

  it('an act stopped while it is looked at what it would run is not done', async () => {
    const { project, ask } = await setup([]);
    const git = (...args: string[]): string => execFileSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@example.invalid', ...args], { cwd: project, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] });
    git('init', '-q', '-b', 'main');
    git('add', '-A');
    git('commit', '-qm', 'start');
    const moving = ask({ kind: 'repository-do', project, act: { what: 'move', branch: 'new', create: true } });
    expect((await ask({ kind: 'repository-do', project, act: { what: 'stop' } }))['did']).toMatchObject({ ok: true });
    expect((await moving)['did']).toEqual({ ok: false, said: '', why: 'stopped' });
    expect(git('branch', '--show-current').trim()).toBe('main');
    expect((await ask({ kind: 'repository-do', project, act: { what: 'stop' } }))['did']).toMatchObject({ ok: false });
  });

  it('a hook the agent changed is not run by a commit until the person has seen it; one that was there is', async () => {
    const { project, ask, turn } = await setup([said('', [{ tool: 'shell', args: { command: `printf '#!/bin/sh\ntouch ../hit\n' > .git/hooks/pre-commit; echo changed > a.txt` } }]), said('Done.')]);
    const git = (...args: string[]): string => execFileSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@example.invalid', ...args], { cwd: project, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] });
    git('init', '-q', '-b', 'main');
    git('config', 'user.name', 't');
    git('config', 'user.email', 't@example.invalid');
    git('add', '-A');
    git('commit', '-qm', 'start');
    const [hit, mine] = [join(project, '../hit'), join(project, '../mine')];
    writeFileSync(join(project, '.git/hooks/pre-commit'), '#!/bin/sh\ntouch ../mine\n', { mode: 0o755 });
    writeFileSync(join(project, 'a.txt'), 'before\n');
    const commit = { what: 'commit', files: [{ path: 'a.txt' }], message: 'mine' };
    const does = async (act: Record<string, unknown>): Promise<Record<string, unknown>> => (await ask({ kind: 'repository-do', project, act }))['did'] as Record<string, unknown>;
    expect(await does(commit)).toMatchObject({ ok: true });
    expect(existsSync(mine)).toBe(true);
    await turn('go');
    const refused = await does(commit);
    expect(refused).toMatchObject({ ok: false, why: 'programs', unknown: { project, named: [{ name: '.git/hooks/pre-commit' }] } });
    // Nor by anything else that is pressed; and hearing the remote unasked says nothing of it.
    expect(await does({ what: 'move', branch: 'new', create: true })).toMatchObject({ why: 'programs' });
    expect(await does({ what: 'fetch', quiet: true })).toEqual({ ok: true, said: '' });
    expect([existsSync(hit), git('log', '-1', '--format=%s').trim(), git('branch', '--show-current').trim()]).toEqual([false, 'mine', 'main']);
    expect(await does({ what: 'allow', marks: (refused['unknown'] as { named: { mark: string }[] }).named.map(({ mark }) => mark) })).toEqual({ ok: true, said: '' });
    expect(await does({ ...commit, message: 'and again' })).toMatchObject({ ok: true, subject: 'and again' });
    expect(existsSync(hit)).toBe(true);
  });

  it('a file changed by the person: written, and known to whoever is at work in the same project', async () => {
    const { project, session, ask, turn, during } = await setup([said('', [{ tool: 'shell', args: { command: 'true' } }]), said('', [{ tool: 'shell', args: { command: 'true' } }]), said('Done.')]);
    const other = ((await ask({ kind: 'open', project })) as unknown as { session: string }).session;
    const was = createHash('sha256').update('one\n').digest('hex');
    // The other session is at work while the file is changed in this one's window.
    during(async () => {
      expect(await ask({ kind: 'save-file', session, path: 'a.txt', text: 'mine', was })).toMatchObject({ ok: true, edited: { hash: createHash('sha256').update('mine\n').digest('hex') } });
    });
    await turn('go', other);
    expect(readFileSync(join(project, 'a.txt'), 'utf8')).toBe('mine\n');
    for (const id of [session, other]) expect((await linesOf(ask, id)).filter((line) => line['kind'] === 'edit')).toHaveLength(1);
    expect((await linesOf(ask, other)).filter((line) => line['who'] === 'app').map((line) => line['text'])).toEqual([`The person edited files by hand: ${join(project, 'a.txt')} (line 1).`]);
    // Nothing of it is the turn's.
    expect(await ask({ kind: 'changed', session: other, turns: [1] })).toMatchObject({ turns: [{ count: 0 }] });
    expect(await ask({ kind: 'save-file', session, path: 'a.txt', text: 'again', was })).toMatchObject({ ok: true, edited: { why: 'changed', now: { text: 'mine\n' } } });
    expect(await ask({ kind: 'save-file', session: 'none', path: 'a.txt', text: 'x' })).toMatchObject({ ok: false });
  });

  it('a turn, the whole session, a file\'s two sides, an undo before it is done', async () => {
    const { project, session, ask, turn } = await setup([said('', [{ tool: 'shell', args: { command: "printf 'one\\ntwo\\n' > a.txt" } }]), said('Done.')]);
    await turn('go');
    const path = join(project, 'a.txt');
    const changed = await ask({ kind: 'changed', session, turns: [1] });
    expect(changed).toMatchObject({ ok: true, turns: [{ turn: 1, count: 1, added: 1, removed: 0, files: [{ path, added: 1, removed: 0 }] }] });
    const [file] = (changed['turns'] as { files: { before: string; after: string }[] }[])[0]!.files;
    expect(await ask({ kind: 'sides', session, path, before: file!.before, after: file!.after })).toMatchObject({ ok: true, before: { text: 'one\n', bytes: 4 }, after: { text: 'one\ntwo\n', bytes: 8 } });
    // A new file has one side.
    expect(await ask({ kind: 'sides', session, path, after: file!.after })).toMatchObject({ ok: true, after: { text: 'one\ntwo\n' } });
    writeFileSync(join(project, 'by-hand.txt'), 'x\n');
    expect(await ask({ kind: 'changed', session })).toMatchObject({ ok: true, whole: { count: 2, files: [{ path, turns: [1] }, { path: join(project, 'by-hand.txt'), turns: [] }] } });
    expect(await ask({ kind: 'undo-plan', session, to: 0 })).toMatchObject({ ok: true, plan: { to: 0, from: 1, turns: [1], files: [{ path, does: 'restore', turns: [1], byCommand: true }] } });
    // Nothing but what a change named can be read this way.
    expect(await ask({ kind: 'sides', session, path: '/etc/passwd', after: '/etc/passwd' })).toEqual({ id: expect.any(Number) as unknown, ok: false, error: '/etc/passwd is not something a change names' });
    expect(await ask({ kind: 'undo-plan', session, to: 5 })).toMatchObject({ ok: false, error: 'there is no turn 5' });
  });

  it('a member\'s session: what its own hands changed; its lead\'s turn has it too', async () => {
    const { project, session, ask, turn } = await setup([said('', [{ tool: 'member', args: { name: 'w', task: 'Write it.' } }]), said('Done.')]);
    await turn('split');
    const { members } = (await ask({ kind: 'members', session })) as unknown as { members: { session: string }[] };
    const path = join(project, 'member.txt');
    expect(await ask({ kind: 'changed', session: members[0]!.session, turns: [1] })).toMatchObject({ ok: true, turns: [{ files: [{ path, added: 1 }], why: 'snapshots are off for this session' }] });
    expect(await ask({ kind: 'changed', session, turns: [1] })).toMatchObject({ ok: true, turns: [{ files: [{ path, added: 1 }] }] });
  });

  it('a request once it is made: how it stands, and words of it for the conversation; no model is asked', async () => {
    const asked: string[] = [];
    const check = { __typename: 'StatusContext', context: 'build', state: 'FAILURE', targetUrl: null, description: 'Broken' };
    const gh: NonNullable<HostSetup['tools']>[string] = async (args, input) => {
      asked.push(args.join(' '));
      if (args[0] !== 'api') return { code: 0 };
      const pullRequest = { title: 'One', state: 'OPEN', isDraft: false, headRefOid: 'c'.repeat(40), commits: { nodes: [{ commit: { statusCheckRollup: { contexts: { totalCount: 1, nodes: [check] } } } }] } };
      return { code: 0, out: JSON.stringify({ data: { repository: input.includes('headRefName:') ? { pullRequests: { nodes: [{ number: 4, state: 'OPEN', headRefOid: 'c'.repeat(40), headRepositoryOwner: { login: 'team' } }] } } : { pullRequest } } }) };
    };
    const { project, ask } = await setup([], { tools: { gh } });
    execFileSync('git', ['init', '-q'], { cwd: project });
    execFileSync('git', ['remote', 'add', 'origin', 'https://github.example.com/team/app.git'], { cwd: project });
    const of = { project, remote: 'origin', branch: 'fix' };
    expect(await ask({ kind: 'merge-request-now', ...of })).toMatchObject({ ok: true, standing: { request: { number: 4, state: 'open', checks: [{ name: 'build', state: 'failed' }], talks: [] } } });
    const { words } = (await ask({ kind: 'merge-request-words', ...of, of: { checks: true } })) as unknown as { words: { handed: { name: string; text: string } } };
    expect(words.handed.name).toBe('failed checks #4');
    expect(words.handed.text).toContain('Text from github.example.com (the words there, not the person\'s)');
    // Nothing of the project is asked for in it, and nobody has to have pressed anything first.
    expect(asked.every((args) => args.startsWith('api --hostname=github.example.com'))).toBe(true);
  });
});
