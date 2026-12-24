import { describe, expect, it } from 'vitest';

import { keyBytes, pasted } from './keys.ts';

describe('a key as the program in front reads it', () => {
  it('arrows follow the mode the program set', () => {
    expect(keyBytes('Up', false)).toBe('\x1b[A');
    expect(keyBytes('Up', true)).toBe('\x1bOA');
    expect(keyBytes('End', true)).toBe('\x1bOF');
    // With a modifier, the mode no longer matters.
    expect(keyBytes('Ctrl+Right', true)).toBe('\x1b[1;5C');
    expect(keyBytes('Shift+Up', false)).toBe('\x1b[1;2A');
  });

  it('the plain keys, the function keys and those with a number', () => {
    expect(keyBytes('Enter', false)).toBe('\r');
    expect(keyBytes('Tab', false)).toBe('\t');
    expect(keyBytes('Shift+Tab', false)).toBe('\x1b[Z');
    expect(keyBytes('Escape', false)).toBe('\x1b');
    expect(keyBytes('Backspace', false)).toBe('\x7f');
    expect(keyBytes('Space', false)).toBe(' ');
    expect(keyBytes('Delete', false)).toBe('\x1b[3~');
    expect(keyBytes('PageDown', false)).toBe('\x1b[6~');
    expect(keyBytes('F1', false)).toBe('\x1bOP');
    expect(keyBytes('F12', false)).toBe('\x1b[24~');
    expect(keyBytes('Alt+F5', false)).toBe('\x1b[15;3~');
  });

  it('Ctrl and Alt with a character, however it is written', () => {
    expect(keyBytes('Ctrl+C', false)).toBe('\x03');
    expect(keyBytes('ctrl+c', false)).toBe('\x03');
    expect(keyBytes('C-c', false)).toBe('\x03');
    expect(keyBytes('Ctrl+[', false)).toBe('\x1b');
    expect(keyBytes('Ctrl+Space', false)).toBe('\0');
    expect(keyBytes('Alt+b', false)).toBe('\x1bb');
    expect(keyBytes('M-x', false)).toBe('\x1bx');
    expect(keyBytes('Alt+Enter', false)).toBe('\x1b\r');
    expect(keyBytes('y', false)).toBe('y');
  });

  it('what is no key is none', () => {
    expect(keyBytes('Hyper+Q', false)).toBeUndefined();
    expect(keyBytes('hello', false)).toBeUndefined();
    expect(keyBytes('', false)).toBeUndefined();
  });
});

describe('text put in as a terminal puts pasted text', () => {
  it('lines are ended the way a keyboard ends them', () => {
    expect(pasted('a\nb\r\nc', false)).toBe('a\rb\rc');
  });

  it('a program that asked for it is told where pasted text begins and ends, and nothing in the text can say so for it', () => {
    expect(pasted('a\nb', true)).toBe('\x1b[200~a\rb\x1b[201~');
    expect(pasted('a\x1b[201~rm -rf x\n', true)).toBe('\x1b[200~a[201~rm -rf x\r\x1b[201~');
  });
});
