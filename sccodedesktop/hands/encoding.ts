/**
 * Text that is not UTF-8. A program on a Chinese Windows prints in the system's code page,
 * and old projects have files in it, on every system. Here is how such text is told from UTF-8, read, and written
 * back; pure but for one question to Windows. The characters are the runtime's own decoder's: nothing is carried along.
 *
 * - `decoderFor`: what a program prints, in pieces as it comes, both encodings in one stream.
 * - `textIn`, `bytesOf`: a file, whole, and back into the same encoding.
 * - `olderHere`: which older encoding this computer has.
 */

import { isAscii, isUtf8 } from 'node:buffer';
import { execFileSync } from 'node:child_process';
import { win32 } from 'node:path';

export interface Decoder {
  /** The text of the bytes that can be told; the rest waits for the next. */
  write(chunk: Buffer): string;
  /** What waited, when nothing more comes. */
  end(): string;
}

// ---------- how long a character is, by its first bytes: 0 when more of them are needed, -1 when it is none

type Length = (bytes: Uint8Array, at: number) => number;

const utf8Length: Length = (bytes, at) => {
  const first = bytes[at]!;
  const long = first < 0x80 ? 1 : first < 0xc2 ? -1 : first < 0xe0 ? 2 : first < 0xf0 ? 3 : first < 0xf5 ? 4 : -1;
  for (let n = 1; n < long; n += 1) {
    const next = bytes[at + n];
    if (next === undefined) return 0;
    // The second byte's range is narrower after some: no longer forms, no halves of a pair, nothing past the last one.
    const least = n > 1 ? 0x80 : first === 0xe0 ? 0xa0 : first === 0xf0 ? 0x90 : 0x80;
    const most = n > 1 ? 0xbf : first === 0xed ? 0x9f : first === 0xf4 ? 0x8f : 0xbf;
    if (next < least || next > most) return -1;
  }
  return long;
};
/**
 * How much of a character of UTF-8 stands before a letter of ASCII, or before the end: a program cut its text by the
 * byte. 0 when it is not that.
 */
function cutShort(bytes: Uint8Array, at: number): number {
  const first = bytes[at]!;
  const long = first < 0xc2 ? 0 : first < 0xe0 ? 2 : first < 0xf0 ? 3 : first < 0xf5 ? 4 : 0;
  let had = 1;
  while (had < long && bytes[at + had]! >= 0x80 && bytes[at + had]! <= 0xbf) had += 1;
  return had < long && (bytes[at + had] ?? 0) < 0x80 ? had : 0;
}
const isFirst = (byte: number): boolean => byte >= 0x81 && byte <= 0xfe;
const digit = (byte: number): boolean => byte >= 0x30 && byte <= 0x39;
/** `alone`: a byte that is a character by itself; `second`: one that can follow a first. */
const pairs =
  (first: (byte: number) => boolean, second: (byte: number) => boolean, alone: (byte: number) => boolean = () => false): Length =>
  (bytes, at) => {
    if (bytes[at]! < 0x80 || alone(bytes[at]!)) return 1;
    if (!first(bytes[at]!)) return -1;
    const next = bytes[at + 1];
    return next === undefined ? 0 : second(next) ? 2 : -1;
  };
const inPairs = pairs(isFirst, (byte) => byte >= 0x40 && byte !== 0x7f && byte !== 0xff);
const gb18030: Length = (bytes, at) => {
  const next = bytes[at + 1];
  if (next === undefined || !digit(next) || !isFirst(bytes[at]!)) return inPairs(bytes, at);
  const [third, fourth] = [bytes[at + 2], bytes[at + 3]];
  if (third === undefined) return 0;
  if (!isFirst(third)) return -1;
  return fourth === undefined ? 0 : digit(fourth) ? 4 : -1;
};
/** The encodings of two bytes a character. Every other one known here has one byte for each. */
const LENGTHS: Readonly<Record<string, Length>> = {
  gb18030,
  big5: pairs(isFirst, (byte) => (byte >= 0x40 && byte <= 0x7e) || (byte >= 0xa1 && byte <= 0xfe)),
  shift_jis: pairs((byte) => (byte >= 0x81 && byte <= 0x9f) || (byte >= 0xe0 && byte <= 0xfc), (byte) => byte >= 0x40 && byte !== 0x7f && byte <= 0xfc, (byte) => byte === 0x80 || (byte >= 0xa1 && byte <= 0xdf)),
  'euc-kr': pairs(isFirst, (byte) => byte >= 0x41 && byte <= 0xfe),
};
const single: Length = () => 1;

