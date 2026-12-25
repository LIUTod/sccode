/** What is typed into a project's file and saved: the field goes on from where it was, whatever the file's last line is like. */

import { beforeEach, describe, expect, it, vi } from 'vitest';

import { withEnds } from '@sccode/session/textfile';

import type { FileView } from './projectfiles.ts';

/** The file as the service has it; its contents stand for their hash. */
const disk = vi.hoisted(() => ({ text: undefined as string | undefined, shown: undefined as FileView | undefined, seen: [] as (string | undefined)[], look: (): void => {} }));
const view = (text: string): FileView => ({ bytes: text.length, changed: 0, text, hash: `#${text}` });
vi.mock('./projectfiles.ts', () => ({
  wroteFile: (_project: string, _path: string, next: FileView) => {
    disk.shown = next;
    // As the page is drawn: once all that is said at the same moment is said.
    queueMicrotask(disk.look);
  },
  wantFile: async () => {
    await new Promise((done) => setTimeout(done, 1));
    disk.shown = disk.text === undefined ? undefined : view(disk.text);
    disk.look();
  },
}));
vi.mock('./store.ts', () => ({
  actions: {
    ask: async ({ text, was }: { text: string; was?: string }) => {
      if (was !== undefined && was !== `#${disk.text ?? ''}`) return { ok: true, edited: { why: 'changed', hash: `#${disk.text ?? ''}` } };
      disk.text = was === undefined ? text : withEnds(disk.text ?? '', text);
      return { ok: true, edited: { hash: `#${disk.text}` } };
    },
  },
}));

const { endWords, fileDraft, putFileDraft, saveFile, typed, wordsOf } = await import('./filedrafts.ts');

const file = ['/work/site', 'notes.md'] as const;
const seen = (): string | undefined => wordsOf(...file, disk.shown);
const type = (text: string): void => typed(...file, disk.shown!, text);
/** Saves, and gives all the field said meanwhile that was not what is typed. */
async function save(over?: string | null): Promise<(string | undefined)[]> {
  const said = seen();
  disk.seen = [];
  disk.look = () => void (seen() === said || disk.seen.push(seen()));
  await saveFile('s', ...file, disk.shown, over);
  await new Promise((done) => setTimeout(done, 5));
  return disk.seen;
}
const there = (text: string): void => {
  disk.text = text;
  disk.shown = view(text);
};

beforeEach(() => {
  putFileDraft(...file, undefined);
  endWords(...file);
});

describe('a file that is typed in and saved', () => {
  it('is on the disk as it was typed, its last line ended as it was', async () => {
    for (const [had, now, is] of [['one\n', 'one\ntwo', 'one\ntwo\n'], ['one', 'one\ntwo', 'one\ntwo'], ['one', 'one\n', 'one\n'], ['one\n', 'one\n', 'one\n\n'], ['', 'one\n', 'one\n'], ['a\r\nb', 'a\nb\n', 'a\r\nb\r\n']] as const) {
      there(had);
      type(now);
      await save();
      expect([had, disk.text]).toEqual([had, is]);
      endWords(...file);
    }
  });

  it('a line begun at the end stays begun in the field, at every moment', async () => {
    for (const had of ['one\n', 'one', '', 'a\r\nb']) {
      there(had);
      const next = `${seen()!}\n`;
      type(next);
      expect([had, await save()]).toEqual([had, []]);
      expect([had, seen(), fileDraft(...file)]).toEqual([had, next, undefined]);
    }
  });

  it('goes on in the line begun, and what is typed there and taken away again is nothing to save', async () => {
    there('one');
    type('one\n');
    await save();
    type('one\nt');
    expect(fileDraft(...file)?.text).toBe('one\nt');
    type('one\n');
    expect([seen(), fileDraft(...file)]).toEqual(['one\n', undefined]);
    type('one\ntwo');
    await save();
    expect([disk.text, seen()]).toEqual(['one\ntwo\n', 'one\ntwo']);
  });

  it('the line begun taken away: the file is what the field says, with nothing to save; begun again, it is one more', async () => {
    there('one');
    type('one\n');
    await save();
    type('one');
    expect([seen(), fileDraft(...file), disk.text]).toEqual(['one', undefined, 'one\n']);
    type('one\n');
    expect(fileDraft(...file)?.text).toBe('one\n');
    expect(await save()).toEqual([]);
    expect([disk.text, seen()]).toEqual(['one\n\n', 'one\n']);
  });

  it('left, or written by another program, the field says what the file does', async () => {
    there('one');
    type('one\n');
    await save();
    disk.shown = view('theirs');
    expect(seen()).toBe('theirs');
    there('one\n');
    expect(seen()).toBe('one\n');
    endWords(...file);
    expect(seen()).toBe('one');
  });

  it('made again where it was gone, with a line begun', async () => {
    there('one');
    type('one\n');
    disk.text = undefined;
    expect(await save(null)).toEqual([]);
    expect([disk.text, seen(), fileDraft(...file)]).toEqual(['one\n', 'one\n', undefined]);
  });
});
