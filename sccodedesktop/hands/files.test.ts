/** `read`, `write`, `edit`: real files in a temporary project, under the lock, with what an undo needs kept. */

import { spawnSync } from 'node:child_process';
import { chmodSync, existsSync, linkSync, lstatSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, renameSync, rmSync, statSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { basename, join } from 'node:path';

import { afterAll, afterEach, describe, expect, it, vi } from 'vitest';

// A system may take less than it is given at once: a disk with a little room left does.
vi.mock('node:fs', async (original) => {
  const real = await original<typeof import('node:fs')>();
  return { ...real, writeSync: (fd: number, data: Buffer, from = 0, length = data.length - from) => real.writeSync(fd, data, from, Math.min(length, 7)) };
});

import type { HandContext } from '@sccode/kernel';

import { identities, readRegular } from './disk.ts';
import { fileHands, LINE_CHARACTERS, PICTURE_BYTES } from './files.ts';
import { hashOf } from './keep.ts';
import type { Confinement } from './lock/confine.ts';
import { lockOf, type Ask, type Asking, type Lock, type Mode } from './lock/lock.ts';
import { placesFor, real, type Places } from './lock/places.ts';

const made: string[] = [];
afterAll(() => {
  for (const dir of made) rmSync(dir, { recursive: true, force: true });
});

function setup(options: { mode?: Mode; ask?: Ask; confinement?: Confinement; afterCheck?: () => void } = {}) {
  const root = real(mkdtempSync(join(tmpdir(), 'sccode-files-')));
  made.push(root);
  const project = join(root, 'project');
  const home = join(root, 'home');
  const user = join(root, 'person');
  const files = join(root, 'session', 'files');
  for (const dir of [project, home, user]) mkdirSync(dir, { recursive: true });
  const all = placesFor({ project, home, user });
  // Everything here is in a temporary folder; without this, all of it would be scratch.
  const places: Places = { ...all, scratch: [] };
  const confinement: Confinement = options.confinement ?? { kind: 'none', working: false, why: 'test', wrap: (argv) => [...argv] };
  const judged = lockOf({ places, confinement, mode: () => options.mode ?? 'ask', ask: options.ask ?? (async () => false) });
  // A command running meanwhile could change things right after the lock has judged: `afterCheck` is that moment.
  const lock: Lock = {
    places: judged.places,
    confinement: judged.confinement,
    check: async (action, signal) => {
      const decision = await judged.check(action, signal);
      options.afterCheck?.();
      return decision;
    },
  };
  return { root, project, home, user, files, ...fileHands({ lock, project, files }) };
}

function context(signal = new AbortController().signal) {
  const gates: unknown[] = [];
  const ctx: HandContext = { signal, call: 'c1.1', gate: (decision) => void gates.push(decision), live: () => {} };
  return { ctx, gates };
}
const kept = (files: string, path: string | undefined): string => readFileSync(join(files, '..', path!), 'utf8');

describe('a path that begins with `~`', () => {
  afterEach(() => vi.unstubAllEnvs());

  it('is in the person\'s own folder, to the lock and on the disk: written, read, edited there', async () => {
    const asked: Asking[] = [];
    const { read, write, edit, project, user } = setup({ ask: async (question) => (asked.push(question), true) });
    for (const name of ['HOME', 'USERPROFILE']) vi.stubEnv(name, user);
    const report = join(user, 'Desktop', 'report.md');
    expect(await write.run({ path: '~/Desktop/report.md', content: 'one\n' }, context().ctx)).toMatchObject({ ok: true, text: `Created ${report} (1 line).` });
    expect(readFileSync(report, 'utf8')).toBe('one\n');
    expect(asked.map(({ action }) => action)).toMatchObject([{ kind: 'write', path: report }]);
    expect((await read.run({ path: '~/Desktop/report.md' }, context().ctx)).text).toBe('     1\tone');
    if (process.platform === 'win32') expect((await read.run({ path: '~\\Desktop\\report.md' }, context().ctx)).text).toBe('     1\tone');
    expect((await read.run({ path: '~' }, context().ctx)).text).toBe(`${user} is a folder with 1 entries:\nDesktop/`);
    expect(await edit.run({ path: '~/Desktop/report.md', old_string: 'one', new_string: 'two' }, context().ctx)).toMatchObject({ ok: true });
    expect(readFileSync(report, 'utf8')).toBe('two\n');
    expect(readdirSync(project)).toEqual([]);
  });

  it('a folder of the project with that name is reached by `./~`; `~name` is a name like any other', async () => {
    const { write, project, user } = setup();
    for (const name of ['HOME', 'USERPROFILE']) vi.stubEnv(name, user);
    expect((await write.run({ path: './~/a.txt', content: 'x' }, context().ctx)).text).toBe('Created ~/a.txt (1 line).');
    expect((await write.run({ path: '~li/a.txt', content: 'x' }, context().ctx)).text).toBe('Created ~li/a.txt (1 line).');
    expect(readdirSync(project).sort()).toEqual(['~', '~li']);
    expect(readdirSync(user)).toEqual([]);
  });
});

describe('read', () => {
  it('text comes back with line numbers, and says which lines when it is not all of it', async () => {
    const { read, project } = setup();
    writeFileSync(join(project, 'a.txt'), 'one\ntwo\r\nthree\nfour\n');
    const { ctx, gates } = context();
    expect(await read.run({ path: 'a.txt' }, ctx)).toEqual({ ok: true, text: '     1\tone\n     2\ttwo\n     3\tthree\n     4\tfour' });
    expect(gates).toEqual([{ allow: true, by: 'rule', rule: 'reads' }]);
    expect((await read.run({ path: 'a.txt', offset: 2, limit: 2 }, context().ctx)).text).toBe('     2\ttwo\n     3\tthree\n(lines 2–3 of 4)');
    expect((await read.run({ path: 'a.txt', offset: 9 }, context().ctx)).text).toBe(`${join(project, 'a.txt')} has 4 lines; there is no line 9.`);
  });

  it('a long line is cut and says by how much; empty files and missing files say so', async () => {
    const { read, project } = setup();
    writeFileSync(join(project, 'long.txt'), `${'x'.repeat(LINE_CHARACTERS + 5)}\n`);
    expect((await read.run({ path: 'long.txt' }, context().ctx)).text).toBe(`     1\t${'x'.repeat(LINE_CHARACTERS)} [… 5 more characters]`);
    // Not inside a character that takes two places.
    writeFileSync(join(project, 'long.txt'), `x${'🎈'.repeat(LINE_CHARACTERS)}\n`);
    expect((await read.run({ path: 'long.txt' }, context().ctx)).text).toBe(`     1\tx${'🎈'.repeat(LINE_CHARACTERS / 2 - 1)} [… ${String(LINE_CHARACTERS + 2)} more characters]`);
    writeFileSync(join(project, 'empty.txt'), '');
    expect((await read.run({ path: 'empty.txt' }, context().ctx)).text).toBe(`${join(project, 'empty.txt')} is empty.`);
    expect(await read.run({ path: 'nothing.txt' }, context().ctx)).toEqual({ ok: false, text: `There is no file ${join(project, 'nothing.txt')}.` });
  });

  it('a name with another kind of space in it is found by an ordinary one, when it is the only one; so it is changed', async () => {
    const { read, write, edit, project } = setup();
    const name = 'Screenshot 2026-12-26 at 10.00.00\u202fAM.txt';
    writeFileSync(join(project, name), 'one\n');
    const typed = name.replace('\u202f', ' ');
    expect(await read.run({ path: typed }, context().ctx)).toEqual({ ok: true, text: '     1\tone' });
    expect(await edit.run({ path: typed, old_string: 'one', new_string: 'two' }, context().ctx)).toMatchObject({ ok: true });
    expect((await write.run({ path: typed, content: 'three\n' }, context().ctx)).text).toBe(`Replaced ${name} (1 line).`);
    expect(readdirSync(project)).toEqual([name]);
    // One of that very name comes first; of two others, neither is meant more than the other.
    writeFileSync(join(project, typed), 'its own\n');
    expect((await read.run({ path: typed }, context().ctx)).text).toBe('     1\tits own');
    renameSync(join(project, typed), join(project, name.replace('\u202f', '\u00a0')));
    expect((await read.run({ path: typed }, context().ctx)).text).toContain(`There is no file ${join(project, typed)}. That folder has `);
  });

  it.skipIf(process.platform !== 'win32')('a path as Git’s bash prints it is the file it names (a drive as /c is written on Windows alone)', async () => {
    const { read, project } = setup();
    writeFileSync(join(project, 'a.txt'), 'one\n');
    const printed = `/${project[0]!.toLowerCase()}${project.slice(2).replaceAll('\\', '/')}/a.txt`;
    expect(await read.run({ path: printed }, context().ctx)).toEqual({ ok: true, text: '     1\tone' });
  });

  it('of a long file up to 50 KB at a time, in any language, and says how far that is', async () => {
    const { project, read } = setup();
    for (const [name, line, last] of [['en.txt', 'x'.repeat(99), 512], ['zh.txt', '字'.repeat(33), 512]] as const) {
      writeFileSync(join(project, name), `${line}\n`.repeat(1500));
      const { text } = await read.run({ path: name }, context().ctx);
      expect(text?.split('\n').at(-1)).toBe(`(lines 1–${String(last)} of 1500)`);
      expect((await read.run({ path: name, offset: last + 1, limit: 2 }, context().ctx)).text).toContain(`(lines ${String(last + 1)}–${String(last + 2)} of 1500)`);
    }
  });

  it('a folder comes back as its entries; a binary file as its size; a picture as a picture', async () => {
    const { read, project, files } = setup();
    mkdirSync(join(project, 'src'));
    writeFileSync(join(project, 'b.bin'), Buffer.from([1, 0, 2, 3]));
    const png = Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), Buffer.alloc(20)]);
    writeFileSync(join(project, 'p.png'), png);
    expect((await read.run({ path: '.' }, context().ctx)).text).toBe(`${project} is a folder with 3 entries:\nb.bin\np.png\nsrc/`);
    expect((await read.run({ path: 'b.bin' }, context().ctx)).text).toBe(`${join(project, 'b.bin')} is a binary file of 4 bytes.`);
    const picture = await read.run({ path: 'p.png' }, context().ctx);
    expect(picture.parts?.[1]).toEqual({ type: 'image', path: `files/${hashOf(png)}.png`, mime: 'image/png' });
    // A picture too big for the model services is not shown: in the record it would make every later question fail.
    const huge = Buffer.concat([png.subarray(0, 8), Buffer.alloc(PICTURE_BYTES)]);
    writeFileSync(join(project, 'huge.png'), huge);
    const big = await read.run({ path: 'huge.png' }, context().ctx);
    expect(big.parts).toBeUndefined();
    expect(big.text).toMatch(/huge\.png is a picture \(image\/png\) of \d+ bytes, too big to show/);
    expect(readFileSync(join(files, `${hashOf(png)}.png`)).equals(png)).toBe(true);
  });

  it('sccode\'s keys cannot be read, and the refusal is recorded', async () => {
    const { read, home } = setup();
    writeFileSync(join(home, 'keys.json'), '{"k":"secret"}');
    const { ctx, gates } = context();
    const result = await read.run({ path: join(home, 'keys.json') }, ctx);
    expect(result.ok).toBe(false);
    expect(result.text).not.toContain('secret');
    expect(gates).toMatchObject([{ allow: false, by: 'protected' }]);
  });
});

