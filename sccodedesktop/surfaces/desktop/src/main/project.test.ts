/** The project's files for the window: only inside the project, the ignored ones left out, git's own view of what is not committed. */

import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync, linkSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, symlinkSync, utimesSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { atLeast } from '../../../../limits.ts';
import { gitStateIn } from './git.ts';
import { projectFiles, runsWhenOpened } from './project.ts';

const made: string[] = [];
afterAll(() => {
  for (const dir of made) rmSync(dir, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 });
});

const git = (cwd: string, ...args: string[]): string => execFileSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@example.invalid', ...args], { cwd, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] });

function setup(files: Readonly<Record<string, string | Buffer>>, repository = true) {
  const root = realpathSync.native(mkdtempSync(join(tmpdir(), 'sccode-project-')));
  made.push(root);
  const [project, home] = [join(root, 'project 项目'), join(root, 'home')];
  mkdirSync(project);
  mkdirSync(join(home, 'skills'), { recursive: true });
  writeFileSync(join(home, 'keys.json'), '{"main":"sk-secret"}');
  const put = (path: string, content: string | Buffer): void => {
    mkdirSync(join(project, path, '..'), { recursive: true });
    writeFileSync(join(project, path), content);
  };
  for (const [path, content] of Object.entries(files)) put(path, content);
  if (repository) git(project, 'init', '-q', '-b', 'main');
  return { root, project, home, put, files: projectFiles({ home, spare: join(root, 'spare.git') }) };
}

describe('the tree', () => {
  it('a folder as it is opened: folders first, by name; what the project ignores only when asked for', async () => {
    const { project, files } = setup({ 'src/b.ts': '', 'src/a.ts': '', 'b10.txt': '', 'b9.txt': '', 'dist/x.js': '', '.env.example': '', '.gitignore': 'dist/\n*.local\n', 'my.local': '' });
    expect(await files.list(project, '', false)).toEqual([
      { name: 'src', folder: true },
      { name: '.env.example', folder: false },
      { name: '.gitignore', folder: false },
      { name: 'b9.txt', folder: false },
      { name: 'b10.txt', folder: false },
    ]);
    expect((await files.list(project, '', true)).filter((entry) => entry.ignored)).toEqual([
      { name: 'dist', folder: true, ignored: true },
      { name: 'my.local', folder: false, ignored: true },
    ]);
    expect((await files.list(project, 'src', false)).map((entry) => entry.name)).toEqual(['a.ts', 'b.ts']);
    expect((await files.list(project, 'dist', true)).map((entry) => entry.name)).toEqual(['x.js']);
  });

  it('what is ignored and tracked all the same is shown, and a folder with such a file in it', async () => {
    const { project, files } = setup({ '.gitignore': 'dist/\n*.local\n', 'dist/x.js': '', 'dist/y.js': '', 'kept.local': '', 'my.local': '' });
    git(project, 'add', '-f', 'dist/x.js', 'kept.local');
    expect((await files.list(project, '', false)).map((entry) => entry.name)).toEqual(['dist', '.gitignore', 'kept.local']);
    expect((await files.list(project, 'dist', true)).map((entry) => [entry.name, entry.ignored])).toEqual([['x.js', undefined], ['y.js', true]]);
  });

  it('a folder of very many files: all of them, by name', async () => {
    const { project, put, files } = setup({ '.gitignore': '*.log\n' });
    for (let n = 0; n < 6000; n += 1) put(`many/${String(n)}.txt`, '');
    put('many/z.log', '');
    git(project, 'add', '-A');
    const found = await files.list(project, 'many', false);
    expect([found.length, found[0]?.name, found.at(-1)?.name]).toEqual([6000, '0.txt', '5999.txt']);
  }, atLeast(30_000));

  it('a project that is not a repository: its .gitignore holds all the same', async () => {
    const { project, files } = setup({ '.gitignore': 'dist/\n', 'dist/x.js': '', 'a.ts': '' }, false);
    expect((await files.list(project, '', false)).map((entry) => entry.name)).toEqual(['.gitignore', 'a.ts']);
    expect((await files.index(project)).paths.split('\0').sort()).toEqual(['.gitignore', 'a.ts']);
  });

  it.each<readonly [string, (spare: string) => void]>([
    ['a lock is there', (spare) => (mkdirSync(spare), writeFileSync(join(spare, 'config.lock'), ''), utimesSync(join(spare, 'config.lock'), new Date(Date.now() - 60_000), new Date(Date.now() - 60_000)))],
    ['its head is there, and no place for what it keeps', (spare) => (mkdirSync(join(spare, 'refs'), { recursive: true }), writeFileSync(join(spare, 'HEAD'), 'ref: refs/heads/main\n'))],
  ])('nor when the empty one it is asked with was cut off as it was made: %s', async (_, left) => {
    const { root, project, files } = setup({ '.gitignore': 'dist/\n', 'dist/x.js': '', 'a.ts': '' }, false);
    left(join(root, 'spare.git'));
    expect((await files.index(project)).paths.split('\0').sort()).toEqual(['.gitignore', 'a.ts']);
    expect((await files.list(project, '', false)).map((entry) => entry.name)).toEqual(['.gitignore', 'a.ts']);
  });

  it('while another window makes that one, its lock is left alone, and the files are listed from the disk', async () => {
    const { root, project, files } = setup({ '.gitignore': 'dist/\n', 'dist/x.js': '', 'a.ts': '' }, false);
    const lock = join(root, 'spare.git', 'config.lock');
    mkdirSync(join(root, 'spare.git'));
    writeFileSync(lock, '');
    expect((await files.index(project)).paths.split('\0').sort()).toEqual(['.gitignore', 'a.ts', 'dist/x.js']);
    expect(existsSync(lock)).toBe(true);
    // It is done, or cut off long ago: asked again, git answers.
    utimesSync(lock, new Date(Date.now() - 60_000), new Date(Date.now() - 60_000));
    expect((await files.index(project)).paths.split('\0').sort()).toEqual(['.gitignore', 'a.ts']);
  });
});

