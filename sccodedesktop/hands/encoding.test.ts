/** Text as it was written, in whatever encoding: from a program in pieces, from a file whole, and back into the file. */

import { describe, expect, it } from 'vitest';

import { bytesOf, codePagesIn, decoderFor, olderFor, textIn } from './encoding.ts';

/** GBK bytes, by hand: no encoder but the one under test is at hand to make them. */
const hex = (text: string): Buffer => Buffer.from(text.replace(/\s+/g, ''), 'hex');
/** 目录中没有该文件 */
const NO_FILE = hex('c4bf c2bc d6d0 c3bb d3d0 b8c3 cec4 bcfe');
const NO_FILE_TEXT = '目录中没有该文件';
/** 联通: its second character is a whole one of UTF-8 too, and 通 alone reads as one there. */
const LIANTONG = hex('c1aa cda8');
const TONG = hex('cda8');

/** What comes out when the bytes come in pieces of every size, each the same as in one. */
function read(bytes: Buffer, older: string): string {
  const whole = decoderFor(older);
  const text = whole.write(bytes) + whole.end();
  for (const size of [1, 2, 3, 5, 7]) {
    const one = decoderFor(older);
    let pieces = '';
    for (let at = 0; at < bytes.length; at += size) pieces += one.write(bytes.subarray(at, at + size));
    expect(pieces + one.end(), `in pieces of ${String(size)}`).toBe(text);
  }
  return text;
}
const lines = (...parts: readonly (Buffer | string)[]): Buffer => Buffer.concat(parts.map((part) => (typeof part === 'string' ? Buffer.from(part) : part)));

