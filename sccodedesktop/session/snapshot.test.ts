/** Snapshots: an undo puts back what commands changed too, byte for byte, leaving the project's own git alone. */

import { execFileSync, spawn, type ChildProcess } from 'node:child_process';
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, renameSync, rmSync, statSync, utimesSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, relative, sep } from 'node:path';

import { afterAll, describe, expect, it, vi } from 'vitest';

/** The git processes started, by what each was asked. */
const runs = vi.hoisted((): { git: string[]; began?: (asked: string, child: ChildProcess) => void } => ({ git: [] }));
vi.mock('node:child_process', async (original) => {
  const own = await original<typeof import('node:child_process')>();
  return {
    ...own,
    spawn: (...args: Parameters<typeof own.spawn>) => {
      const child = own.spawn(...args);
      if (/git(?:\.exe)?$/.test(args[0])) {
        const asked = (args[1] as readonly string[]).find((word, at, all) => !word.startsWith('-') && all[at - 1] !== '-c')!;
        runs.git.push(asked);
        runs.began?.(asked, child);
      }
      return child;
    },
  };
});

import { check } from '@sccode/home/format';
import { openHome } from '@sccode/home/store';
import { real, type Asking, type Confinement } from '@sccode/hands';
import type { Answer, Model } from '@sccode/kernel';

import { atLeast } from '../limits.ts';
import { APP_SEED, openSession, type Session } from './session.ts';
import { openSnapshots, type Snapshots } from './snapshot.ts';
import { patient, posixShell } from './testing.ts';

const made: string[] = [];
const open: Session[] = [];
afterAll(async () => {
  for (const session of open) await session.close();
  for (const dir of made) rmSync(dir, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 });
});

const shutIn: Confinement = { kind: 'none', working: true, wrap: (argv) => [...argv] };
const notShutIn: Confinement = { kind: 'none', working: false, why: 'test', wrap: (argv) => [...argv] };
const run = (command: string): Answer => ({ said: [], calls: [{ tool: 'shell', args: { command } }], cost: {}, finish: 'calls' });
const done: Answer = { said: [{ type: 'text', text: 'Done.' }], calls: [], cost: {}, finish: 'end' };

function setup(answers: Answer[], git = false, waits?: (store: Snapshots) => Snapshots) {
  const root = mkdtempSync(join(tmpdir(), 'sccode-snapshot-'));
  made.push(root);
  const home = openHome(join(root, '.sccode'), APP_SEED);
  const project = real(join(root, 'project'));
  mkdirSync(project);
  if (git) execFileSync('git', ['init', '--quiet'], { cwd: project });
  const model: Model = {
    async ask() {
      const next = answers.shift();
      if (next === undefined) throw new Error('the script ran out');
      return next;
    },
  };
  const session = openSession({ home, project, model, confinement: notShutIn, shell: posixShell, env: process.env, timeZone: 'UTC', ...(waits === undefined ? {} : { snapshots: waits(openSnapshots(join(root, 'store'), project)) }) });
  open.push(session);
  return { project, session };
}

describe('instructions for agents in folders below the project', () => {
  it.skipIf(process.platform === 'win32')('are taken with the git of the person\'s environment, where this process has none', async () => {
    const root = mkdtempSync(join(tmpdir(), 'sccode-snapshot-'));
    made.push(root);
    for (const name of ['project', 'bin']) mkdirSync(join(root, name));
    writeFileSync(join(root, 'project', 'a.txt'), 'a\n');
    writeFileSync(join(root, 'bin', 'git'), `#!/bin/sh\nexec '${execFileSync('which', ['git'], { encoding: 'utf8' }).trim()}' "$@"\n`, { mode: 0o755 });
    vi.stubEnv('PATH', join(root, 'none'));
    try {
      const own = openSnapshots(join(root, 'own'), join(root, 'project'));
      expect((await own.take())?.tree).toBeUndefined();
      const theirs = openSnapshots(join(root, 'theirs'), join(root, 'project'), { env: async () => ({ PATH: `${join(root, 'bin')}:/usr/bin:/bin` }) });
      expect((await theirs.take())?.tree).toMatch(/^[0-9a-f]{40}$/);
      await Promise.all([own.close(), theirs.close()]);
    } finally {
      vi.unstubAllEnvs();
    }
  });

  it('are known from the snapshot: one a folder, none of what is ignored; the model is told where', async () => {
    const { project, session } = setup([done], true, patient);
    const put = (path: string, text = 'Rules.\n'): void => {
      mkdirSync(dirname(join(project, path)), { recursive: true });
      writeFileSync(join(project, path), text);
    };
    put('.gitignore', 'build/\n');
    put('AGENTS.md');
    put('packages/app/AGENTS.md');
    put('packages/app/CLAUDE.md');
    put('packages/界面/CLAUDE.md');
    put('packages/app/docs/NOTAGENTS.md');
    put('build/AGENTS.md');
    put('node_modules/left/AGENTS.md');
    await session.send('look');
    expect([...session.snapshots()!.instructed()!].sort()).toEqual(['packages/app/AGENTS.md', 'packages/界面/CLAUDE.md']);
    const shown = session.lines().find((line) => line.kind === 'shown');
    expect(shown?.kind === 'shown' ? shown.here : '').toContain('\n- Folders of the project with instructions for agents of their own, named here, not shown: packages/app/AGENTS.md, packages/界面/CLAUDE.md.');
  });

  it('none, or no snapshots: nothing is said of it', async () => {
    const { project, session } = setup([done], true);
    writeFileSync(join(project, 'AGENTS.md'), 'Rules.\n');
    await session.send('look');
    expect(session.snapshots()!.instructed()).toEqual([]);
    const shown = session.lines().find((line) => line.kind === 'shown');
    expect(shown?.kind === 'shown' ? shown.here : '').not.toContain('instructions for agents of their own');
  });
});