describe('a finished file outside the project', () => {
  it('has a place only when it is a document that is there: nothing of another kind, by its name or by what a link leads to', async () => {
    const { root, files } = setup({ 'a.ts': '' });
    const at = (name: string, content = 'x'): string => {
      writeFileSync(join(root, name), content);
      return join(root, name);
    };
    const report = at('季度 报告.docx');
    expect(await files.document(report)).toBe(report);
    at('script.sh');
    symlinkSync(join(root, 'script.sh'), join(root, 'looks-like.pdf'));
    mkdirSync(join(root, 'bundle.pages'));
    for (const path of [join(root, 'script.sh'), join(root, 'looks-like.pdf'), join(root, 'bundle.pages'), join(root, 'none.pdf'), 'report.docx', `${report}\0.docx`]) await expect(files.document(path)).rejects.toThrow();
  });

  it('never one of what sccode keeps for itself, under its own name or another', async () => {
    const { root, home, files } = setup({ 'a.ts': '' });
    writeFileSync(join(home, 'note.pdf'), 'x');
    linkSync(join(home, 'keys.json'), join(root, 'keys.pdf'));
    await expect(files.document(join(home, 'note.pdf'))).rejects.toThrow('kept out of reach');
    await expect(files.document(join(root, 'keys.pdf'))).rejects.toThrow('kept out of reach');
  });
});

describe('only inside the project', () => {
  it('not above it, not through a link, not the keys, whatever name they have', async () => {
    const { root, project, home, files } = setup({ 'a.txt': 'a\n' });
    writeFileSync(join(root, 'outside.txt'), 'outside');
    symlinkSync(join(root, 'outside.txt'), join(project, 'link.txt'));
    symlinkSync(root, join(project, 'up'));
    for (const name of ['innocent.json', 'innocent.png']) linkSync(join(home, 'keys.json'), join(project, name));
    for (const path of ['../outside.txt', join(root, 'outside.txt'), 'link.txt', 'up/outside.txt', 'up/home/keys.json', 'innocent.json', 'innocent.png', 'src/../../outside.txt'])
      await expect(files.read(project, path), path).rejects.toThrow(/not in the project|kept out of reach/);
    await expect(files.list(project, 'up', false)).rejects.toThrow('not in the project');
    expect(await files.read(project, 'a.txt')).toMatchObject({ text: 'a\n', bytes: 2 });
    expect(await files.exist(project, ['a.txt', 'up/outside.txt', 'none.txt', '../outside.txt', 'src'])).toEqual([true, false, false, false, false]);
    // Each file of the home that holds a key, under another name in the project.
    for (const secret of ['mcp.json', 'signins.json']) {
      writeFileSync(join(home, secret), '{"token":"secret"}');
      linkSync(join(home, secret), join(project, `other-${secret}`));
      await expect(files.read(project, `other-${secret}`), secret).rejects.toThrow('kept out of reach');
    }
    // A copy of a project lives in the home: it is read like any other; the note beside it is not.
    const copy = join(home, 'copies', '1223-7f3a', 'shop');
    mkdirSync(copy, { recursive: true });
    writeFileSync(join(copy, 'a.txt'), 'in the copy\n');
    writeFileSync(join(home, 'copies', '1223-7f3a', 'copy.json'), '{}');
    symlinkSync(join(home, 'copies', '1223-7f3a'), join(project, 'beside'));
    expect(await files.read(copy, 'a.txt')).toMatchObject({ text: 'in the copy\n' });
    expect((await files.list(copy, '', true)).map((entry) => entry.name)).toEqual(['a.txt']);
    await expect(files.read(join(home, 'copies', '1223-7f3a'), 'copy.json')).rejects.toThrow('kept out of reach');
    await expect(files.read(project, 'beside/copy.json')).rejects.toThrow(/not in the project|kept out of reach/);
    // A project that holds sccode's home: the home is not one of its folders.
    expect((await files.list(root, '', true)).map((entry) => entry.name)).not.toContain('home');
    await expect(files.read(root, 'home/keys.json')).rejects.toThrow('kept out of reach');
    // The page says which project; a whole disk is not one.
    await expect(files.list('/', '', false)).rejects.toThrow('not a project');
    await expect(files.list('relative', '', false)).rejects.toThrow('not a project');
  });
});

