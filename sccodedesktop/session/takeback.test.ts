/** One file, or one stretch of it, put back: what comes back, what is left alone and why, the record, what the model is told. */

import { execFileSync } from 'node:child_process';
import { chmodSync, existsSync, lstatSync, mkdirSync, mkdtempSync, readFileSync, readlinkSync, rmSync, statSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { afterAll, describe, expect, it } from 'vitest';

import { check, writeLine } from '@sccode/home/format';
import { openHome } from '@sccode/home/store';
import { real, type Confinement } from '@sccode/hands';
import type { Answer, Model } from '@sccode/kernel';

import { APP_SEED, openSession, type Session } from './session.ts';
import { replaced } from './stretch.ts';
import { posixShell, waitedFor } from './testing.ts';
import { transcript } from './transcript.ts';

const made: string[] = [];
const open: Session[] = [];
afterAll(async () => {
  for (const session of open) await session.close();
  for (const dir of made) rmSync(dir, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 });
});

const notShutIn: Confinement = { kind: 'none', working: false, why: 'test', wrap: (argv) => [...argv] };
const calls = (...all: { tool: string; args: unknown }[]): Answer => ({ said: [], calls: all, cost: {}, finish: 'calls' });
const run = (command: string): Answer => calls({ tool: 'shell', args: { command } });
const done: Answer = { said: [{ type: 'text', text: 'Done.' }], calls: [], cost: {}, finish: 'end' };
const git = (cwd: string, ...args: string[]): string => execFileSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@example.invalid', ...args], { cwd, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] });

function setup(answers: (Answer | (() => Promise<Answer>))[], files: Readonly<Record<string, string>> = {}, more: { readonly snapshots?: false; readonly repository?: true } = {}) {
  const root = mkdtempSync(join(tmpdir(), 'sccode-takeback-'));
  made.push(root);
  const home = openHome(join(root, '.sccode'), APP_SEED);
  const project = real(join(root, 'project'));
  mkdirSync(project);
  for (const [path, content] of Object.entries(files)) writeFileSync(join(project, path), content);
  if (more.repository === true) {
    git(project, 'init', '--quiet');
    git(project, 'add', '.');
    git(project, 'commit', '--quiet', '-m', 'first');
  }
  /** What the model was given, question by question. */
  const asked: string[] = [];
  const model: Model = {
    async ask(request) {
      asked.push(JSON.stringify(request));
      const next = answers.shift();
      if (next === undefined) throw new Error('the script ran out');
      return typeof next === 'function' ? next() : next;
    },
  };
  const begin = (id?: string): Session => {
    const session = openSession({ home, project, model, confinement: notShutIn, shell: posixShell, env: process.env, timeZone: 'UTC', ...(id === undefined ? {} : { id }), snapshots: more.snapshots ?? waitedFor(root, project) });
    open.push(session);
    return session;
  };
  const at = (path: string): string => join(project, path);
  return { root, project, session: begin(), again: begin, asked, at, read: (path: string): string => readFileSync(at(path), 'utf8') };
}
const words = (session: Session): string[] => session.lines().flatMap((line) => (line.kind === 'said' && line.who === 'app' && line.text?.includes('put files back') === true ? [line.text] : []));

describe('one stretch, in the text', () => {
  it('gives way to what was there; the rest stays', () => {
    expect(replaced('a\nB\nc\nd\nE\n', { at: 1, now: 'a\nB\nc\n', was: 'a\nb\nc\n' })).toBe('a\nb\nc\nd\nE\n');
    // Added lines go, taken ones come back.
    expect(replaced('a\nx\ny\nb\n', { at: 1, now: 'a\nx\ny\nb\n', was: 'a\nb\n' })).toBe('a\nb\n');
    expect(replaced('a\nb\n', { at: 1, now: 'a\nb\n', was: 'a\nx\ny\nb\n' })).toBe('a\nx\ny\nb\n');
    expect(replaced('', { at: 1, now: '', was: 'a\nb' })).toBe('a\nb');
  });

  it('is found where it went when lines came before it, and not when it is there twice or not at all', () => {
    expect(replaced('new\nnew\na\nB\nc\n', { at: 1, now: 'a\nB\nc\n', was: 'a\nb\nc\n' })).toBe('new\nnew\na\nb\nc\n');
    expect(replaced('0\na\nB\nc\na\nB\nc\n', { at: 1, now: 'a\nB\nc\n', was: 'a\nb\nc\n' })).toBeUndefined();
    // There twice, but where it was looked at: that one.
    expect(replaced('a\nB\nc\na\nB\nc\n', { at: 4, now: 'a\nB\nc\n', was: 'a\nb\nc\n' })).toBe('a\nB\nc\na\nb\nc\n');
    expect(replaced('a\nBB\nc\n', { at: 1, now: 'a\nB\nc\n', was: 'a\nb\nc\n' })).toBeUndefined();
  });

  it('keeps each line its own end, and never joins two lines', () => {
    expect(replaced('a\r\nB\r\nc\r\n', { at: 1, now: 'a\nB\nc\n', was: 'a\nb\nb2\nc\n' })).toBe('a\r\nb\r\nb2\r\nc\r\n');
    expect(replaced('a\nB\nc\r\n', { at: 1, now: 'a\nB\nc\n', was: 'a\nb\nc\n' })).toBe('a\nb\nc\r\n');
    expect(replaced('a\nb\n', { at: 1, now: 'a\nb\n', was: 'a\nb' })).toBe('a\nb');
    expect(replaced('a\nb\nmore\n', { at: 1, now: 'a\nb\n', was: 'a\nb' })).toBeUndefined();
  });
});

