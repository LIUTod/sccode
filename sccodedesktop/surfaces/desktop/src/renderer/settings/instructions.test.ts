/** The person's own instructions in the settings: written by themselves when typing rests, never over what another program wrote meanwhile, and nothing typed is lost. */

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import type { Personal } from '@sccode/session/protocol';
import type { Edited } from '@sccode/session/requests/changes';
import { withEnds } from '@sccode/session/textfile';

/** The file as the service has it; its contents stand for their hash. */
const disk = vi.hoisted(() => ({ text: undefined as string | undefined, refuses: undefined as string | undefined, saves: [] as { text: string; was?: string }[], hold: undefined as Promise<void> | undefined }));
const path = '/person/.agents/AGENTS.md';
const personal = (): Personal => ({ path, most: 64_000, ...(disk.text === undefined ? {} : { file: { bytes: disk.text.length, text: disk.text, hash: `#${disk.text}` } }) });
function written({ text, was }: { text: string; was?: string }): Edited {
  if (disk.refuses !== undefined) return { why: 'refused', said: disk.refuses };
  if (disk.text === undefined && was !== undefined) return { why: 'gone' };
  if (disk.text !== undefined && was !== `#${disk.text}`) return { why: 'changed', hash: `#${disk.text}` };
  // As the service writes it: its last line ends as it did; a new file is as it was given.
  disk.text = disk.text === undefined ? text : withEnds(disk.text, text);
  return { hash: `#${disk.text}` };
}
vi.mock('../projectfiles.ts', () => ({ wantFile: () => {}, wroteFile: () => {} }));
vi.mock('../store.ts', () => ({
  actions: {
    done: () => {},
    ask: async ({ save }: { save?: { text: string; was?: string } }) => {
      if (save === undefined) {
        const answer = { ok: true, personal: personal() };
        await disk.hold;
        return answer;
      }
      disk.saves.push(save);
      const edited = written(save);
      await disk.hold;
      return { ok: true, edited, personal: personal() };
    },
  },
}));

const { both, discard, draftOf, look, own, save, standing, textOf, type } = await import('./instructions.ts');
const { putFileDraft } = await import('../filedrafts.ts');

/** What is seen in the field. */
const seen = (): string => textOf(own.get().personal!, draftOf());
const stands = (): string | undefined => ((draft) => (draft === undefined ? undefined : standing(draft, own.get().personal!).is))(draftOf());

beforeEach(async () => {
  vi.useFakeTimers();
  Object.assign(disk, { text: 'one\n', refuses: undefined, saves: [], hold: undefined });
  putFileDraft('', path, undefined);
  own.set({ asked: false, personal: undefined, busy: false, saved: false, failed: undefined });
  await look();
});
afterEach(() => {
  vi.clearAllTimers();
  vi.useRealTimers();
});

