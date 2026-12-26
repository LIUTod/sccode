/** Copies of a project for sessions to work in: made from what was committed, brought over file by file or as a branch, never taken away with work in them. Real git. */

import { execFileSync, spawnSync } from 'node:child_process';
import { chmodSync, existsSync, lstatSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, readlinkSync, rmSync, statSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';

import { afterAll, describe, expect, it, vi } from 'vitest';

import { openHome, type Home } from '@sccode/home/store';
import { findConfinement, placesFor, real, writeVerdict } from '@sccode/hands';

import { atLeast } from '../limits.ts';
import { copiesIn, copies, copyAt, gitsPlaces, type Copy } from './copies.ts';
import { repositories } from './repository.ts';

// Each starts git dozens of times: beside the rest of the suite that takes a while.
vi.setConfig({ testTimeout: atLeast(30_000) });

const made: string[] = [];
afterAll(() => {
  for (const dir of made) rmSync(dir, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 });
});

function setup(files: Readonly<Record<string, string>>, folder = '') {
  const root = real(mkdtempSync(join(tmpdir(), 'sccode-copies-')));
  made.push(root);
  writeFileSync(join(root, 'gitconfig'), '[user]\n\tname = Person\n\temail = person@example.invalid\n[init]\n\tdefaultBranch = main\n');
  const home: Home = openHome(join(root, '.sccode'), 'seed');
  const top = join(root, '项目 one');
  mkdirSync(top);
  const env = { PATH: process.env['PATH'] ?? '', HOME: root, GIT_CONFIG_NOSYSTEM: '1', GIT_CONFIG_GLOBAL: join(root, 'gitconfig') };
  const gitIn = (cwd: string, ...args: string[]): string => execFileSync('git', args, { cwd, env, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }).trimEnd();
  const putIn = (cwd: string, path: string, content: string): void => {
    mkdirSync(join(cwd, path, '..'), { recursive: true });
    writeFileSync(join(cwd, path), content);
  };
  for (const [path, content] of Object.entries(files)) putIn(top, path, content);
  gitIn(top, 'init', '-q');
  gitIn(top, 'add', '-A');
  gitIn(top, 'commit', '-qm', 'start');
  const its = copies({ home, run: repositories({ env: async () => env }).run });
  const begin = async (): Promise<Copy> => {
    const done = await its.make(join(top, folder));
    expect(done).toMatchObject({ ok: true });
    return copyAt(home, done.project!)!;
  };
  const again = (copy: Copy): Copy => copyAt(home, copy.project)!;
  return { root, home, top, its, begin, again, gitIn, putIn, has: (cwd: string, path: string) => readFileSync(join(cwd, path), 'utf8') };
}
const lines = (change: Readonly<Record<number, string>> = {}): string => Array.from({ length: 12 }, (_, i) => `${change[i + 1] ?? `line ${String(i + 1)}`}\n`).join('');