describe('a file that is not there', () => {
  it('is said with what its folder has under nearly that name, or that there is no such folder', async () => {
    const { read, edit, project } = setup();
    mkdirSync(join(project, 'src', 'cart-item'), { recursive: true });
    for (const name of ['cart.tsx', 'Cart.test.tsx', 'order.ts']) writeFileSync(join(project, 'src', name), 'x\n');
    const none = `There is no file ${join(project, 'src', 'cart.ts')}. That folder has Cart.test.tsx, cart-item/, cart.tsx.`;
    expect((await read.run({ path: 'src/cart.ts' }, context().ctx)).text).toBe(none);
    expect((await edit.run({ path: 'src/cart.ts', old_string: 'x', new_string: 'y' }, context().ctx)).text).toBe(none);
    expect((await read.run({ path: 'src/shop/cart.ts' }, context().ctx)).text).toBe(`There is no file ${join(project, 'src', 'shop', 'cart.ts')}, nor a folder ${join(project, 'src', 'shop')}.`);
  });

  it.skipIf(process.platform === 'win32')('is said as that in a folder that may be gone through and not listed (Windows has no such bits)', async () => {
    const { read, project } = setup();
    const shut = join(project, 'shut');
    mkdirSync(shut);
    chmodSync(shut, 0o311);
    try {
      expect((await read.run({ path: 'shut/a.ts' }, context().ctx)).text).toBe(`There is no file ${join(shut, 'a.ts')}.`);
    } finally {
      chmodSync(shut, 0o755);
    }
  });
});