describe('the person\'s own instructions', () => {
  it('are written when typing rests, once, over what they were changed from', async () => {
    expect(seen()).toBe('one');
    type('one t');
    await vi.advanceTimersByTimeAsync(500);
    type('one two');
    await vi.advanceTimersByTimeAsync(500);
    expect(disk.saves).toEqual([]);
    expect(seen()).toBe('one two');
    await vi.advanceTimersByTimeAsync(400);
    expect(disk.saves).toEqual([{ text: 'one two', was: '#one\n' }]);
    expect(disk.text).toBe('one two\n');
    expect(own.get()).toMatchObject({ busy: false, saved: true });
    expect(draftOf()).toBeUndefined();
    await vi.advanceTimersByTimeAsync(5000);
    expect(disk.saves).toHaveLength(1);
  });

  it('are said to be saved while the file is as it was written here, not once another program wrote it', async () => {
    type('one two');
    await save();
    await look();
    expect(own.get().saved).toBe(true);
    disk.text = 'theirs\n';
    await look();
    expect([own.get().saved, seen()]).toEqual([false, 'theirs']);
  });

  it('are written at once when the field is left, and not at all when they say what the file does', async () => {
    type('one two');
    await save();
    expect(disk.text).toBe('one two\n');
    type('one two!');
    type('one two');
    await save();
    await vi.advanceTimersByTimeAsync(5000);
    expect(disk.saves).toHaveLength(1);
  });

  it('typed on while they are written: the rest goes over what was written then', async () => {
    let done = (): void => {};
    disk.hold = new Promise((go) => (done = go));
    type('one two');
    const first = save();
    type('one two three');
    await vi.advanceTimersByTimeAsync(1000);
    expect(disk.saves).toHaveLength(1);
    done();
    await first;
    expect(own.get().saved).toBe(false);
    expect(seen()).toBe('one two three');
    await vi.advanceTimersByTimeAsync(1000);
    expect(disk.saves[1]).toEqual({ text: 'one two three', was: '#one two\n' });
    expect(disk.text).toBe('one two three\n');
  });

  it('a word being composed is not written until it is one', async () => {
    type('one jian', true);
    await vi.advanceTimersByTimeAsync(5000);
    expect(disk.saves).toEqual([]);
    type('one 简');
    await vi.advanceTimersByTimeAsync(1000);
    expect(disk.saves).toEqual([{ text: 'one 简', was: '#one\n' }]);
  });

  it('with no such file, one is made that ends its last line; nothing typed, nothing made', async () => {
    disk.text = undefined;
    await look();
    expect(seen()).toBe('');
    type('x');
    type('');
    await vi.advanceTimersByTimeAsync(1000);
    expect(disk.saves).toEqual([]);
    type('Be brief.');
    await vi.advanceTimersByTimeAsync(1000);
    expect(disk.saves).toEqual([{ text: 'Be brief.\n' }]);
    expect(seen()).toBe('Be brief.');
    // Emptied, it stays, empty.
    type('');
    await vi.advanceTimersByTimeAsync(1000);
    expect(disk.text).toBe('');
    type('Again.');
    await vi.advanceTimersByTimeAsync(1000);
    expect(disk.text).toBe('Again.');
  });

  it('a line begun at the end stays begun, whether the file ended its last one or not', async () => {
    for (const had of ['one\n', 'one', '', 'zero\r\none']) {
      disk.text = had;
      await look();
      const before = seen();
      type(`${before}\n`);
      await vi.advanceTimersByTimeAsync(1000);
      expect([had, seen()]).toEqual([had, `${before}\n`]);
      expect(draftOf()).toBeUndefined();
      type(`${before}\ntwo`);
      await vi.advanceTimersByTimeAsync(1000);
      expect(disk.text).toBe(had === '' ? '\ntwo\n' : had === 'zero\r\none' ? 'zero\r\none\r\ntwo\r\n' : 'one\ntwo\n');
    }
  });

  it('a line begun at the end stays begun over the file of another program, and in one that is made again', async () => {
    type('mine\n');
    disk.text = 'theirs';
    await look();
    await save(true);
    expect(seen()).toBe('mine\n');
    disk.text = 'theirs';
    await look();
    type('mine\n');
    disk.text = undefined;
    await look();
    expect(stands()).toBe('gone');
    await save(true);
    expect(seen()).toBe('mine\n');
  });

  it('changed by another program meanwhile: nothing goes over it by itself, and the person chooses', async () => {
    const meet = async (mine: string): Promise<void> => {
      type(mine);
      disk.text = 'theirs\n';
      await vi.advanceTimersByTimeAsync(5000);
      expect(disk.text).toBe('theirs\n');
      expect([stands(), seen()]).toEqual(['moved', mine]);
    };
    await meet('mine');
    await save(true);
    expect(disk.text).toBe('mine\n');
    expect(stands()).toBeUndefined();
    await meet('mine again');
    discard();
    expect(seen()).toBe('theirs');
    expect(disk.text).toBe('theirs\n');
  });

  it('changed elsewhere in it: the two together, at once', async () => {
    disk.text = 'one\ntwo\nthree\n';
    await look();
    type('ONE\ntwo\nthree');
    disk.text = 'one\ntwo\nTHREE\n';
    await look();
    expect(stands()).toBe('moved');
    await both();
    expect(disk.text).toBe('ONE\ntwo\nTHREE\n');
    expect(stands()).toBeUndefined();
  });

  it('taken away meanwhile: not made again by itself, and made as it ended when the person says so', async () => {
    type('mine');
    disk.text = undefined;
    await vi.advanceTimersByTimeAsync(1000);
    expect(disk.text).toBeUndefined();
    expect(stands()).toBe('gone');
    await save(true);
    expect(disk.text).toBe('mine\n');
  });

  it('refused, they say why, stay as typed, and are tried again when something is typed', async () => {
    disk.refuses = 'EACCES: permission denied';
    type('mine');
    await vi.advanceTimersByTimeAsync(5000);
    expect(disk.saves).toHaveLength(1);
    expect(own.get()).toMatchObject({ saved: false, failed: { why: 'refused', said: 'EACCES: permission denied' } });
    expect(seen()).toBe('mine');
    disk.refuses = undefined;
    type('mine too');
    expect(own.get().failed).toBeUndefined();
    await vi.advanceTimersByTimeAsync(1000);
    expect(disk.text).toBe('mine too\n');
  });

  it('left unwritten when the window went, they are there and written when it is looked at again', async () => {
    type('mine');
    own.set({ asked: false, personal: undefined });
    await look();
    expect(seen()).toBe('mine');
    await save();
    expect(disk.text).toBe('mine\n');
    // Written after all: nothing is left to do.
    putFileDraft('', path, { was: '#one\n', base: 'one', text: 'mine', ends: '\n', closed: true });
    await look();
    expect(draftOf()).toBeUndefined();
  });

  it('an answer from before a writing does not say what the file is after it', async () => {
    let done = (): void => {};
    disk.hold = new Promise((go) => (done = go));
    const early = look();
    type('one two');
    const later = save();
    done();
    await Promise.all([early, later]);
    expect(seen()).toBe('one two');
    expect(own.get().personal?.file?.text).toBe('one two\n');
  });
});