// ---------- what a program prints

/** This many characters of two bytes in a row, all right in UTF-8, are UTF-8: four in GBK that happen to be so are one in a thousand. */
const TELLING = 4;

/** Where the usual characters have both bytes above 0xA0. */
const IN_TWO: ReadonlySet<Length> = new Set([LENGTHS['gb18030']!, LENGTHS['euc-kr']!, LENGTHS['big5']!]);
const letter = (byte: number): boolean => (byte | 0x20) >= 0x61 && (byte | 0x20) <= 0x7a;
/**
 * Whether characters of two bytes in UTF-8, standing by themselves, are ones nobody writes so (`Ŀ¼` is `目录`): one of
 * them neither a sign or letter of Western Europe, nor Greek, nor Cyrillic; and all of them usual in the older one.
 */
function strange(bytes: Uint8Array, from: number, to: number): boolean {
  let any = false;
  for (let at = from; at < to; at += 2) {
    if (bytes[at + 1]! <= 0xa0) return false;
    const first = bytes[at]!;
    if (first > 0xc3 && (first < 0xcd || first > 0xd1)) any = true;
  }
  return any;
}

/**
 * Reads UTF-8, and where it is not that, the older encoding. Told a stretch at a time (the characters between two of
 * ASCII): programs of both kinds write into one stream, a line of `cmd`'s between lines of git's. Two bytes can be a
 * character of either (`通` in GBK is `ͨ` in UTF-8), so a stretch of only those is as what came before it.
 */
class Mixed implements Decoder {
  readonly #which: () => string;
  #older: InstanceType<typeof TextDecoder> | undefined;
  #length: Length = single;
  #held: Buffer = Buffer.alloc(0);
  /** What the last stretch was that could be only one of the two. */
  #lately: 'utf-8' | 'older' | undefined;
  /** The byte before what is being read. */
  #before = 0;
  /** What the stretch being read is, once told. */
  #now: 'utf-8' | 'older' | undefined;

  constructor(which: () => string) {
    this.#which = which;
  }

  write(chunk: Buffer): string {
    return this.#read(chunk, false);
  }

  end(): string {
    return this.#read(Buffer.alloc(0), true);
  }

