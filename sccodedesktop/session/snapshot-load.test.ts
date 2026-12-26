/** Snapshots of folders git cannot look at in time: how many programs are at work for them, whatever fails or is late. */

import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { getPriority, tmpdir } from 'node:os';
import { join } from 'node:path';

import { afterAll, describe, expect, it } from 'vitest';

import { real } from '@sccode/hands';

import { openSnapshots, type SnapshotOptions, type Snapshots } from './snapshot.ts';

const made: string[] = [];
const open: Snapshots[] = [];
afterAll(async () => {
  for (const store of open) await store.close();
  for (const dir of made) rmSync(dir, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 });
});

const own = process.platform === 'win32' ? '' : execFileSync('which', ['git'], { encoding: 'utf8' }).trim();
const lives = (pid: number): boolean => {
  try {
    process.kill(pid, 0);
    return true;
  } catch {
    return false;
  }
};
/** A computer with other work to do takes its time. */
const LONG = { timeout: 20_000 };
const wait = (ms: number): Promise<void> => new Promise((done) => setTimeout(done, ms));

/** A project, and a git that does as `how` says (shell, with what git was asked in `$all`) before it is git itself. */
function setup(how: string) {
  const root = real(mkdtempSync(join(tmpdir(), 'sccode-load-')));
  made.push(root);
  const [project, bin, log] = [join(root, 'project'), join(root, 'bin'), join(root, 'log')];
  mkdirSync(project);
  mkdirSync(bin);
  writeFileSync(join(project, 'a.txt'), 'a\n');
  writeFileSync(join(bin, 'git'), `#!/bin/sh\nall="$*"\nroot='${root}'\necho "$$ $all" >> '${log}'\n${how}\nexec '${own}' "$@"\n`, { mode: 0o755 });
  const started = (): { pid: number; asked: string }[] =>
    (existsSync(log) ? readFileSync(log, 'utf8') : '')
      .split('\n')
      .filter((line) => line !== '')
      .map((line) => ({ pid: Number(line.split(' ')[0]), asked: line }));
  const alive = (): number[] => started().flatMap(({ pid }) => (lives(pid) ? [pid] : []));
  let stores = 0;
  return {
    root,
    project,
    alive,
    /** How often a look at the folder was begun. */
    looks: () => started().filter(({ asked }) => asked.includes('--modified')).length,
    store(options: SnapshotOptions = {}): Snapshots {
      const store = openSnapshots(join(root, `store-${String((stores += 1))}`), project, { env: async () => ({ PATH: `${bin}:/usr/bin:/bin` }), ...options });
      open.push(store);
      return store;
    },
    /** The most that were at work on looks at one time while this went on; making a store, once for each, is none. */
    async most(work: Promise<unknown>): Promise<number> {
      let [most, over] = [0, false];
      void work.finally(() => (over = true));
      while (!over) {
        most = Math.max(most, started().filter(({ pid, asked }) => !asked.includes(' init ') && lives(pid)).length);
        await wait(10);
      }
      return most;
    },
  };
}
const SLOW_LOOK = 'case "$all" in *--modified*) exec sleep 60 ;; esac';

// Many programs one after another: a busy computer takes longer than a test is given by itself.
describe.skipIf(process.platform === 'win32')('a folder git cannot look at in time', { timeout: 60_000 }, () => {
  it('one part of a snapshot fails: the other is ended with it, and none are left at work one upon another', async () => {
    const { store, alive } = setup(`case "$all" in *--ignored*) exit 1 ;; *--modified*) exec sleep 60 ;; esac`);
    const its = store();
    const seen: number[] = [];
    for (let turn = 0; turn < 5; turn++) {
      expect(await its.take()).toBeUndefined();
      seen.push(alive().length);
    }
    expect(seen).toEqual([0, 0, 0, 0, 0]);
  });

  it('one not waited for goes on alone: none is begun beside it, and nobody waits for it again', async () => {
    const { store, alive, looks } = setup(SLOW_LOOK);
    const its = store({ firstMs: 200 });
    expect(await its.take()).toBeUndefined();
    const began = performance.now();
    for (let turn = 0; turn < 10; turn++) expect(await its.take()).toBeUndefined();
    expect(performance.now() - began).toBeLessThan(150);
    await expect.poll(looks, LONG).toBe(1);
    for (let turn = 0; turn < 10; turn++) expect(await its.take()).toBeUndefined();
    await wait(200);
    expect(looks()).toBe(1);
    expect(alive().length).toBe(1);
    await its.close();
    expect(alive()).toEqual([]);
  });

  it('is found out once, for every session of the project, and said; its programs are gone', async () => {
    const { store, alive, looks } = setup(SLOW_LOOK);
    const [its, other] = [store({ lookingMs: 300 }), store({ lookingMs: 300 })];
    const both = await Promise.all([its.take(), other.take()]);
    expect(both).toEqual([undefined, undefined]);
    for (let turn = 0; turn < 5; turn++) expect(await its.take()).toBeUndefined();
    expect(await other.glance()).toBeUndefined();
    expect(looks()).toBe(1);
    expect(alive()).toEqual([]);
    for (const one of [its, other]) expect(one.why()).toBe('the snapshot could not be taken: its files cannot be listed in 0.3 s');
  });

  it('sessions of one project look one after another, behind the programs of the person', async () => {
    // The first store is made before the others: its look has begun while git still makes theirs.
    const { store, alive, most, looks } = setup('case "$all" in *" init "*) [ -e "$root/made" ] && sleep 0.6; : > "$root/made" ;; esac\nsleep 0.15');
    const all = Promise.all([store(), store(), store()].map((one) => one.take()));
    await expect.poll(() => alive().length, { ...LONG, interval: 5 }).toBeGreaterThan(0);
    // Or as far behind as the tests themselves, where they are run behind the rest: nothing comes forward from there.
    await expect.poll(() => alive().map((pid) => getPriority(pid)), { ...LONG, interval: 5 }).toContain(Math.max(10, getPriority()));
    // The two halves of one look; and beside them no other's.
    expect(await most(all)).toBeLessThanOrEqual(3);
    expect((await all).every((one) => one !== undefined)).toBe(true);
    expect(looks()).toBe(3);
  });

  it('who only looks makes way for a snapshot, and looks after it', async () => {
    const { root, store, looks } = setup('case "$all" in *--modified*) [ -e "$root/slow" ] && rm "$root/slow" && exec sleep 60 ;; esac');
    const its = store();
    const first = await its.take();
    writeFileSync(join(root, 'slow'), '');
    const seen = its.glance();
    await expect.poll(() => existsSync(join(root, 'slow')), LONG).toBe(false);
    const began = performance.now();
    expect(await its.take()).toMatchObject({ tree: first!.tree });
    expect(performance.now() - began).toBeLessThan(5_000);
    expect(await seen).toMatchObject({ tree: first!.tree });
    expect(looks()).toBe(4);
  });
});

