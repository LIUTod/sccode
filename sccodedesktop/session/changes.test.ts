/** What each turn changed, whoever changed it, and the session from its first moment to now. */

import { mkdirSync, mkdtempSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { afterAll, describe, expect, it } from 'vitest';

import { openHome } from '@sccode/home/store';
import { real, type Confinement } from '@sccode/hands';
import type { Answer, Model } from '@sccode/kernel';

import { atLeast } from '../limits.ts';
import { changesIn, MOST_FILES } from './changes.ts';
import { APP_SEED, openSession, type Session } from './session.ts';
import { sideOf } from './fileside.ts';
import { openSnapshots } from './snapshot.ts';
import { posixShell, waitedFor } from './testing.ts';

const made: string[] = [];
const open: Session[] = [];
afterAll(async () => {
  for (const session of open) await session.close();
  for (const dir of made) rmSync(dir, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 });
});

const notShutIn: Confinement = { kind: 'none', working: false, why: 'test', wrap: (argv) => [...argv] };
const run = (command: string): Answer => ({ said: [], calls: [{ tool: 'shell', args: { command } }], cost: {}, finish: 'calls' });
const write = (path: string, content: string): Answer => ({ said: [], calls: [{ tool: 'write', args: { path, content } }], cost: {}, finish: 'calls' });
const done: Answer = { said: [{ type: 'text', text: 'Done.' }], calls: [], cost: {}, finish: 'end' };

function setup(answers: Answer[], options: { snapshots?: false; files?: Readonly<Record<string, string | Buffer>> } = {}) {
  const root = mkdtempSync(join(tmpdir(), 'sccode-changes-'));
  made.push(root);
  const home = openHome(join(root, '.sccode'), APP_SEED);
  const project = real(join(root, 'project'));
  mkdirSync(project);
  for (const [path, content] of Object.entries(options.files ?? {})) {
    mkdirSync(join(project, path, '..'), { recursive: true });
    writeFileSync(join(project, path), content);
  }
  const model: Model = {
    async ask() {
      const next = answers.shift();
      if (next === undefined) throw new Error('the script ran out');
      return next;
    },
  };
  const session = openSession({ home, project, model, confinement: notShutIn, shell: posixShell, env: process.env, timeZone: 'UTC', snapshots: options.snapshots === false ? false : waitedFor(root, project) });
  open.push(session);
  const at = (path: string): string => join(project, path);
  return { root, home, project, session, at, changes: changesIn(session) };
}
/** Each file in one line: its mark, its name, its lines. */
const told = (project: string, files: readonly { path: string; from?: string; before?: string; after?: string; added?: number; removed?: number; binary?: true }[]): string[] =>
  files.map((file) => `${file.from !== undefined ? `R ${file.from.slice(project.length + 1)} >` : file.before === undefined ? 'A' : file.after === undefined ? 'D' : 'M'} ${file.path.slice(project.length + 1)} ${file.binary === true ? 'binary' : `+${String(file.added)} -${String(file.removed)}`}`);

