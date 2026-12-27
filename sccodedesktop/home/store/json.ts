/**
 * The home's JSON files that a person may change by hand: read in one way. Some editors, and some shells writing a file
 * on Windows, put a mark (a byte order mark) before the first character, which is no part of what is said, and some of
 * them write two bytes a character.
 */

import { readFileSync } from 'node:fs';

/** Why the settings could not be used, said so the person can fix the file. */
export class BadSettings extends Error {}

/** What the file at `path` holds; one that cannot be read or is not JSON says why. */
export function readJson(path: string): unknown {
  let text: string | undefined;
  try {
    const bytes = readFileSync(path);
    text = bytes.toString(bytes[0] === 0xff && bytes[1] === 0xfe ? 'utf16le' : 'utf8').replace(/^\uFEFF/, '');
    return JSON.parse(text) as unknown;
  } catch (error) {
    throw new BadSettings(`${path} is not valid JSON: ${text === undefined ? (error as Error).message : whyNoJson(text, error)}`);
  }
}

/** So many characters before the place, and after it, are quoted by the engine. */
const AROUND = 10;
/**
 * What is wrong in a text that is no JSON, and where. The engine quotes what stands around an unexpected character: in
 * these files that may be a key, and what is wrong with them is told to the model too. The place is said instead.
 */
export function whyNoJson(text: string, error: unknown): string {
  const { message } = error as Error;
  const found = /^(Unexpected token '[^]{1,2}'), (\.\.\.)?"([^]*)"(\.\.\.)? is not valid JSON$/.exec(message);
  if (found === null) return message.includes('"') ? 'it holds something else' : message;
  const [, what, before, quoted, after] = found;
  const at = before !== undefined ? text.indexOf(quoted!) + AROUND : after !== undefined ? quoted!.length - AROUND : -1;
  if (at < 0 || (before !== undefined && text.indexOf(quoted!) !== text.lastIndexOf(quoted!))) return what!;
  const lines = text.slice(0, at).split('\n');
  return `${what!} (line ${String(lines.length)} column ${String(lines.at(-1)!.length + 1)})`;
}