describe('a folder that is no project', () => {
  it.skipIf(process.platform === 'win32')('the person\'s own, one it is in, a whole disk: known without starting git, and said', async () => {
    const { root, project, store, looks, alive } = setup('');
    for (const person of [project, join(project, 'somebody')]) {
      const its = store({ person });
      expect(await its.take()).toBeUndefined();
      expect(await its.glance()).toBeUndefined();
      expect(await its.lost([join(project, 'a.txt')])).toEqual([{ path: join(project, 'a.txt'), why: 'not-kept' }]);
      expect(its.why()).toBe("the project is the person's own folder, or one it is in: no snapshots are taken of it");
    }
    const disk = openSnapshots(join(root, 'disk'), '/', { person: project });
    expect(await disk.take()).toBeUndefined();
    expect(disk.why()).toBe('the project is a whole disk: no snapshots are taken of it');
    expect(looks()).toBe(0);
    expect(alive()).toEqual([]);
    expect(existsSync(join(root, 'store-1'))).toBe(false);
  });
});

describe('a project full of files too large to keep', () => {
  /** What a snapshot has of the project. */
  const heldIn = async (store: Snapshots, root: string): Promise<string[]> => {
    const taken = await store.take();
    return execFileSync('git', ['ls-tree', '-r', '--name-only', taken!.tree], { env: { ...process.env, GIT_DIR: join(root, 'store-1') }, encoding: 'utf8' }).trim().split('\n').sort();
  };

  it.skipIf(process.platform === 'win32')('whole folders of them go as one name; the code beside them is kept, and what is in them is known not to come back', async () => {
    const { root, project, store } = setup('');
    for (const folder of ['data/raw', 'data/more', 'src/art']) mkdirSync(join(project, folder), { recursive: true });
    for (let n = 0; n < 40; n++) for (const folder of ['data/raw', 'data/more']) writeFileSync(join(project, folder, `${String(n)}.bin`), 'x'.repeat(200));
    for (let n = 0; n < 30; n++) writeFileSync(join(project, 'src', `${String(n)}.ts`), 'x');
    for (let n = 0; n < 5; n++) writeFileSync(join(project, 'src/art', `${String(n)}.bin`), 'x'.repeat(200));
    writeFileSync(join(project, 'data/raw/notes.txt'), 'x');
    const its = store({ big: 100, names: 50 });
    const held = await heldIn(its, root);
    expect(held).toHaveLength(31);
    expect(held).toContain('src/29.ts');
    expect(readFileSync(join(root, 'store-1', 'index-left-out'), 'utf8').trim().split('\n').sort()).toEqual(['/data/', ...[0, 1, 2, 3, 4].map((n) => `/src/art/${String(n)}.bin`)]);
    expect(await its.lost([join(project, 'data/raw/3.bin')])).toEqual([{ path: join(project, 'data/raw/3.bin'), why: 'not-kept' }]);
    expect(await its.lost([join(project, 'src/3.ts')])).toEqual([]);
    // New ones among files that are kept go each by its name, however many: what else is new there is still kept.
    for (let n = 0; n < 60; n++) writeFileSync(join(project, 'src', `${String(n)}.bin`), 'x'.repeat(200));
    writeFileSync(join(project, 'src', 'new.ts'), 'x');
    expect(await heldIn(its, root)).toHaveLength(32);
  });
});