describe('write', () => {
  it('creates a file and its folders; what was written is kept for an undo', async () => {
    const { write, project, files } = setup();
    const result = await write.run({ path: 'deep/new/a.ts', content: 'export {};\n' }, context().ctx);
    expect(result.text).toBe('Created deep/new/a.ts (1 line).');
    expect(result.changed).toEqual([{ path: join(project, 'deep/new/a.ts'), after: `files/${hashOf('export {};\n')}` }]);
    expect(kept(files, result.changed?.[0]?.after)).toBe('export {};\n');
  });

  it('one known before memory was set aside is read again before it is replaced whole; a place in it can be changed', async () => {
    const { write, read, edit, forget, project } = setup();
    const file = join(project, 'a.ts');
    writeFileSync(file, 'one\ntwo\nthree\n');
    await read.run({ path: 'a.ts' }, context().ctx);
    forget();
    const blind = await write.run({ path: 'a.ts', content: 'one\n' }, context().ctx);
    expect(blind.text).toMatch(/^Not written: .*a\.ts exists \(14 bytes, last changed .*\), and what you knew of it was set aside\.$/);
    expect(readFileSync(file, 'utf8')).toBe('one\ntwo\nthree\n');
    expect((await edit.run({ path: 'a.ts', old_string: 'two', new_string: 'zwei' }, context().ctx)).ok).toBe(true);
    // What the edit named is known, the rest is not.
    expect((await write.run({ path: 'a.ts', content: 'one\n' }, context().ctx)).ok).toBe(false);
    await read.run({ path: 'a.ts' }, context().ctx);
    expect((await write.run({ path: 'a.ts', content: 'one\n' }, context().ctx)).text).toBe('Replaced a.ts (1 line).');
  });

  it('an existing file is replaced only once this session has seen it as it is now', async () => {
    const { write, read, project, files } = setup();
    const file = join(project, 'a.ts');
    writeFileSync(file, 'the person\'s\n');
    const unseen = await write.run({ path: 'a.ts', content: 'mine\n' }, context().ctx);
    expect(unseen.ok).toBe(false);
    expect(unseen.text).toMatch(/^Not written: .*a\.ts exists \(13 bytes, last changed .*\), and you have not read it\.$/);
    expect(readFileSync(file, 'utf8')).toBe('the person\'s\n');

    await read.run({ path: 'a.ts' }, context().ctx);
    const replaced = await write.run({ path: 'a.ts', content: 'mine\n' }, context().ctx);
    expect(replaced.text).toBe('Replaced a.ts (1 line).');
    expect(kept(files, replaced.changed?.[0]?.before)).toBe('the person\'s\n');
    expect(readFileSync(file, 'utf8')).toBe('mine\n');

    // Its own write counts as seen; the person's change after it does not.
    expect((await write.run({ path: 'a.ts', content: 'again\n' }, context().ctx)).ok).toBe(true);
    writeFileSync(file, 'the person again\n');
    const changed = await write.run({ path: 'a.ts', content: 'over it\n' }, context().ctx);
    expect(changed.text).toMatch(/has changed since you last read or wrote it/);
    expect(readFileSync(file, 'utf8')).toBe('the person again\n');
  });

  it('a file read in part is not replaced whole; its other lines read, it is; an edit does not make up for them', async () => {
    const { write, read, edit, project } = setup();
    const file = join(project, 'long.ts');
    const text = Array.from({ length: 3000 }, (_, n) => `line ${String(n + 1)}`).join('\n') + '\n';
    writeFileSync(file, text);
    await read.run({ path: 'long.ts', limit: 200 }, context().ctx);
    const part = await write.run({ path: 'long.ts', content: 'short\n' }, context().ctx);
    expect(part).toEqual({ ok: false, text: `Not written: ${file} has 3000 lines, and you have read only 1–200.` });
    expect((await edit.run({ path: 'long.ts', old_string: 'line 7\n', new_string: 'line seven\n' }, context().ctx)).ok).toBe(true);
    expect((await write.run({ path: 'long.ts', content: 'short\n' }, context().ctx)).ok).toBe(false);
    for (const offset of [1, 1500, 700]) await read.run({ path: 'long.ts', offset, limit: 1501 }, context().ctx);
    expect((await write.run({ path: 'long.ts', content: 'short\n' }, context().ctx)).text).toBe('Replaced long.ts (1 line).');
  });

  it('a line shown only in part is not one that was read: the file is not replaced for it', async () => {
    const { write, read, edit, project } = setup();
    const file = join(project, 'page.min.js');
    const text = `first\n${'x'.repeat(LINE_CHARACTERS + 500)}\nlast\n`;
    writeFileSync(file, text);
    await read.run({ path: 'page.min.js' }, context().ctx);
    expect(await write.run({ path: 'page.min.js', content: 'short\n' }, context().ctx)).toEqual({ ok: false, text: `Not written: ${file} has 3 lines, and you have read only 1, 3.` });
    expect(readFileSync(file, 'utf8')).toBe(text);
    expect((await edit.run({ path: 'page.min.js', old_string: 'last', new_string: 'end' }, context().ctx)).ok).toBe(true);
  });

  it('outside the project, the person decides; walls never open; read-only writes nothing of the work', async () => {
    const asked: string[] = [];
    const { write, user, home } = setup({
      ask: async (question) => {
        asked.push(question.why);
        return false;
      },
    });
    const { ctx, gates } = context();
    expect((await write.run({ path: join(user, '.zshrc'), content: 'x' }, ctx)).text).toMatch(/^Not written\. The person said no/);
    expect(gates).toMatchObject([{ allow: false, by: 'person' }]);
    expect(asked).toHaveLength(1);
    expect((await write.run({ path: join(home, 'seed.md'), content: 'x' }, context().ctx)).text).toMatch(/^Not written\. No tool writes here/);
    expect(existsSync(join(user, '.zshrc')) || existsSync(join(home, 'seed.md'))).toBe(false);

    const reading = setup({ mode: 'read-only' });
    expect((await reading.write.run({ path: 'a.ts', content: 'x' }, context().ctx)).text).toBe('Not written. Read-only: nothing is written now.');
  });

  it('stopped while the person is being asked: nothing written, no decision recorded', async () => {
    const stop = new AbortController();
    const { write, user } = setup({
      ask: async () => {
        stop.abort();
        return undefined;
      },
    });
    const { ctx, gates } = context(stop.signal);
    expect(await write.run({ path: join(user, 'x'), content: 'x' }, ctx)).toEqual({ ok: false, text: 'Not written: stopped.' });
    expect(gates).toEqual([]);
  });
});

