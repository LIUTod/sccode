/** Folders beside the project, and what was done in them: seen, taken back, and said where it cannot be. */

import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, renameSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';

import { afterAll, describe, expect, it, vi } from 'vitest';

import { check } from '@sccode/home/format';
import { openHome } from '@sccode/home/store';
import { hashOf, real, type Asking, type Confinement } from '@sccode/hands';
import type { Answer, Model, Request } from '@sccode/kernel';

import { atLeast } from '../limits.ts';
import { changesIn } from './changes.ts';
import { APP_SEED, openSession, type Session } from './session.ts';
import { openSnapshots, type Snapshots } from './snapshot.ts';
import { patient, posixShell } from './testing.ts';

// Each turn starts git for every folder: beside the rest of the suite that takes a while.
vi.setConfig({ testTimeout: atLeast(30_000) });

const made: string[] = [];
const open: Session[] = [];
afterAll(async () => {
  for (const session of open) await session.close();
  for (const dir of made) rmSync(dir, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 });
});

const notShutIn: Confinement = { kind: 'none', working: false, why: 'test', wrap: (argv) => [...argv] };
const calls = (...all: { tool: string; args: unknown }[]): Answer => ({ said: [], calls: all, cost: {}, finish: 'calls' });
const run = (command: string): Answer => calls({ tool: 'shell', args: { command } });
const write = (path: string, content: string): Answer => calls({ tool: 'write', args: { path, content } });
const done: Answer = { said: [{ type: 'text', text: 'Done.' }], calls: [], cost: {}, finish: 'end' };

function world(files: Readonly<Record<string, string>> = {}) {
  const root = real(mkdtempSync(join(tmpdir(), 'sccode-folders-undo-')));
  made.push(root);
  const at = (path: string): string => join(root, 'work', path);
  const put = (path: string, text: string): void => {
    mkdirSync(dirname(at(path)), { recursive: true });
    writeFileSync(at(path), text);
  };
  for (const folder of ['web', 'api']) mkdirSync(at(folder), { recursive: true });
  for (const [path, text] of Object.entries(files)) put(path, text);
  return { root, at, put, read: (path: string): string => readFileSync(at(path), 'utf8'), there: (path: string): boolean => existsSync(at(path)) };
}

function setup(answers: (Answer | ((request: Request) => Answer | Promise<Answer>))[], files: Readonly<Record<string, string>> = {}, waits?: (store: Snapshots) => Snapshots) {
  const its = world(files);
  const home = openHome(join(its.root, 'home', '.sccode'), APP_SEED);
  const asked: Asking[] = [];
  const model: Model = {
    async ask(request) {
      const next = answers.shift();
      if (next === undefined) throw new Error('the script ran out');
      return typeof next === 'function' ? next(request) : next;
    },
  };
  // Begun with the first turn: the session is there by then.
  const store = waits?.(openSnapshots(join(its.root, 'store'), its.at('web'), { folders: () => session.folders().flatMap((one) => (one.gone === undefined ? [one.path] : [])) }));
  const session: Session = openSession({ home, project: its.at('web'), model, confinement: notShutIn, shell: posixShell, env: process.env, timeZone: 'UTC', ask: async (question) => (asked.push(question), false), ...(store === undefined ? {} : { snapshots: store }) });
  open.push(session);
  return { ...its, session, asked };
}
const shown = (at: (path: string) => string, paths: readonly { readonly path: string }[]): string[] => paths.map(({ path }) => path.slice(at('').length + 1).split('\\').join('/'));

