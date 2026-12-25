/**
 * What another part of the window hands to the input to go with the next words: lines chosen in a terminal, text as a
 * file of its own, named by where it comes from; an element of a page, its facts with its picture. The input takes it
 * as soon as it is there (`composer.tsx`).
 */

import type { Attachment } from '@sccode/session/protocol';

import { live } from './live.ts';
import { withoutPicture, type ElementSent, type FileSent } from './pointing.ts';

export interface Handed {
  /** The session whose input it is for; the one in front when it is not said. */
  readonly to?: string;
  readonly name: string;
  readonly base64: string;
}

/** An element of a page (`pointing.ts`): its facts as text, and its picture when there is one. */
export interface HandedElement {
  readonly to?: string;
  readonly name: string;
  readonly text: string;
  readonly picture?: { readonly name: string; readonly base64: string };
}

/** What was sent before, going again by the copy that session keeps. */
export interface HandedKept {
  readonly to?: string;
  readonly name: string;
  readonly session: string;
  /** The copy (`files/…`), or of a large file, which is not copied, its place on this computer. */
  readonly kept: string;
  readonly bytes?: number;
  /** A picture, as an address the page can show. */
  readonly source?: string;
}

/** Whether a session has a copy of it, and not only its place on this computer. */
export const isCopy = (path: string): boolean => path.startsWith('files/');
/** What goes to the agent for it. */
export const goesAs = ({ name, session, kept }: HandedKept): Attachment => (isCopy(kept) ? { name, session, kept } : { path: kept });

export const handed = live<{ readonly items: readonly (Handed | HandedElement | HandedKept)[] }>({ items: [] });

export const handElements = (items: readonly (HandedElement | HandedKept)[], to?: string): void => handed.set((now) => ({ items: [...now.items, ...(to === undefined ? items : items.map((one) => ({ ...one, to })))] }));
export function hand(name: string, text: string): void {
  let binary = '';
  for (const byte of new TextEncoder().encode(text)) binary += String.fromCharCode(byte);
  handed.set((now) => ({ items: [...now.items, { name, base64: btoa(binary) }] }));
}

/** What went with a message besides its words. */
export interface SentAlong {
  readonly pictures: readonly FileSent[];
  readonly files: readonly FileSent[];
  readonly elements: readonly ElementSent[];
}
/** All of it for an input, by the copies kept in the session it was sent in; `missing`: the names of what is no longer there. */
export async function sentAgain(session: string, { pictures, files, elements }: SentAlong, kept: { picture(session: string, path: string): Promise<string | undefined>; there(session: string, path: string): Promise<boolean> }): Promise<{ readonly items: readonly (HandedElement | HandedKept)[]; readonly missing: readonly string[] }> {
  const missing: string[] = [];
  const again = async ({ path, name = path.split('/').at(-1)!, bytes }: FileSent, source: string | boolean | undefined): Promise<HandedKept[]> => {
    if (source === undefined || source === false) return (missing.push(name), []);
    return [{ name, session, kept: path, ...(bytes === undefined ? {} : { bytes }), ...(typeof source === 'string' ? { source } : {}) }];
  };
  const items = await Promise.all([
    ...pictures.map(async (one) => again(one, await kept.picture(session, one.path))),
    ...files.map(async (one) => again(one, await kept.there(session, one.path))),
    ...elements.map(async ({ name, text, picture: path }): Promise<HandedElement[]> => {
      const source = path === undefined ? undefined : await kept.picture(session, path);
      return [source === undefined ? { name, text: withoutPicture(text) } : { name, text, picture: { name: `element.${path!.split('.').at(-1)!}`, base64: source.replace(/^[^,]*,/, '') } }];
    }),
  ]);
  return { items: items.flat(), missing };
}