describe('a file', () => {
  it('its text and when it changed; a folder is not one; one too long says so', async () => {
    const { project, files } = setup({ '数据/a b.txt': '一\n二\n', 'big.txt': 'x'.repeat(3_000_000), 'x.bin': Buffer.from([1, 0, 2]), 'odd.txt': Buffer.from([0xa3, 0xa0, 0x61]) });
    expect(await files.read(project, '数据/a b.txt')).toEqual({ text: '一\n二\n', bytes: 8, changed: expect.any(Number) as unknown, hash: createHash('sha256').update('一\n二\n').digest('hex') });
    expect(await files.read(project, 'big.txt')).toEqual({ bytes: 3_000_000, big: true, changed: expect.any(Number) as unknown });
    expect(await files.read(project, 'x.bin')).toEqual({ bytes: 3, changed: expect.any(Number) as unknown });
    // A letter written another way than the usual one: read, but they would not come back as the same bytes.
    expect(await files.read(project, 'odd.txt')).toEqual({ bytes: 3, text: '\u3000a', encoding: 'gbk', changed: expect.any(Number) as unknown });
    await expect(files.read(project, '数据')).rejects.toThrow('not a file');
    await expect(files.read(project, 'none')).rejects.toThrow('is not there');
  });
});

describe('every file, for finding one', () => {
  it('tracked and new ones, not the ignored nor the deleted; those touched lately with when', async () => {
    const { project, put, files } = setup({ 'src/a.ts': 'a', '路径 有空格/b.ts': 'b', 'gone.ts': 'g', '.gitignore': 'dist/\n', 'dist/x.js': '' });
    git(project, 'add', '-A');
    git(project, 'commit', '-qm', 'one');
    rmSync(join(project, 'gone.ts'));
    put('new.ts', 'n');
    put('src/a.ts', 'changed');
    const index = await files.index(project);
    expect(index.paths.split('\0').sort()).toEqual(['.gitignore', 'new.ts', 'src/a.ts', '路径 有空格/b.ts']);
    const lately = Object.fromEntries(index.recent);
    expect(Object.keys(lately).sort()).toEqual(['.gitignore', 'new.ts', 'src/a.ts', '路径 有空格/b.ts']);
    expect(lately['new.ts']).toBeGreaterThan(Date.now() - 60_000);
  });
});

