/** A command's output as text: its colours kept, what only a terminal would obey left out. */

import { describe, expect, it } from 'vitest';

import { hueOf, inked, lastLines, plainText } from './ansi.ts';

const e = '\u001b[';

describe('colours', () => {
  it('named, bright, by number and by value, with weight; each piece once', () => {
    expect(inked(`${e}32m✓${e}39m session.test.ts ${e}2m(46)${e}22m`)).toEqual([{ text: '✓', hue: 'green' }, { text: ' session.test.ts ' }, { text: '(46)', dim: true }]);
    expect(inked(`${e}1;91mFAIL${e}0m x`)).toEqual([{ text: 'FAIL', hue: 'red', bold: true }, { text: ' x' }]);
    expect(inked(`${e}38;5;208mwarn${e}m`)).toEqual([{ text: 'warn', hue: 'yellow' }]);
    expect(inked(`${e}38;2;60;120;240mlink${e}0m`)).toEqual([{ text: 'link', hue: 'blue' }]);
    // A background is not drawn, and what follows it is still read.
    expect(inked(`${e}48;5;196;1mbold${e}0m`)).toEqual([{ text: 'bold', bold: true }]);
    expect(inked('plain')).toEqual([{ text: 'plain' }]);
    expect(inked('')).toEqual([]);
  });

  it('white, black and near grey take the text\'s own colour, so they show on either theme', () => {
    expect(inked(`${e}37mwhite${e}97mbright${e}0m`).map((piece) => piece.hue)).toEqual([undefined, undefined]);
    expect(hueOf(255, 255, 255)).toBeUndefined();
    expect(hueOf(10, 10, 10)).toBeUndefined();
    expect(hueOf(128, 128, 128)).toBe('faint');
  });

  it('a colour runs on over a line\'s end, as in a terminal', () => {
    expect(inked(`${e}31mone\ntwo${e}0m\nthree`)).toEqual([{ text: 'one\ntwo', hue: 'red' }, { text: '\nthree' }]);
  });
});

describe('what a terminal would obey', () => {
  it('a line written over shows what it ended as; cursor moves, clearing and titles are left out', () => {
    expect(plainText('  0%\r 50%\r100%\ndone\r\n')).toBe('100%\ndone\n');
    expect(plainText(`half\r${e}2K`)).toBe('half');
    expect(plainText(`\u001b]0;title\u0007${e}2J${e}Hhello${e}?25l \u001b(Bthere`)).toBe('hello there');
    expect(plainText('N\bNA\bAM\bME\bE')).toBe('NAME');
    expect(plainText('a\u0007b\u0000c')).toBe('abc');
  });
});

describe('the end of an output', () => {
  it('its last lines, without the empty ones after them', () => {
    expect(lastLines('one\ntwo\nthree\n\n', 2)).toEqual({ text: 'two\nthree', more: true });
    expect(lastLines('one', 4)).toEqual({ text: 'one', more: false });
    expect(lastLines('\n', 4)).toEqual({ text: '', more: false });
  });
});
