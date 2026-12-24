import { describe, expect, it } from 'vitest';

import { commandsOf, keyInput, ownKey, placed, type Keys } from './pagehands.ts';

const key = (name: string, more: Partial<Keys> = {}): Keys => ({ key: name, code: `Key${name.toUpperCase()}`, keyCode: name.toUpperCase().charCodeAt(0), altKey: false, ctrlKey: false, metaKey: false, shiftKey: false, ...more });

describe('the picture in its box', () => {
  it('whole, as large as it goes, in the middle and from the top', () => {
    expect(placed({ width: 640, height: 900 }, { width: 1280, height: 900 })).toEqual({ left: 0, width: 640, height: 450, scale: 0.5 });
    expect(placed({ width: 1280, height: 450 }, { width: 1280, height: 900 })).toEqual({ left: 320, width: 640, height: 450, scale: 0.5 });
  });
});

describe('keys while the cursor is in the page', () => {
  it('a letter writes itself, Enter a return; what an input method is at work with is left to it', () => {
    expect(keyInput('down', key('a'), true)).toEqual({ what: 'key', type: 'down', key: 'a', code: 'KeyA', keyCode: 65, modifiers: 0, text: 'a' });
    expect(keyInput('down', key('Enter', { keyCode: 13 }), true)).toMatchObject({ text: '\r' });
    expect(keyInput('up', key('a'), true)).not.toHaveProperty('text');
    expect(keyInput('down', key('Tab', { keyCode: 9 }), false)).not.toHaveProperty('text');
    expect(keyInput('down', key('Process', { keyCode: 229 }), false)).toBeUndefined();
    expect(keyInput('down', key('n', { keyCode: 229 }), true)).toBeUndefined();
  });

  it('a shortcut writes nothing, and says what it means to a field where the system would', () => {
    expect(keyInput('down', key('a', { metaKey: true }), true)).toMatchObject({ modifiers: 4, commands: ['selectAll'] });
    expect(keyInput('down', key('a', { metaKey: true }), true)).not.toHaveProperty('text');
    expect(commandsOf(key('Z', { ctrlKey: true, shiftKey: true }), false)).toEqual(['redo']);
    expect(commandsOf(key('ArrowLeft', { metaKey: true, shiftKey: true }), true)).toEqual(['moveToBeginningOfLineAndModifySelection']);
    expect(commandsOf(key('Backspace', { altKey: true }), true)).toEqual(['deleteWordBackward']);
    expect(commandsOf(key('ArrowLeft', { ctrlKey: true }), false)).toBeUndefined();
    // AltGr is Ctrl and Alt together on Windows: it writes.
    expect(keyInput('down', key('@', { ctrlKey: true, altKey: true }), false)).toMatchObject({ text: '@' });
  });

  it('the window keeps a browser\'s own keys, and no others', () => {
    expect([key('l', { metaKey: true }), key('r', { metaKey: true }), key('t', { metaKey: true }), key('w', { metaKey: true }), key('[', { metaKey: true })].map((one) => ownKey(one, true))).toEqual(['address', 'reload', 'new', 'close', 'back']);
    expect(ownKey(key('ArrowLeft', { altKey: true }), false)).toBe('back');
    // A page closed comes back where the cursor is among pages, as a tab does elsewhere.
    expect([ownKey(key('T', { metaKey: true, shiftKey: true }), true), ownKey(key('T', { ctrlKey: true, shiftKey: true }), false), ownKey(key('T', { ctrlKey: true, shiftKey: true }), true)]).toEqual(['reopen', 'reopen', undefined]);
    expect(ownKey(key('ArrowLeft', { altKey: true }), true)).toBeUndefined();
    expect(ownKey(key('l'), true)).toBeUndefined();
    expect(ownKey(key('l', { ctrlKey: true }), true)).toBeUndefined();
  });
});
