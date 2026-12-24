/**
 * What a running program prints, collected as it was: shown live, kept inline while it is
 * short; once long, it goes to the session's `files/` and the start and end come back, with where the rest is. What
 * one call keeps on disk has a limit (`KEEP_FILE_BYTES`): past it, the file stops and the result says it was cut.
 */

import { decoderFor, type Decoder } from './encoding.ts';
import { Keeping, type Kept } from './keep.ts';

/** Text kept inline: the start and, mostly, the end (where errors and test summaries are). */
export const KEEP_HEAD = 4_000;
export const KEEP_TAIL = 16_000;

/**
 * The most one call keeps on disk. A long build or test log runs to a few MB; 32 MiB is several times that, and is
 * still a file a model can search and page through. Past it, a command prints faster than anyone reads (a loop,
 * `yes`, a binary sent to the terminal: a review measured 7.4 GB in 5 s before this limit), and what is kept after the limit
 * would only fill the disk the home is on. The command is not stopped for printing: it runs to its own end or its
 * timeout, what it prints is still read (so it never blocks on a full pipe), shown live, and its end still comes back.
 */
export const KEEP_FILE_BYTES = 32 * 1024 * 1024;

/** A text cut at its ends, without the half of a character (an emoji takes two places) a cut may have left there. */
const unhalved = (text: string): string => text.replace(/^[\udc00-\udfff]/, '').replace(/[\ud800-\udbff]$/, '');
/** The first characters of a text, `most` at most, whole ones; and the last. */
export const firstOf = (text: string, most: number): string => (text.length <= most ? text : unhalved(text.slice(0, most)));
export const lastOf = (text: string, most: number): string => (text.length <= most ? text : unhalved(text.slice(text.length - most)));

const MIB = 1024 * 1024;
const sizeOf = (bytes: number): string => (bytes % MIB === 0 ? `${String(bytes / MIB)} MiB` : `${String(bytes)} bytes`);

export class Output {
  readonly #files: string;
  readonly #label: string;
  readonly #live: (text: string) => void;
  readonly #limit: number;
  #pending: string[] = [];
  #head = '';
  #tail = '';
  #size = 0;
  #file: Keeping | undefined;

  /** `files` is the session's `files/`; `label` names the unfinished file while it is written; `limit`, in bytes, what is kept of it. */
  constructor(files: string, label: string, live: (text: string) => void, limit = KEEP_FILE_BYTES) {
    this.#files = files;
    this.#label = label;
    this.#live = live;
    this.#limit = limit;
  }

  /** A decoder per stream, so a character split across two chunks is joined, not garbled. What is not UTF-8 is read as the computer's older encoding. */
  static decoder(): Decoder {
    return decoderFor();
  }

  take(text: string): void {
    if (text === '') return;
    this.#size += text.length;
    this.#live(text);
    if (this.#head.length < KEEP_HEAD) this.#head += text.slice(0, KEEP_HEAD - this.#head.length);
    this.#tail = (this.#tail + text).slice(-KEEP_TAIL);
    // Once it is too long to keep inline, everything from the start goes to the file.
    if (this.#file === undefined && this.#size > KEEP_HEAD + KEEP_TAIL) {
      this.#file = new Keeping(this.#files, '.txt', this.#label, this.#limit);
      this.#file.write(this.#pending.join(''));
      this.#pending = [];
    }
    if (this.#file === undefined) this.#pending.push(text);
    else this.#file.write(text);
  }

  /** The text to give back, and where the whole of it is kept when it was long. */
  async end(): Promise<{ readonly body: string; readonly kept?: Kept }> {
    if (this.#file === undefined) return { body: this.#pending.join('') };
    const [head, tail] = [unhalved(this.#head), unhalved(this.#tail)];
    const between = this.#size - head.length - tail.length;
    const cut = this.#file.cut;
    try {
      const kept = await this.#file.end();
      const where = cut
        ? `the output was cut at ${sizeOf(this.#limit)}: the part before the cut is kept in ${kept.absolute}; the rest, apart from the end below, was not kept`
        : `the whole output is in ${kept.absolute}`;
      return { body: `${head}\n\n[… ${String(between)} characters in between; ${where} …]\n\n${tail}`, kept };
    } catch (error) {
      return { body: `${head}\n\n[… ${String(between)} characters in between; they could not be kept: ${error instanceof Error ? error.message : String(error)} …]\n\n${tail}` };
    }
  }
}

/** The output and the notes after it, as one text: never empty. */
export function said(body: string, notes: readonly string[]): string {
  return [body.replace(/(?:\r?\n)+$/, ''), ...notes].filter((part) => part !== '').join('\n') || '(no output)';
}
