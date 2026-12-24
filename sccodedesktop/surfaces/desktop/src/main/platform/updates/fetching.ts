/**
 * Fetching a release's file: written beside its place as it comes (`.part`), going on from there when the connection
 * was cut or the app closed, and given its name only when its size and SHA-256 are the ones that were signed.
 */

import { createHash } from 'node:crypto';
import { createReadStream } from 'node:fs';
import { mkdir, open, rm, stat, statfs } from 'node:fs/promises';
import { dirname } from 'node:path';

import { renameOverSoon } from '@sccode/session/over';

import { UpdateTrouble, type UpdateFile } from './manifest.ts';

export type Fetch = (url: string, init: { readonly headers: Record<string, string>; readonly signal: AbortSignal }) => Promise<Response>;

export interface Fetching {
  readonly fetch: Fetch;
  readonly url: string;
  readonly file: UpdateFile;
  readonly to: string;
  /** Room needed beside the file itself, for what is made of it (bytes). */
  readonly room?: number;
  readonly free?: (folder: string) => Promise<number>;
  readonly progress?: (got: number) => void;
  readonly signal?: AbortSignal;
  /** With nothing coming for this long, the connection counts as cut (ms). */
  readonly quietMs?: number;
}

export const freeIn = async (folder: string): Promise<number> => {
  const { bavail, bsize } = await statfs(folder);
  return bavail * bsize;
};
const sizeOf = async (path: string): Promise<number> => (await stat(path).catch(() => undefined))?.size ?? 0;

export function sha256(path: string): Promise<string> {
  return new Promise((done, failed) => {
    const hash = createHash('sha256');
    createReadStream(path).on('data', (piece) => hash.update(piece)).on('error', failed).on('end', () => done(hash.digest('hex')));
  });
}

/** Cut, it goes on by itself this many times as long as something more came each time. */
const AGAIN = 5;

export async function fetchFile(asked: Fetching): Promise<string> {
  const { file, to, free = freeIn } = asked;
  await mkdir(dirname(to), { recursive: true });
  if ((await sizeOf(to)) === file.size && (await sha256(to)) === file.sha256) return to;
  const part = `${to}.part`;
  if ((await sizeOf(part)) > file.size) await rm(part, { force: true });
  let began = await sizeOf(part);
  for (;;) {
    const need = file.size - (await sizeOf(part)) + (asked.room ?? 0);
    if ((await free(dirname(to))) < need) throw new UpdateTrouble('space', `${String(need)} bytes are needed`);
    for (let cut = 0, before = await sizeOf(part); before < file.size; ) {
      try {
        await more(asked, part);
        break;
      } catch (error) {
        if (error instanceof UpdateTrouble && error.trouble !== 'network') throw error;
        const now = await sizeOf(part);
        cut += 1;
        if (asked.signal?.aborted === true || now <= before || cut > AGAIN) throw error;
        before = now;
      }
    }
    if ((await sha256(part)) === file.sha256) break;
    await rm(part, { force: true });
    // Begun from an earlier piece, that piece may have been another file's: once from the start.
    if (began === 0) throw new UpdateTrouble('damaged', `${file.name} is not the file that was signed`);
    began = 0;
  }
  await renameOverSoon(part, to);
  return to;
}

/** Gets what is missing, from where the part ends. */
async function more({ fetch, url, file, progress, signal, quietMs = 30_000 }: Fetching, part: string): Promise<void> {
  const from = await sizeOf(part);
  const stop = new AbortController();
  const quiet = setTimeout(() => stop.abort(new Error('nothing came')), quietMs);
  const stopped = (): void => stop.abort(signal?.reason);
  if (signal?.aborted === true) stopped();
  signal?.addEventListener('abort', stopped, { once: true });
  let out: Awaited<ReturnType<typeof open>> | undefined;
  try {
    const answer = await fetch(url, { headers: from === 0 ? {} : { Range: `bytes=${String(from)}-` }, signal: stop.signal });
    if (!answer.ok || answer.body === null) {
      // What is asked from is past the end of what is there: another file now.
      if (answer.status === 416) await rm(part, { force: true });
      throw new UpdateTrouble('network', `${url}: ${String(answer.status)}`);
    }
    // Without the part that was asked for, it sends the whole: from the start then.
    const goesOn = from > 0 && answer.status === 206 && (answer.headers.get('content-range')?.startsWith(`bytes ${String(from)}-`) ?? false);
    out = await open(part, goesOn ? 'a' : 'w');
    let got = goesOn ? from : 0;
    progress?.(got);
    for await (const piece of answer.body as unknown as AsyncIterable<Uint8Array>) {
      quiet.refresh();
      got += piece.byteLength;
      if (got > file.size) {
        await rm(part, { force: true });
        throw new UpdateTrouble('damaged', `${file.name} is larger than what was signed`);
      }
      await out.write(piece);
      progress?.(got);
    }
    if (got < file.size) throw new UpdateTrouble('network', `${file.name}: cut at ${String(got)} of ${String(file.size)}`);
  } catch (error) {
    if (error instanceof UpdateTrouble) throw error;
    if ((error as NodeJS.ErrnoException).code === 'ENOSPC') {
      // The disk is the person's: a piece of an update does not keep it full.
      await out?.close().catch(() => undefined);
      out = undefined;
      await rm(part, { force: true });
      throw new UpdateTrouble('space', 'the disk is full');
    }
    throw new UpdateTrouble('network', `${url}: ${error instanceof Error ? error.message : String(error)}`);
  } finally {
    clearTimeout(quiet);
    signal?.removeEventListener('abort', stopped);
    await out?.close().catch(() => undefined);
  }
}