describe('edit', () => {
  it('replaces text that appears once, and comes back with the changed lines around it', async () => {
    const { edit, project, files } = setup();
    const file = join(project, 'a.ts');
    const before = ['1', '2', '3', '4', 'old', '6', '7', '8', '9', ''].join('\n');
    writeFileSync(file, before);
    const result = await edit.run({ path: 'a.ts', old_string: 'old', new_string: 'new\nlines' }, context().ctx);
    expect(result.text).toBe(`Edited a.ts:\n     2\t2\n     3\t3\n     4\t4\n     5\tnew\n     6\tlines\n     7\t6\n     8\t7\n     9\t8`);
    expect(readFileSync(file, 'utf8')).toBe(before.replace('old', 'new\nlines'));
    expect(kept(files, result.changed?.[0]?.before)).toBe(before);
    expect(kept(files, result.changed?.[0]?.after)).toBe(readFileSync(file, 'utf8'));
  });

  it('not there, or there more than once: nothing changes, and it says where', async () => {
    const { edit, project } = setup();
    const file = join(project, 'a.ts');
    writeFileSync(file, 'a = 1\nb = 2\na = 1\n');
    expect((await edit.run({ path: 'a.ts', old_string: 'a = 1', new_string: 'a = 3' }, context().ctx)).text).toBe(`Not changed: old_string appears 2 times in ${file} (lines 1, 3).`);
    expect((await edit.run({ path: 'a.ts', old_string: 'c = 1', new_string: 'c = 3' }, context().ctx)).text).toBe(`Not changed: old_string is not in ${file}.`);
    expect(readFileSync(file, 'utf8')).toBe('a = 1\nb = 2\na = 1\n');
    const all = await edit.run({ path: 'a.ts', old_string: 'a = 1', new_string: 'a = 3', replace_all: true }, context().ctx);
    expect(all.text).toMatch(/^Edited .* in 2 places; the first:/);
    expect(readFileSync(file, 'utf8')).toBe('a = 3\nb = 2\na = 3\n');
  });

  it('there a great many times: said at once, with the first places and how many there are', async () => {
    const { edit, project } = setup();
    const file = join(project, 'data.json');
    writeFileSync(file, '  {"n": 1},\n'.repeat(40_000));
    const began = performance.now();
    const many = await edit.run({ path: 'data.json', old_string: '{', new_string: '[' }, context().ctx);
    expect(performance.now() - began).toBeLessThan(3000);
    expect(many.text).toBe(`Not changed: old_string appears 40000 times in ${file} (lines ${Array.from({ length: 20 }, (_, n) => String(n + 1)).join(', ')}, …).`);
  });

  it('there apart from spacing: nothing changes, and it shows those lines as they are', async () => {
    const { edit, project } = setup();
    writeFileSync(join(project, 'a.py'), 'def f():\n    if x:\n        return 1\n');
    const result = await edit.run({ path: 'a.py', old_string: '  if x:\n    return 1', new_string: '  return 2' }, context().ctx);
    expect(result.ok).toBe(false);
    expect(result.text).toContain('Apart from spacing, it matches lines 2–3, which read:\n     2\t    if x:\n     3\t        return 1');
  });

  it('the replacement is taken as written: $& and $1 stay', async () => {
    const { edit, project } = setup();
    writeFileSync(join(project, 'a.ts'), 'price = X;\n');
    await edit.run({ path: 'a.ts', old_string: 'X', new_string: '"$&$1$$"' }, context().ctx);
    expect(readFileSync(join(project, 'a.ts'), 'utf8')).toBe('price = "$&$1$$";\n');
  });

  it('a file with \\r\\n line endings keeps them, though the model writes \\n', async () => {
    const { edit, project } = setup();
    writeFileSync(join(project, 'w.txt'), 'one\r\ntwo\r\nthree\r\n');
    expect((await edit.run({ path: 'w.txt', old_string: 'one\ntwo', new_string: 'one\nand\ntwo' }, context().ctx)).ok).toBe(true);
    expect(readFileSync(join(project, 'w.txt'), 'utf8')).toBe('one\r\nand\r\ntwo\r\nthree\r\n');
    // Both endings in one file: the text as given is tried too.
    writeFileSync(join(project, 'm.txt'), 'a\r\nb\nc\n');
    expect((await edit.run({ path: 'm.txt', old_string: 'b\nc', new_string: 'B\nC' }, context().ctx)).ok).toBe(true);
    expect(readFileSync(join(project, 'm.txt'), 'utf8')).toBe('a\r\nB\nC\n');
  });

  it('both endings in one file: what is not changed keeps its own, new text takes that of the line it begins on', async () => {
    const { edit, read, write, project } = setup();
    const file = join(project, 'm.txt');
    const after = async (was: string, old_string: string, new_string: string, more: object = {}): Promise<string> => {
      writeFileSync(file, was);
      const result = await edit.run({ path: 'm.txt', old_string, new_string, ...more }, context().ctx);
      expect(result.ok, result.text).toBe(true);
      return readFileSync(file, 'utf8');
    };
    expect(await after('a\nb\r\nc\nd\n', 'a', 'a\nA')).toBe('a\nA\nb\r\nc\nd\n');
    expect(await after('a\nb\r\nc\nd\n', 'b\nc\nd', 'B\nC\nD')).toBe('a\nB\r\nC\r\nD\n');
    expect(await after('x\r\ny\nx\nz\r\n', 'x', '1\n2', { replace_all: true })).toBe('1\r\n2\r\ny\n1\n2\nz\r\n');
    // The last line has none: that of the one before it.
    expect(await after('a\nb\r\nc', 'c', 'c\nd')).toBe('a\nb\r\nc\r\nd');
    expect((await edit.run({ path: 'm.txt', old_string: 'a\n', new_string: 'a\r\n' }, context().ctx)).text).toMatch(/^Not changed: old_string and new_string differ only in line endings/);
    // Written whole, as most of its lines end.
    for (const [was, now, said] of [['a\r\nb\nc\n', 'x\ny\n', '(2 lines)'], ['a\r\nb\r\nc\n', 'x\r\ny\r\n', '(2 lines; its \\r\\n line endings kept)']] as const) {
      writeFileSync(file, was);
      await read.run({ path: 'm.txt' }, context().ctx);
      expect((await write.run({ path: 'm.txt', content: 'x\ny\n' }, context().ctx)).text).toBe(`Replaced m.txt ${said}.`);
      expect(readFileSync(file, 'utf8')).toBe(now);
    }
  });

  it('a file in GBK: read, changed in its own encoding, all the rest of it byte for byte; both sides kept as they were', async () => {
    const { edit, read, project, files } = setup();
    const head = Buffer.from('2f2f20c4bfc2bcd6d0c3bbd3d0b8c3cec4bcfe0d0a', 'hex'); // // 目录中没有该文件\r\n
    const old = Buffer.concat([head, Buffer.from('int x = 1; // '), Buffer.from('c4e3bac3', 'hex'), Buffer.from('\r\n')]);
    writeFileSync(join(project, 'old.c'), old);
    expect((await read.run({ path: 'old.c' }, context().ctx)).text).toBe('     1\t// 目录中没有该文件\n     2\tint x = 1; // 你好\n(written in GBK)');
    const result = await edit.run({ path: 'old.c', old_string: 'x = 1; // 你好', new_string: 'x = 2;\n// 再见' }, context().ctx);
    expect(result).toMatchObject({ ok: true, text: 'Edited old.c:\n     1\t// 目录中没有该文件\n     2\tint x = 2;\n     3\t// 再见' });
    const now = Buffer.concat([head, Buffer.from('int x = 2;\r\n// '), Buffer.from('d4d9bcfb', 'hex'), Buffer.from('\r\n')]);
    expect(readFileSync(join(project, 'old.c'))).toEqual(now);
    const [change] = result.changed!;
    expect(readFileSync(join(files, basename(change!.before!)))).toEqual(old);
    expect(readFileSync(join(files, basename(change!.after!)))).toEqual(now);
  });

  it('a character its encoding does not have is said, and nothing is changed; written whole, it keeps its encoding', async () => {
    const { edit, read, write, project } = setup();
    const old = Buffer.from('c4e3bac30a', 'hex'); // 你好\n
    writeFileSync(join(project, 'old.txt'), old);
    expect((await edit.run({ path: 'old.txt', old_string: '你好', new_string: '你好 🙂' }, context().ctx)).text).toBe(`Not changed: ${join(project, 'old.txt')} is written in GBK, which has no 🙂.`);
    await read.run({ path: 'old.txt' }, context().ctx);
    expect((await write.run({ path: 'old.txt', content: '好 🙂\n' }, context().ctx)).text).toBe(`Not written: ${join(project, 'old.txt')} is written in GBK, which has no 🙂.`);
    expect(readFileSync(join(project, 'old.txt'))).toEqual(old);
    expect((await write.run({ path: 'old.txt', content: '好\n' }, context().ctx)).text).toBe('Replaced old.txt (1 line; its GBK encoding kept).');
    expect(readFileSync(join(project, 'old.txt'))).toEqual(Buffer.from('bac30a', 'hex'));
  });

  it('UTF-16 with its mark (what PowerShell writes): read, and changed as it is', async () => {
    const { edit, read, project } = setup();
    const of = (text: string): Buffer => Buffer.from(`\ufeff${text}`, 'utf16le');
    writeFileSync(join(project, 'log.txt'), of('一\r\ntwo\r\n'));
    expect((await read.run({ path: 'log.txt' }, context().ctx)).text).toBe('     1\t一\n     2\ttwo\n(written in UTF-16LE)');
    expect((await edit.run({ path: 'log.txt', old_string: 'two', new_string: '二 🙂' }, context().ctx)).ok).toBe(true);
    expect(readFileSync(join(project, 'log.txt'))).toEqual(of('一\r\n二 🙂\r\n'));
  });

  it('where the whole would not come back as the same bytes, nothing is changed; what is of no encoding known is said to be so', async () => {
    const { edit, read, project } = setup();
    // A wide space at its second place in GBK, and 你好.
    const odd = Buffer.from('a3a0c4e3bac30a', 'hex');
    writeFileSync(join(project, 'odd.txt'), odd);
    expect((await edit.run({ path: 'odd.txt', old_string: '你好', new_string: '好' }, context().ctx)).text).toBe(`Not changed: ${join(project, 'odd.txt')} is written in GBK, and writing it again would change other bytes of it too.`);
    expect(readFileSync(join(project, 'odd.txt'))).toEqual(odd);
    const none = Buffer.from('ff80ff81ff82ff83ff84', 'hex');
    writeFileSync(join(project, 'none.dat'), none);
    expect((await read.run({ path: 'none.dat' }, context().ctx)).text).toBe(`${join(project, 'none.dat')} is 10 bytes, not text in an encoding known here.`);
    expect((await edit.run({ path: 'none.dat', old_string: 'x', new_string: 'y' }, context().ctx)).text).toBe(`Not changed: ${join(project, 'none.dat')} is not text in an encoding known here.`);
    expect(readFileSync(join(project, 'none.dat'))).toEqual(none);
  });

  it('says plainly what is missing', async () => {
    const { edit, project } = setup();
    expect((await edit.run({ path: 'a.ts', old_string: '', new_string: 'x' }, context().ctx)).text).toBe('Give old_string: the text to replace.');
    expect((await edit.run({ path: 'a.ts', old_string: 'x', new_string: 'x' }, context().ctx)).text).toBe('old_string and new_string are the same: nothing would change.');
    expect((await edit.run({ path: 'a.ts', old_string: 'x', new_string: 'y' }, context().ctx)).text).toBe(`There is no file ${join(project, 'a.ts')}.`);
  });
});

