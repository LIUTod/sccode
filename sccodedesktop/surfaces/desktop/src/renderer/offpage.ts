/**
 * Work that would hold up a frame, or wait for a quiet one, done off the page's thread: colouring a whole file,
 * comparing long texts, drawing pictures at another size. A worker of the page's own (`engines/offpage.ts`), started the first time it is needed and kept. Where there is none (a test
 * under Node, a worker that would not start), the work is done here a moment later.
 */

import type { Block } from '@sccode/session/linediff';

import type { WallpaperMade } from './drawing.ts';
import { answer } from './offwork.ts';

/** What can be asked, and what comes back for each. */
export interface OffWork {
  /** The file's lines as coloured HTML, one text (many small ones take longer to hand over); undefined when it is not coloured. */
  colour: { readonly ask: { readonly text: string; readonly language: string | undefined }; readonly given: string | undefined };
  diff: { readonly ask: { readonly before: string; readonly after: string }; readonly given: readonly Block[] };
  /** A picture of the person's, as a wallpaper is kept. */
  wallpaper: { readonly ask: { readonly picture: Blob }; readonly given: WallpaperMade };
  /** What the page has drawn, as a file; undefined when it cannot be made one. */
  drawn: { readonly ask: { readonly drawn: ImageBitmap; readonly type: 'image/png' | 'image/jpeg' }; readonly given: Blob | undefined };
  /** A picture too large for the model services, smaller; undefined when it cannot be drawn. */
  lighter: { readonly ask: { readonly picture: Blob; readonly size: { readonly width: number; readonly height: number }; readonly heaviest: number }; readonly given: Blob | undefined };
}
export type OffKind = keyof OffWork;

let worker: Worker | null | undefined;
let asked = 0;
const waiting = new Map<number, { readonly done: (given: unknown) => void; readonly kind: OffKind; readonly ask: unknown }>();

const here = (kind: OffKind, ask: unknown): unknown => answer(kind, ask as never);

function start(): Worker | null {
  if (typeof Worker === 'undefined' || typeof document === 'undefined') return null;
  try {
    const made = new Worker('offpage.js');
    made.onmessage = (event: MessageEvent<{ readonly id: number; readonly given: unknown }>) => {
      const one = waiting.get(event.data.id);
      waiting.delete(event.data.id);
      one?.done(event.data.given);
    };
    // It did not start, or broke: what was asked is done here, and so is what is asked from now on.
    made.onerror = () => {
      worker = null;
      made.terminate();
      for (const [id, one] of waiting) {
        waiting.delete(id);
        one.done(here(one.kind, one.ask));
      }
    };
    return made;
  } catch {
    return null;
  }
}

/** `over`: it is not waited for any more, and what comes of it is let go. `moved`: what of it goes over for good, not copied: a picture that is copied is read back from the graphics card first, and holds the page up. */
export function offPage<K extends OffKind>(kind: K, ask: OffWork[K]['ask'], moved: readonly Transferable[] = [], over?: AbortSignal): Promise<OffWork[K]['given']> {
  worker ??= worker === null ? null : start();
  if (worker === null) return Promise.resolve().then(() => here(kind, ask) as OffWork[K]['given']);
  const id = (asked += 1);
  return new Promise((done, stop) => {
    waiting.set(id, { done: done as (given: unknown) => void, kind, ask });
    over?.addEventListener('abort', () => {
      if (waiting.delete(id)) stop(over.reason);
    });
    worker!.postMessage({ id, kind, ask }, [...moved]);
  });
}
