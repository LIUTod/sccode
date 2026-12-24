/** Finding the browser of this computer: where each system keeps it. */

import { describe, expect, it } from 'vitest';

import { browserOn } from './find.ts';

/** Exists by its path, with whichever stroke this system joins paths. */
const there = (path: string) => (one: string): boolean => one.replaceAll('/', '\\') === path;

describe('the browser on Windows', () => {
  const chrome = 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe';

  it('is where programs are, whatever the case of the names in an environment that was copied or came through Git’s bash', () => {
    for (const env of [{ ProgramFiles: 'C:\\Program Files' }, { PROGRAMFILES: 'C:\\Program Files' }]) expect(browserOn('win32', env, there(chrome))?.name, JSON.stringify(env)).toBe('Google Chrome');
    expect(browserOn('win32', { ProgramFiles: '' }, there(chrome))).toBeUndefined();
  });
});