describe('a copy', () => {
  it('begins from the last commit, in the home, on a branch of its own; what it has not is said, and the project is as it was', async () => {
    const { root, home, top, begin, gitIn, putIn, has } = setup({ 'a.txt': 'a\n', '.gitignore': 'node_modules/\n.env\n' });
    putIn(top, 'node_modules/left/index.js', '1');
    putIn(top, '.env', 'KEY=1\n');
    putIn(top, 'a.txt', 'not committed\n');
    putIn(top, 'new.txt', 'new\n');
    const copy = await begin();
    expect(copy.project.startsWith(join(home.root, 'copies'))).toBe(true);
    expect(copy).toMatchObject({ of: top, top, left: ['.env', 'node_modules/'], waiting: 2 });
    expect([has(copy.project, 'a.txt'), existsSync(join(copy.project, 'new.txt')), gitIn(copy.project, 'branch', '--show-current')]).toEqual(['a\n', false, copy.branch]);
    expect([has(top, 'a.txt'), gitIn(top, 'branch', '--show-current')]).toEqual(['not committed\n', 'main']);
    // A copy of a copy is another of the project; a folder elsewhere is none.
    expect(copyAt(home, join(copy.project, 'deep/in/it'))?.id).toBe(copy.id);
    expect([copyAt(home, top), copyAt(home, home.root), copyAt(home, root)]).toEqual([undefined, undefined, undefined]);
  });

  it('two of them at once do not meet; none is made where there is no repository, or nothing committed', async () => {
    const { root, home, top, its, gitIn, putIn, has } = setup({ 'a.txt': 'a\n' });
    const [one, two] = await Promise.all([its.make(top), its.make(top)]);
    putIn(one.project!, 'a.txt', 'one\n');
    expect([has(two.project!, 'a.txt'), copiesIn(home)]).toEqual(['a\n', expect.objectContaining({ length: 2 })]);
    mkdirSync(join(root, 'plain'));
    expect(await its.make(join(root, 'plain'))).toEqual({ ok: false, why: 'repository' });
    gitIn(join(root, 'plain'), 'init', '-q');
    expect(await its.make(join(root, 'plain'))).toEqual({ ok: false, why: 'commit' });
    expect(copiesIn(home)).toHaveLength(2);
  });

  it('are made one after another in a repository: git fails on the half written notes of another', async () => {
    const { root, home, top } = setup({ 'a.txt': 'a\n' });
    const { run } = repositories({ env: async () => ({ PATH: process.env['PATH'] ?? '', HOME: root, GIT_CONFIG_NOSYSTEM: '1' }) });
    let [now, most] = [0, 0];
    const its = copies({
      home,
      run: async (cwd, program, args, more) => {
        if (!args.includes('worktree')) return run(cwd, program, args, more);
        now += 1;
        most = Math.max(most, now);
        return run(cwd, program, args, more).finally(() => (now -= 1));
      },
    });
    expect((await Promise.all([1, 2, 3, 4].map(() => its.make(top)))).map((one) => one.ok)).toEqual([true, true, true, true]);
    expect([most, copiesIn(home).length]).toEqual([1, 4]);
  });

  it('for a project that is a folder of its repository, works in that folder of it', async () => {
    const { top, its, begin, again, putIn, has } = setup({ 'app/a.txt': 'a\n', 'lib/b.txt': 'b\n' }, 'app');
    const copy = await begin();
    expect([copy.of, copy.project]).toEqual([join(top, 'app'), join(copy.folder, 'app')]);
    putIn(copy.project, 'a.txt', 'A\n');
    putIn(copy.folder, 'lib/b.txt', 'B\n');
    expect(await its.bring(again(copy))).toMatchObject({ ok: true });
    expect([has(top, 'app/a.txt'), has(top, 'lib/b.txt')]).toEqual(['A\n', 'B\n']);
  });

  it('is written by its session, with what git keeps of a commit; not the settings and hooks of the repository, nor the note beside it', async () => {
    const { home, top, begin } = setup({ 'a.txt': 'a\n' });
    const copy = await begin();
    const places = placesFor({ project: copy.project, home: home.root, alsoWritable: gitsPlaces(copy) });
    const verdict = (path: string) => writeVerdict(path, places);
    expect([join(copy.project, 'a.txt'), join(copy.git.dir, 'index'), join(top, '.git/objects/aa'), join(top, '.git/refs/heads/x')].map(verdict)).toEqual(['writable', 'writable', 'writable', 'writable']);
    for (const path of [join(home.root, 'copies', copy.id, 'copy.json'), join(home.root, 'seed.md')]) expect(verdict(path)).toBe('wall');
    for (const path of [join(top, 'a.txt'), join(top, '.git/config'), join(top, '.git/hooks/pre-commit')]) expect(verdict(path)).not.toBe('writable');
  });
});

const here = findConfinement();
describe.skipIf(!here.working)('shut in by this computer\'s lock', () => {
  it('a commit can be made in the copy; the note beside it, the project and what its git runs cannot be written', async () => {
    const { root, home, top, begin, gitIn, has } = setup({ 'a.txt': 'a\n' });
    const copy = await begin();
    // The system's temporary folders are taken out of scratch, or everything here would be scratch.
    const places = { ...placesFor({ project: copy.project, home: home.root, user: root, alsoWritable: gitsPlaces(copy) }), scratch: [] };
    const command = `echo b > b.txt && git add -A && git commit -qm inside; echo x > "${join(home.root, 'copies', copy.id, 'copy.json')}"; echo x > "${join(top, 'a.txt')}"; echo x > "${join(top, '.git/hooks/pre-commit')}"; echo x >> "${join(top, '.git/config')}"`;
    const before = has(top, '.git/config');
    const [program, ...args] = here.wrap(['/bin/sh', '-c', command], places);
    spawnSync(program!, args, { cwd: copy.project, env: { PATH: process.env['PATH'] ?? '', HOME: root, GIT_CONFIG_NOSYSTEM: '1', GIT_CONFIG_GLOBAL: join(root, 'gitconfig') } });
    expect(gitIn(top, 'log', '-1', '--format=%s', copy.branch)).toBe('inside');
    expect([copyAt(home, copy.project)?.id, has(top, 'a.txt'), existsSync(join(top, '.git/hooks/pre-commit')), has(top, '.git/config')]).toEqual([copy.id, 'a\n', false, before]);
  });
});