describe('undo with snapshots', () => {
  it('what a command made goes away; what it changed comes back byte for byte, \\r\\n and all', async () => {
    const { project, session } = setup([run('echo made > made.txt && printf "x\\r\\ny\\r\\n" > crlf.txt && sed -i.bak s/one/two/ kept.txt && rm kept.txt.bak'), done]);
    writeFileSync(join(project, 'kept.txt'), 'one\n');
    writeFileSync(join(project, 'crlf.txt'), 'a\r\nb\r\n');
    // A project that asks git to normalise line endings: the snapshots keep bytes as they are all the same.
    writeFileSync(join(project, '.gitattributes'), '* text=auto\n');
    await session.send('change things with commands');
    expect(readFileSync(join(project, 'kept.txt'), 'utf8')).toBe('two\n');
    const undone = await session.undo(0);
    expect(existsSync(join(project, 'made.txt'))).toBe(false);
    expect(readFileSync(join(project, 'kept.txt'), 'utf8')).toBe('one\n');
    expect(readFileSync(join(project, 'crlf.txt'))).toEqual(Buffer.from('a\r\nb\r\n'));
    expect([...undone.restored].sort()).toEqual([join(project, 'crlf.txt'), join(project, 'kept.txt'), join(project, 'made.txt')]);
    expect(check(session.lines()).broken).toEqual([]);
  });

  it('undoing a later turn keeps what the person changed by hand before it', async () => {
    const { project, session } = setup([run('echo first > a.txt'), done, run('echo second > b.txt'), done]);
    await session.send('one');
    writeFileSync(join(project, 'mine.txt'), 'my own work\n');
    await session.send('two');
    await session.undo(1);
    expect(readFileSync(join(project, 'mine.txt'), 'utf8')).toBe('my own work\n');
    expect(existsSync(join(project, 'b.txt'))).toBe(false);
    expect(readFileSync(join(project, 'a.txt'), 'utf8')).toBe('first\n');
  });

  it('a file changed after the turn ended is kept for the person; what git ignores and node_modules are never touched', async () => {
    const { project, session } = setup([run('echo built > out/app.js && echo dep > node_modules/x/index.js && echo v2 > notes.txt'), done]);
    mkdirSync(join(project, 'out'));
    mkdirSync(join(project, 'node_modules', 'x'), { recursive: true });
    writeFileSync(join(project, '.gitignore'), 'out/\n');
    writeFileSync(join(project, 'notes.txt'), 'v1\n');
    await session.send('build');
    writeFileSync(join(project, 'notes.txt'), 'v3 by hand\n');
    const undone = await session.undo(0);
    expect(undone.kept).toEqual([{ path: join(project, 'notes.txt'), why: 'it was changed after the agent last changed it', reason: 'changed' }]);
    expect(readFileSync(join(project, 'notes.txt'), 'utf8')).toBe('v3 by hand\n');
    expect(readFileSync(join(project, 'out', 'app.js'), 'utf8')).toBe('built\n');
    expect(readFileSync(join(project, 'node_modules', 'x', 'index.js'), 'utf8')).toBe('dep\n');
  });

  it('a turn that changes .gitignore: files it stops hiding were there before, and undo leaves them alone', async () => {
    const { project, session } = setup([run("printf 'node_modules/\\n' > .gitignore"), done]);
    writeFileSync(join(project, '.gitignore'), '.env\nlocal.db\n');
    writeFileSync(join(project, '.env'), 'TOKEN=the only copy\n');
    writeFileSync(join(project, 'local.db'), 'months of data');
    await session.send('tidy the .gitignore');
    const undone = await session.undo(0);
    expect(readFileSync(join(project, '.env'), 'utf8')).toBe('TOKEN=the only copy\n');
    expect(readFileSync(join(project, 'local.db'), 'utf8')).toBe('months of data');
    expect(readFileSync(join(project, '.gitignore'), 'utf8')).toBe('.env\nlocal.db\n');
    expect(undone).toEqual({ restored: [join(project, '.gitignore')], kept: [] });
  });

  it('a turn that hides a file it did not touch: the file is not one of its changes', async () => {
    const { project, session } = setup([run("printf 'notes.txt\\n' >> .gitignore"), done]);
    writeFileSync(join(project, '.gitignore'), 'out/\n');
    writeFileSync(join(project, 'notes.txt'), 'mine\n');
    await session.send('ignore the notes');
    const undone = await session.undo(0);
    expect(readFileSync(join(project, 'notes.txt'), 'utf8')).toBe('mine\n');
    expect(undone).toEqual({ restored: [join(project, '.gitignore')], kept: [] });
  });

  it('a file the snapshots leave out (ignored by the project) but a hand wrote: undo still takes it back', async () => {
    const { project, session } = setup([{ said: [], calls: [{ tool: 'write', args: { path: 'local.ini', content: 'PORT=2\n' } }], cost: {}, finish: 'calls' }, done], true);
    writeFileSync(join(project, '.gitignore'), 'local.ini\n');
    await session.send('write the local settings');
    expect(readFileSync(join(project, 'local.ini'), 'utf8')).toBe('PORT=2\n');
    const undone = await session.undo(0);
    expect(undone.restored).toEqual([join(project, 'local.ini')]);
    expect(existsSync(join(project, 'local.ini'))).toBe(false);
  });

  it('the project\'s own git is left alone: its index, its HEAD, what it reports', async () => {
    const { project, session } = setup([run('echo hi > new.txt'), done], true);
    writeFileSync(join(project, 'tracked.txt'), 'tracked\n');
    execFileSync('git', ['add', 'tracked.txt'], { cwd: project });
    const before = execFileSync('git', ['status', '--porcelain'], { cwd: project, encoding: 'utf8' });
    // Looked at before any git command of the test's own runs again (git status may rewrite the index itself).
    const index = { bytes: readFileSync(join(project, '.git', 'index')), mtime: statSync(join(project, '.git', 'index')).mtimeMs, head: readFileSync(join(project, '.git', 'HEAD'), 'utf8') };
    await session.send('make a file');
    await session.undo(0);
    expect(readFileSync(join(project, '.git', 'index'))).toEqual(index.bytes);
    expect(statSync(join(project, '.git', 'index')).mtimeMs).toBe(index.mtime);
    expect(readFileSync(join(project, '.git', 'HEAD'), 'utf8')).toBe(index.head);
    expect(execFileSync('git', ['status', '--porcelain'], { cwd: project, encoding: 'utf8' })).toBe(before);
    expect(existsSync(join(project, 'new.txt'))).toBe(false);
  });
});

