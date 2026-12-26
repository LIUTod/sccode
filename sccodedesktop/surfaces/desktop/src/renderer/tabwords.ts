/**
 * What the tabs are called. A tab is as wide as a few words, so several can read the same — new
 * sessions most of all: those have beside their name what tells them apart, the first of these that does: the project,
 * a copy of it to work in, the person's first words, when the session began. The whole of it is in the card under a
 * tab (`tabcard.tsx`); which are open, in `tabnames.ts`.
 */

import type { SessionSummary } from '@sccode/session/protocol';
import { greets } from '@sccode/session/titles';

import { widthOf } from './editing.ts';
import { folderNames, folderPieces, type Pieces } from './historyrows.ts';
import { t } from './i18n.ts';
import type { Line } from './store.ts';
import { clockFull, dayAndTime, stamp } from './when.ts';

export interface TabOf {
  readonly id: string;
  readonly title: string;
  readonly project: string;
  /** A fork nothing was said in yet: called after the one it came from. */
  readonly fork?: true;
  /** It works in a copy of the project, on a branch of its own. */
  readonly copy?: true;
  /** The person's first words in it, or before any the name of what it goes on from. */
  readonly said?: string;
}
export interface TabName {
  readonly title: string;
  readonly beside?: string;
  /** `beside` is a folder's name, called the same as another's: its pieces, drawn so that what tells them apart is not what is cut; `before`: the word in front of it. */
  readonly place?: { readonly of: Pieces; readonly before?: string };
}

/** When a session began, by its name (`20261217T073012Z-7f3a`, `home/store/records.ts`). */
export function startOf(id: string): string | undefined {
  const at = /^(\d{4})(\d\d)(\d\d)T(\d\d)(\d\d)(\d\d)Z-/.exec(id);
  return at === null ? undefined : `${at[1]!}-${at[2]!}-${at[3]!}T${at[4]!}:${at[5]!}:${at[6]!}.000Z`;
}

/** Of the first words, as many as a tab has room for beside a name, in letters. */
const WORDS = 16;
const short = (words: string | undefined, title: string): string | undefined => {
  if (words === undefined || words === '' || words === title) return undefined;
  let [room, kept] = [WORDS, ''];
  for (const one of words) {
    room -= widthOf(one);
    if (room < 0) return `${kept}…`;
    kept += one;
  }
  return words;
};

/** Each tab's name, and beside it what tells it from the others of that name. */
export function tabNames(tabs: readonly TabOf[], now = new Date()): Map<string, TabName> {
  const same = new Map<string, TabOf[]>();
  const as = (tab: TabOf): string => `${tab.fork === true ? 'fork' : ''}\n${tab.title}`;
  for (const tab of tabs) same.set(as(tab), [...(same.get(as(tab)) ?? []), tab]);
  const names = new Map<string, TabName>();
  for (const group of same.values()) {
    const { title, fork } = group[0]!;
    if (group.length === 1) {
      names.set(group[0]!.id, fork === true ? { title, beside: t('另开') } : { title });
      continue;
    }
    const paths = [...new Set(group.map((one) => one.project))];
    const [folders, pieces] = [folderNames(paths), folderPieces(paths)];
    const differs = [(one: TabOf) => folders.get(one.project), (one: TabOf) => (one.copy === true ? t('副本') : undefined), (one: TabOf) => short(one.said, title)];
    const of = (one: TabOf, time: (iso: string) => string): string => {
      const start = startOf(one.id);
      const alone = differs.map((what) => (group.every((other) => other === one || what(other) !== what(one)) ? what(one) : undefined)).find((words) => words !== undefined);
      return alone ?? (start === undefined ? folders.get(one.project)! : time(start));
    };
    // The shortest that tells one from all the others.
    const ways = [(iso: string) => stamp(iso, now, true), (iso: string) => (new Date(iso).toDateString() === now.toDateString() ? stamp(iso, now) : dayAndTime(iso, now)), clockFull];
    const said = ways.map((time) => group.map((one) => of(one, time)));
    // Begun in one second, their order is all there is: beside the shortest, so the number is not what is cut.
    const before = new Map<string, number>();
    for (const [at, one] of group.entries()) {
      const clear = said.find((all) => all.filter((words) => words === all[at]).length === 1);
      const least = said[0]![at]!;
      const nth = (before.get(least) ?? 0) + 1;
      if (clear === undefined) before.set(least, nth);
      const beside = clear?.[at] ?? (startOf(one.id) === undefined ? least : `${least} · ${String(nth)}`);
      const its = pieces.get(one.project)!;
      const place = its.length > 1 && beside === folders.get(one.project) ? { place: { of: its, ...(fork === true ? { before: `${t('另开')} ` } : {}) } } : {};
      names.set(one.id, { title, beside: fork === true ? `${t('另开')} ${beside}` : beside, ...place });
    }
  }
  return names;
}

/** What a list calls a session: a fork nothing was said in yet goes by the one it came from, and says so. */
export const called = (one: { readonly title: string; readonly titleBy?: string | undefined } | undefined): string => (one === undefined || one.title === '' ? t('新会话') : one.titleBy === 'fork' ? t('{title} · 另开', { title: one.title }) : one.title);

/** Asked for with every change of the window's state: each line is read once. */
const READ = new WeakMap<Line, { readonly words: string; readonly greets: boolean }>();
function wordsIn(line: Extract<Line, { readonly kind: 'said' }>): { readonly words: string; readonly greets: boolean } {
  const known = READ.get(line);
  if (known !== undefined) return known;
  const said = line.text ?? (line.parts ?? []).flatMap((part) => (part.type === 'text' && part.name === undefined ? [part.text] : [])).join(' ');
  const words = said.replace(/\s+/g, ' ').trim();
  const read = { words, greets: greets(words) };
  READ.set(line, read);
  return read;
}
/** The person's first words in it, or the first after a greeting, as the lists have them (`session/digest.ts`); empty before any. */
export const firstWords = (lines: readonly Line[] | undefined): string => {
  let greeting: string | undefined;
  for (const line of lines ?? []) {
    if (line.kind !== 'said' || line.who !== 'person') continue;
    const read = wordsIn(line);
    if (read.words === '') continue;
    if (!read.greets) return read.words;
    greeting ??= read.words;
  }
  return greeting ?? '';
};
/** What it is known by besides its name: the person's first words in it; before any, what the one it goes on from is called, or was called where it was brought in from, or the goal it was set to (`session/summary.ts` calls it the same). */
export const knownBy = (first: string, session: { readonly carried?: readonly { readonly title: string }[] | undefined } | undefined, summary: Pick<SessionSummary, 'from'> | undefined, goal = ''): string => {
  if (first !== '') return first;
  const from = summary?.from;
  return session?.carried?.at(-1)?.title ?? (from !== undefined && 'imported' in from ? from.title : undefined) ?? goal;
};
