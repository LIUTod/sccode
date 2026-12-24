/** Files the window writes where the person chose: a name every system takes, and nothing written over. */

import { writeFileSync } from 'node:fs';
import { join } from 'node:path';

/** Longer names are refused by some file systems, in bytes: Chinese takes three a letter. */
const LONGEST = 80;

/** The words as a file's name: without what a system refuses in one, or keeps for itself (Windows: `CON`, `NUL`). */
export function fileName(words: string, ending: string): string {
  const plain = [...words.replace(/[\u0000-\u001f\\/:*?"<>|]+/g, ' ').replace(/\s+/g, ' ')].slice(0, LONGEST).join('').replace(/^[. ]+|[. ]+$/g, '');
  const name = plain === '' ? 'session' : plain.replace(/^(con|prn|aux|nul|com\d|lpt\d)(?=\.|$)/i, '$1_');
  return `${name}.${ending}`;
}

/** Writes a file into the folder under these words; a name already there gets a number after it. Gives where it is. */
export function writeBeside(folder: string, words: string, ending: string, text: string): string {
  const name = fileName(words, ending).slice(0, -(ending.length + 1));
  for (let nth = 1; ; nth += 1) {
    const path = join(folder, `${nth === 1 ? name : `${name} ${String(nth)}`}.${ending}`);
    try {
      writeFileSync(path, text, { flag: 'wx' });
      return path;
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== 'EEXIST') throw error;
    }
  }
}

/** What a picture in the page is, by its address there: the ending of its file, and the file. Undefined for any other address. */
export function pictureIn(address: string): { readonly ending: string; readonly bytes: Buffer } | undefined {
  const [, type, encoding, written] = /^data:image\/([a-z0-9.+-]+)(?:;[^;,]*)*?(;base64)?,(.*)$/is.exec(address) ?? [];
  if (type === undefined || written === undefined) return undefined;
  const ending = { jpeg: 'jpg', 'svg+xml': 'svg', 'x-icon': 'ico' }[type.toLowerCase()] ?? type.toLowerCase().replace(/[^a-z0-9]/g, '');
  return { ending, bytes: encoding === undefined ? Buffer.from(decodeURIComponent(written)) : Buffer.from(written, 'base64') };
}
