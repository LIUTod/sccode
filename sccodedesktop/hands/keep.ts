/**
 * Keeping content in the session's `files/`, named by its hash: the same content is
 * kept once, and a name, once written, always means the same bytes. Records point here as `files/<name>`.
 */

import { createHash, type Hash } from 'node:crypto';
import { createWriteStream, existsSync, mkdirSync, rmSync, writeFileSync, type WriteStream } from 'node:fs';
import { join } from 'node:path';

import { renameOver } from '@sccode/home/store';

export interface Kept {
  /** As a record writes it: relative to the session's folder. */
  readonly path: string;
  /** Where it is on this computer: what a model is told, so it can read it. */
  readonly absolute: string;
}

export const hashOf = (data: string | Uint8Array): string => createHash('sha256').update(data).digest('hex');

function place(dir: string, hash: string, ext: string): Kept {
  const name = `${hash}${ext}`;
  return { path: `files/${name}`, absolute: join(dir, name) };
}

/** Keeps `data` in `dir` (the session's `files/`). Written whole under another name first, so a name never holds half a file. */
export function keep(dir: string, data: string | Uint8Array, ext = ''): Kept {
  const kept = place(dir, hashOf(data), ext);
  if (!existsSync(kept.absolute)) {
    mkdirSync(dir, { recursive: true });
    const partial = `${kept.absolute}.${String(process.pid)}.partial`;
    writeFileSync(partial, data);
    renameOver(partial, kept.absolute);
  }
  return kept;
}

/**
 * Keeps content that arrives in pieces (a long output): its name is known only at the end. At most `limit` bytes:
 * what comes after is left out, never queued, so neither the disk nor the memory waiting for it grows past that.
 */
export class Keeping {
  readonly #dir: string;
  readonly #ext: string;
  readonly #partial: string;
  readonly #limit: number;
  readonly #hash: Hash = createHash('sha256');
  readonly #stream: WriteStream;
  #size = 0;
  #cut = false;
  /** A failure to write (a full disk, no permission): reported when it ends, never thrown. */
  #failed: Error | undefined;

  constructor(dir: string, ext: string, label: string, limit = Number.POSITIVE_INFINITY) {
    this.#dir = dir;
    this.#ext = ext;
    this.#limit = limit;
    this.#partial = join(dir, `.${label}.${String(process.pid)}.partial`);
    try {
      mkdirSync(dir, { recursive: true });
    } catch (error) {
      this.#failed = error instanceof Error ? error : new Error(String(error));
    }
    this.#stream = createWriteStream(this.#partial);
    this.#stream.on('error', (error) => (this.#failed ??= error));
  }

  /** Whether something written was left out, because it came past the limit. */
  get cut(): boolean {
    return this.#cut;
  }

  write(text: string): void {
    if (this.#failed !== undefined || this.#cut || text === '') return;
    let bytes = Buffer.from(text, 'utf8');
    const room = this.#limit - this.#size;
    if (bytes.length > room) {
      // Cut where a character begins: a continuation byte (10xxxxxx) at the cut belongs to the character before it.
      let end = Math.max(room, 0);
      while (end > 0 && (bytes[end]! & 0xc0) === 0x80) end -= 1;
      bytes = bytes.subarray(0, end);
      this.#cut = true;
    }
    if (bytes.length === 0) return;
    this.#size += bytes.length;
    this.#hash.update(bytes);
    this.#stream.write(bytes);
  }

  /** Finishes the file and gives it its name. */
  end(): Promise<Kept> {
    return new Promise((done, fail) => {
      const finished = (): void => {
        if (this.#failed !== undefined) {
          rmSync(this.#partial, { force: true });
          fail(this.#failed);
          return;
        }
        try {
          const kept = place(this.#dir, this.#hash.digest('hex'), this.#ext);
          if (existsSync(kept.absolute)) rmSync(this.#partial, { force: true });
          else renameOver(this.#partial, kept.absolute);
          done(kept);
        } catch (error) {
          fail(error instanceof Error ? error : new Error(String(error)));
        }
      };
      if (this.#stream.destroyed) finished();
      else this.#stream.end(finished);
    });
  }
}