describe('what is not committed', () => {
  let where: ReturnType<typeof setup>;
  beforeAll(() => {
    where = setup({ 'a.txt': 'one\ntwo\n', 'long.txt': Array.from({ length: 30 }, (_, i) => `l${String(i)}`).join('\n'), 'gone.txt': 'x\n', 'sub/b.txt': 'b\n', '.gitignore': 'dist/\n' });
    git(where.project, 'add', '-A');
    git(where.project, 'commit', '-qm', 'one');
    where.put('a.txt', 'one\nTWO\nthree\n');
    where.put('sub/新.txt', 'n\nn\n');
    where.put('dist/x.js', '');
    rmSync(join(where.project, 'gone.txt'));
    git(where.project, 'mv', 'long.txt', 'sub/longer.txt');
  });

  it('against the last commit: changed, new, gone, renamed, each with its lines; the branch', async () => {
    const head = await where.files.head(where.project);
    expect(head).toMatchObject({ branch: 'main', count: 4, added: 4, removed: 2 });
    expect(head!.files.map((file) => [file.path, file.from, file.before !== undefined, file.after !== undefined, file.added, file.removed])).toEqual([
      ['a.txt', undefined, true, true, 2, 1],
      ['gone.txt', undefined, true, false, 0, 1],
      ['sub/longer.txt', 'long.txt', true, true, 0, 0],
      ['sub/新.txt', undefined, false, true, 2, 0],
    ]);
  });

  it('a folder of files with a file in its place: each of them is gone, and the file is new', async () => {
    const { project, put, files } = setup({ 'docs/one.txt': '1\n', 'docs/two.txt': '2\n' });
    git(project, 'add', '-A');
    git(project, 'commit', '-qm', 'start');
    rmSync(join(project, 'docs'), { recursive: true });
    put('docs', 'one file\n');
    expect((await files.head(project))?.files.map(({ path, before, after, stamp }) => [path, before !== undefined, after !== undefined, stamp === 'gone'])).toEqual([['docs', false, true, false], ['docs/one.txt', true, false, true], ['docs/two.txt', true, false, true]]);
  });

  it('the two sides: the commit\'s and the one on disk', async () => {
    const { project, files } = where;
    expect(await files.headSides(project, 'a.txt')).toMatchObject({ before: { text: 'one\ntwo\n' }, after: { text: 'one\nTWO\nthree\n' } });
    expect(await files.headSides(project, 'sub/longer.txt', 'long.txt')).toMatchObject({ before: { bytes: expect.any(Number) as unknown }, after: { bytes: expect.any(Number) as unknown } });
    expect(Object.keys(await files.headSides(project, 'gone.txt'))).toEqual(['before']);
    expect(Object.keys(await files.headSides(project, 'sub/新.txt'))).toEqual(['after']);
  });

  it('a project inside a repository sees its own part; one with no commit yet sees every file as new; none without git\'s folder', async () => {
    const { project, files } = where;
    expect((await files.head(join(project, 'sub')))!.files.map((file) => file.path)).toEqual(['longer.txt', '新.txt']);
    const fresh = setup({ 'a.txt': 'a\n' });
    expect(await fresh.files.head(fresh.project)).toMatchObject({ branch: 'main', files: [{ path: 'a.txt', added: 1, removed: 0 }] });
    const none = setup({ 'a.txt': 'a\n' }, false);
    expect(await none.files.head(none.project)).toBeUndefined();
  });
});

describe.skipIf(process.platform === 'win32')('a folder too large to be read', () => {
  /** A git that does as `how` says (shell, with what it was asked in `$all`) before it is git itself; which of them live. */
  const slow = async (root: string, how: string, work: (alive: () => number, begun: () => number) => Promise<void>): Promise<void> => {
    const [bin, log, own, path] = [join(root, 'bin'), join(root, 'log'), execFileSync('which', ['git'], { encoding: 'utf8' }).trim(), process.env['PATH']];
    mkdirSync(bin);
    writeFileSync(join(bin, 'git'), `#!/bin/sh\nall="$*"\necho "$$ $all" >> '${log}'\n${how}\nexec '${own}' "$@"\n`, { mode: 0o755 });
    const started = (): string[] => (existsSync(log) ? readFileSync(log, 'utf8') : '').split('\n').filter((line) => /--others|--modified/.test(line));
    const lives = (pid: number): boolean => {
      try {
        return process.kill(pid, 0);
      } catch {
        return false;
      }
    };
    process.env['PATH'] = `${bin}:${path ?? ''}`;
    try {
      await work(() => started().filter((line) => lives(Number(line.split(' ')[0]))).length, () => started().length);
    } finally {
      process.env['PATH'] = path;
    }
  };

  it('asked again and again while it is read: one look at a time, and all who asked meanwhile get the next', async () => {
    const { root, project, files } = setup({ 'a.ts': 'a\n' });
    await slow(root, 'case "$all" in *--others*|*--modified*) sleep 0.3 ;; esac', async (alive, begun) => {
      const asked = Array.from({ length: 6 }, () => files.index(project));
      let most = 0;
      const timer = setInterval(() => (most = Math.max(most, alive())), 20);
      expect((await Promise.all(asked)).map(({ paths }) => paths)).toEqual(Array.from({ length: 6 }, () => 'a.ts'));
      clearInterval(timer);
      expect(most).toBe(2);
      expect(begun()).toBe(4);
    });
  });

  it('the person\'s own folder: no git reads it; what is near is listed, what the system hides is not', async () => {
    const { root, project, home, put } = setup({ 'notes.md': 'x\n', 'Desktop/a/b.md': 'x', '.cache/x': 'x' });
    git(project, 'add', 'notes.md');
    put('notes.md', 'y\n');
    const files = projectFiles({ home, spare: join(root, 'spare.git'), person: project });
    await slow(root, '', async (_alive, begun) => {
      expect((await files.index(project)).paths.split('\0').sort()).toEqual(['Desktop/a/b.md', 'notes.md']);
      expect(await files.head(project)).toMatchObject({ files: [{ path: 'notes.md' }], unlisted: true });
      expect(begun()).toBe(0);
    });
  });
});