describe('one stretch, on the disk', () => {
  it('permissions and the byte-order mark stay; it is written down, and put back again', async () => {
    const { session, at, read } = setup([done], { 'run.sh': '\ufeffa\nB\n' });
    await session.send('one');
    chmodSync(at('run.sh'), 0o755);
    const part = { at: 1, now: 'a\nB\n', was: 'a\nb\n' };
    const taken = await session.takeBack({ path: at('run.sh'), part });
    expect(session.lines().at(-1)).toMatchObject({ kind: 'restore', by: 'person', part: true, line: taken.line, changed: [{ path: at('run.sh') }] });
    expect(read('run.sh')).toBe('\ufeffa\nb\n');
    if (process.platform !== 'win32') expect(statSync(at('run.sh')).mode & 0o777).toBe(0o755);
    // The same again: it is not there any more, and nothing is written down.
    const lines = session.lines().length;
    expect(await session.takeBack({ path: at('run.sh'), part })).toMatchObject({ kept: 'changed' });
    expect(session.lines()).toHaveLength(lines);
    await session.takeBack({ again: [taken.line!] });
    expect(read('run.sh')).toBe('\ufeffa\nB\n');
    expect(check(session.lines()).broken).toEqual([]);
  });

  it('of a file in GBK, in GBK: the rest of it byte for byte', async () => {
    const { session, at } = setup([done]);
    await session.send('one');
    const of = (...lines: string[]): Buffer => Buffer.concat(lines.map((line) => Buffer.from(line, 'hex')));
    writeFileSync(at('old.txt'), of('d6d0cec40d0a', 'c4e3bac30d0a', 'd4d9bcfb0d0a'));
    expect(await session.takeBack({ path: at('old.txt'), part: { at: 2, now: '你好\n', was: '好\n' } })).toEqual({ line: expect.any(Number) });
    expect(readFileSync(at('old.txt'))).toEqual(of('d6d0cec40d0a', 'bac30d0a', 'd4d9bcfb0d0a'));
  });

  it('not a file that is gone, outside the project, a link, git\'s own, or not text', async () => {
    const { root, session, at } = setup([done]);
    await session.send('one');
    const outside = join(real(root), 'outside.txt');
    writeFileSync(outside, 'a\nB\n');
    symlinkSync(outside, at('link.txt'));
    mkdirSync(at('.git'));
    writeFileSync(at('.git/config'), 'a\nB\n');
    writeFileSync(at('old.txt'), Buffer.from([0xff, 0x80, 0xff, 0x81, 0x0a]));
    const part = { at: 1, now: 'a\nB\n', was: 'a\nb\n' };
    expect(await session.takeBack({ path: at('none.txt'), part })).toMatchObject({ kept: 'gone' });
    for (const path of [outside, at('link.txt'), at('.git/config'), at('old.txt'), at('../outside.txt')]) expect(await session.takeBack({ path, part })).toMatchObject({ kept: 'refused' });
    expect(readFileSync(outside, 'utf8')).toBe('a\nB\n');
    expect(lstatSync(at('link.txt')).isSymbolicLink()).toBe(true);
  });
});