describe('snapshots of several folders', () => {
  it('each beside the project’s, by its own rules; compared where both have it', async () => {
    const { root, at, put } = world({ 'web/a.txt': '1\n', 'api/b.txt': '1\n', 'api/.gitignore': 'data/\n', 'web/data/x': 'x', 'web/sub/AGENTS.md': 'x', 'api/jobs/CLAUDE.md': 'x' });
    let folders = [at('api')];
    const store = openSnapshots(join(root, 'store'), at('web'), { folders: () => folders });
    const first = (await store.take())!;
    expect(first.also?.map((one) => one.folder)).toEqual([at('api')]);
    // Instructions for agents below each are listed with it.
    expect([store.instructed(), store.instructed(at('api')), store.instructed(at('docs'))]).toEqual([['sub/AGENTS.md'], ['jobs/CLAUDE.md'], undefined]);
    put('api/b.txt', '2\n');
    put('api/data/y', 'y');
    put('web/data/x', 'y');
    put('docs/c.txt', '1\n');
    folders = [at('api'), at('docs')];
    const second = (await store.take())!;
    expect(shown(at, (await store.changes(first, second)).toSorted((a, b) => (a.path < b.path ? -1 : 1)))).toEqual(['api/b.txt', 'web/data/x']);
    put('docs/c.txt', '2\n');
    folders = [at('docs')];
    const third = (await store.glance())!;
    expect(shown(at, await store.changes(second, third))).toEqual(['docs/c.txt']);
    // What was hidden, and what is in a folder it does not have, is not shown by it.
    expect([...(await store.leftOut(second, [at('api/b.txt'), at('api/data/y'), at('docs/c.txt'), at('web/a.txt')]))]).toEqual([at('api/data/y')]);
    expect([...(await store.leftOut(first, [at('docs/c.txt'), at('api/b.txt')]))]).toEqual([at('docs/c.txt')]);
  });

  it('a repository in one of them is passed by, and looked at when it is one of them itself', async () => {
    const { root, at, put } = world({ 'api/b.txt': '1\n', 'api/vendor/c.txt': '1\n' });
    execFileSync('git', ['init', '--quiet'], { cwd: at('api/vendor') });
    let folders = [at('api')];
    const store = openSnapshots(join(root, 'store'), at('web'), { folders: () => folders });
    const alone = (await store.take())!;
    expect([...(await store.leftOut(alone, [at('api/vendor/c.txt')]))]).toEqual([at('api/vendor/c.txt')]);
    expect(await store.lost([at('api/vendor')])).toEqual([{ path: at('api/vendor'), why: 'not-kept' }]);
    folders = [at('api'), at('api/vendor')];
    const both = (await store.take())!;
    put('api/vendor/c.txt', '2\n');
    expect(shown(at, await store.changes(both, (await store.take())!))).toEqual(['api/vendor/c.txt']);
    expect(await store.lost([at('api/vendor')])).toEqual([]);
  });

  it('one that cannot be taken is left out and says why; the others are there', async () => {
    const { root, at } = world({ 'web/a.txt': '1\n', 'api/b.txt': '1\n' });
    const store = openSnapshots(join(root, 'store'), at('web'), { folders: () => [at('nowhere'), at('api')] });
    const taken = (await store.take())!;
    expect(taken.also?.map((one) => one.folder)).toEqual([at('api')]);
    expect(store.why()).toBeUndefined();
    expect(store.why(at('nowhere'))).toMatch(/could not be taken/);
  });

  it('none of them: a snapshot is what it was', async () => {
    const { root, at } = world({ 'web/a.txt': '1\n' });
    const store = openSnapshots(join(root, 'store'), at('web'));
    expect(Object.keys((await store.take())!)).toEqual(['tree', 'hidden']);
  });
});

