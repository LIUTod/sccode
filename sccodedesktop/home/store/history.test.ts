import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, utimesSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { afterEach, describe, expect, it, vi } from 'vitest';

const runs = vi.hoisted(() => ({ git: 0 }));
vi.mock('node:child_process', async (original) => {
  const real = await original<typeof import('node:child_process')>();
  return {
    ...real,
    spawn: (...args: Parameters<typeof real.spawn>) => {
      runs.git += 1;
      return real.spawn(...args);
    },
  };
});

import { openHistory } from './history.ts';
import { openHome, type Home } from './home.ts';

let root: string | undefined;
afterEach(() => {
  if (root !== undefined) rmSync(root, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 });
  root = undefined;
});

const made = (): Home => {
  root = mkdtempSync(join(tmpdir(), 'sccode-history-'));
  const home = openHome(root, 'How I work.\n');
  mkdirSync(join(home.root, 'skills', '發佈'), { recursive: true });
  writeFileSync(join(home.root, 'skills', '發佈', 'SKILL.md'), 'one\n');
  return home;
};

describe('the history', () => {
  it('the last file of what grows goes from it too; what tools put beside a skill never comes in', async () => {
    const home = made();
    const history = openHistory(home);
    const at = (...path: string[]): string => join(home.root, 'skills', '發佈', ...path);
    mkdirSync(at('node_modules', 'x'), { recursive: true });
    writeFileSync(at('node_modules', 'x', 'index.js'), 'x');
    writeFileSync(at('.gitignore'), 'SKILL.md\n');
    expect(await history.keep('first')).toBeDefined();
    expect((await history.log(1))[0]!.files.map((file) => file.split('/').at(-1)).sort()).toEqual(['.gitignore', 'SKILL.md']);
    rmSync(join(home.root, 'skills'), { recursive: true, maxRetries: 10, retryDelay: 100 });
    rmSync(home.seed);
    expect(await history.keep('all of it went')).toBeDefined();
    expect((await history.log(1))[0]!.files).toHaveLength(3);
    // Different on the disk and the same in it: nothing to keep, and nothing wrong.
    writeFileSync(home.seed, 'How I work.\n');
    expect(await history.keep('the seed is back')).toBeDefined();
    utimesSync(home.seed, new Date(1), new Date(1));
    expect([await history.keep('touched'), history.why()]).toEqual([undefined, undefined]);
  });

  it.skipIf(process.platform === 'win32')('a git that does not end is ended, its lock with it, and not begun again with the next turn', async () => {
    const home = made();
    const bin = join(home.root, 'bin');
    mkdirSync(bin);
    const own = execFileSync('which', ['git'], { encoding: 'utf8' }).trim();
    writeFileSync(join(bin, 'git'), `#!/bin/sh\ncase "$*" in *"add --all"*) touch "$GIT_DIR/index.lock"; exec sleep 60 ;; esac\nexec '${own}' "$@"\n`, { mode: 0o755 });
    const history = openHistory(home, async () => ({ ...process.env, PATH: `${bin}:/usr/bin:/bin` }), 2000);
    expect(await history.keep('first')).toBeUndefined();
    expect(history.why()).toBe('the history could not be kept: it takes longer than 2 s');
    expect(existsSync(join(home.history, 'index.lock'))).toBe(false);
    const before = runs.git;
    writeFileSync(join(home.root, 'skills', '發佈', 'SKILL.md'), 'two\n');
    expect(await history.keep('second')).toBeUndefined();
    expect(runs.git).toBe(before);
  });

  it.skipIf(process.platform === 'win32')('runs the git of the environment it is given, where this process has none', async () => {
    const home = made();
    const bin = join(home.root, 'bin');
    mkdirSync(bin);
    writeFileSync(join(bin, 'git'), `#!/bin/sh\nexec '${execFileSync('which', ['git'], { encoding: 'utf8' }).trim()}' "$@"\n`, { mode: 0o755 });
    vi.stubEnv('PATH', join(home.root, 'none'));
    try {
      const own = openHistory(home);
      expect([await own.keep('first'), own.why()]).toEqual([undefined, 'git is not installed on this computer']);
      const theirs = openHistory(home, async () => ({ PATH: `${bin}:/usr/bin:/bin` }));
      expect([await theirs.keep('first'), theirs.why()]).toEqual([expect.any(String), undefined]);
    } finally {
      vi.unstubAllEnvs();
    }
  });

  it('starts git only when something it keeps changed since it last looked', async () => {
    const home = made();
    const history = openHistory(home);
    expect(await history.keep('first')).toMatch(/^[0-9a-f]{40}$/);
    runs.git = 0;
    expect(await history.keep('nothing')).toBeUndefined();
    writeFileSync(join(home.root, 'mode.json'), '"trust"');
    expect(await history.keep('not its own')).toBeUndefined();
    expect(runs.git).toBe(0);

    writeFileSync(join(home.root, 'skills', '發佈', 'SKILL.md'), 'two\n');
    const id = await history.keep('a skill changed');
    // What there is, what is new, the change itself: on Windows each costs what a keep takes elsewhere.
    expect(runs.git).toBe(3);
    expect((await history.log(1))[0]!.id).toBe(id);
    rmSync(join(home.root, 'skills', '發佈'), { recursive: true });
    expect(await history.keep('a skill went')).toMatch(/^[0-9a-f]{40}$/);
    expect((await history.log()).map((one) => one.message)).toEqual(['a skill went', 'a skill changed', 'first', 'the home as it began']);
  });

  it('a change made as another is being kept is one of its own, and what was there before it another; none said, none kept', async () => {
    const home = made();
    const history = openHistory(home);
    await history.keep('first');
    writeFileSync(home.seed, 'by hand');
    const its = join(home.notes, 'person.md');
    const [, own] = await Promise.all([history.keep('a turn'), history.own('found', () => (writeFileSync(its, 'note'), 7), (made) => `made ${String(made)}`), history.keep('after')]);
    expect(own).toEqual({ made: 7, change: (await history.log(1))[0]!.id });
    expect((await history.log(2)).map(({ message, files }) => [message, files])).toEqual([['made 7', ['notes/person.md']], ['a turn', ['seed.md']]]);
    writeFileSync(its, 'other');
    expect(await history.own('found', () => 'no', () => undefined)).toEqual({ made: 'no' });
    expect((await history.log(1))[0]!.message).toBe('found');
    await expect(history.own('found', () => Promise.reject(new Error('full')), 'never')).rejects.toThrow('full');
    writeFileSync(its, 'last');
    expect(await history.keep('goes on')).toBeDefined();
  });

  it('a git cut off in the middle leaves its lock: an old one is taken away, and what failed is no longer said once it goes on', async () => {
    const home = made();
    const history = openHistory(home);
    expect(await history.keep('first')).toBeDefined();
    const lock = join(home.history, 'index.lock');
    // One just made may be another keeper's, at work now.
    writeFileSync(lock, '');
    writeFileSync(home.seed, 'changed');
    expect(await history.keep('second')).toBeUndefined();
    expect(history.why()).toMatch(/could not be kept/);
    expect(existsSync(lock)).toBe(true);
    const old = new Date(Date.now() - 3_600_000);
    utimesSync(lock, old, old);
    expect(await history.keep('second')).toBeDefined();
    expect(history.why()).toBeUndefined();
    expect((await history.log()).map((one) => one.message)).toContain('second');
  });

  /** The history as git makes it, before anything is in it. */
  const begun = (dir: string): void => {
    mkdirSync(dir, { recursive: true });
    execFileSync('git', ['init', '--quiet', '--template='], { env: { ...process.env, GIT_DIR: dir, GIT_WORK_TREE: join(dir, '..'), GIT_CONFIG_GLOBAL: '/dev/null', GIT_CONFIG_NOSYSTEM: '1' } });
  };

  it.each(['config.lock', 'HEAD.lock'])('its making cut off in the middle: made anew once the lock left there is nobody\'s, by the one that found it held too; %s', async (left) => {
    const home = made();
    mkdirSync(home.history, { recursive: true });
    const lock = join(home.history, left);
    // One just made may be another keeper's, making it now.
    writeFileSync(lock, '');
    const history = openHistory(home);
    expect(await history.keep('first')).toBeUndefined();
    expect(history.why()).toMatch(/could not make the history/);
    expect(existsSync(lock)).toBe(true);
    const old = new Date(Date.now() - 60_000);
    utimesSync(lock, old, old);
    expect(await history.keep('first')).toBeDefined();
    expect([history.why(), existsSync(lock)]).toEqual([undefined, false]);
    writeFileSync(home.seed, 'changed');
    expect(await openHistory(home).keep('second')).toBeDefined();
  });

  it('its making cut off once its head was there: made to the end', async () => {
    const home = made();
    begun(home.history);
    rmSync(join(home.history, 'objects'), { recursive: true });
    const history = openHistory(home);
    expect(await history.keep('first')).toBeDefined();
    expect(history.why()).toBeUndefined();
  });

  it('one that is whole goes on beside a lock of its settings, however old, and that one stays as it is', async () => {
    const home = made();
    begun(home.history);
    const [lock, settings] = [join(home.history, 'config.lock'), join(home.history, 'config')];
    writeFileSync(lock, '[core]\n');
    const old = new Date(Date.now() - 3_600_000);
    utimesSync(lock, old, old);
    const before = readFileSync(settings);
    expect(await openHistory(home).keep('first')).toBeDefined();
    expect([readFileSync(lock, 'utf8'), readFileSync(settings).equals(before)]).toEqual(['[core]\n', true]);
  });

  it('a skill that is a repository of its own is not looked into: what it names is not run', async () => {
    const home = made();
    const skill = join(home.root, 'skills', '發佈');
    const git = (...args: string[]): string => execFileSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@example.invalid', ...args], { cwd: skill, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] });
    git('init', '-q');
    git('add', '-A');
    git('commit', '-qm', 'its own');
    const history = openHistory(home);
    await history.keep('first');
    git('config', 'filter.x.clean', `touch '${join(home.root, 'hit')}'; cat`);
    writeFileSync(join(skill, '.git', 'info', 'attributes'), '* filter=x\n');
    // As many bytes as before: git has to read it to tell.
    writeFileSync(join(skill, 'SKILL.md'), 'two\n');
    writeFileSync(home.seed, 'Other words.\n');
    expect(await history.keep('second')).toMatch(/^[0-9a-f]{40}$/);
    expect(existsSync(join(home.root, 'hit'))).toBe(false);
    git('add', '-A');
    expect(existsSync(join(home.root, 'hit'))).toBe(true);
  });

  it('what a turn writes call by call is one change, with git started four times; back as it was, a change of its own', async () => {
    const home = made();
    const history = openHistory(home);
    const write = (text: string): void => writeFileSync(join(home.root, 'skills', '發佈', 'SKILL.md'), text);
    await history.keep('first');
    write('two\n');
    const before = await history.keep('a turn', true);
    write('three\n');
    runs.git = 0;
    const after = await history.keep('a turn', true);
    expect(after).not.toBe(before);
    expect(runs.git).toBe(4);
    const words = async (): Promise<string[]> => (await history.log()).map((one) => one.message);
    expect(await words()).toEqual(['a turn', 'first', 'the home as it began']);
    // Nothing is different: the change stays the one it is.
    utimesSync(home.seed, new Date(), new Date(Date.now() + 5000));
    expect(await history.keep('a turn', true)).toBeUndefined();
    expect((await history.log())[0]!.id).toBe(after);
    write('one\n');
    expect(await history.keep('a turn', true)).toMatch(/^[0-9a-f]{40}$/);
    expect(history.why()).toBeUndefined();
    expect(await words()).toEqual(['a turn', 'a turn', 'first', 'the home as it began']);
  });

  it('what another keeper of the same home kept, or took back, is seen', async () => {
    const home = made();
    const one = openHistory(home);
    const other = openHistory(home);
    const first = await one.keep('first');
    expect(await other.keep('the other finds nothing')).toBeUndefined();
    writeFileSync(home.seed, 'Other words.\n');
    const second = await other.keep('second');
    expect(await one.keep('one finds nothing')).toBeUndefined();
    expect(await other.revert(second!, 'the person')).toMatchObject({ id: expect.any(String) as unknown });
    expect(await one.keep('and nothing after')).toBeUndefined();
    writeFileSync(home.seed, 'And more.\n');
    expect(await one.keep('third')).toMatch(/^[0-9a-f]{40}$/);
    expect(first).toBeDefined();
  });
});