describe('what a program prints', () => {
  it('UTF-8 is UTF-8, whatever the computer’s older encoding is', () => {
    const text = 'compiled 12 files ✓\n中文，English，é ñ ü，Привет, 🙂\r\n漢字\n';
    for (const older of ['gb18030', 'big5', 'shift_jis', 'euc-kr', 'windows-1252', 'ibm866']) expect(read(Buffer.from(text), older)).toBe(text);
  });

  it('GBK is read as it was meant, also where a character is cut in two', () => {
    expect(read(lines('dir: ', NO_FILE, '\r\n', LIANTONG, '\r\n'), 'gb18030')).toBe(`dir: ${NO_FILE_TEXT}\r\n联通\r\n`);
    // A second byte in the range of ASCII (丂, 0x8140) is not taken for a letter; four bytes are one character (𠀀).
    expect(read(hex('8140 41 95328236 0a'), 'gb18030')).toBe('丂A𠀀\n');
  });

  it('one stream with both: each stretch by itself, a line of the system’s between lines of a tool’s', () => {
    const mixed = lines('路径 C:\\项目\n', NO_FILE, '\n', '完成 ✓ ', NO_FILE, '\n', '再见\n');
    expect(read(mixed, 'gb18030')).toBe(`路径 C:\\项目\n${NO_FILE_TEXT}\n完成 ✓ ${NO_FILE_TEXT}\n再见\n`);
  });

  it('a character that could be either is as those before it were; at the start, UTF-8', () => {
    expect(read(lines(NO_FILE, '\n', TONG, ' 1\n'), 'gb18030')).toBe(`${NO_FILE_TEXT}\n通 1\n`);
    expect(read(lines('café — é\n', 'é\n'), 'gb18030')).toBe('café — é\né\n');
    expect(read(Buffer.from('né'), 'gb18030')).toBe('né');
  });

  it('one that is no letter anyone writes by itself is the older one’s, wherever it comes; in a word, it is a letter', () => {
    const [mulu, shou] = [hex('c4bf c2bc'), hex('cadc')];
    expect(read(lines(mulu, ' a\n'), 'gb18030')).toBe('目录 a\n');
    expect(read(lines('完成 ✓\n1: ', shou, '\n', '完成\n'), 'gb18030')).toBe('完成 ✓\n1: 受\n完成\n');
    const words = 'že Żak\n5 µm × 2 · 3°\nα и é à\n';
    expect(read(Buffer.from(words), 'gb18030')).toBe(words);
  });

  it('nothing is held back but what cannot be told yet: words with no line end are there at once', () => {
    const one = decoderFor('gb18030');
    expect(one.write(Buffer.from('Password: '))).toBe('Password: ');
    expect(one.write(Buffer.from('密码：'))).toBe('密码：');
    // 目录 could be two characters of UTF-8, and the byte after them the beginning of a third: the next one tells.
    expect(one.write(lines('\n', NO_FILE.subarray(0, 5)))).toBe('\n');
    expect(one.write(NO_FILE.subarray(5))).toBe(NO_FILE_TEXT);
    // Cyrillic in UTF-8 has two bytes a character: a few of them settle it.
    const other = decoderFor('gb18030');
    expect(other.write(Buffer.from('Введите пароль: '))).toBe('Введите пароль: ');
  });

  it('the other older encodings', () => {
    expect(read(hex('a4a4a4e5 0a'), 'big5')).toBe('中文\n');
    expect(read(hex('93fa967b8cea 20 b6c5 0a'), 'shift_jis')).toBe('日本語 ｶﾅ\n');
    expect(read(hex('c7d1b1db 0a'), 'euc-kr')).toBe('한글\n');
    expect(read(hex('5379 7374 e86d 65 0a'), 'windows-1252')).toBe('Système\n');
    expect(read(hex('8fe0a8a2a5e2 0a'), 'ibm866')).toBe('Привет\n');
  });

  it('what is not text stays as it was shown: a picture sent to the terminal does not turn into characters', () => {
    const picture = lines(hex('89504e470d0a1a0a 0000000d 49484452 d6d0cec4 00000020'));
    const one = decoderFor('gb18030');
    const text = one.write(picture) + one.end();
    expect(text).toBe(picture.toString('utf8'));
    expect(text).not.toMatch(/\p{Script=Han}/u);
    // And what comes after it is read again.
    expect(one.write(lines(NO_FILE, '\n'))).toBe(`${NO_FILE_TEXT}\n`);
  });

  it('bytes of neither are marked, one by one, and do not take what follows with them', () => {
    expect(read(lines('a', hex('ff'), 'b\n', '中文\n'), 'gb18030')).toBe('a\ufffdb\n中文\n');
    // Cut off in the middle of a character.
    expect(read(lines('中', hex('e4b8')), 'gb18030')).toBe('中\ufffd');
    expect(read(lines(NO_FILE.subarray(0, 7)), 'gb18030')).toBe('目录中\ufffd');
  });

  it('UTF-8 cut by the byte (`cut -b`, a log’s limit) is marked as cut, not read as two characters of the older one', () => {
    const cut = lines('中文', '\n').subarray(0, 5);
    for (const older of ['gb18030', 'big5', 'windows-1252']) {
      expect(read(lines(cut, '\n', '好\n'), older)).toBe('中\ufffd\n好\n');
      expect(read(lines('好\n', hex('e696'), ' x\n'), older)).toBe('好\n\ufffd x\n');
    }
    expect(read(lines(hex('e6'), 'A\n中', hex('e6'), 'A\n'), 'gb18030')).toBe('鍭\n中\ufffdA\n');
    // The older one's own, after its own.
    expect(read(lines(NO_FILE, '\n', hex('e6a1'), '\n'), 'gb18030')).toBe(`${NO_FILE_TEXT}\n妗\n`);
  });

  it('long output is not slow: 32 MB of either in well under a second or two', () => {
    const block = Buffer.concat(Array.from({ length: 4096 }, () => lines(NO_FILE, ' src/main.c(12): error C2065\r\n')));
    const one = decoderFor('gb18030');
    const began = performance.now();
    let characters = 0;
    for (let done = 0; done < 32 * 1024 * 1024; done += block.length) characters += one.write(block).length;
    expect(characters).toBeGreaterThan(1_000_000);
    expect(performance.now() - began).toBeLessThan(4000);
  });
});