describe('the store', () => {
  it('a lock left by a snapshot that was cut off (it took too long) does not stop the next one', async () => {
    const root = mkdtempSync(join(tmpdir(), 'sccode-stale-'));
    made.push(root);
    mkdirSync(join(root, 'project'));
    writeFileSync(join(root, 'project', 'a.txt'), 'a');
    const store = openSnapshots(join(root, 'store'), join(root, 'project'));
    expect(await store.take()).toBeDefined();
    // What a git killed in the middle of adding leaves behind.
    writeFileSync(join(root, 'store', 'index.lock'), '');
    writeFileSync(join(root, 'project', 'b.txt'), 'b');
    expect(await store.take()).toBeDefined();
    expect(store.why()).toBeUndefined();
  });

  /** The store as git makes it, before anything is in it. */
  const begun = (store: string): void => {
    mkdirSync(store, { recursive: true });
    execFileSync('git', ['init', '--quiet', '--template='], { env: { ...process.env, GIT_DIR: store, GIT_WORK_TREE: dirname(store), GIT_CONFIG_GLOBAL: '/dev/null', GIT_CONFIG_NOSYSTEM: '1' } });
  };
  const locked = (store: string, name = 'config.lock'): void => {
    mkdirSync(store, { recursive: true });
    writeFileSync(join(store, name), '[core]\n');
  };

  it.each<readonly [string, (store: string) => void]>([
    ['only the lock of its settings is there', (store) => locked(store)],
    ['only the lock of its head is there', (store) => locked(store, 'HEAD.lock')],
    ['its head is there, and no place for what it keeps', (store) => (begun(store), rmSync(join(store, 'objects'), { recursive: true }))],
    ['it is whole, the lock of its settings still there', (store) => (begun(store), locked(store))],
  ])('its making cut off in the middle, and the session opened again: what a command changes then is undone; %s', async (_, left) => {
    const root = mkdtempSync(join(tmpdir(), 'sccode-cut-off-'));
    made.push(root);
    const project = real(join(root, 'project'));
    mkdirSync(project);
    writeFileSync(join(project, 'kept.txt'), 'one\n');
    const answers = [done, run('echo two > kept.txt'), done];
    const begin = (id?: string): Session => {
      const session = openSession({ home: openHome(join(root, '.sccode'), APP_SEED), project, model: { ask: async () => answers.shift()! }, confinement: notShutIn, shell: posixShell, env: process.env, timeZone: 'UTC', ...(id === undefined ? {} : { id }) });
      open.push(session);
      session.setMode('trust');
      return session;
    };
    const first = begin();
    await first.send('look');
    await first.close();
    const store = join(first.folder.dir, 'snapshots');
    rmSync(store, { recursive: true });
    left(store);
    // Of one that is whole nothing is taken away, and nothing git wrote there is written again.
    const own = existsSync(join(store, 'objects')) ? ['HEAD', 'config', 'config.lock'].map((name) => [name, readFileSync(join(store, name), 'utf8')] as const) : [];

    const session = begin(first.id);
    await session.send('change it with a command');
    expect(readFileSync(join(project, 'kept.txt'), 'utf8')).toBe('two\n');
    expect(session.snapshots()!.why()).toBeUndefined();
    expect(await session.undo(1)).toEqual({ restored: [join(project, 'kept.txt')], kept: [] });
    expect(readFileSync(join(project, 'kept.txt'), 'utf8')).toBe('one\n');
    for (const [name, text] of own) expect([name, readFileSync(join(store, name), 'utf8')]).toEqual([name, text]);
  });

  it('a file changed in the same second as the index, to the same length, is seen as changed by a glance', async () => {
    const root = mkdtempSync(join(tmpdir(), 'sccode-same-second-'));
    made.push(root);
    const project = join(root, 'project');
    mkdirSync(project);
    const then = new Date(Math.floor(Date.now() / 1000) * 1000 - 60_000);
    const put = (text: string): void => {
      writeFileSync(join(project, 'a.txt'), text);
      utimesSync(join(project, 'a.txt'), then, then);
    };
    put('a');
    const store = openSnapshots(join(root, 'store'), project);
    const taken = await store.take();
    put('b');
    utimesSync(join(root, 'store', 'index'), then, then);
    expect((await store.glance())!.tree).not.toBe(taken!.tree);
  });
});

