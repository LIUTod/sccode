/** Asking the thread that reads what was had elsewhere (`thread.ts`): started when first asked, and let go, with the copies it made, once nothing has been asked for a while. */

import { rmSync } from 'node:fs';
import { rm } from 'node:fs/promises';
import { join } from 'node:path';
import { Worker } from 'node:worker_threads';

import type { DeskSetup, Listed, Source, Whole } from './desk.ts';
import type { Offers } from './setup.ts';
import type { Asked, Told } from './thread.ts';

export interface Elsewhere {
  sources(): Promise<readonly Source[]>;
  list(source: string): Promise<Listed>;
  whole(source: string, key: string): Promise<Whole>;
  offers(source: string): Promise<Offers>;
  close(): Promise<void>;
}

/** Long enough that a person choosing in a list does not wait for it again. */
const QUIET_MS = 120_000;

export function openElsewhere(setup: DeskSetup, quietMs: number = QUIET_MS): Elsewhere {
  let reading: { readonly worker: Worker; readonly copies: string } | undefined;
  let quiet: NodeJS.Timeout | undefined;
  let started = 0;
  let asks = 0;
  const waiting = new Map<number, { readonly done: (answer: unknown) => void; readonly failed: (why: Error) => void }>();

  const letGo = async (why: string): Promise<void> => {
    clearTimeout(quiet);
    const was = reading;
    reading = undefined;
    for (const { failed } of waiting.values()) failed(new Error(why));
    waiting.clear();
    if (was === undefined) return;
    await was.worker.terminate();
    // What is still held (Windows, for a moment after the thread) goes the next time one is started.
    await rm(was.copies, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 }).catch(() => {});
  };
  const start = (): Worker => {
    // What a run that ended suddenly left behind.
    if ((started += 1) === 1) {
      try {
        rmSync(setup.copies, { recursive: true, force: true });
      } catch {
        // Held by something: it is only in the way of the disk's room, not of reading.
      }
    }
    // A folder for each thread: one that is just ending may still hold its own.
    const copies = join(setup.copies, String(started));
    const worker = new Worker(new URL('./thread.ts', import.meta.url), { workerData: { ...setup, copies } satisfies DeskSetup, name: 'sccode import' });
    reading = { worker, copies };
    const gone = (why: string): void => void (reading?.worker === worker && letGo(why));
    worker.on('message', (told: Told) => {
      const one = waiting.get(told.id);
      waiting.delete(told.id);
      if ('error' in told) one?.failed(new Error(told.error));
      else one?.done(told.answer);
      if (waiting.size > 0) return;
      worker.unref();
      clearTimeout(quiet);
      quiet = setTimeout(() => void letGo('nothing was asked for a while'), quietMs);
      quiet.unref();
    });
    worker.on('error', (error) => gone(error instanceof Error ? error.message : String(error)));
    worker.on('exit', () => gone('reading was stopped'));
    return worker;
  };
  const ask = <T>(what: Asked['what'], source?: string, key?: string): Promise<T> => {
    const worker = reading?.worker ?? start();
    // Something waits for it: the program stays for the answer.
    worker.ref();
    clearTimeout(quiet);
    const id = (asks += 1);
    return new Promise<T>((done, failed) => {
      waiting.set(id, { done: done as (answer: unknown) => void, failed });
      worker.postMessage({ id, what, source, key } satisfies Asked);
    });
  };
  return {
    sources: () => ask('sources'),
    list: (source) => ask('list', source),
    whole: (source, key) => ask('whole', source, key),
    offers: (source) => ask('offers', source),
    close: () => letGo('sccode is closing'),
  };
}
