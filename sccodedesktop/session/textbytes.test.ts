/** A text file edited and written back: everything the person did not touch keeps its bytes. */

import { describe, expect, it } from 'vitest';

import { textIn } from '@sccode/hands/encoding';

import { editable, written } from './textbytes.ts';
import { toEdit } from './textfile.ts';

const utf8 = (text: string): Buffer => Buffer.from(text, 'utf8');
/** The file with its text, as the window has it, changed by `how`. */
const after = (bytes: Buffer, how: (text: string) => string): Buffer | string => {
  const made = written(bytes, how(toEdit(textIn(bytes)!.text)));
  return typeof made === 'string' ? made : Buffer.from(made);
};

describe('written back', () => {
  it('the same text gives the same bytes, whatever they were', () => {
    for (const bytes of [utf8('a\nb\n'), utf8('a\r\nb'), utf8('a\r\nb\nc\rd\r\n'), utf8('\ufeffa\r\n'), utf8(''), utf8('\n'), utf8('\r\n\r\n'), Buffer.from([0xff, 0xfe, 0x61, 0, 0x0d, 0, 0x0a, 0]), Buffer.from([0xfe, 0xff, 0x4e, 0x2d, 0, 0x0a]), Buffer.from('b3acca b1 0a'.replaceAll(' ', ''), 'hex')]) expect(after(bytes, (text) => text)).toEqual(bytes);
  });

  it('keeps the last line end as it was: there, or not', () => {
    expect(after(utf8('a\nb\n'), (text) => `${text}!`)).toEqual(utf8('a\nb!\n'));
    expect(after(utf8('a\nb'), (text) => `${text}!`)).toEqual(utf8('a\nb!'));
    expect(after(utf8('a\nb\n'), (text) => `${text}\nc`)).toEqual(utf8('a\nb\nc\n'));
    expect(after(utf8('a\nb'), (text) => `${text}\nc`)).toEqual(utf8('a\nb\nc'));
    expect(after(utf8('a\r\nb'), (text) => `${text}\nc`)).toEqual(utf8('a\r\nb\r\nc'));
  });

  it('an emptied file is empty', () => {
    expect(after(utf8('a\nb\n'), () => '')).toEqual(utf8(''));
    expect(after(utf8('\n'), () => 'a')).toEqual(utf8('a\n'));
    expect(after(utf8(''), () => 'a')).toEqual(utf8('a'));
  });

  it('a file of Windows line ends gets them in new lines too', () => {
    expect(after(utf8('a\r\nb\r\n'), (text) => text.replace('a', 'x\ny'))).toEqual(utf8('x\r\ny\r\nb\r\n'));
  });

  it('where the ends are mixed, each line not touched keeps its own', () => {
    expect(after(utf8('a\r\nb\nc\r\nd\n'), (text) => text.replace('b', 'b\nnew'))).toEqual(utf8('a\r\nb\nnew\nc\r\nd\n'));
    expect(after(utf8('a\r\nb\nc\r\nd\n'), (text) => text.replace('a', 'A'))).toEqual(utf8('A\r\nb\nc\r\nd\n'));
  });

  it('keeps the byte-order mark and UTF-16', () => {
    expect(after(utf8('\ufeffa\n'), () => '中')).toEqual(utf8('\ufeff中\n'));
    expect(after(Buffer.from('\ufeffa\r\nb', 'utf16le'), (text) => text.replace('b', '中😀'))).toEqual(Buffer.from('\ufeffa\r\n中😀', 'utf16le'));
    expect(after(Buffer.from('\ufeffa\nb', 'utf16le').swap16(), (text) => text.replace('a', '中'))).toEqual(Buffer.from('\ufeff中\nb', 'utf16le').swap16());
  });

  it('writes the older Chinese encodings; a letter one of them does not have is named, and nothing is written', () => {
    const gbk = Buffer.from('b3acca b1 3d 35 0d0a b5da b6fe d0d0 0d0a'.replaceAll(' ', ''), 'hex');
    const made = after(gbk, (text) => text.replace('5', '30 秒')) as Buffer;
    expect(new TextDecoder('gb18030').decode(made)).toBe('超时=30 秒\r\n第二行\r\n');
    expect(made.subarray(0, 5)).toEqual(gbk.subarray(0, 5));
    expect(made.subarray(-8)).toEqual(gbk.subarray(-8));
    expect(after(gbk, (text) => text.replace('5', '30😀ا'))).toBe('😀ا');
    // A file that has letters of four bytes is GB 18030, not GBK: it takes any.
    const four = Buffer.concat([gbk, Buffer.from('9439fc36', 'hex')]);
    expect(new TextDecoder('gb18030').decode(after(four, (text) => text.replace('5', '😀ا')) as Buffer)).toContain('超时=😀ا\r\n');
  });
});

describe('what can be edited', () => {
  it('text whose bytes come back as they were', () => {
    expect(editable(utf8('a\r\nb'))).toBe(true);
    expect(editable(Buffer.from('b3acca b1'.replaceAll(' ', ''), 'hex'))).toBe(true);
  });
  it('not what is no text, nor what reading loses something of', () => {
    expect(editable(Buffer.from([0, 1, 2]))).toBe(false);
    // Read as the same sign another pair of bytes stands for: written back, the file would not be the same.
    expect(editable(Buffer.from([0x80, 0x0a]))).toBe(false);
  });
});
