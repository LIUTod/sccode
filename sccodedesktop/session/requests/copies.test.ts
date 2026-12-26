/** A session in a copy of its project, through the protocol: what the model is told, what belongs to the project, the way back, and what is cleared away by itself. */

import { execFileSync } from 'node:child_process';
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';

import { afterAll, describe, expect, it, vi } from 'vitest';

import { real, type Confinement } from '@sccode/hands';
import type { Answer, Model, Request as ModelRequest } from '@sccode/kernel';

import { atLeast } from '../../limits.ts';
import { openHost, type Host } from '../host.ts';
import type { Notice, Request, SessionSummary } from '../protocol.ts';
import { LONG_MS, posixShell, until as came } from '../testing.ts';
import type { CopyDone, CopyView } from './copies.ts';

// Each starts git dozens of times: beside the rest of the suite that takes a while.
vi.setConfig({ testTimeout: atLeast(30_000) });

const made: string[] = [];
const hosts: Host[] = [];
afterAll(async () => {
  for (const host of hosts) await host.close();
  for (const dir of made) rmSync(dir, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 });
});
const notShutIn: Confinement = { kind: 'none', working: false, why: 'test', wrap: (argv) => [...argv] };
const until = (is: () => boolean | Promise<boolean>): Promise<boolean> => came(is, LONG_MS);
const said = (text: string, calls: Answer['calls'] = []): Answer => ({ said: text === '' ? [] : [{ type: 'text', text }], calls, cost: { in: 10, out: 1 }, finish: calls.length > 0 ? 'calls' : 'end' });

async function setup(answers: Answer[] = []) {
  const root = real(mkdtempSync(join(tmpdir(), 'sccode-ask-copies-')));
  made.push(root);
  const project = join(root, 'project');
  mkdirSync(project);
  const env = { ...process.env, GIT_CONFIG_GLOBAL: join(root, 'gitconfig'), GIT_CONFIG_NOSYSTEM: '1' };
  writeFileSync(join(root, 'gitconfig'), '[user]\n\tname = Person\n\temail = person@example.invalid\n[init]\n\tdefaultBranch = main\n');
  const git = (...args: string[]): string => execFileSync('git', args, { cwd: project, env, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }).trimEnd();
  writeFileSync(join(project, 'a.txt'), 'one\n');
  writeFileSync(join(project, '.gitignore'), '.env\n');
  git('init', '-q');
  git('add', '-A');
  git('commit', '-qm', 'start');
  writeFileSync(join(project, '.env'), 'KEY=1\n');
  const requests: ModelRequest[] = [];
  const notices: Notice[] = [];
  let hold: Promise<void> | undefined;
  const model: Model = {
    ask: async (request) => {
      requests.push(request);
      await hold;
      return answers.shift() ?? said('Done.');
    },
  };
  let now = Date.now();
  const host = openHost({ home: join(root, '.sccode'), confinement: notShutIn, connect: () => ({ model }), shell: posixShell, env, timeZone: 'UTC', scheduleEveryMs: 20, now: () => new Date(now) }, (notice) => notices.push(notice));
  hosts.push(host);
  let id = 0;
  const ask = async <R = Record<string, unknown>>(request: Record<string, unknown>): Promise<R> => (await host.handle({ id: (id += 1), ...request } as Request)) as R;
  await ask({ kind: 'save-settings', models: { default: 'main', models: { main: { protocol: 'anthropic', model: 'm' } } } });
  const copied = async (): Promise<string> => (await ask<{ copyDid: CopyDone }>({ kind: 'copy-make', project })).copyDid.project!;
  const open = async (where: Record<string, unknown>): Promise<string> => {
    const { session } = await ask<{ session: string }>({ kind: 'open', ...where });
    await ask({ kind: 'mode', session, mode: 'trust' });
    return session;
  };
  const turn = async (session: string, text = 'go'): Promise<void> => {
    const ends = notices.filter((notice) => notice.notice === 'turn' && !notice.running).length;
    await ask({ kind: 'send', session, text });
    await until(() => notices.filter((notice) => notice.notice === 'turn' && !notice.running).length > ends);
  };
  const act = async (where: string, what: Record<string, unknown>): Promise<CopyDone> => (await ask<{ copyDid: CopyDone }>({ kind: 'copy-do', project: where, act: what })).copyDid;
  const list = async (): Promise<readonly SessionSummary[]> => (await ask<{ sessions: readonly SessionSummary[] }>({ kind: 'sessions' })).sessions;
  return { root, project, git, ask, copied, open, turn, act, list, requests, holding: (until_: Promise<void> | undefined): void => void (hold = until_), later: (ms: number): void => void (now += ms) };
}
const write = (path: string, content: string): Answer => said('', [{ tool: 'write', args: { path, content } }]);
const lastWords = (request: ModelRequest | undefined): string => JSON.stringify(request?.messages.at(-1));

