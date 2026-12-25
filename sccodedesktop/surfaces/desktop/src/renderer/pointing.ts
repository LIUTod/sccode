/**
 * An element of a page the person pointed at, on its way into the conversation and in it: what it is called, where its
 * size stands beside it while it is pointed at, and which text and picture of what was sent are one. Pure.
 */

import type { HandedOver, Pointed } from '@sccode/session/requests/browser';

import { hostOf } from './address.ts';
import { ROLES } from './approving.ts';
import { t } from './i18n.ts';

/** Its facts go as a text of its own, told from other texts sent by how its name begins; the rest names it: a role the window has a word for, else its tag, and its words. */
const MARK = 'element:';
const WORDS = 40;

export function nameFor({ tag, role, words }: Pick<HandedOver, 'tag' | 'role' | 'words'>): string {
  const all = [...words];
  const short = all.length > WORDS ? `${all.slice(0, WORDS - 1).join('')}…` : words;
  return `${MARK}${Object.hasOwn(ROLES, role) ? role : `<${tag}>`}${short === '' ? '' : ` ${short}`}`;
}
export function elementSaid(name: string): string {
  const [, what = '', words = ''] = /^element:(\S*) ?([\s\S]*)$/.exec(name) ?? [];
  const said = Object.hasOwn(ROLES, what) ? t(ROLES[what]!) : what;
  return words === '' ? said : t('{what}「{name}」', { what: said, name: words });
}

/** How large it is and where it is from, as its facts begin (`hands/browser/pointing.ts`): the line under its name. */
export function placeSaid(facts: string): string {
  const [first = '', second = ''] = facts.split('\n');
  const url = /in the browser: (\S+)$/.exec(first)?.[1];
  const size = /^It is (\d+ × \d+)/.exec(second)?.[1];
  return [size, url === undefined ? undefined : hostOf(url)].filter((part) => part !== undefined).join(' · ');
}
/** The facts of one whose picture cannot be had any more. */
export const withoutPicture = (facts: string): string => facts.replace(/ A picture of (?:it|its part in view) goes with this\.$/m, '');

/** The height of the line its size is on, and the room around it. */
const LABEL = 20;
const GAP = 4;
/** Where its size stands in the picture: under it, over it where there is no room, inside where there is neither. */
export function labelAt(box: Pointed['box'], at: { readonly width: number; readonly height: number; readonly scale: number }): { readonly left: number; readonly top: number } | { readonly right: number; readonly top: number } {
  const [left, top, right, bottom] = [box.x, box.y, box.x + box.width, box.y + box.height].map((place) => place * at.scale) as [number, number, number, number];
  const line = bottom + GAP + LABEL <= at.height ? bottom + GAP : top - GAP - LABEL >= 0 ? top - GAP - LABEL : at.height - GAP - LABEL;
  return left > at.width / 2 ? { right: Math.max(GAP, at.width - right), top: line } : { left: Math.max(GAP, left), top: line };
}

type Part = { readonly type: string; readonly text?: string; readonly name?: string; readonly path?: string };
export interface ElementSent {
  readonly name: string;
  readonly text: string;
  /** Where the session keeps its picture. */
  readonly picture?: string;
}
/** A picture or file sent with words, by the copy its session keeps, or a large file by its place on this computer. */
export interface FileSent {
  readonly path: string;
  readonly name?: string | undefined;
  readonly bytes?: number | undefined;
}
/** What went with words: the elements, each with the picture that follows it; the other texts, by their names; the other pictures. */
export function sentWith(parts: readonly Part[]): { readonly elements: readonly ElementSent[]; readonly pasted: readonly { readonly name: string; readonly text: string }[]; readonly pictures: readonly FileSent[] } {
  const elements: ElementSent[] = [];
  const pasted: { name: string; text: string }[] = [];
  const pictures: FileSent[] = [];
  for (const [at, part] of parts.entries()) {
    const before = parts[at - 1];
    if (part.type === 'image') {
      if (before?.name?.startsWith(MARK) === true && /^element\.(?:png|jpg)$/.test(part.name ?? '')) elements.push({ ...elements.pop()!, picture: part.path! });
      else pictures.push({ path: part.path!, ...(part.name === undefined ? {} : { name: part.name }) });
    } else if (part.type === 'text' && part.name !== undefined) {
      if (part.name.startsWith(MARK)) elements.push({ name: part.name, text: part.text! });
      else if (!part.name.startsWith('@')) pasted.push({ name: part.name, text: part.text! });
    }
  }
  return { elements, pasted, pictures };
}