describe('git is started as seldom as can be: on Windows that is what a snapshot costs', () => {
  const world = () => {
    const root = mkdtempSync(join(tmpdir(), 'sccode-seldom-'));
    made.push(root);
    const project = real(join(root, 'project'));
    mkdirSync(join(project, 'src'), { recursive: true });
    for (const name of ['a', 'b', 'c']) writeFileSync(join(project, 'src', `${name}.ts`), `${name}\n`);
    const store = openSnapshots(join(root, 'store'), project);
    const started = async <T>(work: () => Promise<T>): Promise<{ readonly its: T; readonly git: readonly string[] }> => {
      runs.git = [];
      return { its: await work(), git: [...runs.git].sort() };
    };
    return { root, project, store, started };
  };

  it('twice when nothing changed, and only to keep what did', async () => {
    const { root, project, store, started } = world();
    const first = await started(() => store.take());
    expect(first.git).toEqual(['add', 'hash-object', 'init', 'ls-files', 'ls-files', 'write-tree']);
    expect(await started(() => store.take())).toEqual({ its: first.its, git: ['ls-files', 'ls-files'] });
    writeFileSync(join(project, 'src', 'a.ts'), 'changed\n');
    const second = await started(() => store.take());
    expect(second.git).toEqual(['add', 'ls-files', 'ls-files', 'write-tree']);
    expect(second.its!.tree).not.toBe(first.its!.tree);
    expect(await started(() => store.glance())).toEqual({ its: { tree: second.its!.tree }, git: ['ls-files'] });
    // Hidden from here on: that is said anew, and nothing was put in or taken out.
    mkdirSync(join(project, 'node_modules'));
    writeFileSync(join(project, 'node_modules', 'x.js'), 'x');
    const third = await started(() => store.take());
    expect(third.git).toEqual(['hash-object', 'ls-files', 'ls-files']);
    expect([third.its!.tree, third.its!.hidden === second.its!.hidden]).toEqual([second.its!.tree, false]);
    // Opened again: what was kept is known from the store.
    const again = openSnapshots(join(root, 'store'), project);
    expect(await started(() => again.take())).toEqual({ its: third.its, git: ['ls-files', 'ls-files', 'ls-files', 'write-tree'] });
  });

  it('and yet each has the files as they are, whatever was done to them', async () => {
    const { root, project, store } = world();
    const at = (path: string): string => join(project, path);
    const repository = (path: string): void => {
      mkdirSync(at(path));
      writeFileSync(at(`${path}/inner.txt`), 'inner\n');
      for (const args of [['init', '--quiet'], ['add', '.'], ['-c', 'user.name=t', '-c', 'user.email=t@localhost', 'commit', '--quiet', '-m', 'one']]) execFileSync('git', args, { cwd: at(path) });
    };
    const steps: Readonly<Record<string, () => void>> = {
      touched: () => utimesSync(at('src/a.ts'), new Date(), new Date(Date.now() - 5000)),
      'changed, to the same length': () => writeFileSync(at('src/a.ts'), 'A\n'),
      ...(process.platform === 'win32' ? {} : { 'can be run': () => chmodSync(at('src/b.ts'), 0o755) }),
      moved: () => renameSync(at('src/b.ts'), at('b.ts')),
      'a file is a folder': () => (rmSync(at('src/c.ts')), mkdirSync(at('src/c.ts')), writeFileSync(at('src/c.ts/in.ts'), 'in\n')),
      'a folder is a file': () => (rmSync(at('src'), { recursive: true }), writeFileSync(at('src'), 'src\n')),
      'a repository of its own': () => repository('lib'),
      'its files are plain': () => rmSync(at('lib/.git'), { recursive: true, maxRetries: 10, retryDelay: 100 }),
      'all is gone': () => (rmSync(project, { recursive: true, maxRetries: 10, retryDelay: 100 }), mkdirSync(project)),
    };
    for (const [n, [name, step]] of Object.entries(steps).entries()) {
      step();
      const taken = await store.take();
      expect([name, taken?.tree]).toEqual([name, (await openSnapshots(join(root, `new-${String(n)}`), project).take())!.tree]);
      expect([name, (await store.glance())?.tree]).toEqual([name, taken!.tree]);
    }
    // Some hundred programs, one after another.
  }, atLeast(20_000));

  it('closed, no git is left at work in the folders', async () => {
    const { project, store } = world();
    for (let n = 0; n < 1000; n += 1) writeFileSync(join(project, `${String(n)}.txt`), 'x'.repeat(2000 + n));
    const adding = new Promise<ChildProcess>((done) => (runs.began = (asked, child) => void (asked === 'add' && setImmediate(() => done(child)))));
    const taking = store.take();
    const git = await adding;
    await store.close();
    expect(git.exitCode ?? git.signalCode).toBe('SIGKILL');
    expect(await taking).toBeUndefined();
  });
});