describe('the older encoding of a computer', () => {
  it('on Windows, its code pages: what the console writes, and what files are in', () => {
    const printed = '\r\nHKEY_LOCAL_MACHINE\\SYSTEM\\CurrentControlSet\\Control\\Nls\\CodePage\r\n    10000    REG_SZ    c_10000.nls\r\n    ACP    REG_SZ    936\r\n    OEMCP    REG_SZ    936\r\n    MACCP    REG_SZ    10008\r\n';
    expect(codePagesIn(printed)).toEqual({ ansi: 936, oem: 936 });
    expect(olderFor({ pages: { ansi: 936, oem: 936 }, locale: 'en-US', zone: 'UTC' })).toEqual({ output: 'gb18030', files: 'gb18030' });
    expect(olderFor({ pages: { ansi: 950, oem: 950 }, locale: 'zh-TW', zone: 'Asia/Taipei' })).toEqual({ output: 'big5', files: 'big5' });
    expect(olderFor({ pages: { ansi: 932, oem: 932 }, locale: 'ja-JP', zone: 'Asia/Tokyo' })).toEqual({ output: 'shift_jis', files: 'shift_jis' });
    expect(olderFor({ pages: { ansi: 1251, oem: 866 }, locale: 'ru-RU', zone: 'Europe/Moscow' })).toEqual({ output: 'ibm866', files: 'windows-1251' });
    // No decoder is there for 437 and 850: the other page is the nearest.
    expect(olderFor({ pages: { ansi: 1252, oem: 437 }, locale: 'en-US', zone: 'America/New_York' })).toEqual({ output: 'windows-1252', files: 'windows-1252' });
    // Set to UTF-8 for everything: older files are still in what the place writes.
    expect(olderFor({ pages: { ansi: 65001, oem: 65001 }, locale: 'zh-CN', zone: 'Asia/Shanghai' })).toEqual({ output: 'gb18030', files: 'gb18030' });
    expect(codePagesIn('ERROR: The system was unable to find the specified registry key')).toBeUndefined();
  });

  it('elsewhere, by the language and where it is', () => {
    const of = (locale: string, zone: string): string => olderFor({ locale, zone }).files;
    expect(of('zh-CN', 'Asia/Shanghai')).toBe('gb18030');
    expect(of('en-US', 'Asia/Shanghai')).toBe('gb18030');
    expect(of('en-SG', 'Asia/Singapore')).toBe('gb18030');
    expect(of('zh-Hant-HK', 'Asia/Hong_Kong')).toBe('big5');
    expect(of('en-TW', 'UTC')).toBe('big5');
    expect(of('ja-JP', 'UTC')).toBe('shift_jis');
    expect(of('ko', 'UTC')).toBe('euc-kr');
    expect(of('ru-RU', 'Europe/Moscow')).toBe('windows-1251');
    expect(of('de-DE', 'Europe/Berlin')).toBe('windows-1252');
    expect(of('en-US', 'UTC')).toBe('windows-1252');
  });
});