describe('what a turn changed', () => {
  it('everything, whoever did it: a hand or a command; new, gone, renamed, binary; each with its lines', async () => {
    const { project, session, changes } = setup([write('made.ts', 'one\ntwo\n'), run("printf 'b\\nB\\nc\\n' > kept.txt && rm gone.txt && mv long.txt 'long 新.txt' && printf '\\000\\001' > data.bin"), done, run('true'), done], {
      files: { 'kept.txt': 'a\nb\nc\n', 'gone.txt': 'x\ny\nz\n', 'long.txt': Array.from({ length: 40 }, (_, i) => `line ${String(i)}`).join('\n'), 'data.bin': Buffer.from([0, 9]) },
    });
    await session.send('one');
    await session.send('two');
    const [one, two] = await changes.turns([1, 2]);
    expect(told(project, one!.files)).toEqual(['M data.bin binary', 'D gone.txt +0 -3', 'M kept.txt +1 -1', 'R long.txt > long 新.txt +0 -0', 'A made.ts +2 -0']);
    expect(one).toMatchObject({ turn: 1, count: 5, added: 3, removed: 4 });
    expect(one!.why).toBeUndefined();
    expect(two).toMatchObject({ turn: 2, files: [], count: 0 });
  });

  it('a file changed and changed back in the same turn is not one of them', async () => {
    const read: Answer = { said: [], calls: [{ tool: 'read', args: { path: 'a.txt' } }], cost: {}, finish: 'calls' };
    const { session, changes } = setup([read, write('a.txt', 'new\n'), run("printf 'old\\n' > a.txt"), done], { files: { 'a.txt': 'old\n' } });
    await session.send('there and back');
    // A hand did change it: its record alone would say so.
    expect(session.lines().filter((line) => line.kind === 'result')[1]).toMatchObject({ ok: true, text: expect.stringContaining('Replaced a.txt') as unknown, changed: [{}] });
    expect((await changes.turns([1]))[0]!.files).toEqual([]);
  });

  it('a file the project ignores is one of them when a hand wrote it, and only then', async () => {
    const { project, session, changes } = setup([write('local.ini', 'A=1\n'), run('mkdir -p out && echo built > out/app.js'), done], { files: { '.gitignore': 'local.ini\nout/\n' } });
    await session.send('write the settings, build');
    expect(told(project, (await changes.turns([1]))[0]!.files)).toEqual(['A local.ini +1 -0']);
  });

  it('what the project says of its files (`-diff`, `binary`) does not hide their lines', async () => {
    const { project, session, changes } = setup([run("printf 'a\\nb\\n' > pnpm-lock.yaml"), done], { files: { '.gitattributes': '*.yaml -diff\n', 'pnpm-lock.yaml': 'a\n' } });
    await session.send('update');
    expect(told(project, (await changes.turns([1]))[0]!.files)).toEqual(['M pnpm-lock.yaml +1 -0']);
  });

  it('without snapshots: what the hands recorded, and why it is not everything', async () => {
    const { project, session, changes } = setup([write('a.txt', 'one\ntwo\n'), run('echo x > b.txt'), done], { snapshots: false });
    await session.send('go');
    const [one] = await changes.turns([1]);
    expect(told(project, one!.files)).toEqual(['A a.txt +2 -0']);
    expect(one!.why).toBe('snapshots are off for this session');
  });

  it('asked again, nothing is worked out again; the comparing of many turns is one', async () => {
    const { session } = setup([run('echo 1 > a'), done, run('echo 2 > a'), done]);
    await session.send('one');
    await session.send('two');
    const store = session.snapshots()!;
    let compared = 0;
    const counted = changesIn({ ...session, lines: session.lines, snapshots: () => ({ ...store, compare: (pairs, options) => ((compared += 1), store.compare(pairs, options)) }) } as Session);
    await Promise.all([counted.turns([1]), counted.turns([2, 1])]);
    await counted.turns([1, 2]);
    expect(compared).toBe(1);
  });

  it('thousands of files made by one command: counted all, listed as far as a face can show', async () => {
    const { session, changes } = setup([run(`awk 'BEGIN { for (i = 0; i < ${String(MOST_FILES + 50)}; i++) { f = "f" i ".txt"; print i > f; close(f) } }'`), done]);
    await session.send('make many');
    const [one] = await changes.turns([1]);
    expect(one!.why).toBeUndefined();
    expect(one).toMatchObject({ count: MOST_FILES + 50, added: MOST_FILES + 50, removed: 0 });
    expect(one!.files).toHaveLength(MOST_FILES);
    // On Windows whatever guards the computer looks into each file as it is made and as it is first read: two thousand
    // take a busy one most of a minute, whoever makes them.
  }, atLeast(process.platform === 'win32' ? 120_000 : 30_000));
});