describe('a large project', () => {
  it('the first look at it keeps its files in one pack, not each in a file; what they hold is the same', async () => {
    const root = mkdtempSync(join(tmpdir(), 'sccode-large-'));
    made.push(root);
    const project = real(join(root, 'project'));
    mkdirSync(project);
    for (let i = 0; i < 300; i += 1) writeFileSync(join(project, `f${String(i)}.txt`), `${String(i)}\r\n`);
    const store = openSnapshots(join(root, 'store'), project);
    const first = (await store.take())!;
    const folders = readdirSync(join(root, 'store', 'objects'));
    expect(folders.filter((name) => /^[0-9a-f]{2}$/.test(name)).length).toBeLessThan(10);
    writeFileSync(join(project, 'f7.txt'), 'changed\n');
    const [changed] = await store.changes(first, (await store.take())!);
    expect(await store.content(changed!.before!)).toEqual(Buffer.from('7\r\n'));
    expect(await store.content(changed!.after!)).toEqual(Buffer.from('changed\n'));
  });

  it('so do later ones when a command made thousands; a few are kept each in a file, with no pack for each snapshot', async () => {
    const root = mkdtempSync(join(tmpdir(), 'sccode-snapshot-many-'));
    made.push(root);
    const project = real(join(root, 'project'));
    mkdirSync(project);
    writeFileSync(join(project, 'a.txt'), 'first\n');
    const store = join(root, 'store');
    const snapshots = openSnapshots(store, project);
    const alone = (): number => readdirSync(join(store, 'objects')).filter((name) => name.length === 2).reduce((all, name) => all + readdirSync(join(store, 'objects', name)).length, 0);
    const packs = (): number => readdirSync(join(store, 'objects', 'pack')).filter((name) => name.endsWith('.pack')).length;
    await snapshots.take();
    const before = packs();
    writeFileSync(join(project, 'b.txt'), 'second\n');
    const first = await snapshots.take();
    expect([packs(), first === undefined]).toEqual([before, false]);
    // Names so long that what is said of them does not all wait to be read.
    const folder = join(project, `made ${'x'.repeat(80)}`);
    mkdirSync(folder);
    const count = 3000;
    for (let n = 0; n < count; n += 1) writeFileSync(join(folder, `${String(n)}.txt`), `the file ${String(n)}\n`);
    writeFileSync(join(project, 'b.txt'), 'changed\n');
    rmSync(join(project, 'a.txt'));
    const last = await snapshots.take();
    expect(packs()).toBe(before + 1);
    expect(alone()).toBeLessThan(count / 2);
    const [changed] = await snapshots.compare([{ from: first!, to: last! }], { lines: true, renames: false });
    expect(changed).toHaveLength(count + 2);
    expect((await snapshots.content(changed!.find((file) => file.path.endsWith(`${sep}2999.txt`))!.after!)).toString()).toBe('the file 2999\n');
  }, 60_000);
});

