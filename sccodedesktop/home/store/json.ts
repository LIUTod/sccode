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
  try {
    const bytes = readFileSync(path);
    return JSON.parse(bytes.toString(bytes[0] === 0xff && bytes[1] === 0xfe ? 'utf16le' : 'utf8').replace(/^\uFEFF/, '')) as unknown;
  } catch (error) {
    throw new BadSettings(`${path} is not valid JSON: ${(error as Error).message}`);
  }
}