describe('brought to the project', () => {
  it('as changes: committed there or not, new, changed, gone, a link, a program; then again only what is new since', async () => {
    const { top, its, begin, again, gitIn, putIn, has } = setup({ 'a.txt': 'a\n', 'gone/b.txt': 'b\n', 'run.sh': 'x\n' });
    const copy = await begin();
    putIn(copy.project, 'a.txt', 'A\n');
    gitIn(copy.project, 'commit', '-qam', 'in the copy');
    putIn(copy.project, 'docs/新 file.txt', 'new\n');
    rmSync(join(copy.project, 'gone'), { recursive: true });
    if (process.platform !== 'win32') {
      chmodSync(join(copy.project, 'run.sh'), 0o755);
      symlinkSync('a.txt', join(copy.project, 'link'));
    }
    expect(await its.look(copy)).toMatchObject({ there: true, commits: 1, uncommitted: true, count: process.platform === 'win32' ? 3 : 5 });
    const done = await its.bring(copy);
    expect(done).toMatchObject({ ok: true });
    expect(done.files).toEqual(expect.arrayContaining([{ path: 'a.txt', how: 'changed' }, { path: 'docs/新 file.txt', how: 'new' }, { path: 'gone/b.txt', how: 'deleted' }]));
    expect([has(top, 'a.txt'), has(top, 'docs/新 file.txt'), existsSync(join(top, 'gone'))]).toEqual(['A\n', 'new\n', false]);
    if (process.platform !== 'win32') expect([readlinkSync(join(top, 'link')), statSync(join(top, 'run.sh')).mode & 0o111]).toEqual(['a.txt', 0o111]);
    // Not committed, nothing staged, no commit of the copy in the project.
    expect([gitIn(top, 'diff', '--cached', '--name-only'), gitIn(top, 'log', '--format=%s')]).toEqual(['', 'start']);
    expect(await its.look(again(copy))).toMatchObject({ brought: true });
    // The person goes on from it in the project, the session in the copy.
    putIn(top, 'docs/新 file.txt', 'new\nand the person\n');
    putIn(copy.project, 'a.txt', 'AA\n');
    expect(await its.look(again(copy))).not.toHaveProperty('brought');
    expect(await its.bring(again(copy))).toMatchObject({ ok: true, files: [{ path: 'a.txt', how: 'changed' }] });
    expect([has(top, 'a.txt'), has(top, 'docs/新 file.txt')]).toEqual(['AA\n', 'new\nand the person\n']);
  });

  it('beside what the person changed meanwhile, committed or not; where both changed one place nothing is touched, and it is said where', async () => {
    const { top, its, begin, again, gitIn, putIn, has } = setup({ 'a.txt': lines(), 'b.txt': 'b\n', 'c.txt': 'c\n' });
    const copy = await begin();
    putIn(copy.project, 'a.txt', lines({ 11: 'copy' }));
    putIn(copy.project, 'c.txt', 'C\n');
    putIn(top, 'a.txt', lines({ 2: 'person' }));
    gitIn(top, 'commit', '-qam', 'meanwhile');
    expect(await its.bring(copy)).toMatchObject({ ok: true, files: expect.arrayContaining([{ path: 'a.txt', how: 'merged' }, { path: 'c.txt', how: 'changed' }]) });
    expect(has(top, 'a.txt')).toBe(lines({ 2: 'person', 11: 'copy' }));
    putIn(copy.project, 'b.txt', 'copy\n');
    putIn(copy.project, 'c.txt', 'CC\n');
    putIn(copy.project, 'new.txt', 'copy\n');
    putIn(top, 'b.txt', 'person\n');
    putIn(top, 'new.txt', 'person\n');
    expect(await its.bring(again(copy))).toEqual({ ok: false, why: 'conflicts', paths: ['b.txt', 'new.txt'] });
    expect([has(top, 'b.txt'), has(top, 'c.txt'), has(top, 'new.txt')]).toEqual(['person\n', 'C\n', 'person\n']);
  });

  it('a folder made where a file was; a file the person put where a folder was is not written over, and what has no place there is said', async () => {
    const { top, its, begin, again, putIn, has } = setup({ docs: 'one file\n', 'lib/a.txt': 'a\n', 'lib/b.txt': 'b\n' });
    const copy = await begin();
    rmSync(join(copy.folder, 'docs'));
    putIn(copy.folder, 'docs/one.txt', '1\n');
    expect(await its.bring(again(copy))).toMatchObject({ ok: true });
    expect(has(top, 'docs/one.txt')).toBe('1\n');
    putIn(copy.folder, 'lib/a.txt', 'A\n');
    rmSync(join(top, 'lib'), { recursive: true });
    writeFileSync(join(top, 'lib'), 'their words\n');
    expect(await its.look(again(copy))).toMatchObject({ there: true });
    expect(await its.bring(again(copy))).toEqual({ ok: false, why: 'conflicts', paths: ['lib/a.txt'] });
    expect(has(top, 'lib')).toBe('their words\n');
  });

  it.skipIf(process.platform === 'win32' || process.getuid?.() === 0)('a folder made where a file was, and then a file that cannot be written: the project is as it was', async () => {
    const { top, its, begin, putIn, has } = setup({ docs: 'one file\n', 'shut/a.txt': 'a\n' });
    const copy = await begin();
    rmSync(join(copy.folder, 'docs'));
    putIn(copy.folder, 'docs/deep/one.txt', '1\n');
    putIn(copy.folder, 'shut/new.txt', 'new\n');
    chmodSync(join(top, 'shut'), 0o555);
    try {
      expect(await its.bring(copy)).toMatchObject({ ok: false, why: 'git' });
    } finally {
      chmodSync(join(top, 'shut'), 0o755);
    }
    expect([has(top, 'docs'), readdirSync(join(top, 'shut'))]).toEqual(['one file\n', ['a.txt']]);
  });

  it('a file of the project saved while it is worked out: nothing is touched, and it is said which; asked again, both are there', async () => {
    const { root, home, top, begin, again, putIn, has } = setup({ 'a.txt': lines(), 'b.txt': 'b\n' });
    const copy = await begin();
    putIn(copy.project, 'a.txt', lines({ 2: 'from the copy' }));
    putIn(copy.project, 'b.txt', 'B\n');
    const { run } = repositories({ env: async () => ({ PATH: process.env['PATH'] ?? '', HOME: root, GIT_CONFIG_NOSYSTEM: '1' }) });
    let saved = false;
    const its = copies({
      home,
      run: async (cwd, program, args, more) => {
        const ran = await run(cwd, program, args, more);
        if (!saved && cwd === top && args.includes('hash-object')) {
          saved = true;
          putIn(top, 'a.txt', lines({ 11: 'saved meanwhile' }));
        }
        return ran;
      },
    });
    expect(await its.bring(again(copy))).toEqual({ ok: false, why: 'conflicts', paths: ['a.txt'] });
    expect([has(top, 'a.txt'), has(top, 'b.txt')]).toEqual([lines({ 11: 'saved meanwhile' }), 'b\n']);
    expect(await its.bring(again(copy))).toMatchObject({ ok: true });
    expect([has(top, 'a.txt'), has(top, 'b.txt')]).toEqual([lines({ 2: 'from the copy', 11: 'saved meanwhile' }), 'B\n']);
  });

  it('only what was done in it: not what else is on the branch it began from, nor what it took in from the project; merged there, nothing is left', async () => {
    const { top, its, begin, gitIn, putIn, has } = setup({ 'a.txt': 'a\n', 'b.txt': lines() });
    gitIn(top, 'switch', '-qc', 'feature');
    putIn(top, 'feature.txt', 'f\n');
    gitIn(top, 'add', '-A');
    gitIn(top, 'commit', '-qm', 'feature');
    const copy = await begin();
    putIn(copy.project, 'a.txt', 'A\n');
    gitIn(top, 'switch', '-q', 'main');
    expect(await its.look(copy)).toMatchObject({ count: 1, files: [{ path: 'a.txt', how: 'changed' }] });
    expect(await its.bring(copy)).toMatchObject({ ok: true, files: [{ path: 'a.txt' }] });
    expect(existsSync(join(top, 'feature.txt'))).toBe(false);
    gitIn(top, 'checkout', '-q', '--', '.');
    gitIn(top, 'switch', '-q', 'feature');

    const next = await begin();
    putIn(top, 'b.txt', lines({ 3: 'project' }));
    gitIn(top, 'commit', '-qam', 'in the project');
    gitIn(next.project, 'merge', '-q', 'feature');
    putIn(top, 'b.txt', lines({ 3: 'project again' }));
    putIn(next.project, 'b.txt', lines({ 3: 'project', 11: 'copy' }));
    gitIn(next.project, 'commit', '-qam', 'in the copy');
    expect(await its.look(next)).toMatchObject({ count: 1, commits: 1 });
    expect(await its.bring(next)).toMatchObject({ ok: true, files: [{ path: 'b.txt', how: 'merged' }] });
    expect(has(top, 'b.txt')).toBe(lines({ 3: 'project again', 11: 'copy' }));
    gitIn(top, 'checkout', '-q', '--', '.');
    gitIn(top, 'merge', '-q', next.branch);
    expect(await its.look(next)).toMatchObject({ count: 0, commits: 0 });
    expect(await its.remove(next)).toEqual({ ok: true });
  });

  it.skipIf(process.platform === 'win32')('all or none: what one file stops leaves the others as they were; never through a link out of the project', async () => {
    const { root, top, its, begin, putIn, has } = setup({ 'a.txt': 'a\n', 'shut/b.txt': 'b\n', 'dir/c.txt': 'c\n' });
    const copy = await begin();
    putIn(copy.project, 'a.txt', 'A\n');
    putIn(copy.project, 'shut/new.txt', 'new\n');
    chmodSync(join(top, 'shut'), 0o555);
    const done = await its.bring(copy);
    chmodSync(join(top, 'shut'), 0o755);
    expect(done).toMatchObject({ ok: false, why: 'git' });
    expect([has(top, 'a.txt'), readdirSync(join(top, 'shut'))]).toEqual(['a\n', ['b.txt']]);
    rmSync(join(copy.project, 'shut/new.txt'));
    putIn(copy.project, 'dir/new.txt', 'new\n');
    rmSync(join(top, 'dir'), { recursive: true });
    mkdirSync(join(root, 'elsewhere'));
    symlinkSync(join(root, 'elsewhere'), join(top, 'dir'));
    expect(await its.bring(copy)).toMatchObject({ ok: false });
    expect([readdirSync(join(root, 'elsewhere')), has(top, 'a.txt'), lstatSync(join(top, 'dir')).isSymbolicLink()]).toEqual([[], 'a\n', true]);
  });

  // On Windows a file that a program has open does not go; here, one in a folder nothing may be taken from.
  it.skipIf(process.platform === 'win32' || process.getuid?.() === 0)('none, also when the file that stops it can be neither taken away nor put back', async () => {
    const { top, its, begin, has } = setup({ 'a.txt': 'a\n', 'shut/b.txt': 'b\n' });
    const copy = await begin();
    for (const path of ['a.txt', 'shut/b.txt']) rmSync(join(copy.project, path));
    chmodSync(join(top, 'shut'), 0o555);
    const done = await its.bring(copy);
    chmodSync(join(top, 'shut'), 0o755);
    expect(done).toMatchObject({ ok: false, why: 'git' });
    expect(existsSync(join(top, 'a.txt'))).toBe(true);
    expect([has(top, 'a.txt'), has(top, 'shut/b.txt')]).toEqual(['a\n', 'b\n']);
  });

  it('as a branch: what is not committed is committed first, under a name nothing else has; the copy gone, it is one like any other', async () => {
    const { home, top, its, begin, again, gitIn, putIn } = setup({ 'a.txt': 'a\n' });
    gitIn(top, 'branch', 'taken');
    const copy = await begin();
    expect(await its.branchOff(copy, 'fix/one', 'One')).toMatchObject({ ok: false, why: 'nothing' });
    putIn(copy.project, 'a.txt', 'A\n');
    expect(await its.branchOff(copy, 'taken', 'One')).toMatchObject({ ok: false, why: 'taken' });
    expect(await its.branchOff(copy, '--bad', 'One')).toMatchObject({ ok: false, why: 'name' });
    expect(gitIn(copy.project, 'status', '--porcelain')).toBe(' M a.txt');
    expect(await its.branchOff(copy, 'fix/one', 'One\n\nAnd why.')).toEqual({ ok: true, branch: 'fix/one' });
    expect(await its.look(again(copy))).toMatchObject({ branch: 'fix/one', kept: true, commits: 1 });
    // Brought as changes too, the branch stays the person's.
    expect(await its.bring(again(copy))).toMatchObject({ ok: true, files: [{ path: 'a.txt', how: 'changed' }] });
    expect(await its.look(again(copy))).toMatchObject({ brought: true, kept: true });
    expect(await its.remove(again(copy))).toEqual({ ok: true });
    gitIn(top, 'checkout', '-q', '--', '.');
    expect([gitIn(top, 'log', '-1', '--format=%B', 'fix/one'), gitIn(top, 'branch', '--format=%(refname:short)').split('\n')]).toEqual(['One\n\nAnd why.', ['fix/one', 'main', 'taken']]);
    gitIn(top, 'switch', '-q', 'fix/one');
    expect(copiesIn(home)).toEqual([]);
  });
});