describe('undo without snapshots', () => {
  it('says which turns it could put back only what the file hands recorded, and why', async () => {
    const root = mkdtempSync(join(tmpdir(), 'sccode-partial-'));
    made.push(root);
    const project = real(join(root, 'project'));
    mkdirSync(project);
    const answers: Answer[] = [{ said: [], calls: [{ tool: 'write', args: { path: 'w.txt', content: 'written' } }], cost: {}, finish: 'calls' }, done];
    const off = openSession({ home: openHome(join(root, '.sccode'), APP_SEED), project, model: { ask: async () => answers.shift()! }, confinement: notShutIn, snapshots: false, shell: posixShell, env: process.env, timeZone: 'UTC' });
    open.push(off);
    await off.send('write it');
    expect(await off.undo(0)).toEqual({ restored: [join(project, 'w.txt')], kept: [], partial: { turns: [1], why: 'snapshots are off for this session' } });
  });
});

describe('without git', () => {
  it('no snapshot is taken, the reason is said, and undo still puts back what the hands recorded', async () => {
    const root = mkdtempSync(join(tmpdir(), 'sccode-nogit-'));
    made.push(root);
    mkdirSync(join(root, 'project'));
    const path = process.env['PATH'];
    process.env['PATH'] = join(root, 'empty');
    try {
      const store = openSnapshots(join(root, 'store'), join(root, 'project'));
      expect(await store.take()).toBeUndefined();
      expect(store.why()).toBe('git is not installed on this computer');
    } finally {
      process.env['PATH'] = path;
    }
    const { project, session } = setup([{ said: [], calls: [{ tool: 'write', args: { path: 'w.txt', content: 'written' } }], cost: {}, finish: 'calls' }, done]);
    // A session whose snapshots are off falls back to the hands' own record.
    const off = openSession({ home: openHome(join(root, '.sccode'), APP_SEED), project, model: { ask: async () => done }, confinement: notShutIn, snapshots: false, shell: posixShell, env: process.env, timeZone: 'UTC' });
    open.push(off);
    await off.send('nothing');
    expect(off.lines().some((line) => line.kind === 'snapshot')).toBe(false);
    void session;
  });
});