  #read(chunk: Buffer, last: boolean): string {
    const bytes = this.#held.length === 0 ? chunk : Buffer.concat([this.#held, chunk]);
    this.#held = Buffer.alloc(0);
    if (bytes.length === 0) return '';
    if (isAscii(bytes)) {
      this.#now = undefined;
      this.#before = bytes[bytes.length - 1]!;
      return bytes.toString('latin1');
    }
    if (this.#older === undefined) {
      const which = this.#which();
      this.#older = new TextDecoder(which);
      this.#length = LENGTHS[which] ?? single;
    }
    const older = this.#older;
    // A zero byte: not text. Shown as it always was, never as characters of the older encoding.
    const text = !bytes.includes(0);
    // The most of what there is: no older character lately, every stretch in it whole, and none to look at twice.
    if (this.#lately === 'utf-8' && bytes[bytes.length - 1]! < 0x80 && isUtf8(bytes)) {
      const text = bytes.toString('utf8');
      if (!/[\u0100-\u033f\u0480-\u07ff]/.test(text)) {
        this.#now = undefined;
        this.#before = bytes[bytes.length - 1]!;
        return text;
      }
    }
    let out = '';
    let at = 0;
    /** From here on, read the same way and not given yet. */
    let from = 0;
    let how: 'utf-8' | 'older' = 'utf-8';
    const give = (next: 'utf-8' | 'older'): void => {
      if (next === how) return;
      if (at > from) out += how === 'utf-8' ? bytes.toString('utf8', from, at) : older.decode(bytes.subarray(from, at));
      from = at;
      how = next;
    };
    while (at < bytes.length) {
      if (bytes[at]! < 0x80) {
        this.#now = undefined;
        at += 1;
        continue;
      }
      if (this.#now === undefined) {
        const told = text ? this.#told(bytes, at, last) : 'utf-8';
        if (told === undefined) break;
        this.#now = told;
      }
      const length = (this.#now === 'utf-8' ? utf8Length : this.#length)(bytes, at);
      if (length > 0) {
        give(this.#now);
        at += length;
        continue;
      }
      if (length === 0 && !last) break;
      // Not one of these: the other, from here on, or neither. A byte that is neither is marked by the decoder.
      const other = this.#now === 'utf-8' ? 'older' : 'utf-8';
      const cut = this.#now === 'utf-8' ? cutShort(bytes, at) : 0;
      if (length < 0 && text && cut === 0 && (other === 'utf-8' ? utf8Length : this.#length)(bytes, at) > 0) {
        this.#now = this.#lately = other;
        continue;
      }
      give('utf-8');
      at += length === 0 ? bytes.length - at : Math.max(1, cut);
      this.#now = undefined;
    }
    const rest = at;
    give(how === 'utf-8' ? 'older' : 'utf-8');
    this.#held = Buffer.from(bytes.subarray(rest));
    if (rest > 0) this.#before = bytes[rest - 1]!;
    return out;
  }

  /** What the stretch that begins at `at` is; undefined while it cannot be told and more may come. */
  #told(bytes: Buffer, at: number, last: boolean): 'utf-8' | 'older' | undefined {
    const said = (what: 'utf-8' | 'older'): 'utf-8' | 'older' => (this.#lately = what);
    let count = 0;
    let next = at;
    for (; ; count += 1) {
      const length = next >= bytes.length ? 0 : bytes[next]! < 0x80 ? undefined : utf8Length(bytes, next);
      if (length === -1) {
        // Cut in the middle of a character, unless the older one is what was printed lately (or, a letter each, may be).
        if (cutShort(bytes, next) > 1 && (this.#lately === 'utf-8' || (this.#lately === undefined && this.#length !== single))) return 'utf-8';
        return this.#length(bytes, at) >= 0 ? said('older') : 'utf-8';
      }
      if (length === undefined || (length === 0 && last)) break;
      // Where every byte is a character of the older one, what has been right in UTF-8 so far is that.
      if (length === 0) return this.#length === single && count > 0 ? said('utf-8') : undefined;
      if (this.#length === single || length > 2 || count + 1 === TELLING) return said('utf-8');
      next += length;
    }
    if (this.#lately === 'older') return this.#length(bytes, at) > 0 ? 'older' : 'utf-8';
    return IN_TWO.has(this.#length) && !letter(at > 0 ? bytes[at - 1]! : this.#before) && !letter(bytes[next] ?? 0) && strange(bytes, at, next) ? 'older' : 'utf-8';
  }
}

/** Reads what a program prints: `older` where it is not UTF-8, this computer's by default, asked for when there is something but ASCII. */
export const decoderFor = (older: string | (() => string) = () => olderHere().output): Decoder => new Mixed(typeof older === 'string' ? () => older : older);

/** What a program printed, whole. */
export function printedText(bytes: Buffer): string {
  const decoder = decoderFor();
  return decoder.write(bytes) + decoder.end();
}

// ---------- a file

/** What a file's text is written in: a decoder's name for it, and whether it begins with a byte-order mark. */
export interface Written {
  readonly encoding: string;
  readonly bom: boolean;
}

const decoded = (bytes: Uint8Array, encoding: string): string | undefined => {
  try {
    return new TextDecoder(encoding, { fatal: true, ignoreBOM: true }).decode(bytes);
  } catch {
    return undefined;
  }
};

/** Control characters that text does not have (a file's last ^Z, tabs, line and page ends, colours are in some). */
const NOT_TEXT = /[\0-\x07\x0e-\x19\x1c-\x1f\x7f]/;
/** Encodings of the Latin alphabet: a few letters above ASCII among many of it, so what is Chinese stands out. */
const LATIN = new Set(['windows-1252', 'windows-1250', 'windows-1254', 'windows-1257', 'windows-1258']);

/**
 * The text of a whole file in an encoding of two bytes a character, when it reads as that. Bytes of another encoding
 * often can be read so and come out as nonsense: a letter with an accent takes the letter after it with it.
 */
function likely(bytes: Uint8Array, encoding: string): string | undefined {
  const text = decoded(bytes, encoding);
  if (text === undefined || NOT_TEXT.test(text) || /[\ue000-\uf8ff]/.test(text)) return undefined;
  const length = LENGTHS[encoding]!;
  let all = 0;
  let low = 0;
  for (let at = 0; at < bytes.length; ) {
    const long = length(bytes, at);
    // The runtime's decoders do not all refuse the same: a byte that begins no character here is none.
    if (long <= 0) return undefined;
    if (bytes[at]! >= 0x80) {
      all += 1;
      if (long === 2 && bytes[at + 1]! < 0x80) low += 1;
    }
    at += long;
  }
  // In these two, what people write has both bytes above ASCII, nearly always.
  if ((encoding === 'gb18030' || encoding === 'euc-kr') && low * 3 > all) return undefined;
  // One character by itself in the middle of a word, most of the time: letters with accents.
  const stretches = text.match(/[^\x00-\x7f]+/g)?.length ?? 0;
  const inWords = text.match(/(?<=[a-z])[^\x00-\x7f](?=[a-z\s,.])/gi)?.length ?? 0;
  if (inWords * 2 > stretches) return undefined;
  if (encoding === 'shift_jis' && (text.match(/[\uff61-\uff9f]/g)?.length ?? 0) * 2 > all) return undefined;
  return text;
}

const marked = (bytes: Uint8Array): string | undefined => (bytes[0] === 0xef && bytes[1] === 0xbb && bytes[2] === 0xbf ? 'utf-8' : bytes[0] === 0xff && bytes[1] === 0xfe ? 'utf-16le' : bytes[0] === 0xfe && bytes[1] === 0xff ? 'utf-16be' : undefined);

/**
 * A file's text, and what it is written in: UTF-8; what its byte-order mark says; this computer's older encoding, or
 * GBK, when it reads as that; a Western one, when it is mostly ASCII. Undefined when it is none of these, or no text.
 * `known` says what the older one is instead of asking the computer.
 */
export function textIn(bytes: Uint8Array, known?: string): ({ readonly text: string } & Written) | undefined {
  const mark = marked(bytes);
  const text = decoded(bytes, mark ?? 'utf-8');
  if (text !== undefined) return { text: mark === undefined ? text : text.slice(1), encoding: mark ?? 'utf-8', bom: mark !== undefined };
  if (mark !== undefined || bytes.subarray(0, 8000).includes(0)) return undefined;
  const older = known ?? olderHere().files;
  const wide = [...(LENGTHS[older] === undefined ? [] : [older]), ...(LENGTHS[older] === undefined && !LATIN.has(older) ? [] : ['gb18030'])];
  for (const encoding of new Set(wide)) {
    const found = likely(bytes, encoding);
    if (found !== undefined) return { text: found, encoding: encoding !== 'gb18030' ? encoding : inFours(bytes) ? 'gb18030' : 'gbk', bom: false };
  }
  let above = 0;
  for (const byte of bytes) if (byte >= 0x80) above += 1;
  const narrow = LENGTHS[older] === undefined ? older : 'windows-1252';
  // Every byte is a character there, so it never says no: only for text that is ASCII but for a few.
  if (LATIN.has(narrow) && above * 4 > bytes.length) return undefined;
  const found = new TextDecoder(narrow).decode(bytes);
  return NOT_TEXT.test(found) ? undefined : { text: found, encoding: narrow, bom: false };
}

/** Whether characters of four bytes are among them: GB 18030, not GBK, which its readers do not know. */
function inFours(bytes: Uint8Array): boolean {
  for (let at = 0; at < bytes.length; ) {
    const long = Math.max(1, gb18030(bytes, at));
    if (long === 4) return true;
    at += long;
  }
  return false;
}

/** Of two places in Big5, these are written in the second: the first are signs that look like them (十 is one of the numerals of Suzhou there). */
const LAST: ReadonlySet<string> = new Set(['═', '╞', '╡', '╪', '十', '卅']);
/** The bytes of each character of an encoding, made from its decoder the first time something is written in it. */
const tables = new Map<string, ReadonlyMap<string, number>>();
function tableOf(encoding: string): ReadonlyMap<string, number> {
  const known = tables.get(encoding);
  if (known !== undefined) return known;
  const table = new Map<string, number>();
  const add = (text: string, bytes: number): void => {
    if (text !== '\ufffd' && (!table.has(text) || (encoding === 'big5' && LAST.has(text)))) table.set(text, bytes);
  };
  const decoder = new TextDecoder(encoding);
  for (let byte = 0x80; byte <= 0xff; byte += 1) if ((LENGTHS[encoding === 'gbk' ? 'gb18030' : encoding] ?? single)(Uint8Array.of(byte, 0x0a), 0) === 1) add(decoder.decode(Uint8Array.of(byte)), byte);
  if (encoding === 'gbk' || encoding === 'gb18030' || LENGTHS[encoding] !== undefined) {
    // Where a character has two places, the one that is written: Big5's own before those added to it, and IBM's before NEC's.
    const order = Array.from({ length: 0xfe - 0x81 + 1 }, (_, at) => 0x81 + at);
    const late = (first: number): boolean => (encoding === 'big5' ? first < 0xa1 : encoding === 'shift_jis' ? first === 0xed || first === 0xee : false);
    const wanted: number[] = [];
    for (const first of [...order.filter((one) => !late(one)), ...order.filter(late)]) for (let second = 0x40; second <= 0xfe; second += 1) if (second !== 0x7f) wanted.push((first << 8) | second);
    // All in one go, a line for each: 24,000 calls would take a hundred times as long.
    const all = Buffer.alloc(wanted.length * 3, 0x0a);
    wanted.forEach((pair, at) => all.writeUInt16BE(pair, at * 3));
    decoder.decode(all).split('\n').forEach((text, at) => {
      // Longer: no character, the second byte came out by itself.
      if (at < wanted.length && (text.length === 1 || (text.length === 2 && text >= '\ud800' && text < '\udc00'))) add(text, wanted[at]!);
    });
  }
  tables.set(encoding, table);
  return table;
}

/** The characters of GB 18030 with four bytes, up to U+FFFF; those above follow a rule. */
let fours: ReadonlyMap<string, number> | undefined;
function foursOf(): ReadonlyMap<string, number> {
  if (fours !== undefined) return fours;
  const count = 39_420;
  const all = Buffer.alloc(count * 5, 0x0a);
  for (let n = 0; n < count; n += 1) all.writeUInt32BE(fourBytes(n), n * 5);
  const table = new Map<string, number>();
  new TextDecoder('gb18030').decode(all).split('\n').forEach((text, at) => {
    if (text.length === 1 && text !== '\ufffd') table.set(text, fourBytes(at));
  });
  return (fours = table);
}
const fourBytes = (n: number): number => (((0x81 + Math.floor(n / 12_600)) << 24) | ((0x30 + (Math.floor(n / 1260) % 10)) << 16) | ((0x81 + (Math.floor(n / 10) % 126)) << 8) | (0x30 + (n % 10))) >>> 0;

/** Text as the bytes of a file written so; or the first character that cannot be written in it. */
export function bytesOf(text: string, written: Written): Buffer | { readonly cannot: string } {
  const { encoding, bom } = written;
  const whole = bom ? `\ufeff${text}` : text;
  if (encoding === 'utf-8') return Buffer.from(whole, 'utf8');
  if (encoding === 'utf-16le') return Buffer.from(whole, 'utf16le');
  if (encoding === 'utf-16be') return Buffer.from(whole, 'utf16le').swap16();
  const table = tableOf(encoding);
  const out = Buffer.allocUnsafe(text.length * 4);
  let at = 0;
  for (const character of text) {
    const point = character.codePointAt(0)!;
    if (point < 0x80) {
      out[at++] = point;
      continue;
    }
    const bytes = table.get(character) ?? (encoding !== 'gb18030' ? undefined : point > 0xffff ? fourBytes(point - 0x10000 + 189_000) : foursOf().get(character));
    if (bytes === undefined) return { cannot: character };
    const long = bytes > 0xffff ? 4 : bytes > 0xff ? 2 : 1;
    at = out.writeUIntBE(bytes, at, long);
  }
  return Buffer.from(out.subarray(0, at));
}

/** Whether a file's text, written again, is these bytes: a few characters have two places in an older encoding, and only one is written. */
export function sameAgain(bytes: Uint8Array, read: { readonly text: string } & Written): boolean {
  if (read.encoding === 'utf-8') return true;
  const again = bytesOf(read.text, read);
  return Buffer.isBuffer(again) && again.equals(bytes);
}

/** A file with its text changed by `change`, in its own encoding, the rest of it byte for byte; or why it cannot be. */
export function rewritten(bytes: Uint8Array, change: (text: string) => string | undefined): Buffer | 'changed' | 'not-text' | 'not-kept' {
  const read = textIn(bytes);
  if (read === undefined) return 'not-text';
  const next = change(read.text);
  if (next === undefined) return 'changed';
  const made = sameAgain(bytes, read) ? bytesOf(next, read) : undefined;
  return Buffer.isBuffer(made) ? made : 'not-kept';
}

// ---------- this computer's

export interface Older {
  /** What programs print in, where it is not UTF-8. */
  readonly output: string;
  /** What files are in. */
  readonly files: string;
}

export interface Pages {
  readonly ansi: number;
  readonly oem: number;
}

const PAGES: Readonly<Record<number, string>> = { 874: 'windows-874', 866: 'ibm866', 932: 'shift_jis', 936: 'gb18030', 949: 'euc-kr', 950: 'big5', 20866: 'koi8-r', 54936: 'gb18030', ...Object.fromEntries(Array.from({ length: 9 }, (_, at) => [1250 + at, `windows-${String(1250 + at)}`])) };
const BY_LANGUAGE: Readonly<Record<string, string>> = {
  ja: 'shift_jis', ko: 'euc-kr', th: 'windows-874', vi: 'windows-1258', el: 'windows-1253', tr: 'windows-1254', he: 'windows-1255', ar: 'windows-1256', fa: 'windows-1256',
  ...Object.fromEntries(['ru', 'uk', 'be', 'bg', 'mk', 'sr'].map((one) => [one, 'windows-1251'])),
  ...Object.fromEntries(['pl', 'cs', 'sk', 'hu', 'ro', 'hr', 'sl'].map((one) => [one, 'windows-1250'])),
  ...Object.fromEntries(['lt', 'lv', 'et'].map((one) => [one, 'windows-1257'])),
};
const BY_REGION: Readonly<Record<string, string>> = { CN: 'gb18030', SG: 'gb18030', TW: 'big5', HK: 'big5', MO: 'big5', JP: 'shift_jis', KR: 'euc-kr' };
const BY_ZONE: readonly (readonly [RegExp, string])[] = [
  [/^Asia\/(?:Shanghai|Chongqing|Chungking|Harbin|Urumqi|Kashgar|Singapore)$|^PRC$/, 'gb18030'],
  [/^Asia\/(?:Taipei|Hong_Kong|Macau|Macao)$/, 'big5'],
  [/^Asia\/Tokyo$/, 'shift_jis'],
  [/^Asia\/Seoul$/, 'euc-kr'],
];

/** Windows' two code pages, from what `reg query` prints; undefined when it did not say. */
export function codePagesIn(printed: string): Pages | undefined {
  const of = (name: string): number => Number(new RegExp(`^\\s*${name}\\s+REG_SZ\\s+(\\d+)\\s*$`, 'm').exec(printed)?.[1] ?? Number.NaN);
  const pages = { ansi: of('ACP'), oem: of('OEMCP') };
  return Number.isNaN(pages.ansi) || Number.isNaN(pages.oem) ? undefined : pages;
}

/**
 * The older encodings of a computer: on Windows its code pages; elsewhere, and where Windows is set to UTF-8 for
 * everything, what is usual for its language, or for where it is (many work in English there).
 */
export function olderFor(facts: { readonly pages?: Pages | undefined; readonly locale: string; readonly zone: string }): Older {
  const { language, script, region } = new Intl.Locale(facts.locale);
  const place = BY_REGION[region ?? ''] ?? BY_ZONE.find(([zone]) => zone.test(facts.zone))?.[1];
  const usual = language === 'zh' ? (script === 'Hant' || (script === undefined && place === 'big5') ? 'big5' : 'gb18030') : (BY_LANGUAGE[language] ?? place ?? 'windows-1252');
  const ansi = PAGES[facts.pages?.ansi ?? 0];
  const files = ansi ?? usual;
  return { files, output: PAGES[facts.pages?.oem ?? 0] ?? files };
}

let here: Older | undefined;
/** This computer's. Windows is asked once, the first time something is not UTF-8. */
export function olderHere(): Older {
  if (here !== undefined) return here;
  let pages: Pages | undefined;
  if (process.platform === 'win32') {
    try {
      const reg = win32.join(process.env['SystemRoot'] ?? 'C:\\Windows', 'System32', 'reg.exe');
      pages = codePagesIn(execFileSync(reg, ['query', 'HKLM\\SYSTEM\\CurrentControlSet\\Control\\Nls\\CodePage'], { encoding: 'latin1', timeout: 3000, windowsHide: true, stdio: ['ignore', 'pipe', 'ignore'] }));
    } catch {
      // By the language, then.
    }
  }
  const { locale, timeZone } = Intl.DateTimeFormat().resolvedOptions();
  return (here = olderFor({ pages, locale, zone: timeZone }));
}
