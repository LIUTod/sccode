/**
 * A text file a person edits, as the bytes it is on the disk: what was not touched keeps
 * every byte: the encoding, the byte-order mark, each line's own end, and whether the last line has one. The
 * encodings are the hands' (`hands/encoding.ts`): what the model can read and change, the person can too.
 */

import { bytesOf, sameAgain, textIn } from '@sccode/hands/encoding';

import { withEnds } from './textfile.ts';

/** A zero byte near its beginning: no text, unless a byte-order mark says UTF-16. */
export const isBinary = (bytes: Uint8Array): boolean => !((bytes[0] === 0xff && bytes[1] === 0xfe) || (bytes[0] === 0xfe && bytes[1] === 0xff)) && bytes.subarray(0, 8000).includes(0);

/** Whether the file can be edited here: it is text, and what is read of it is written back as the same bytes. */
export function editable(bytes: Uint8Array): boolean {
  const read = isBinary(bytes) ? undefined : textIn(bytes);
  return read !== undefined && sameAgain(bytes, read);
}

/** The file with `text` (as `toEdit` gives it) in place of its own; as words, the letters its encoding does not have. */
export function written(file: Uint8Array, text: string): Uint8Array | string {
  const read = textIn(file) ?? { text: '', encoding: 'utf-8', bom: false };
  const put = withEnds(read.text, text);
  const bytes = bytesOf(put, read);
  return Buffer.isBuffer(bytes) ? bytes : [...new Set([...put].filter((letter) => !Buffer.isBuffer(bytesOf(letter, { ...read, bom: false }))))].slice(0, 5).join('');
}
