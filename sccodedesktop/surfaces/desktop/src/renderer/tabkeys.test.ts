import { describe, expect, it } from 'vitest';

import { isReopen, isSwitch, railKeys, tabKeys } from './tabkeys.ts';

const key = (name: string, held: Partial<Record<'ctrlKey' | 'metaKey' | 'altKey' | 'shiftKey', boolean>> = {}) => ({ key: name, ctrlKey: false, metaKey: false, altKey: false, shiftKey: false, ...held });

describe('the keys of the tabs', () => {
  it('⌃Tab is the same everywhere; what the systems keep for themselves is left to them', () => {
    expect([isSwitch(key('Tab', { ctrlKey: true })), isSwitch(key('Tab', { ctrlKey: true, shiftKey: true }))]).toEqual([true, true]);
    expect([key('Tab'), key('Tab', { metaKey: true }), key('Tab', { altKey: true }), key('Tab', { ctrlKey: true, altKey: true })].map(isSwitch)).toEqual([false, false, false, false]);
  });
  it('a closed tab comes back with the system’s own command key', () => {
    expect([isReopen(key('T', { metaKey: true, shiftKey: true }), 'darwin'), isReopen(key('T', { ctrlKey: true, shiftKey: true }), 'win32'), isReopen(key('T', { ctrlKey: true, shiftKey: true }), 'linux')]).toEqual([true, true, true]);
    expect([isReopen(key('t', { metaKey: true }), 'darwin'), isReopen(key('T', { ctrlKey: true, shiftKey: true }), 'darwin'), isReopen(key('T', { metaKey: true, shiftKey: true }), 'win32')]).toEqual([false, false, false]);
  });
  it('they are written as each system writes them', () => {
    expect(tabKeys('darwin')).toEqual({ new: '⌘T', close: '⌘W', reopen: '⌘⇧T', back: '⌃Tab', forth: '⌃⇧Tab' });
    expect(tabKeys('win32').reopen).toBe('Ctrl+Shift+T');
  });
  it('those of the rail: as they are written, and as they are told to what reads the window aloud', () => {
    expect(railKeys('darwin')).toEqual({ bench: { shown: '⌘1', said: 'Meta+1' }, sessions: { shown: '⌘K', said: 'Meta+K' }, settings: { shown: '⌘,', said: 'Meta+,' } });
    expect(railKeys('linux').sessions).toEqual({ shown: 'Ctrl+K', said: 'Control+K' });
  });
});