describe('the session from its first moment to now', () => {
  it('says what is different, by which turns, and what was changed outside of them', async () => {
    const { project, session, at, changes } = setup([run("printf 'a\\nb\\n' > a.txt"), done, run('echo c >> a.txt && echo gone > t.txt'), done, run('rm t.txt'), done], { files: { 'a.txt': 'a\n', 'mine.txt': 'm\n' } });
    await session.send('one');
    writeFileSync(at('mine.txt'), 'mine\n');
    await session.send('two');
    await session.send('three');
    const all = await changes.all();
    expect(told(project, all.files)).toEqual(['M a.txt +2 -0', 'M mine.txt +1 -1']);
    expect(all.files.map((file) => file.turns)).toEqual([[1, 2], []]);
    // Asked again after a change by hand: as it is now.
    writeFileSync(at('new.txt'), 'n\n');
    expect(told(project, (await changes.all()).files)).toEqual(['M a.txt +2 -0', 'M mine.txt +1 -1', 'A new.txt +1 -0']);
  }, 60_000);

  it('a turn taken back is not one of those that changed a file; what came after the undo is', async () => {
    const { session, changes } = setup([run('echo 1 > a.txt'), done, run('echo 2 > a.txt'), done, run('echo 3 > a.txt'), done]);
    await session.send('one');
    await session.send('two');
    await session.undo(1);
    expect((await changes.all()).files.map((file) => file.turns)).toEqual([[1]]);
    await session.send('three');
    expect((await changes.all()).files.map((file) => file.turns)).toEqual([[1, 3]]);
  });

  it('looking does not touch the store a turn takes its snapshots with, and a turn never waits for it', async () => {
    const root = mkdtempSync(join(tmpdir(), 'sccode-glance-'));
    made.push(root);
    const project = join(root, 'project');
    mkdirSync(project);
    writeFileSync(join(project, 'a'), 'a');
    const store = openSnapshots(join(root, 'store'), project);
    const first = (await store.take())!;
    const index = { bytes: readFileSync(join(root, 'store', 'index')), at: statSync(join(root, 'store', 'index')).mtimeMs };
    writeFileSync(join(project, 'b'), 'b');
    const now = (await store.glance())!;
    expect(now.tree).not.toBe(first.tree);
    expect(readFileSync(join(root, 'store', 'index'))).toEqual(index.bytes);
    expect(statSync(join(root, 'store', 'index')).mtimeMs).toBe(index.at);
    // Taken and looked at together: both see the same files.
    const [taken, seen] = await Promise.all([store.take(), store.glance()]);
    expect(taken!.tree).toBe(now.tree);
    expect(seen!.tree).toBe(now.tree);
  });
});

describe('the two sides of a change', () => {
  it('text, whatever it is written in; a picture; a size for the rest', async () => {
    const gbk = Buffer.from([0xd6, 0xd0, 0xce, 0xc4, 0x0a]);
    const { session, at, changes } = setup([run('true'), done], { files: { 'a.txt': 'one\n', 'g.txt': 'ascii\n', 'p.png': Buffer.from([0x89, 0x50, 0x4e, 0x47, 0]), 'x.bin': Buffer.from([0, 1, 2]) } });
    await session.send('nothing');
    writeFileSync(at('a.txt'), 'two\n');
    writeFileSync(at('g.txt'), gbk);
    writeFileSync(at('p.png'), Buffer.from([0x89, 0x50, 0x4e, 0x47, 1]));
    writeFileSync(at('x.bin'), Buffer.from([0, 1, 3]));
    const files = (await changes.all()).files;
    const sides = async (name: string) => {
      const file = files.find((one) => one.path === at(name))!;
      return [await changes.side(file.before!, file.path), await changes.side(file.after!, file.path)];
    };
    expect(await sides('a.txt')).toEqual([{ text: 'one\n', bytes: 4 }, { text: 'two\n', bytes: 4 }]);
    expect(await sides('g.txt')).toEqual([{ text: 'ascii\n', bytes: 6 }, { text: '中文\n', bytes: 5, encoding: 'gbk' }]);
    expect(await sides('p.png')).toEqual([{ base64: 'iVBORwA=', bytes: 5 }, { base64: 'iVBORwE=', bytes: 5 }]);
    expect(await sides('x.bin')).toEqual([{ bytes: 3 }, { bytes: 3 }]);
    // Only what a change named: never a way to read any file.
    await expect(changes.side('../../keys.json', at('a.txt'))).rejects.toThrow('is not something a change names');
    await expect(changes.side('git:--help', at('a.txt'))).rejects.toThrow('is not something a change names');
  });

  it('a text too long to show says its size', () => {
    expect(sideOf(Buffer.from('a'.repeat(3_000_000)), '/p/a.txt')).toEqual({ bytes: 3_000_000, big: true });
    expect(sideOf(Buffer.from('﻿hi'), '/p/a.txt')).toEqual({ text: 'hi', bytes: 5 });
    expect(sideOf(Buffer.from([0xff, 0xfe, 0x61, 0, 0x2d, 0x4e]), '/p/a.txt')).toEqual({ text: 'a中', bytes: 6, encoding: 'utf-16le' });
  });
});