describe('one file', () => {
  it('as it was before the turns changed it; the others stay, and so does the conversation', async () => {
    const { session, at, read } = setup([run('echo 2 > a.txt; echo 2 > b.txt; echo n > n.txt; rm d.txt; chmod +x x.sh; echo 2 > x.sh'), done, run('echo 3 > a.txt'), done], { 'a.txt': '1\n', 'b.txt': '1\n', 'd.txt': 'd\n', 'x.sh': '1\n' });
    await session.send('one');
    await session.send('two');
    for (const path of ['a.txt', 'n.txt', 'd.txt', 'x.sh']) expect((await session.takeBack({ path: at(path), to: 'before' })).kept).toBeUndefined();
    expect([read('a.txt'), read('b.txt'), existsSync(at('n.txt')), read('d.txt'), read('x.sh')]).toEqual(['1\n', '2\n', false, 'd\n', '1\n']);
    if (process.platform !== 'win32') expect(statSync(at('x.sh')).mode & 0o111).toBe(0);
    expect(transcript(session.lines())).toMatchObject({ current: 2, turns: [{ n: 1 }, { n: 2 }] });
    // Again: it already is as it would be.
    expect(await session.takeBack({ path: at('a.txt'), to: 'before' })).toEqual({});
    expect(check(session.lines()).broken).toEqual([]);
  });

  it('back again as it was, what can be run and links too', async () => {
    // `MSYS`: Git's bash makes a copy instead of a link unless told; nothing to any other.
    const { session, at, read } = setup([run('echo n > n.sh; chmod +x n.sh; MSYS=winsymlinks:nativestrict ln -s a.txt l'), done], { 'a.txt': '1\n' });
    await session.send('one');
    const lines = [];
    for (const path of ['n.sh', 'l']) lines.push((await session.takeBack({ path: at(path), to: 'before' })).line!);
    expect([existsSync(at('n.sh')), lstatSync(at('l'), { throwIfNoEntry: false })]).toEqual([false, undefined]);
    await session.takeBack({ again: lines });
    expect([read('n.sh'), readlinkSync(at('l'))]).toEqual(['n\n', 'a.txt']);
    if (process.platform !== 'win32') expect(statSync(at('n.sh')).mode & 0o100).toBe(0o100);
  });

  it('renamed: under its old name again, and not under the new one', async () => {
    const { session, at, read } = setup([run('mv a.txt b.txt; echo more >> b.txt'), done], { 'a.txt': '1\n2\n3\n4\n5\n' });
    await session.send('one');
    await session.takeBack({ path: at('b.txt'), from: at('a.txt'), to: 'before' });
    expect([read('a.txt'), existsSync(at('b.txt'))]).toEqual(['1\n2\n3\n4\n5\n', false]);
    expect(session.lines().at(-1)).toMatchObject({ kind: 'restore', changed: [{ path: at('b.txt') }, { path: at('a.txt') }] });
  });

  it('a folder in the place of the file, or a file in that of its folder: said, and nothing is touched; put back once there is room', async () => {
    const folder = setup([run('rm docs && mkdir -p docs/deep && echo 1 > docs/deep/one.txt'), done], { docs: 'one file\n' });
    await folder.session.send('one');
    expect(await folder.session.takeBack({ path: folder.at('docs'), to: 'before' })).toEqual({ kept: 'refused', why: 'a folder with other files in it is in its place' });
    expect(folder.read('docs/deep/one.txt')).toBe('1\n');
    await folder.session.takeBack({ path: folder.at('docs/deep/one.txt'), to: 'before' });
    expect(await folder.session.takeBack({ path: folder.at('docs'), to: 'before' })).toEqual({ line: expect.any(Number) });
    expect(folder.read('docs')).toBe('one file\n');

    const file = setup([run('mkdir docs && echo 1 > docs/one.txt'), done, run('rm -r docs && echo new > docs'), done]);
    await file.session.send('one');
    await file.session.send('two');
    const one = { path: file.at('docs/one.txt'), to: 'before', turn: 2 } as const;
    expect(await file.session.takeBack(one)).toEqual({ kept: 'refused', why: 'a file is in the place of its folder' });
    expect(file.read('docs')).toBe('new\n');
    await file.session.takeBack({ path: file.at('docs'), to: 'before' });
    expect(await file.session.takeBack(one)).toEqual({ line: expect.any(Number) });
    expect(file.read('docs/one.txt')).toBe('1\n');
  });

  it('changed since by someone else, or gone: left, said, and done when the person says so; what was there is kept', async () => {
    const { session, at, read } = setup([run('echo 2 > a.txt; echo 2 > b.txt'), done], { 'a.txt': '1\n', 'b.txt': '1\n' });
    await session.send('one');
    writeFileSync(at('a.txt'), 'by hand\n');
    rmSync(at('b.txt'));
    const lines = session.lines().length;
    expect(await session.takeBack({ path: 'a.txt', to: 'before' })).toMatchObject({ kept: 'changed', byHand: true });
    expect(await session.takeBack({ path: at('b.txt'), to: 'before' })).toMatchObject({ kept: 'gone' });
    expect([read('a.txt'), existsSync(at('b.txt')), session.lines().length]).toEqual(['by hand\n', false, lines]);
    const taken = await session.takeBack({ path: at('a.txt'), to: 'before', force: true });
    expect(read('a.txt')).toBe('1\n');
    await session.takeBack({ again: [taken.line!] });
    expect(read('a.txt')).toBe('by hand\n');
  });

  it('changed by hand between two turns: said too, for it would go as well', async () => {
    const { session, at, read } = setup([run('echo 2 > a.txt'), done, run('echo 4 >> a.txt'), done], { 'a.txt': '1\n' });
    await session.send('one');
    writeFileSync(at('a.txt'), '2\nmine\n');
    await session.send('two');
    expect(await session.takeBack({ path: at('a.txt'), to: 'before' })).toMatchObject({ kept: 'changed' });
    expect(read('a.txt')).toBe('2\nmine\n4\n');
    // The last turn's alone holds nothing of it.
    expect((await session.takeBack({ path: at('a.txt'), to: 'before', turn: 2 })).kept).toBeUndefined();
    expect(read('a.txt')).toBe('2\nmine\n');
  });

  it('one turn\'s change of it, with later ones on top: they are named', async () => {
    const { session, at, read } = setup([run('echo 2 > a.txt'), done, run('echo 3 > a.txt'), done, run('echo 4 > a.txt'), done], { 'a.txt': '1\n' });
    for (const text of ['one', 'two', 'three']) await session.send(text);
    expect(await session.takeBack({ path: at('a.txt'), to: 'before', turn: 1 })).toEqual({ kept: 'changed', why: expect.any(String), turns: [2, 3] });
    await session.takeBack({ path: at('a.txt'), to: 'before', turn: 2, force: true });
    expect(read('a.txt')).toBe('2\n');
  });

  it('without snapshots: what the hands recorded', async () => {
    const { session, at, read } = setup([calls({ tool: 'read', args: { path: 'a.txt' } }), calls({ tool: 'write', args: { path: 'a.txt', content: '2\n' } }), done], { 'a.txt': '1\n' }, { snapshots: false });
    await session.send('one');
    expect(read('a.txt')).toBe('2\n');
    const taken = await session.takeBack({ path: at('a.txt'), to: 'before' });
    expect([taken.kept, read('a.txt')]).toEqual([undefined, '1\n']);
    await session.takeBack({ again: [taken.line!] });
    expect(read('a.txt')).toBe('2\n');
    expect(await session.takeBack({ path: at('other.txt'), to: 'before' })).toMatchObject({ kept: 'refused' });
  });

  it('while a turn runs: refused', async () => {
    let go!: () => void;
    const held = new Promise<Answer>((then) => (go = () => then(done)));
    const { session, at } = setup([run('echo 2 > a.txt'), () => held], { 'a.txt': '1\n' });
    const turn = session.send('one');
    await expect(session.takeBack({ path: at('a.txt'), to: 'before' })).rejects.toThrow('a turn is running');
    go();
    await turn;
  });
});

