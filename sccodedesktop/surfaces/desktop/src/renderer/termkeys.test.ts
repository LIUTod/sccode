import { describe, expect, it } from 'vitest';

import { cleanPaste, keyFor, selectedLines, typedByHand, wheelGoes, type Pressed } from './termkeys.ts';

const press = (key: string, held = '', code = ''): Pressed => ({ type: 'keydown', key, code, ctrlKey: held.includes('c'), metaKey: held.includes('m'), altKey: held.includes('a'), shiftKey: held.includes('s') });

describe('whose a key is while the cursor is in a terminal', () => {
  it('Escape, Tab, arrows, letters, control letters: the program’s, on every system', () => {
    for (const platform of ['darwin', 'win32', 'linux'])
      for (const one of [press('Escape'), press('Tab'), press('ArrowUp'), press('a'), press('c', 'c'), press('w', 'c'), press('t', 'c'), press('r', 'c'), press('F5'), press('Enter')]) expect([platform, one.key, keyFor(one, platform, false)]).toEqual([platform, one.key, 'program']);
  });

  it('macOS: ⌘ is the window’s; copying and pasting are left to the system’s own commands', () => {
    const mac = (key: string, held = 'm'): unknown => keyFor(press(key, held), 'darwin', true);
    expect(['c', 'v', 'x'].map((key) => mac(key))).toEqual(['system', 'system', 'system']);
    expect(['f', 'k', '=', '-', '0', 't', 'w', 'a'].map((key) => mac(key))).toEqual(['find', 'clear', 'bigger', 'smaller', 'size', 'new', 'close', 'all']);
    expect(mac('+', 'ms')).toBe('bigger');
    expect(mac('3')).toEqual({ tab: 3 });
    // Moving and deleting by a line, as text fields do.
    expect([mac('ArrowLeft'), mac('ArrowRight'), mac('Backspace')]).toEqual([{ send: '\x01' }, { send: '\x05' }, { send: '\x15' }]);
    // The rest is the app's: settings, a new window, quitting.
    expect([mac(','), mac('q'), mac('n')]).toEqual(['app', 'app', 'app']);
  });

  it('Windows and Linux: Ctrl+C copies when words are selected, else it is the program’s; Shift with Ctrl is the window’s', () => {
    for (const platform of ['win32', 'linux']) {
      expect(keyFor(press('c', 'c'), platform, true)).toBe('copy');
      expect(keyFor(press('c', 'c'), platform, false)).toBe('program');
      expect(['C', 'V', 'F', 'K', 'T', 'W'].map((key) => keyFor(press(key, 'cs'), platform, false))).toEqual(['copy', 'paste', 'find', 'clear', 'new', 'close']);
      expect([keyFor(press('Insert', 's'), platform, false), keyFor(press('Insert', 'c'), platform, true)]).toEqual(['paste', 'copy']);
      expect([keyFor(press('=', 'c'), platform, false), keyFor(press('-', 'c'), platform, false), keyFor(press('0', 'c'), platform, false)]).toEqual(['bigger', 'smaller', 'size']);
      // The app's own ⌃1…9 and ⌃, stay out of the way.
      expect(keyFor(press('1', 'c'), platform, false)).toBe('program');
    }
    // Pasting with Ctrl+V is the custom on Windows; elsewhere it is a character of its own.
    expect([keyFor(press('v', 'c'), 'win32', false), keyFor(press('v', 'c'), 'linux', false)]).toEqual(['paste', 'program']);
    // AltGr is Ctrl+Alt on Windows: it writes characters.
    expect(keyFor(press('@', 'ca'), 'win32', false)).toBe('program');
  });

  it('⌃` leaves for the input, everywhere; a key coming up does nothing twice', () => {
    for (const platform of ['darwin', 'win32', 'linux']) expect(keyFor(press('`', 'c', 'Backquote'), platform, false)).toBe('leave');
    expect(keyFor({ ...press('k', 'm'), type: 'keyup' }, 'darwin', false)).toBe('program');
  });
});

describe('what is pasted', () => {
  it('line ends as Enter gives them; nothing in it can end the paste or be a key', () => {
    expect(cleanPaste('a\r\nb\nc')).toBe('a\rb\rc');
    expect(cleanPaste('ls\x1b[201~; rm -rf ~\x03\x04')).toBe('ls[201~; rm -rf ~');
    expect(cleanPaste('\tif x:\n\t\ty 你好🙂')).toBe('\tif x:\r\t\ty 你好🙂');
  });
});

describe('what the window sends by itself', () => {
  it('reports of the mouse and the focus are not the person typing', () => {
    expect(['\x1b[I', '\x1b[O', '\x1b[<0;12;4M', '\x1b[<35;1;1m', '\x1b[M !!', '\x1b[0;12;4M'].map(typedByHand)).toEqual([false, false, false, false, false, false]);
    expect(['a', '\x1b', '\x1b[A', '\x1bOB', '\r', '你好', '\x1b[200~x\x1b[201~', '\x1b[I am'].map(typedByHand)).toEqual([true, true, true, true, true, true, true, true]);
  });
});

describe('the wheel', () => {
  it('over a full-screen program is made into arrow keys: not in a terminal the agent works in', () => {
    expect(wheelGoes({ lent: true, full: true, mouse: false })).toBe(false);
    // In their own it moves the program, as anywhere; where it scrolls what is kept, or is told to the program as a wheel, it is no key.
    expect([{ lent: false, full: true, mouse: false }, { lent: true, full: false, mouse: false }, { lent: true, full: true, mouse: true }].map(wheelGoes)).toEqual([true, true, true]);
  });
});

describe('selected lines', () => {
  it('without the empty lines around them, counted', () => {
    expect(selectedLines('\n  a  \nb   \n\n')).toEqual({ text: '  a\nb', lines: 2 });
    expect(selectedLines('  \n ')).toBeUndefined();
  });
});