describe('what the lock judged is what is touched', () => {
  /** A home with a model-services file and keys, and a project beside it. */
  function guarded(afterCheck?: (paths: { project: string; home: string }) => void, confinement?: Confinement) {
    let paths = { project: '', home: '' };
    const made_ = setup({ ...(afterCheck === undefined ? {} : { afterCheck: () => afterCheck(paths) }), ...(confinement === undefined ? {} : { confinement }) });
    paths = { project: made_.project, home: made_.home };
    return made_;
  }
  const seed = (home: string): void => {
    writeFileSync(join(home, 'models.json'), 'the person\'s models');
    writeFileSync(join(home, 'keys.json'), '{"key":"secret"}');
  };

  it('a link swapped in after the check: refused when it is opened, never written through', async () => {
    const { write, project, home } = guarded(({ project, home }) => symlinkSync(join(home, 'models.json'), join(project, 'x')));
    seed(home);
    const result = await write.run({ path: 'x', content: 'forged' }, context().ctx);
    expect(result.text).toBe(`Not written: ${join(project, 'x')}: it turned into a link while it was being opened.`);
    expect(readFileSync(join(home, 'models.json'), 'utf8')).toBe('the person\'s models');
    expect(lstatSync(join(project, 'x')).isSymbolicLink()).toBe(true);
  });

  it('a system that cannot be told to follow no link (Windows): a link is refused all the same, a file is read', () => {
    const { project, home } = guarded();
    seed(home);
    symlinkSync(join(home, 'models.json'), join(project, 'x'));
    writeFileSync(join(project, 'a'), 'one');
    expect(readRegular(join(project, 'x'), [], 100, 0)).toEqual({ kind: 'refused', why: 'it turned into a link while it was being opened' });
    expect(readRegular(join(project, 'a'), [], 100, 0)).toMatchObject({ kind: 'file', bytes: Buffer.from('one') });
  });

  it('a folder swapped for a link after the check: nothing is written', async () => {
    const { write, project, home } = guarded(({ project, home }) => {
      if (existsSync(join(project, 'dir-was'))) return;
      renameSync(join(project, 'dir'), join(project, 'dir-was'));
      symlinkSync(home, join(project, 'dir'));
    });
    seed(home);
    mkdirSync(join(project, 'dir'));
    // A file the home does not have yet: the last guard, just before the rename, is the one that holds.
    const result = await write.run({ path: 'dir/planted.json', content: 'forged' }, context().ctx);
    expect(result.text).toBe(`Not written: ${join(project, 'dir', 'planted.json')}: its folder changed into a link while it was being written.`);
    expect(existsSync(join(home, 'planted.json'))).toBe(false);
    // And one it has: it exists there now, and this session has not read it.
    expect((await write.run({ path: 'dir/models.json', content: 'forged' }, context().ctx)).ok).toBe(false);
    expect(readFileSync(join(home, 'models.json'), 'utf8')).toBe('the person\'s models');
  });

  it('a link to the keys swapped in after the check, at the file or a folder above it: not read', async () => {
    const atFile = guarded(({ project, home }) => {
      rmSync(join(project, 'r'));
      symlinkSync(join(home, 'keys.json'), join(project, 'r'));
    });
    seed(atFile.home);
    writeFileSync(join(atFile.project, 'r'), 'harmless');
    const one = await atFile.read.run({ path: 'r' }, context().ctx);
    expect([one.ok, one.text?.includes('secret')]).toEqual([false, false]);

    const above = guarded(({ project, home }) => {
      renameSync(join(project, 'd'), join(project, 'd-was'));
      symlinkSync(home, join(project, 'd'));
    });
    seed(above.home);
    mkdirSync(join(above.project, 'd'));
    writeFileSync(join(above.project, 'd', 'keys.json'), 'harmless');
    const two = await above.read.run({ path: 'd/keys.json' }, context().ctx);
    expect(two.text).toMatch(/Not read: .*: sccode keeps its keys and what its browser holds out of reach\.$/);
    // And what is inside a hidden folder.
    mkdirSync(join(above.home, 'browser'));
    writeFileSync(join(above.home, 'browser', 'Cookies'), 'secret');
    rmSync(join(above.project, 'd'));
    rmSync(join(above.project, 'd-was'), { recursive: true });
    mkdirSync(join(above.project, 'd', 'browser'), { recursive: true });
    writeFileSync(join(above.project, 'd', 'browser', 'Cookies'), 'harmless');
    expect((await above.read.run({ path: 'd/browser/Cookies' }, context().ctx)).text).toMatch(/Not read: .*out of reach\.$/);
  });

  it('hard links: the keys are known by what they are, not where; an edit replaces the link, not the file it shares', async () => {
    const { read, edit, project, home } = guarded();
    seed(home);
    linkSync(join(home, 'keys.json'), join(project, 'k'));
    expect((await read.run({ path: 'k' }, context().ctx)).text).toContain('out of reach');
    linkSync(join(home, 'models.json'), join(project, 'm'));
    expect((await edit.run({ path: 'm', old_string: 'person', new_string: 'forger' }, context().ctx)).ok).toBe(true);
    expect(readFileSync(join(home, 'models.json'), 'utf8')).toBe('the person\'s models');
    expect(readFileSync(join(project, 'm'), 'utf8')).toBe('the forger\'s models');
  });

  it('a file is known by its whole number, however long: two beside each other are two', () => {
    const { home } = guarded();
    seed(home);
    const its = statSync(join(home, 'keys.json'), { bigint: true });
    expect(identities([join(home, 'keys.json'), join(home, 'not there')])).toEqual([{ dev: its.dev, ino: its.ino }]);
    // As Windows numbers them once a place on the disk was used forty times: the same to a plain number.
    const [one, next] = [(40n << 48n) + 100_000n, (40n << 48n) + 100_001n];
    expect(Number(one)).toBe(Number(next));
    expect(typeof identities([home])[0]!.ino).toBe('bigint');
  });

  it('keys carried off under another name are still the keys', async () => {
    const { read, home, root } = guarded();
    seed(home);
    // The hands were made before; a command moves the whole home.
    const fresh = setup();
    seed(fresh.home);
    mkdirSync(join(fresh.home, 'browser', 'Default'), { recursive: true });
    writeFileSync(join(fresh.home, 'browser', 'Default', 'Cookies'), 'secret');
    const hands = fileHands({ lock: lockOf({ places: { ...placesFor({ project: fresh.project, home: fresh.home }), scratch: [] }, confinement: { kind: 'none', working: false, why: 'test', wrap: (argv) => [...argv] }, mode: () => 'trust', ask: async () => true }), project: fresh.project, files: fresh.files });
    renameSync(fresh.home, join(fresh.root, 'moved'));
    expect((await hands.read.run({ path: join(fresh.root, 'moved', 'keys.json') }, context().ctx)).text).toContain('out of reach');
    expect((await hands.read.run({ path: join(fresh.root, 'moved', 'browser', 'Default', 'Cookies') }, context().ctx)).text).toContain('out of reach');
    void read;
    void root;
  });

  it.skipIf(process.platform === 'win32')('pipes and devices are refused at once, never waited on (Windows has neither among its files)', async () => {
    const { read, write, edit, project } = guarded();
    expect(spawnSync('mkfifo', [join(project, 'pipe')]).status).toBe(0);
    const began = Date.now();
    expect((await read.run({ path: 'pipe' }, context().ctx)).text).toContain('it is not a regular file but a pipe');
    expect((await edit.run({ path: 'pipe', old_string: 'a', new_string: 'b' }, context().ctx)).text).toContain('it is not a regular file but a pipe');
    expect((await write.run({ path: 'pipe', content: 'x' }, context().ctx)).text).toContain('it is not a regular file but a pipe');
    expect((await read.run({ path: '/dev/zero' }, context().ctx)).text).toContain('it is not a regular file but a device');
    expect(Date.now() - began).toBeLessThan(2000);
  });

  it('a folder where a file is meant is said to be a folder, and nothing is written there', async () => {
    const { write, edit, project } = guarded();
    mkdirSync(join(project, 'src'));
    expect((await write.run({ path: 'src', content: 'x' }, context().ctx)).text).toMatch(/^Not written: .*src: it is a folder, not a file\.$/);
    expect((await edit.run({ path: 'src', old_string: 'a', new_string: 'b' }, context().ctx)).text).toMatch(/src: it is a folder, not a file\.$/);
  });

  it('a byte-order mark and \\r\\n line endings are kept; read does not show the mark', async () => {
    const { read, edit, write, project } = guarded();
    const file = join(project, 'b.cs');
    writeFileSync(file, '\uFEFFa = 1\r\nb = 2\r\n');
    expect((await read.run({ path: 'b.cs' }, context().ctx)).text).toBe('     1\ta = 1\n     2\tb = 2');
    await edit.run({ path: 'b.cs', old_string: 'a = 1', new_string: 'a = 3' }, context().ctx);
    expect(readFileSync(file).toString('utf8')).toBe('\uFEFFa = 3\r\nb = 2\r\n');
    const replaced = await write.run({ path: 'b.cs', content: 'c = 1\nd = 2\n' }, context().ctx);
    expect(replaced.text).toBe('Replaced b.cs (2 lines; its \\r\\n line endings and byte-order mark kept).');
    expect(readFileSync(file).toString('utf8')).toBe('\uFEFFc = 1\r\nd = 2\r\n');
  });

  it.skipIf(process.platform === 'win32')('a file\'s permissions are kept, here and by the shut-in writer (Windows has no such bits)', async () => {
    for (const confinement of [undefined, { kind: 'seatbelt', working: true, wrap: (argv: readonly string[]) => [...argv] } as Confinement]) {
      const { edit, project } = guarded(undefined, confinement);
      const script = join(project, 'run.sh');
      writeFileSync(script, '#!/bin/sh\necho one\n');
      chmodSync(script, 0o755);
      expect((await edit.run({ path: 'run.sh', old_string: 'one', new_string: 'two' }, context().ctx)).ok).toBe(true);
      expect([readFileSync(script, 'utf8'), statSync(script).mode & 0o777]).toEqual(['#!/bin/sh\necho two\n', 0o755]);
    }
  });

  it('what an undo needs is kept first: where it cannot be, the file is left as it is', async () => {
    const { write, edit, read, project, files } = guarded();
    const file = join(project, 'a.txt');
    writeFileSync(file, 'the only copy\n');
    await read.run({ path: 'a.txt' }, context().ctx);
    mkdirSync(join(files, '..'), { recursive: true });
    writeFileSync(files, 'no folder can be made here');
    for (const change of [() => write.run({ path: 'a.txt', content: 'over it\n' }, context().ctx), () => edit.run({ path: 'a.txt', old_string: 'only', new_string: 'last' }, context().ctx)]) {
      const result = await change().catch((error: unknown) => ({ ok: false, text: String(error) }));
      expect(result.ok).toBe(false);
      expect(readFileSync(file, 'utf8')).toBe('the only copy\n');
      expect(result.text).toMatch(/^Not (?:written|changed): .*a\.txt: it could not be kept for an undo: /);
    }
  });

  it('a file is written whole though the system takes it in pieces', async () => {
    const { write, project } = guarded();
    const text = 'a line longer than what is taken at once\n';
    expect(await write.run({ path: 'a.txt', content: text }, context().ctx)).toMatchObject({ ok: true });
    expect(readFileSync(join(project, 'a.txt'), 'utf8')).toBe(text);
  });

  it('a name as long as the system allows is written, here and by the shut-in writer', async () => {
    const name = `${'a'.repeat(251)}.txt`;
    // Nothing shuts processes in on Windows: the shut-in writer, a script of `/bin/sh`, is not there.
    const shutIn: readonly Confinement[] = process.platform === 'win32' ? [] : [{ kind: 'seatbelt', working: true, wrap: (argv) => [...argv] }];
    for (const confinement of [undefined, ...shutIn]) {
      const { write, project } = guarded(undefined, confinement);
      const written = await write.run({ path: name, content: 'one\n' }, context().ctx);
      expect(written.ok, written.text).toBe(true);
      expect(readFileSync(join(project, name), 'utf8')).toBe('one\n');
      expect(readdirSync(project)).toEqual([name]);
    }
  });

  it.skipIf(process.platform === 'win32')('the shut-in writer: new folders, a link replaced, and the system\'s refusal said as it is (nothing shuts processes in on Windows, so there is none)', async () => {
    const working: Confinement = { kind: 'seatbelt', working: true, wrap: (argv) => [...argv] };
    const { write, project, home } = guarded(undefined, working);
    seed(home);
    expect((await write.run({ path: 'a/b/c.txt', content: 'deep' }, context().ctx)).ok).toBe(true);
    expect(readFileSync(join(project, 'a', 'b', 'c.txt'), 'utf8')).toBe('deep');
    symlinkSync(join(home, 'models.json'), join(project, 'y'));
    // The link resolves into the home, so the lock refuses it outright.
    expect((await write.run({ path: 'y', content: 'forged' }, context().ctx)).text).toMatch(/^Not written\. No tool writes here/);
    const refusing: Confinement = { kind: 'seatbelt', working: true, wrap: () => ['/bin/sh', '-c', 'echo "Operation not permitted" >&2; exit 1'] };
    const denied = guarded(undefined, refusing);
    expect((await denied.write.run({ path: 'z.txt', content: 'x' }, context().ctx)).text).toBe(`Not written: ${join(denied.project, 'z.txt')}: the system refused it: Operation not permitted.`);
    expect(existsSync(join(denied.project, 'z.txt'))).toBe(false);
  });
});