describe('a project with more in it than a snapshot should hold', () => {
  const large = (files: Record<string, number>) => {
    const root = real(mkdtempSync(join(tmpdir(), 'sccode-large-')));
    made.push(root);
    const project = join(root, 'project');
    for (const [path, size] of Object.entries(files)) {
      mkdirSync(join(project, path, '..'), { recursive: true });
      writeFileSync(join(project, path), Buffer.alloc(size, path));
    }
    return { root, project, at: (path: string) => join(project, path) };
  };
  const paths = (project: string, found: readonly { readonly path: string }[]) => found.map((one) => relative(project, one.path).replaceAll(sep, '/')).sort();
  /** What a snapshot holds, by taking everything away after it. */
  const heldIn = async (store: ReturnType<typeof openSnapshots>, project: string): Promise<string[]> => {
    const before = (await store.take())!;
    rmSync(project, { recursive: true });
    mkdirSync(project);
    return paths(project, await store.changes(before, (await store.take())!));
  };

  it('big files are left out by any name, and it is known that an undo would not bring them back', async () => {
    const odd = ['media/[a] film.bin', '!film.bin', '#film.bin', ...(process.platform === 'win32' ? [] : ['media/a*b?.bin', 'media/end ', 'media/back\\slash'])];
    const { root, project, at } = large({ 'a.txt': 10, 'media/small.png': 900, ...Object.fromEntries(odd.map((path) => [path, 3_000])) });
    const store = openSnapshots(join(root, 'store'), project, { big: 1_000 });
    const before = (await store.take())!;
    expect((await store.lost([at('media'), at('a.txt'), at('!film.bin')])).map((one) => one.why)).toEqual(odd.filter((path) => path !== '#film.bin').map(() => 'not-kept'));
    // One made later is left out as well, for a look in between too; one kept already goes on being kept as it grows.
    writeFileSync(at('new.bin'), Buffer.alloc(3_000));
    writeFileSync(at('a.txt'), Buffer.alloc(3_000));
    expect(paths(project, await store.changes(before, (await store.glance())!))).toEqual(['a.txt']);
    rmSync(at('media/[a] film.bin'));
    const without = (await store.take())!;
    expect(paths(project, await store.changes(before, without))).toEqual(['a.txt']);
    // Opened again it still knows them, and that one is gone: made anew it is a file like any other.
    const again = openSnapshots(join(root, 'store'), project, { big: 1_000 });
    writeFileSync(at('media/[a] film.bin'), 'now a small one');
    expect(paths(project, await again.changes(without, (await again.take())!))).toEqual(['media/[a] film.bin']);
    expect(await again.lost([at('new.bin')])).toEqual([{ path: at('new.bin'), why: 'not-kept' }]);
  });

  // For the administrator nothing is shut, and on Windows it is another program that shuts one, by how it opens it.
  it.skipIf(process.platform === 'win32' || process.getuid?.() === 0)('a file that cannot be read keeps back no other: it is passed by, and read later it is not one made since', async () => {
    const { root, project, at } = large({ 'a.txt': 10, 'data/kept.db': 10, 'data/[own].key': 10 });
    const store = openSnapshots(join(root, 'store'), project);
    chmodSync(at('data/[own].key'), 0o000);
    const before = (await store.take())!;
    expect(store.why()).toBeUndefined();
    expect(await store.lost([at('data')])).toEqual([{ path: at('data/[own].key'), why: 'not-kept' }]);
    // One kept already, changed and shut since: what was kept of it stands.
    writeFileSync(at('data/kept.db'), 'changed since');
    chmodSync(at('data/kept.db'), 0o000);
    writeFileSync(at('a.txt'), 'changed');
    writeFileSync(at('new.txt'), 'new');
    expect(paths(project, await store.changes(before, (await store.glance())!))).toEqual(['a.txt', 'new.txt']);
    const after = (await store.take())!;
    expect(paths(project, await store.changes(before, after))).toEqual(['a.txt', 'new.txt']);
    for (const name of ['data/[own].key', 'data/kept.db']) chmodSync(at(name), 0o644);
    expect(paths(project, await store.changes(before, (await store.take())!))).toEqual(['a.txt', 'data/kept.db', 'new.txt']);
    expect(await store.lost([at('data')])).toEqual([]);
  });

  /** Nothing can read a file for so long from when this is done: a program has it for itself alone (Windows), or its rights say so. */
  const shutFor = async (path: string, ms: number): Promise<{ /** How long it was so in the end: a busy computer lets go of it late. */ readonly held: Promise<number> }> => {
    const from = performance.now();
    if (process.platform !== 'win32') {
      chmodSync(path, 0o000);
      return { held: new Promise((done) => setTimeout(done, ms)).then(() => (chmodSync(path, 0o644), performance.now() - from)) };
    }
    const holder = spawn('powershell', ['-NoProfile', '-Command', `$f = [IO.File]::Open('${path}', 'Open', 'Read', 'None'); 'held'; Start-Sleep -Milliseconds ${String(ms)}; $f.Close()`], { stdio: ['ignore', 'pipe', 'inherit'], windowsHide: true });
    const over = new Promise<number>((done) => holder.once('exit', () => done(performance.now() - from)));
    await new Promise((held) => holder.stdout.once('data', held));
    return { held: over };
  };
  it.skipIf(process.getuid?.() === 0)('one that cannot be read for a moment only, as while something looks through what was just made, is waited for', async () => {
    const { root, project, at } = large({ 'a.txt': 10 });
    const store = openSnapshots(join(root, 'store'), project);
    const before = (await store.take())!;
    writeFileSync(at('new.txt'), 'new');
    const { held } = await shutFor(at('new.txt'), 300);
    const from = performance.now();
    const after = (await store.take())!;
    const took = performance.now() - from;
    // It is waited for a second and no longer.
    if ((await held) < 900 || took < 900) expect(paths(project, await store.changes(before, after))).toEqual(['new.txt']);
    // On Windows a program has to start first, which a computer that stands still for a while has taken a minute for.
  }, atLeast(180_000));

  it('of too much at once, the biggest are left out until the rest is not', async () => {
    const { root, project } = large({ 'a.ts': 100, 'b/800.bin': 800, 'b/900.bin': 900, 'c/700.bin': 700, 'c/600.bin': 600 });
    expect(await heldIn(openSnapshots(join(root, 'store'), project, { most: 1_500 }), project)).toEqual(['a.ts', 'c/600.bin', 'c/700.bin']);
  });

  it('one that takes longer than is waited for goes on, and the next has it to go on from', async () => {
    const { root, project } = large({ 'a.txt': 10 });
    const store = openSnapshots(join(root, 'store'), project, { firstMs: 0 });
    expect(await store.take()).toBeUndefined();
    expect(store.why()).toBe('the snapshot could not be taken: it takes longer than 0 s');
    await expect.poll(() => store.take(), { timeout: 20_000 }).toBeDefined();
    expect(store.why()).toBeUndefined();
    store.close();
    expect(await store.take()).toBeUndefined();
  });

  it('a turn that began without one: what it takes away would not come back', async () => {
    const { root, project, at } = large({ 'a.txt': 10 });
    const store = openSnapshots(join(root, 'store'), project);
    let without = false;
    const asked: Asking[] = [];
    let turns = 0;
    const session = openSession({
      home: openHome(join(root, '.sccode'), APP_SEED), project, confinement: shutIn, shell: posixShell, env: process.env, timeZone: 'UTC', mode: 'ask',
      model: { ask: async () => ((turns += 1) % 2 === 1 ? { said: [], calls: [{ tool: 'shell', args: { command: 'rm a.txt' } }], cost: {}, finish: 'calls' } : done) },
      snapshots: { ...store, take: async () => (without ? undefined : store.take()) },
      ask: async (question) => (asked.push(question), false),
    });
    open.push(session);
    without = true;
    await session.send('take it away');
    expect(asked.map((one) => one.dangers?.[0])).toMatchObject([{ kind: 'delete', what: ['a.txt'], why: 'not-kept' }]);
    without = false;
    await session.send('again');
    expect(asked).toHaveLength(1);
    expect(existsSync(at('a.txt'))).toBe(false);
  });
});

