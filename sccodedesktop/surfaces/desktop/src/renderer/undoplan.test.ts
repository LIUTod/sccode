import type { PlannedFile } from '@sccode/session/requests/changes';
import { describe, expect, it } from 'vitest';

import { setPrefs } from './prefs.ts';
import { filesSaid, whatHappens } from './undoplan.ts';

const file = (path: string, does: PlannedFile['does'], more: Partial<PlannedFile> = {}): PlannedFile => ({ path, turns: [1], does, ...more });

describe('what an undo does to the files, before it is done', () => {
  setPrefs({ language: 'zh' });
  const files = [
    file('a.ts', 'restore'),
    file('gone.ts', 'recreate'),
    file('new.ts', 'remove'),
    file('made.txt', 'remove', { byCommand: true, unsure: true }),
    file('since.ts', 'restore', { kept: 'changed' }),
    file('fresh.ts', 'remove', { kept: 'unclear' }),
  ];
  const none = new Set<string>();

  it('those put back and those deleted are not one number', () => {
    expect(whatHappens(files, none, none)).toEqual({ back: 2, deleted: 2, left: 2 });
    expect(filesSaid(files, none, none)).toBe('将还原 2 个文件，将删除 2 个文件');
    expect(filesSaid([files[2]!], none, none)).toBe('将删除 1 个文件');
    expect(filesSaid([files[0]!], none, none)).toBe('将还原 1 个文件');
  });

  it('the person’s own choices count: one left as it is, one taken back all the same', () => {
    expect(whatHappens(files, new Set(['fresh.ts', 'since.ts']), new Set(['made.txt']))).toEqual({ back: 3, deleted: 2, left: 1 });
    expect(filesSaid([files[3]!], none, new Set(['made.txt']))).toBe('没有需要还原的文件。');
  });
});