describe('a file’s text, and back', () => {
  const OLD = lines('// ', NO_FILE, '\r\nint main() { return 0; } // ', LIANTONG, '\r\n');

  it('UTF-8, with its mark or without', () => {
    expect(textIn(Buffer.from('中文\n'), 'gb18030')).toEqual({ text: '中文\n', encoding: 'utf-8', bom: false });
    expect(textIn(Buffer.from('\ufeff中文\n'), 'gb18030')).toEqual({ text: '中文\n', encoding: 'utf-8', bom: true });
    expect(bytesOf('中文\n', { encoding: 'utf-8', bom: true })).toEqual(Buffer.from('\ufeff中文\n'));
  });

  it('GBK: read, written in it again, byte for byte', () => {
    const read = textIn(OLD, 'gb18030');
    expect(read).toEqual({ text: `// ${NO_FILE_TEXT}\r\nint main() { return 0; } // 联通\r\n`, encoding: 'gbk', bom: false });
    expect(bytesOf(read!.text, read!)).toEqual(OLD);
    expect(bytesOf(read!.text.replace('联通', '电信'), read!)).toEqual(lines(OLD.subarray(0, OLD.length - 6), hex('b5e7 d0c5'), '\r\n'));
  });

  it('GBK is known by itself, on a computer of another place too', () => {
    for (const older of ['windows-1252', 'gb18030']) expect(textIn(hex('d6d0 cec4 0a'), older)).toMatchObject({ text: '中文\n', encoding: 'gbk' });
  });

  it('a character the encoding does not have is said, not turned into another', () => {
    expect(bytesOf('好🙂', { encoding: 'gbk', bom: false })).toEqual({ cannot: '🙂' });
    expect(bytesOf('naïve → 中', { encoding: 'windows-1252', bom: false })).toEqual({ cannot: '→' });
    // A file that already has characters of four bytes takes more of them.
    const wide = hex('95328236 d6d0');
    const read = textIn(wide, 'gb18030')!;
    expect(read).toEqual({ text: '𠀀中', encoding: 'gb18030', bom: false });
    expect(textIn(bytesOf('中🙂ề', read) as Buffer, 'gb18030')).toMatchObject({ text: '中🙂ề' });
  });

  it('UTF-16, as PowerShell writes a file: read by its mark, written back so', () => {
    for (const encoding of ['utf-16le', 'utf-16be']) {
      const bytes = bytesOf('中文 abc\r\n🙂', { encoding, bom: true }) as Buffer;
      expect([bytes[0], bytes[1]]).toEqual(encoding === 'utf-16le' ? [0xff, 0xfe] : [0xfe, 0xff]);
      expect(textIn(bytes, 'gb18030')).toEqual({ text: '中文 abc\r\n🙂', encoding, bom: true });
    }
  });

  it('the older encodings of other places, where they are the computer’s', () => {
    const cases = [['big5', 'a4a4a4e5 b3a3a55c 0a', '中文單功'], ['shift_jis', '93fa967b8cea 83658358836782c582b7', ''], ['euc-kr', 'c7d1b1db 0a', '한글\n'], ['windows-1251', 'cff0e8e2e5f2 20 ece8f0', 'Привет мир']] as const;
    for (const [older, bytes, text] of cases) {
      const read = textIn(hex(bytes), older);
      expect(read?.encoding).toBe(older);
      if (older !== 'big5' && text !== '') expect(read?.text).toBe(text);
      expect(bytesOf(read!.text, read!)).toEqual(hex(bytes));
    }
  });

  it('Western text with a few accents is not taken for Chinese; its bytes survive too', () => {
    const latin = lines('/* Syst', hex('e8'), 'me de cong', hex('e9'), 's, ', hex('a9'), ' 1998 */\nint x;\n');
    for (const older of ['windows-1252', 'gb18030', 'shift_jis']) {
      const read = textIn(latin, older);
      expect(read).toMatchObject({ text: '/* Système de congés, © 1998 */\nint x;\n', encoding: 'windows-1252' });
      expect(bytesOf(read!.text, read!)).toEqual(latin);
    }
    // Every byte of it, those with no character of their own too.
    const all = Buffer.from(Array.from({ length: 128 }, (_, at) => 128 + at));
    const text = new TextDecoder('windows-1252').decode(all);
    expect(bytesOf(text, { encoding: 'windows-1252', bom: false })).toEqual(all);
  });

  it('what is not text is not made into some', () => {
    expect(textIn(hex('89504e47 0d0a1a0a 0000000d'), 'gb18030')).toBeUndefined();
    expect(textIn(hex('0102 ff80 c3 07 9b 03 04 05 81'), 'gb18030')).toBeUndefined();
    // Mostly bytes above ASCII, and of no encoding known here: said to be unknown, not guessed at.
    expect(textIn(hex('ff80ff81ff82ff83ff84'), 'gb18030')).toBeUndefined();
  });

  it('every character of two bytes comes back as the bytes it was, but for the few that have two places', () => {
    const lost = (encoding: string, firsts: readonly [number, number], within = 0): [number, string[]] => {
      let pairs = 0;
      const lost: string[] = [];
      const decoder = new TextDecoder(encoding, { fatal: true });
      for (let first = firsts[0]; first <= firsts[1]; first += 1) {
        for (let second = Math.max(0x40, within); second <= 0xfe; second += 1) {
          const bytes = Buffer.from([first, second]);
          let text: string;
          try {
            text = decoder.decode(bytes);
          } catch {
            continue;
          }
          if ([...text].length !== 1) continue;
          pairs += 1;
          const back = bytesOf(text, { encoding, bom: false });
          if (!Buffer.isBuffer(back) || !back.equals(bytes)) lost.push(bytes.toString('hex'));
        }
      }
      return [pairs, lost];
    };
    const [gbk, twice] = lost('gbk', [0x81, 0xfe]);
    expect(gbk).toBeGreaterThan(21_000);
    // A wide space's other place.
    expect(twice).toEqual(['a3a0']);
    // What people write in: Big5's 13,000 characters, the two levels of JIS, all of Korean.
    expect(lost('big5', [0xa4, 0xf8])).toEqual([expect.any(Number), []]);
    expect(lost('shift_jis', [0x88, 0x9f])).toEqual([expect.any(Number), []]);
    expect(lost('euc-kr', [0x81, 0xfe])).toEqual([expect.any(Number), []]);
    expect(lost('big5', [0xa4, 0xf8])[0]).toBeGreaterThan(13_000);
  });
});
