/** Which editor a press opens. */

import { describe, expect, it } from 'vitest';

import { favourite, forFolders, type Opener } from './openchoice.ts';
import { readPrefs } from './prefs.ts';

const all: Opener[] = [{ id: 'vscode', name: 'VS Code', kind: 'editor' }, { id: 'zed', name: 'Zed', kind: 'editor' }, { id: 'terminal', name: 'Terminal', kind: 'terminal' }];

describe('the editor a press opens', () => {
  it('is the one last chosen; before that, or once it is gone, the first there is', () => {
    expect(favourite(all, 'zed')?.id).toBe('zed');
    expect(favourite(all, '')?.id).toBe('vscode');
    expect(favourite(all, 'cursor')?.id).toBe('vscode');
  });
  it('is the system\'s own when that was chosen, or when there is no editor: a terminal is none', () => {
    expect(favourite(all, 'system')).toBeUndefined();
    expect(favourite([all[2]!], '')).toBeUndefined();
    expect(favourite(all, 'terminal')?.id).toBe('vscode');
  });
  it('for a folder: one that takes folders, the chosen one first', () => {
    const small: Opener = { id: 'notepadpp', name: 'Notepad++', kind: 'editor', files: true };
    expect(forFolders([small, ...all]).map((one) => one.id)).toEqual(['vscode', 'zed', 'terminal']);
    expect(favourite(forFolders([small, ...all]), 'notepadpp')?.id).toBe('vscode');
    expect(favourite(forFolders([small]), '')).toBeUndefined();
  });
  it('is kept with the person\'s settings, by a name and nothing else', () => {
    expect(readPrefs({ openWith: 'zed' }).openWith).toBe('zed');
    expect(readPrefs({ openWith: '/bin/sh -c x' }).openWith).toBe('');
    expect(readPrefs({}).openWith).toBe('');
  });
});