describe('taken away', () => {
  it('not with work in it, unless that was said; then commits only it had stay on their branch', async () => {
    const { home, top, its, begin, again, gitIn, putIn } = setup({ 'a.txt': 'a\n' });
    const copy = await begin();
    putIn(copy.project, 'a.txt', 'A\n');
    expect(await its.remove(copy)).toMatchObject({ ok: false, why: 'work', files: [{ path: 'a.txt', how: 'changed' }] });
    gitIn(copy.project, 'commit', '-qam', 'only here');
    expect(await its.remove(copy)).toMatchObject({ ok: false, why: 'work' });
    expect(existsSync(copy.project)).toBe(true);
    expect(await its.remove(copy, true)).toEqual({ ok: true, branch: copy.branch });
    expect([copiesIn(home), gitIn(top, 'log', '-1', '--format=%s', copy.branch), gitIn(top, 'worktree', 'list').split('\n').length]).toEqual([[], 'only here', 1]);
    // Brought over, it goes without asking, and its branch with it.
    const next = await begin();
    putIn(next.project, 'a.txt', 'AA\n');
    gitIn(next.project, 'commit', '-qam', 'brought');
    await its.bring(next);
    expect(await its.remove(again(next))).toEqual({ ok: true });
    expect(gitIn(top, 'branch', '--format=%(refname:short)').split('\n')).toEqual(['main', copy.branch]);
  });

  it('untouched: as it was made; an ignored file someone wrote is something, packages installed are not', async () => {
    const { top, its, begin, gitIn, putIn } = setup({ 'a.txt': 'a\n', '.gitignore': 'node_modules/\n*.local\n' });
    const copy = await begin();
    putIn(copy.project, 'node_modules/x/index.js', '1');
    expect(await its.untouched(copy)).toBe(true);
    putIn(copy.project, 'notes.local', 'words\n');
    expect(await its.untouched(copy)).toBe(false);
    rmSync(join(copy.project, 'notes.local'));
    putIn(copy.project, 'b.txt', 'b\n');
    expect(await its.untouched(copy)).toBe(false);
    gitIn(copy.project, 'add', '-A');
    gitIn(copy.project, 'commit', '-qm', 'b');
    expect(await its.untouched(copy)).toBe(false);
    // Its folder deleted by hand: what git kept of it is cleared away with it.
    rmSync(copy.folder, { recursive: true });
    expect(await its.look(copy)).toMatchObject({ there: false });
    expect(await its.remove(copy)).toEqual({ ok: true, branch: copy.branch });
    expect(gitIn(top, 'worktree', 'list').split('\n')).toHaveLength(1);
  });

  it('what git ignores and only the copy has is named, keys first; not what is made again, nor what the project has just so', async () => {
    const { top, its, begin, putIn } = setup({ 'a.txt': 'a\n', '.gitignore': '.env*\ndist/\nnode_modules/\n*.local\n' });
    putIn(top, '.env', 'KEY=1\n');
    putIn(top, 'dist/index.js', '1');
    const copy = await begin();
    for (const [path, content] of [['node_modules/x/index.js', '1'], ['.env', 'KEY=1\n'], ['dist/index.js', '1']] as const) putIn(copy.project, path, content);
    expect(await its.only(copy)).toBeUndefined();
    putIn(copy.project, 'dist/index.js', '2');
    putIn(copy.project, 'a.local', 'words\n');
    putIn(copy.project, 'new/deep/.env.test', 'KEY=2\n');
    symlinkSync(join(top, 'dist'), join(copy.project, 'made.local'));
    expect(await its.only(copy)).toEqual({ paths: ['new/deep/.env.test', 'a.local', 'dist/', 'made.local'] });
    for (let at = 0; at < 20; at += 1) putIn(copy.project, `${String(at)}.local`, 'words\n');
    expect(await its.only(copy)).toMatchObject({ paths: { length: 12 }, more: 12 });
  });

  it('not looked through in time: said so, never as none', async () => {
    const { its, begin, putIn } = setup({ 'a.txt': 'a\n', '.gitignore': '*.local\n' });
    const copy = await begin();
    putIn(copy.project, 'a.local', 'words\n');
    expect(await its.only(copy, 0)).toEqual({ paths: [], unsure: true });
  });

  it('on Windows, a folder linked into it is let go of before git takes the rest: what it leads to stays', async () => {
    const { its, top, begin, putIn } = setup({ 'a.txt': 'a\n', '.gitignore': 'node_modules\n' });
    putIn(top, 'node_modules/x/index.js', '1');
    const copy = await begin();
    symlinkSync(join(top, 'node_modules'), join(copy.project, 'node_modules'), 'junction');
    expect(await its.remove(copy)).toEqual({ ok: true });
    expect([existsSync(copy.folder), existsSync(join(top, 'node_modules/x/index.js'))]).toEqual([false, true]);
  });

  it.skipIf(process.platform === 'win32' || process.getuid?.() === 0)('with folders in it nothing may be taken out of, as package stores write theirs: all of it, and nothing a link in it points to', async () => {
    const { home, its, top, begin, putIn } = setup({ 'a.txt': 'a\n', '.gitignore': 'store\n' });
    putIn(top, 'kept/one.txt', '1');
    chmodSync(join(top, 'kept'), 0o500);
    const copy = await begin();
    putIn(copy.project, 'store/pkg/deep/one.js', '1');
    symlinkSync(join(top, 'kept'), join(copy.project, 'store/pkg/link'));
    for (const name of ['store/pkg/deep', 'store/pkg']) chmodSync(join(copy.project, name), 0o500);
    expect(await its.remove(copy, true)).toEqual({ ok: true });
    expect([readdirSync(dirname(dirname(copy.folder))).filter((name) => name === copy.id), copiesIn(home)]).toEqual([[], []]);
    expect([readFileSync(join(top, 'kept/one.txt'), 'utf8'), statSync(join(top, 'kept')).mode & 0o777]).toEqual(['1', 0o500]);
    chmodSync(join(top, 'kept'), 0o700);
  });

  it.skipIf(process.platform === 'win32')('one that cannot be moved, held by another program, stays the copy it was, and goes when asked again', async () => {
    const { its, begin, putIn } = setup({ 'a.txt': 'a\n' });
    const copy = await begin();
    const stands = dirname(copy.folder);
    chmodSync(stands, 0o500);
    expect(await its.remove(copy)).toEqual({ ok: false, why: 'held' });
    putIn(copy.project, 'b.txt', 'b\n');
    chmodSync(stands, 0o700);
    expect(await its.look(copy)).toMatchObject({ there: true, files: [{ path: 'b.txt' }] });
    expect(await its.remove(copy, true)).toMatchObject({ ok: true });
    expect(existsSync(copy.folder)).toBe(false);
  });

  it('never when its repository is not where it was: what is in it cannot be told', async () => {
    const { root, top, its, begin, putIn } = setup({ 'a.txt': 'a\n' });
    const copy = await begin();
    putIn(copy.project, 'a.txt', 'A\n');
    execFileSync('mv', [top, join(root, 'moved')]);
    await expect(its.look(copy)).rejects.toThrow('not at');
    expect(await its.untouched(copy)).toBe(false);
    expect(await its.remove(copy)).toMatchObject({ ok: false, why: 'work' });
    expect(existsSync(join(copy.project, 'a.txt'))).toBe(true);
  });
});