describe('an undo with folders beside the project', () => {
  it('what commands and hands changed in both is seen and goes back; what git ignores there is asked about before', async () => {
    const { session, at, read, there, asked } = setup([run('echo 2 > a.txt; echo 2 > ../api/b.txt; echo new > ../api/n.txt; rm ../api/gone.txt'), write('../api/h.txt', 'h\n'), run('rm -rf ../api/data'), done], { 'web/a.txt': '1\n', 'api/b.txt': '1\n', 'api/gone.txt': 'g\n', 'api/.gitignore': 'data/\n', 'api/data/x': 'x' });
    await session.addFolder(at('api'));
    await session.send('go');
    expect(asked.map((one) => one.dangers?.[0])).toMatchObject([{ kind: 'delete', what: ['api/data/'], why: 'ignored' }]);
    const turn = session.lines().filter((line) => line.kind === 'snapshot');
    expect(turn.map((line) => line.kind === 'snapshot' && line.also?.map((one) => one.folder))).toEqual([[at('api')], [at('api')]]);
    expect(check(session.lines()).broken).toEqual([]);
    const changes = changesIn(session);
    const expected = ['api/b.txt', 'api/gone.txt', 'api/h.txt', 'api/n.txt', 'web/a.txt'];
    expect(shown(at, (await changes.turns([1]))[0]!.files)).toEqual(expected);
    expect(shown(at, (await changes.all()).files)).toEqual(expected);
    const plan = await session.planUndo(0);
    expect(shown(at, plan.files)).toEqual(expected);
    expect(plan.files.every((file) => file.kept === undefined)).toBe(true);
    expect(plan.partial).toBeUndefined();
    await session.undo(0);
    expect([read('web/a.txt'), read('api/b.txt'), read('api/gone.txt'), there('api/n.txt'), there('api/h.txt')]).toEqual(['1\n', '1\n', 'g\n', false, false]);
  });

  it('added in the middle of a turn: what the hands wrote from then on is taken back, what commands did is said not to be', async () => {
    const script: (Answer | (() => Answer | Promise<Answer>))[] = [];
    const { session, at, there, read } = setup(script, { 'api/b.txt': '1\n' });
    script.push(async () => (await session.addFolder(at('api')), write('../api/h.txt', 'h\n')), run('echo 2 > ../api/b.txt'), done, run('echo 3 > ../api/b.txt'), done);
    await session.send('one');
    // A deletion there would not come back either: this turn has no picture of it to go by.
    const plan = await session.planUndo(0);
    expect(shown(at, plan.files)).toEqual(['api/h.txt']);
    expect(plan.partial).toMatchObject({ turns: [1], folders: [at('api')] });
    expect((await changesIn(session).turns([1]))[0]).toMatchObject({ count: 1, unseen: [at('api')] });
    await session.send('two');
    expect((await session.planUndo(1)).partial).toBeUndefined();
    await session.undo(0);
    expect([there('api/h.txt'), read('api/b.txt')]).toEqual([false, '2\n']);
  });

  it('a deletion in a folder this turn has no picture of is asked about', async () => {
    const script: (Answer | (() => Answer | Promise<Answer>))[] = [];
    const { session, at, asked } = setup(script, { 'api/b.txt': '1\n' });
    script.push(async () => (await session.addFolder(at('api')), run('rm ../api/b.txt')), done);
    await session.send('one');
    expect(asked.map((one) => one.dangers?.[0])).toMatchObject([{ kind: 'delete', what: ['api/b.txt'], why: 'not-kept' }]);
  });

  it('taken away since: what was done in it still goes back; gone from the disk, it is left and said', async () => {
    const { session, at, read, there } = setup([run('echo 2 > ../api/b.txt; rm ../api/c.txt'), done], { 'api/b.txt': '1\n', 'api/c.txt': 'c\n' });
    await session.addFolder(at('api'));
    await session.send('one');
    session.removeFolder(at('api'));
    expect(shown(at, (await changesIn(session).all()).files)).toEqual(['api/b.txt', 'api/c.txt']);
    renameSync(at('api'), at('moved'));
    expect((await session.planUndo(0)).files.map((file) => file.kept)).toEqual(['gone', 'gone']);
    await session.undo(0);
    expect(there('api')).toBe(false);
    renameSync(at('moved'), at('api'));
    await session.undo(1);
    await session.undo(0);
    expect([read('api/b.txt'), read('api/c.txt')]).toEqual(['1\n', 'c\n']);
  });

  it('another folder in its place, by a link: nothing is written or deleted there, asked for or not', async () => {
    const { session, at, read, there } = setup([run('echo 2 > ../api/b.txt; echo new > ../api/n.txt'), done], { 'api/b.txt': '1\n', 'other/b.txt': 'theirs\n', 'other/n.txt': 'theirs\n' });
    await session.addFolder(at('api'));
    await session.send('one');
    renameSync(at('api'), at('moved'));
    symlinkSync(at('other'), at('api'), 'junction');
    const undone = await session.undo(0, [at('api/b.txt'), at('api/n.txt')]);
    expect(undone.kept.map((one) => one.reason)).toEqual(['refused', 'refused']);
    expect([read('other/b.txt'), there('other/n.txt')]).toEqual(['theirs\n', true]);
  });

  it('a finished file git ignores there is found, and one the snapshots show is not said apart', async () => {
    const { session, at } = setup([run('mkdir -p ../api/out && echo x > ../api/out/report.docx && echo x > ../api/shown.docx'), { ...done, said: [{ type: 'text', text: 'Wrote ../api/out/report.docx and ../api/shown.docx.' }] }], { 'api/.gitignore': 'out/\n' });
    await session.addFolder(at('api'));
    await session.send('one');
    expect(session.lines().flatMap((line) => (line.kind === 'made' ? shown(at, line.files.map((path) => ({ path }))) : []))).toEqual(['api/out/report.docx']);
  });

  it('the whole session counts a folder from when it was added: what was changed there before is not the session’s', async () => {
    const { session, at, put } = setup([run('echo 2 > a.txt'), done, run('echo 2 > ../api/b.txt'), done], { 'web/a.txt': '1\n', 'api/b.txt': '1\n', 'api/mine.txt': '1\n' });
    await session.send('one');
    put('api/mine.txt', 'by hand\n');
    await session.addFolder(at('api'));
    await session.send('two');
    expect((await changesIn(session).all()).files.map((file) => [...shown(at, [file]), file.turns])).toEqual([['api/b.txt', [2]], ['web/a.txt', [1]]]);
  });
});