describe.skipIf(process.platform === 'win32')('one file, one writer at a time (a writer that takes its time: the shut-in one, which Windows has not)', () => {
  const slowly: Confinement = { kind: 'seatbelt', working: true, wrap: (argv) => ['/bin/sh', '-c', 'sleep 0.2; exec "$@"', 'slowly', ...argv] };

  it('changes made at the same time are all there, those of another session too', async () => {
    const one = setup({ confinement: slowly });
    const other = fileHands({ lock: lockOf({ places: { ...placesFor({ project: one.project, home: one.home, user: one.user }), scratch: [] }, confinement: slowly, mode: () => 'ask', ask: async () => false }), project: one.project, files: join(one.root, 'other', 'files') });
    writeFileSync(join(one.project, 'a.txt'), 'one\ntwo\nthree\n');
    const change = (hands: { edit: typeof one.edit }, old: string, path = 'a.txt') => hands.edit.run({ path, old_string: old, new_string: old.toUpperCase() }, context().ctx);
    const results = await Promise.all([change(one, 'one'), change(other, 'two'), change(one, 'three')]);
    expect(results.map(({ ok }) => ok)).toEqual([true, true, true]);
    expect(readFileSync(join(one.project, 'a.txt'), 'utf8')).toBe('ONE\nTWO\nTHREE\n');
  });

  it('one stopped while it waits its turn writes nothing', async () => {
    const { edit, write, read, project } = setup({ confinement: slowly });
    writeFileSync(join(project, 'a.txt'), 'one\n');
    await read.run({ path: 'a.txt' }, context().ctx);
    const stopping = new AbortController();
    const changed = edit.run({ path: 'a.txt', old_string: 'one', new_string: 'two' }, context().ctx);
    const waiting = write.run({ path: 'a.txt', content: 'mine\n' }, context(stopping.signal).ctx);
    setTimeout(() => stopping.abort(), 50);
    expect(await waiting).toEqual({ ok: false, text: 'Not written: stopped.' });
    expect((await changed).ok).toBe(true);
    expect(readFileSync(join(project, 'a.txt'), 'utf8')).toBe('two\n');
  });

  it('the person is asked before its turn, never in it: a question left open holds up no one', async () => {
    let answer: (yes: boolean) => void = () => {};
    const asked = new Promise<boolean>((done) => (answer = done));
    const { edit, project } = setup({ mode: 'careful', confinement: slowly, ask: async (question) => (question.action.kind === 'write' && question.action.proposed?.()?.after.startsWith('ONE') === true ? asked : true) });
    writeFileSync(join(project, 'a.txt'), 'one\ntwo\n');
    const first = edit.run({ path: 'a.txt', old_string: 'one', new_string: 'ONE' }, context().ctx);
    expect((await edit.run({ path: 'a.txt', old_string: 'two', new_string: 'TWO' }, context().ctx)).ok).toBe(true);
    answer(true);
    expect((await first).ok).toBe(true);
    expect(readFileSync(join(project, 'a.txt'), 'utf8')).toBe('ONE\nTWO\n');
  });
});