describe('to what git has', () => {
  it('a file the session alone changed: at once; one changed before it: said first', async () => {
    const { session, at, read, project } = setup([run('echo 2 > a.txt; echo 3 > b.txt; echo n > n.txt; rm d.txt'), done], { 'a.txt': '1\n', 'b.txt': '1\n', 'd.txt': 'd\n', 'c.txt': '1\n' }, { repository: true });
    writeFileSync(at('b.txt'), 'before the session\n');
    await session.send('one');
    writeFileSync(at('c.txt'), 'by hand\n');
    const status = git(project, 'status', '--porcelain');
    for (const path of ['a.txt', 'n.txt', 'd.txt']) expect((await session.takeBack({ path: at(path), to: 'head' })).kept).toBeUndefined();
    expect([read('a.txt'), existsSync(at('n.txt')), read('d.txt')]).toEqual(['1\n', false, 'd\n']);
    for (const path of ['b.txt', 'c.txt']) expect(await session.takeBack({ path: at(path), to: 'head' })).toMatchObject({ kept: 'changed' });
    expect([read('b.txt'), read('c.txt')]).toEqual(['3\n', 'by hand\n']);
    expect(status).not.toBe(git(project, 'status', '--porcelain'));
    await session.takeBack({ path: at('b.txt'), to: 'head', force: true });
    expect(read('b.txt')).toBe('1\n');
    expect(git(project, 'status', '--porcelain').trim()).toBe('M c.txt');
  });

  it('with the line ends the file has here; not one kept through a filter', async () => {
    const { session, at, read } = setup([done], { 'a.txt': '1\n2\n', 'big.bin': 'pointer\n', '.gitattributes': 'big.bin filter=lfs\n' }, { repository: true });
    await session.send('one');
    writeFileSync(at('a.txt'), '1\r\n2 more\r\n');
    writeFileSync(at('big.bin'), 'contents\n');
    await session.takeBack({ path: at('a.txt'), to: 'head', force: true });
    expect(read('a.txt')).toBe('1\r\n2\r\n');
    expect(await session.takeBack({ path: at('big.bin'), to: 'head', force: true })).toMatchObject({ kept: 'refused' });
    expect(read('big.bin')).toBe('contents\n');
  });
});