it('instructions below a folder beside the project are named to the agent once it has been looked at', async () => {
  const given: string[] = [];
  const say = (request: Request): Answer => (given.push(request.messages.flatMap((one) => (one.role === 'user' && one.who === 'app' ? one.parts.flatMap((part) => (part.type === 'text' ? [part.text] : [])) : [])).join('\n')), done);
  const { session, at, put } = setup([say, say, say], { 'api/jobs/AGENTS.md': 'x' }, patient);
  await session.send('one');
  await session.addFolder(at('api'));
  await session.send('two');
  put('api/web/AGENTS.md', 'x');
  await session.send('three');
  const line = `- Folders of ${at('api')} with instructions for agents of their own, named here, not shown: jobs/AGENTS.md.`;
  expect(given.map((words) => words.split(line).length - 1)).toEqual([0, 1, 1]);
  // New since: told as a change, and among the instructions with the next looking.
  expect(given[2]).toContain('web/AGENTS.md (new)');
});

describe('one file of a folder beside the project', () => {
  it('put back as it was before, or as its own repository has it', async () => {
    const { session, at, read } = setup([run('echo 2 > ../api/b.txt; echo 2 > ../api/c.txt'), done], { 'api/b.txt': '1\n', 'api/c.txt': '1\n' });
    const git = (...args: string[]): void => void execFileSync('git', ['-c', 'user.name=P', '-c', 'user.email=p@example.invalid', '-c', 'core.autocrlf=false', ...args], { cwd: at('api') });
    git('init', '--quiet');
    git('add', '-A');
    git('commit', '--quiet', '-m', 'start');
    await session.addFolder(at('api'));
    await session.send('one');
    expect(await session.takeBack({ path: at('api/b.txt'), to: 'before' })).toMatchObject({ line: expect.any(Number) as unknown });
    expect(await session.takeBack({ path: at('api/c.txt'), to: 'head' })).toMatchObject({ line: expect.any(Number) as unknown });
    expect([read('api/b.txt'), read('api/c.txt')]).toEqual(['1\n', '1\n']);
    expect(await session.takeBack({ path: at('api/.git/HEAD'), part: { at: 1, now: 'x\n', was: 'y\n' } })).toMatchObject({ kept: 'refused' });
  });

  it('changed by the person in the window; git’s own files, and those of a folder taken away, are not', async () => {
    const { session, at, read } = setup([], { 'api/b.txt': '1\n', 'api/.git/HEAD': 'ref\n' });
    const was = hashOf(Buffer.from('1\n'));
    expect(await session.edit({ path: at('api/b.txt'), text: '2', was })).toMatchObject({ edited: { why: 'refused' } });
    await session.addFolder(at('api'));
    expect((await session.edit({ path: at('api/b.txt'), text: '2', was })).edited.why).toBeUndefined();
    expect(read('api/b.txt')).toBe('2\n');
    expect(await session.edit({ path: at('api/.git/HEAD'), text: 'x', was: hashOf(Buffer.from('ref\n')) })).toMatchObject({ edited: { why: 'refused' } });
    session.removeFolder(at('api'));
    expect((await session.edit({ path: at('api/b.txt'), text: '3', was: hashOf(Buffer.from('2\n')) })).edited.why).toBe('refused');
  });
});