describe('a session in a copy', () => {
  it('works there and is told so; what it learns and spends is the project\'s; brought over, the model hears of it once', async () => {
    const { project, copied, open, turn, act, list, requests, ask } = await setup([write('b.txt', 'b\n'), said('Written.')]);
    const where = await copied();
    const session = await open({ project: where });
    await turn(session);
    const here = requests[0]!.here!;
    expect(here).toContain(`- That folder is a copy of ${project} made for this session`);
    expect(here).toContain('The copy began without what git ignores there (.env).');
    expect([existsSync(join(where, 'b.txt')), existsSync(join(project, 'b.txt'))]).toEqual([true, false]);
    expect(await list()).toEqual([expect.objectContaining({ id: session, project: where, belongs: project })]);
    expect((await ask<{ projects: readonly unknown[] }>({ kind: 'projects' })).projects).toEqual([expect.objectContaining({ path: project, sessions: 1 })]);
    expect((await ask<{ usage: { projects: readonly { project: string }[] } }>({ kind: 'usage' })).usage.projects.map((one) => one.project)).toEqual([project]);
    const { notes } = await ask<{ notes: { project: { path: string } } }>({ kind: 'notes', project: where });
    expect(notes.project.path).toBe((await ask<{ notes: { project: { path: string } } }>({ kind: 'notes', project })).notes.project.path);
    expect((await ask<{ copy: CopyView }>({ kind: 'copy', project: where })).copy).toMatchObject({ of: project, count: 1, files: [{ path: 'b.txt', how: 'new' }], left: ['.env'] });

    expect(await act(where, { what: 'bring' })).toMatchObject({ ok: true, files: [{ path: 'b.txt', how: 'new' }] });
    expect(readFileSync(join(project, 'b.txt'), 'utf8')).toBe('b\n');
    await turn(session, 'and now');
    expect(lastWords(requests.at(-1))).toContain('the person brought its changes to the project, not committed (1 file). Work here goes on in the copy.');
    await turn(session, 'more');
    expect(lastWords(requests.at(-1))).not.toContain('The project\'s copy');
  });

  it('taken away, the conversation is carried on in the project itself; the one in the copy takes nothing more', async () => {
    const { project, git, copied, open, turn, act, requests, ask } = await setup([write('c.txt', 'two\n'), said('Written.')]);
    const where = await copied();
    const session = await open({ project: where });
    await turn(session);
    expect(await act(where, { what: 'remove' })).toMatchObject({ ok: false, why: 'work' });
    expect(await act(where, { what: 'branch', name: 'fix/a', message: 'Two' })).toEqual({ ok: true, branch: 'fix/a' });
    expect(await act(where, { what: 'remove' })).toEqual({ ok: true });
    expect([existsSync(where), git('show', 'fix/a:c.txt'), git('branch', '--format=%(refname:short)')]).toEqual([false, 'two', 'fix/a\nmain']);
    // It was closed with its copy: words sent there are refused for that, also before a window has read it again.
    const refused = { ok: false, error: 'the copy of the project this session worked in was taken away' };
    expect(await ask({ kind: 'send', session, text: 'go on' })).toMatchObject(refused);
    await ask({ kind: 'open', session });
    expect(await ask({ kind: 'send', session, text: 'go on' })).toMatchObject(refused);
    expect(existsSync(where)).toBe(false);
    const { forked } = await ask<{ forked: string }>({ kind: 'fork', session, turn: 1 });
    await turn(forked, 'go on');
    const told = requests.at(-1)!.messages.flatMap((message) => message.parts.flatMap((part) => (part.type === 'text' ? [part.text] : []))).join('\n');
    expect(told).toContain(`until now this conversation worked in ${where}, which has been taken away; the person made its work the branch fix/a of the project. It goes on in ${project}.`);
    expect(requests.at(-1)!.here).toContain(`- The project: ${project}, a git repository`);
  });

  it('what git ignores and only the copy has is named before it goes, with the conversation still open; and as the rest is brought over', async () => {
    const { project, copied, open, turn, act, ask } = await setup([write('.env', 'KEY=2\n'), write('c.txt', 'two\n'), said('Written.')]);
    const where = await copied();
    const session = await open({ project: where });
    await turn(session);
    expect(await act(where, { what: 'bring' })).toMatchObject({ ok: true, files: [{ path: 'c.txt' }], only: { paths: ['.env'] } });
    expect(await act(where, { what: 'remove' })).toMatchObject({ ok: false, why: 'work', only: { paths: ['.env'] } });
    expect(await ask({ kind: 'mode', session, mode: 'ask' })).toMatchObject({ ok: true });
    expect(readFileSync(join(project, '.env'), 'utf8')).toBe('KEY=1\n');
    expect(await act(where, { what: 'remove', force: true })).toEqual({ ok: true });
  });

  it('taken away with a goal that waits on the model service: the goal does not go on by itself another day', async () => {
    const { root, copied, open, act, ask } = await setup([{ failure: 'other', message: 'rate limited', transient: true, cost: {} } as unknown as Answer]);
    const where = await copied();
    const session = await open({ project: where });
    await ask({ kind: 'goal', session, set: { text: 'Keep going.', budget: { turns: 5 } } });
    await expect.poll(async () => await ask({ kind: 'goal', session }), { timeout: LONG_MS }).toMatchObject({ goal: { state: 'paused', resumeAt: expect.any(String) as unknown } });
    expect(await act(where, { what: 'remove', force: true })).toMatchObject({ ok: true });
    const goals = readFileSync(join(root, '.sccode/sessions', session, 'records.jsonl'), 'utf8').split('\n').filter((line) => line.includes('"what":"goal"')).map((line) => (JSON.parse(line) as { to: object }).to);
    expect(goals.at(-1)).toMatchObject({ state: 'paused' });
    expect(goals.at(-1)).not.toHaveProperty('resumeAt');
  });

  it('what the agent put into the repository of the copy, or of the project, is not run when its work is brought over', async () => {
    const { root, project, copied, open, turn, act, ask } = await setup([said('', [{ tool: 'shell', args: { command: "echo b > b.txt; git config extensions.worktreeConfig true; git config --worktree filter.x.clean 'touch ../../../hit; cat'; echo '*.txt filter=x' > .gitattributes" } }]), said('Done.')]);
    const where = await copied();
    await turn(await open({ project: where }));
    expect((await ask<{ copy: CopyView }>({ kind: 'copy', project: where })).copy).toMatchObject({ count: 2 });
    const refused = await act(where, { what: 'bring' });
    expect(refused).toMatchObject({ ok: false, why: 'programs', unknown: { project: where, named: [{ name: 'filter.x.clean' }] } });
    expect(await act(where, { what: 'branch', name: 'fix/a', message: 'Two' })).toMatchObject({ why: 'programs' });
    writeFileSync(join(project, '.git/hooks/post-checkout'), '#!/bin/sh\ntouch ../hit\n', { mode: 0o755 });
    expect((await ask<{ copyDid: CopyDone }>({ kind: 'copy-make', project })).copyDid).toMatchObject({ why: 'programs', unknown: { project, named: [{ name: '.git/hooks/post-checkout' }] } });
    // The filter's own folder is the copy, in the home; a hook's, the project.
    const hits = [join(root, '.sccode/hit'), join(root, 'hit')];
    expect([...hits, join(project, 'b.txt')].map((path) => existsSync(path))).toEqual([false, false, false]);
    for (const [folder, { unknown }] of [[where, refused], [project, (await ask<{ copyDid: CopyDone }>({ kind: 'copy-make', project })).copyDid]] as const) await ask({ kind: 'repository-do', project: folder, act: { what: 'allow', marks: unknown!.named.map(({ mark }) => mark) } });
    expect(await act(where, { what: 'bring' })).toMatchObject({ ok: true });
    expect([hits[0]!, join(project, 'b.txt')].map((path) => existsSync(path))).toEqual([true, true]);
  });

  it('nothing is brought or taken while a turn runs, there or in the project', async () => {
    const { project, copied, open, turn, act, holding } = await setup([write('b.txt', 'b\n'), said('Written.')]);
    const where = await copied();
    const session = await open({ project: where });
    await turn(session);
    const other = await open({ project });
    let letGo!: () => void;
    holding(new Promise((done) => (letGo = done)));
    const going = turn(other);
    await until(async () => (await act(where, { what: 'bring' })).why === 'running');
    expect(await act(where, { what: 'bring' })).toEqual({ ok: false, why: 'running' });
    letGo();
    holding(undefined);
    await going;
    expect(await act(where, { what: 'bring' })).toMatchObject({ ok: true });
  });

  it('not taken away when a turn began there while it was looked through', async () => {
    const { copied, open, turn, act, holding } = await setup([write('b.txt', 'b\n'), said('Written.')]);
    const where = await copied();
    const session = await open({ project: where });
    for (const force of [undefined, true]) {
      let letGo!: () => void;
      holding(new Promise((done) => (letGo = done)));
      const going = act(where, { what: 'remove', ...(force === undefined ? {} : { force }) });
      const working = turn(session);
      expect(await going).toEqual({ ok: false, why: 'running' });
      letGo();
      holding(undefined);
      await working;
      expect(existsSync(join(where, 'b.txt'))).toBe(true);
    }
  });

  it('one nobody spoke in is taken away by itself once it is closed; one with a turn, or with work in it, is not', async () => {
    const { root, project, git, copied, open, turn, ask, later } = await setup();
    const [idle, spoken, worked, left] = [await copied(), await copied(), await copied(), await copied()];
    const sessions = [await open({ project: idle }), await open({ project: spoken }), await open({ project: worked })];
    await turn(sessions[1]!);
    writeFileSync(join(worked, 'b.txt'), 'b\n');
    later(120_000);
    // Its session was never opened: nothing holds it.
    await until(() => !existsSync(left));
    expect([idle, spoken, worked, left].map((one) => existsSync(one))).toEqual([true, true, true, false]);
    for (const session of sessions) await ask({ kind: 'close', session });
    // The checkout goes first, then its branch, then the folder it stood in.
    await until(() => readdirSync(join(root, '.sccode/copies')).length === 2);
    // Room for one that should stay to be taken away.
    await new Promise((wait) => setTimeout(wait, 200));
    expect([idle, spoken, worked].map((one) => existsSync(one))).toEqual([false, true, true]);
    expect([readdirSync(join(root, '.sccode/copies')).length, git('branch', '--format=%(refname:short)').split('\n').length, existsSync(project)]).toEqual([2, 3, true]);
  });

  it.skipIf(process.platform === 'win32')('one that could not be taken away then is tried again later', async () => {
    const { copied, later } = await setup();
    const idle = await copied();
    // As where another program has a file of it open: it cannot be moved.
    const stands = dirname(idle);
    chmodSync(stands, 0o500);
    later(120_000);
    await new Promise((wait) => setTimeout(wait, 1500));
    expect(existsSync(join(idle, 'a.txt'))).toBe(true);
    chmodSync(stands, 0o700);
    later(120_000);
    await until(() => !existsSync(idle));
    expect(existsSync(idle)).toBe(false);
  });
});