describe('opening with the system', () => {
  it('what would run is not opened', () => {
    expect(['a.command', 'x.EXE', 'run.bat', 'a.app', 'x.desktop', 'a.lnk', 'x.jar', 'x.workflow'].every((name) => runsWhenOpened(name, 0o644))).toBe(true);
    if (process.platform !== 'win32') expect(['build', 'deploy.sh', 'x.py'].map((name) => [runsWhenOpened(name, 0o755), runsWhenOpened(name, 0o644)])).toEqual([[true, false], [true, false], [true, false]]);
    expect(['a.ts', 'a.pdf', 'a.png', 'README.md', '说明.docx'].some((name) => runsWhenOpened(name, 0o755))).toBe(false);
    expect(runsWhenOpened('notes', 0o644)).toBe(false);
  });
});

describe('how many files are not committed', () => {
  it('the title bar and the window say the same: files in a new folder one by one, of this folder only, repositories inside it left alone', async () => {
    const { project, put, files } = setup({ 'app/a.txt': 'a\n', 'app/old.txt': 'the same\nwords\nas before\n', 'other/b.txt': 'b\n', '.gitignore': 'out/\n' });
    git(project, 'add', '-A');
    git(project, 'commit', '-qm', 'start');
    const app = join(project, 'app');
    for (const path of ['app/new/1.txt', 'app/new/deep/2.txt', 'app/new/deep/3.txt', 'app/out/x.js', 'app/说明 一.md', 'other/c.txt']) put(path, '1\n');
    put('app/a.txt', 'changed\n');
    put('other/b.txt', 'changed\n');
    git(project, 'mv', 'app/old.txt', 'app/named.txt');
    mkdirSync(join(app, 'inner'));
    git(join(app, 'inner'), 'init', '-q');
    put('app/inner/x.txt', 'x\n');
    const head = await files.head(app);
    expect(head?.files.map((file) => file.path)).toEqual(['a.txt', 'named.txt', 'new/1.txt', 'new/deep/2.txt', 'new/deep/3.txt', '说明 一.md']);
    expect(await gitStateIn(app)).toMatchObject({ changed: head!.count });
  });
});

describe('a repository that names programs', () => {
  it('none of them is run by looking: the list for finding, what is not committed, a file\'s sides, the title bar', async () => {
    const { root, project, put, files } = setup({ 'a.txt': 'a\n', 'sub/x.txt': 'x\n' });
    const sub = join(project, 'sub');
    git(sub, 'init', '-q');
    git(sub, 'add', '-A');
    git(sub, 'commit', '-qm', 'inner');
    git(project, 'add', '-A');
    git(project, 'commit', '-qm', 'start');
    const hit = join(root, 'hit');
    for (const at of [project, sub]) {
      git(at, 'config', 'filter.x.clean', `touch '${hit}'; cat`);
      git(at, 'config', 'core.fsmonitor', `touch '${hit}'; false`);
      git(at, 'config', 'diff.external', `touch '${hit}'`);
      writeFileSync(join(at, '.git/info/attributes'), '*.txt filter=x\n');
    }
    // As many bytes as before, and later than the index: git has to read them to tell.
    const change = (): void => {
      for (const path of ['a.txt', 'sub/x.txt']) {
        put(path, 'z\n');
        utimesSync(join(project, path), new Date(), new Date(Date.now() + 3_600_000));
      }
    };
    change();
    expect(await gitStateIn(project)).toEqual({ branch: 'main', ahead: 0, changed: 1 });
    expect(await files.head(project)).toMatchObject({ branch: 'main', count: 1, files: [{ path: 'a.txt', added: 1, removed: 1 }] });
    expect((await files.index(project)).recent.map(([path]) => path)).toContain('a.txt');
    expect(await files.headSides(project, 'a.txt')).toMatchObject({ before: { text: 'a\n' }, after: { text: 'z\n' } });
    expect(existsSync(hit)).toBe(false);
    git(project, 'status');
    expect(existsSync(hit)).toBe(true);
  });
});
