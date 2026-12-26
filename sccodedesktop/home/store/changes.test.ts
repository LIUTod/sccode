/** The history of what grows, read step by step and taken back one change at a time. */

import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { afterAll, describe, expect, it, vi } from 'vitest';

import { atLeast } from '../../limits.ts';
import { openHistory } from './history.ts';
import { openHome } from './home.ts';

// Every change is several git processes: on a computer at work, more than the usual five seconds.
vi.setConfig({ testTimeout: atLeast(30_000) });

const made: string[] = [];
afterAll(() => {
  for (const dir of made) rmSync(dir, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 });
});
function setup() {
  const root = mkdtempSync(join(tmpdir(), 'sccode-history-'));
  made.push(root);
  const home = openHome(join(root, '.sccode'), 'Seed.\n');
  return { home, history: openHistory(home), notes: join(home.notes, 'person.md') };
}

describe('what each change did', () => {
  it('newest first: the lines it put in and took out, by file; names outside ASCII as they are', async () => {
    const { home, history, notes } = setup();
    writeFileSync(notes, '- one\n');
    await history.keep('first');
    writeFileSync(join(home.notes, 'projects', '示例 项目-1a2b3c4d.md'), '- 用 pnpm\n--- a line like a header\n');
    writeFileSync(home.seed, 'Seed, reworded.\nAnd one more.\n');
    await history.keep('second');
    const [second, first] = await history.changes(10);
    expect(second).toMatchObject({ message: 'second' });
    expect(second!.files).toEqual([
      { path: 'notes/projects/示例 项目-1a2b3c4d.md', lines: [{ kind: 'add', text: '- 用 pnpm' }, { kind: 'add', text: '--- a line like a header' }], more: 0 },
      { path: 'seed.md', lines: [{ kind: 'del', text: 'Seed.' }, { kind: 'add', text: 'Seed, reworded.' }, { kind: 'add', text: 'And one more.' }], more: 0 },
    ]);
    expect(first!.files.map((file) => file.path)).toEqual(['notes/person.md']);
    expect((await history.changes(10)).map((change) => change.message)).toEqual(['second', 'first', 'the home as it began']);
  });

  it('a long file is cut, saying how much is left out; one that is not text has no lines', async () => {
    const { home, history } = setup();
    mkdirSync(join(home.skills, 'draw'));
    writeFileSync(join(home.skills, 'draw', 'long.txt'), Array.from({ length: 500 }, (_, n) => `line ${String(n)}`).join('\n'));
    writeFileSync(join(home.skills, 'draw', 'picture.png'), Buffer.from([0, 1, 2, 0, 255, 0]));
    await history.keep('a skill');
    const [change] = await history.changes(1);
    const long = change!.files.find((file) => file.path.endsWith('long.txt'))!;
    expect(long.lines).toHaveLength(200);
    expect(long.more).toBe(300);
    expect(change!.files.find((file) => file.path.endsWith('picture.png'))).toEqual({ path: 'skills/draw/picture.png', lines: [], more: 0, binary: true });
  });
});

describe('taking back one change', () => {
  it('the first one ever does not take the seed with it: the seed as it came is a change of its own', async () => {
    const { home, history, notes } = setup();
    writeFileSync(notes, '- one\n');
    const first = (await history.keep('first note'))!;
    expect(await history.revert(first, 'the person')).toMatchObject({ id: expect.any(String) as unknown });
    expect(readFileSync(home.seed, 'utf8')).toBe('Seed.\n');
  });

  it('a line with others before and after it in the same file goes alone, and comes back', async () => {
    const { history, notes } = setup();
    const ids: string[] = [];
    for (const [at, line] of ['- one', '- two', '- three', '- four'].entries()) {
      writeFileSync(notes, `${['- one', '- two', '- three', '- four'].slice(0, at + 1).join('\n')}\n`);
      ids.push((await history.keep(`note ${line}`))!);
    }
    const back = await history.revert(ids[1]!, 'the person');
    expect(back).toMatchObject({ id: expect.stringMatching(/^[0-9a-f]{40}$/) as unknown });
    expect(readFileSync(notes, 'utf8')).toBe('- one\n- three\n- four\n');
    // The change that took it back says which; taking that one back restores the line.
    const [last] = await history.changes(1);
    expect(last).toMatchObject({ message: 'the person took back: note - two', takesBack: ids[1] });
    expect(await history.revert(last!.id, 'the person')).toMatchObject({ id: expect.any(String) as unknown });
    expect(readFileSync(notes, 'utf8').split('\n').filter((line) => line !== '').sort()).toEqual(['- four', '- one', '- three', '- two']);
  });

  it('the first note of a file goes alone once others follow it, the file staying; and the last one comes back into a file made anew', async () => {
    const { home, history } = setup();
    // A project's notes carry its folder's name, whatever it is written in.
    mkdirSync(join(home.notes, 'projects'), { recursive: true });
    const notes = join(home.notes, 'projects', '示例项目 1-7f3a9c21.md');
    writeFileSync(notes, '- one\n');
    const first = (await history.keep('note one'))!;
    writeFileSync(notes, '- one\n- two\n');
    await history.keep('note two');
    expect(await history.revert(first, 'the person')).toMatchObject({ id: expect.any(String) as unknown });
    expect(readFileSync(notes, 'utf8')).toBe('- two\n');

    // The other way round: the change that took the file away, taken back after a new one was written there.
    rmSync(notes);
    const gone = (await history.keep('all of it forgotten'))!;
    writeFileSync(notes, '- three\n');
    await history.keep('note three');
    expect(await history.revert(gone, 'the person')).toMatchObject({ id: expect.any(String) as unknown });
    expect(readFileSync(notes, 'utf8').split('\n').filter((line) => line !== '').sort()).toEqual(['- three', '- two']);
  });

  it('a line changed since cannot go alone: refused, and nothing is touched', async () => {
    const { history, notes } = setup();
    writeFileSync(notes, '- one\n- two\n');
    const first = (await history.keep('two notes'))!;
    writeFileSync(notes, '- one\n- two, reworded\n');
    await history.keep('reworded');
    expect(await history.revert(first, 'the person')).toEqual({ error: 'a later change touched the same lines; take that one back first' });
    expect(readFileSync(notes, 'utf8')).toBe('- one\n- two, reworded\n');
  });
});