describe('what follows from it', () => {
  it('a file put back in part is as it was left here: an undo afterwards takes it back without asking', async () => {
    const { session, at, read } = setup([run("printf '1\\nB\\n3\\n4\\nE\\n' > a.txt"), done], { 'a.txt': '1\n2\n3\n4\n5\n' });
    await session.send('one');
    await session.takeBack({ path: at('a.txt'), part: { at: 4, now: '4\nE\n', was: '4\n5\n' } });
    expect(read('a.txt')).toBe('1\nB\n3\n4\n5\n');
    expect((await session.planUndo(0)).files).toMatchObject([{ path: at('a.txt'), does: 'restore' }]);
    expect((await session.planUndo(0)).files[0]).not.toHaveProperty('kept');
    // The whole of it too.
    expect((await session.takeBack({ path: at('a.txt'), to: 'before' })).kept).toBeUndefined();
    expect(read('a.txt')).toBe('1\n2\n3\n4\n5\n');
    // Changed by hand after that: asked about again.
    writeFileSync(at('a.txt'), 'by hand\n');
    expect((await session.planUndo(0)).files).toMatchObject([{ kept: 'changed' }]);
  });

  it('the same of a file only the hands wrote, one part put back after another; written by someone else in between, it is asked about', async () => {
    const lines = (...changed: string[]): string => ['1', '2', '3', '4', '5', '6', '7', '8', '9'].map((line, n) => `${changed[n] ?? line}\n`).join('');
    for (const between of [false, true]) {
      const { session, at, read } = setup([{ said: [], calls: [{ tool: 'read', args: { path: 'a.txt' } }, { tool: 'write', args: { path: 'a.txt', content: lines('A', '2', '3', '4', 'E', '6', '7', '8', 'I') } }], cost: {}, finish: 'calls' }, done], { 'a.txt': lines() });
      await session.send('one');
      await session.takeBack({ path: at('a.txt'), part: { at: 9, now: 'I\n', was: '9\n' } });
      if (between) writeFileSync(at('a.txt'), lines('A', '2', 'mine', '4', 'E'));
      await session.takeBack({ path: at('a.txt'), part: { at: 5, now: 'E\n', was: '5\n' } });
      expect(read('a.txt')).toBe(between ? lines('A', '2', 'mine') : lines('A'));
      expect((await session.planUndo(0)).files.map(({ does, kept }) => [does, kept])).toEqual([['restore', between ? 'changed' : undefined]]);
    }
  });

  it('put back in part once a turn was taken back: bringing that turn again would write over it, and it is asked about', async () => {
    const write = (content: string): Answer => ({ said: [], calls: [{ tool: 'read', args: { path: 'a.txt' } }, { tool: 'write', args: { path: 'a.txt', content } }], cost: {}, finish: 'calls' });
    const { session, at, read } = setup([write('A\n2\n3\n4\nE\n'), done, write('A\n2\nC\n4\nE\n'), done], { 'a.txt': '1\n2\n3\n4\n5\n' });
    await session.send('one');
    await session.send('two');
    await session.undo(1);
    await session.takeBack({ path: at('a.txt'), part: { at: 5, now: 'E\n', was: '5\n' } });
    expect((await session.planUndo(2)).files).toMatchObject([{ path: at('a.txt'), does: 'restore', kept: 'changed' }]);
    await session.undo(2);
    expect(read('a.txt')).toBe('A\n2\n3\n4\n5\n');
  });

  it('what they had written between two turns is theirs still when they put back what the second did, and nothing takes it unasked', async () => {
    const hands = (content: string): Answer => calls({ tool: 'read', args: { path: 'a.txt' } }, { tool: 'write', args: { path: 'a.txt', content } });
    const [one, theirs, two] = ['A\n2\n3\n4\n5\n', 'A\n2\nmine\n4\n5\n', 'A\n2\nmine\n4\nE\n'];
    for (const write of [hands, (content: string): Answer => run(`printf '${content.replaceAll('\n', '\\n')}' > a.txt`)])
      for (const how of [{ part: { at: 5, now: 'E\n', was: '5\n' } }, { to: 'before', turn: 2 }] as const) {
        const { session, at, read } = setup([write(one), done, write(two), done], { 'a.txt': '1\n2\n3\n4\n5\n' });
        await session.send('one');
        writeFileSync(at('a.txt'), theirs);
        await session.send('two');
        expect((await session.takeBack({ path: at('a.txt'), ...how })).kept).toBeUndefined();
        expect(read('a.txt')).toBe(theirs);
        expect((await session.planUndo(0)).files.map(({ does, kept }) => [does, kept])).toEqual([['restore', 'changed']]);
        expect(await session.takeBack({ path: at('a.txt'), to: 'before' })).toMatchObject({ kept: 'changed', byHand: true });
        await session.undo(0);
        expect(read('a.txt')).toBe(theirs);
      }
  });

  it('what they had written after the only turn, before they put a part of it back, does not go with the rest of it unasked', async () => {
    const { session, at, read } = setup([run("printf 'A\\n2\\n3\\n4\\nE\\n' > a.txt"), done], { 'a.txt': '1\n2\n3\n4\n5\n' });
    await session.send('one');
    writeFileSync(at('a.txt'), 'A\n2\nmine\n4\nE\n');
    await session.takeBack({ path: at('a.txt'), part: { at: 5, now: 'E\n', was: '5\n' } });
    expect((await session.planUndo(0)).files).toMatchObject([{ does: 'restore', kept: 'changed' }]);
    expect([await session.takeBack({ path: at('a.txt'), to: 'before' }), read('a.txt')]).toMatchObject([{ kept: 'changed', byHand: true }, 'A\n2\nmine\n4\n5\n']);
  });

  it('the model is told once, before its next question, in the session opened again too', async () => {
    const { session, again, at, asked } = setup([run('echo 2 > a.txt; echo 2 > b.txt; echo n > n.txt; echo 2 > c.txt'), done, run('true'), done, done], { 'a.txt': '1\n', 'b.txt': 'x\n1\n', 'c.txt': '1\n' });
    await session.send('one');
    await session.takeBack({ path: at('a.txt'), to: 'before' });
    await session.takeBack({ path: at('b.txt'), part: { at: 1, now: '2\n', was: '1\n' } });
    await session.takeBack({ path: at('n.txt'), to: 'before' });
    // Put back again: nothing to tell.
    await session.takeBack({ again: [(await session.takeBack({ path: at('c.txt'), to: 'before' })).line!] });
    await session.close();
    const later = again(session.id);
    await later.send('two');
    const told = `Since your last turn the person put files back to an earlier state: ${at('a.txt')}, ${at('b.txt')} (part of it), ${at('n.txt')} (removed).`;
    expect(words(later)).toEqual([told]);
    expect(asked[2]).toContain('put files back');
    await later.send('three');
    expect(words(later)).toHaveLength(1);
    // That turn undone, the next one on this branch has not been told.
    await later.undo(1);
    expect(later.lines().map(writeLine).join('')).toContain('"kind":"restore"');
  });

  it('told again when the turn it was told in is taken back', async () => {
    const { session, at } = setup([run('echo 2 > a.txt'), done, done, done], { 'a.txt': '1\n' });
    await session.send('one');
    await session.takeBack({ path: at('a.txt'), to: 'before' });
    await session.send('two');
    await session.undo(1);
    await session.send('two, said differently');
    expect(words(session)).toHaveLength(2);
  });
});