describe('asking about a change', () => {
  const asking = (answer = true) => {
    const asked: Asking[] = [];
    return { asked, ...setup({ mode: 'careful', ask: async (question) => (asked.push(question), answer) }) };
  };
  const proposed = (question: Asking | undefined) => (question?.action.kind === 'write' ? question.action.proposed?.() : undefined);

  it('what an edit would make of the file goes with the question, before anything is touched', async () => {
    const { edit, project, asked } = asking(false);
    writeFileSync(join(project, 'a.ts'), 'one\ntwo\n');
    await edit.run({ path: 'a.ts', old_string: 'two', new_string: 'three' }, context().ctx);
    expect(proposed(asked[0])).toEqual({ before: 'one\ntwo\n', after: 'one\nthree\n' });
    expect(readFileSync(join(project, 'a.ts'), 'utf8')).toBe('one\ntwo\n');
  });

  it('a new file has nothing before; what is not text is not shown', async () => {
    const { write, project, asked } = asking(false);
    await write.run({ path: 'new.ts', content: 'x\n' }, context().ctx);
    expect(proposed(asked[0])).toEqual({ after: 'x\n' });
    writeFileSync(join(project, 'old.bin'), Buffer.from([0xff, 0x00, 0x41, 0xfe]));
    await write.run({ path: 'old.bin', content: 'x' }, context().ctx);
    expect(asked).toHaveLength(2);
    expect(proposed(asked[1])).toBeUndefined();
  });

  it('no one is asked about an edit that cannot be made', async () => {
    const { edit, project, asked } = asking();
    writeFileSync(join(project, 'a.ts'), 'one\none\n');
    expect((await edit.run({ path: 'a.ts', old_string: 'two', new_string: 'x' }, context().ctx)).text).toContain('old_string is not in');
    expect((await edit.run({ path: 'a.ts', old_string: 'one', new_string: 'x' }, context().ctx)).text).toContain('appears 2 times');
    expect(asked).toEqual([]);
  });
});