describe('what an undo would not bring back', () => {
  it('what the project ignores, itself or inside a folder, and a repository inside the project; the rest is kept', async () => {
    const root = real(mkdtempSync(join(tmpdir(), 'sccode-lost-')));
    made.push(root);
    const project = join(root, '项目');
    for (const dir of ['src', 'data/uploads', 'web', 'vendor/lib/.git']) mkdirSync(join(project, dir), { recursive: true });
    for (const file of ['src/a.ts', 'data/uploads/图 1.png', 'web/.env', 'web/a.ts', 'vendor/lib/x']) writeFileSync(join(project, file), 'x');
    writeFileSync(join(project, '.gitignore'), 'data/\n.env\n');
    const snapshots = openSnapshots(join(root, 'store'), project);
    const lost = async (...paths: string[]) => (await snapshots.lost(paths.map((path) => join(project, path)))).map((one) => [relative(project, one.path).replaceAll(sep, '/'), one.why]);
    expect(await lost('src', 'src/a.ts')).toEqual([]);
    expect(await lost('data')).toEqual([['data', 'ignored']]);
    expect(await lost('data/uploads/图 1.png')).toEqual([['data/uploads/图 1.png', 'ignored']]);
    expect(await lost('web')).toEqual([['web/.env', 'ignored']]);
    expect(await lost('vendor/lib')).toEqual([['vendor/lib', 'not-kept']]);
    expect(await lost('')).toEqual([['data', 'ignored'], ['web/.env', 'ignored']]);
  });

  it('held against the snapshot a turn began from: what is ignored and came since is none, but for files that hold keys', async () => {
    const root = real(mkdtempSync(join(tmpdir(), 'sccode-since-')));
    made.push(root);
    const project = join(root, 'project');
    const write = (path: string): void => {
      mkdirSync(join(project, path, '..'), { recursive: true });
      writeFileSync(join(project, path), 'x');
    };
    for (const path of ['src/a.ts', 'data/old.sqlite', 'made/old.txt', '.env']) write(path);
    writeFileSync(join(project, '.gitignore'), 'data/\nmade/\nfresh/\n.env*\n*.tgz\n');
    const snapshots = openSnapshots(join(root, 'store'), project);
    const began = await snapshots.take();
    for (const path of ['app.tgz', 'fresh/a', 'fresh/b', 'made/new.txt', '.env.local']) write(path);
    const lost = async (...paths: string[]) => (await snapshots.lost(paths.map((path) => join(project, path)), began)).map((one) => relative(project, one.path).replaceAll(sep, '/'));
    expect(await lost('app.tgz', 'fresh', 'fresh/a')).toEqual([]);
    expect(await lost('data', 'data/old.sqlite', '.env')).toEqual(['data', 'data/old.sqlite', '.env']);
    // In a folder that was there, one that came since cannot be told from the rest: git names the folder.
    expect(await lost('made', 'made/new.txt')).toEqual(['made', 'made/new.txt']);
    expect(await lost('.env.local')).toEqual(['.env.local']);
    write('fresh/id_rsa');
    expect(await lost('fresh')).toEqual(['fresh']);
    expect(await lost('src')).toEqual([]);
  });

  // Git gives such a name with the marks of its letters joined to them, whatever the disk has.
  it.skipIf(process.platform !== 'darwin').each(['NFC', 'NFD'] as const)('a file there before the turn that is ignored, with letters like é in its name (%s): deleting it is a loss, and asked about', async (form) => {
    const root = real(mkdtempSync(join(tmpdir(), 'sccode-letters-')));
    made.push(root);
    const project = join(root, 'project');
    const [file, inFolder] = ['données.csv', 'relevés/août.txt'].map((name) => join(project, name.normalize(form))) as [string, string];
    mkdirSync(dirname(inFolder), { recursive: true });
    writeFileSync(join(project, '.gitignore'), '*.csv\nrelevés/\n');
    for (const path of [file, inFolder]) writeFileSync(path, 'the only one\n');
    const snapshots = openSnapshots(join(root, 'store'), project);
    const began = await snapshots.take();
    expect((await snapshots.lost([file, inFolder], began)).map((one) => one.path)).toEqual([file, inFolder]);
    const answers = [done, run('rm *.csv'), done];
    const asked: string[] = [];
    const session = openSession({ home: openHome(join(root, '.sccode'), APP_SEED), project, model: { ask: async () => answers.shift()! }, confinement: notShutIn, shell: posixShell, env: process.env, timeZone: 'UTC', mode: 'ask', snapshots, ask: async ({ why }) => (asked.push(why), false) });
    open.push(session);
    await session.send('nothing yet');
    await session.send('go on');
    expect(asked).toHaveLength(1);
    expect(existsSync(file)).toBe(true);
  });
});
