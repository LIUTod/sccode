/**
 * What words find here in the window, as each letter is typed (`windows/sessions.tsx`): the sessions by title, the
 * projects, the notes, the settings. Pure; what was said in the sessions is the host's (`finding.ts`).
 */

import type { Response, SessionSummary } from '@sccode/session/protocol';
import { unmarked } from '@sccode/session/titles';

import { projectOf } from './belongs.ts';
import { t } from './i18n.ts';
import { occurrences } from './occurrences.ts';
import { getPrefs, themeChosen, type Prefs } from './prefs.ts';
import { entryOf, foundBy, placeOf, SECTIONS, type EntryId } from './settings/entries.ts';
import type { PageId } from './settings/nav.ts';
import type { ProjectView } from './store.ts';

export type SearchHit = Extract<Response, { hits: unknown }>['hits'][number];

/** A text, and where in it the words are. */
export interface Marked {
  readonly text: string;
  readonly marks: readonly (readonly [number, number])[];
}
export const marked = (text: string, words: readonly string[]): Marked => ({ text, marks: occurrences(text, words) });

/** The words typed; those between quotes are one. */
export const wordsOf = (query: string): string[] => [...query.toLowerCase().matchAll(/["\u201c\u201d]([^"\u201c\u201d]+)["\u201c\u201d]|(\S+)/g)].map((found) => (found[1] ?? found[2]!).trim()).filter((word) => word !== '');

const holds = (text: string, words: readonly string[]): boolean => {
  const lower = text.toLowerCase();
  return words.length > 0 && words.every((word) => lower.includes(word));
};
export const nameOf = (path: string): string => path.split(/[\\/]/).filter((part) => part !== '').at(-1) ?? path;

/** What a session is found by here: its title, and its project's name. Kept by session: a letter more does not make them again. */
const TEXTS = new WeakMap<SessionSummary, { readonly title: string; readonly both: string }>();
function textOf(summary: SessionSummary): { readonly title: string; readonly both: string } {
  const kept = TEXTS.get(summary);
  if (kept !== undefined) return kept;
  const title = summary.title.toLowerCase();
  const made = { title, both: `${title}\n${nameOf(projectOf(summary)).toLowerCase()}` };
  TEXTS.set(summary, made);
  return made;
}
/** The sessions whose title holds every word, then those that do with the name of their project; the archived ones last. */
export function titlesFound(summaries: readonly SessionSummary[], words: readonly string[]): SessionSummary[] {
  if (words.length === 0) return [];
  const found: [SessionSummary[], SessionSummary[], SessionSummary[]] = [[], [], []];
  for (const summary of summaries) {
    const { title, both } = textOf(summary);
    if (words.every((word) => both.includes(word))) found[summary.archived !== undefined ? 2 : words.every((word) => title.includes(word)) ? 0 : 1].push(summary);
  }
  return found.flat();
}

/** What was said, without what only says a title again that stands above it already. */
export const sayable = (hits: readonly SearchHit[], titled: ReadonlySet<string>): SearchHit[] => hits.filter((hit) => !(titled.has(hit.session) && hit.title !== '' && unmarked(hit.snippet.text).replace(/^…/, '').startsWith(hit.title.replace(/…$/, ''))));

export interface SaidGroup {
  readonly hit: SearchHit;
  /** Of one task's runs, several: what opens them. */
  readonly fold?: string;
  readonly its: readonly SearchHit[];
}
/** What was said, in its order; what was found in several runs of one task stands together, where the first of it does. */
export function saidGroups(hits: readonly SearchHit[], taskOf: (hit: SearchHit) => string | undefined): SaidGroup[] {
  const groups: { hit: SearchHit; fold?: string; its: SearchHit[] }[] = [];
  const known = new Map<string, (typeof groups)[number]>();
  for (const hit of hits) {
    const task = taskOf(hit);
    const group = task === undefined ? undefined : known.get(task);
    if (group !== undefined) group.its.push(hit);
    else {
      groups.push({ hit, its: [hit], ...(task === undefined ? {} : { fold: `said:${task}` }) });
      if (task !== undefined) known.set(task, groups.at(-1)!);
    }
  }
  return groups.map(({ hit, fold, its }) => (fold === undefined || its.length < 2 ? { hit, its } : { hit, fold, its }));
}

export function projectsFound(projects: readonly ProjectView[], words: readonly string[]): { readonly project: ProjectView; readonly name: Marked }[] {
  const whole = words.some((word) => /[\\/]/.test(word));
  return projects.filter((project) => holds(whole ? project.path : nameOf(project.path), words)).map((project) => ({ project, name: marked(nameOf(project.path), words) }));
}

export interface NoteFound {
  readonly text: Marked;
  readonly kind: string;
  /** Whose note it is: the person, the work together, a project. */
  readonly where: string;
  readonly date: string;
  readonly from?: { readonly session: string; readonly turn: number };
}
/** Notes are lines of `- day · kind · what · … · from session#turn`. */
export function notesFound(files: readonly { readonly text: string; readonly where: string }[], words: readonly string[]): NoteFound[] {
  return files.flatMap(({ text, where }) =>
    text.split('\n').flatMap((line): NoteFound[] => {
      if (!line.startsWith('- ')) return [];
      const [date = '', kind = '', note = '', ...rest] = line.slice(2).split(' · ');
      if (!holds(note, words)) return [];
      const from = /^from ([^\s#]+)#(\d+)$/.exec(rest.find((part) => part.startsWith('from ')) ?? '');
      return [{ text: marked(note, words), kind, where, date, ...(from === null ? {} : { from: { session: from[1]!, turn: Number(from[2]) } }) }];
    }),
  );
}

export interface SettingFound {
  readonly id: EntryId;
  readonly in: PageId;
  readonly section: string;
  readonly name: Marked;
  readonly note?: string;
}
/** The settings, by the list their own window draws and searches (`settings/entries.ts`). */
export const settingsFound = (words: readonly string[]): SettingFound[] =>
  foundBy(words).map((id) => {
    const { section, name, note } = entryOf(id);
    return { id, in: placeOf(id), section: t(SECTIONS.find((one) => one.id === section)!.name), name: marked(t(name), words), ...(note === undefined ? {} : { note: t(note) }) };
  });

const onOff = (on: boolean): string => (on ? t('已开启') : t('已关闭'));
/** What the window keeps itself, as its own section words it; those the host or the system keeps are not known here. */
const NOW: Partial<Readonly<Record<EntryId, (prefs: Prefs) => string>>> = {
  theme: (prefs) => ((theme) => (theme === 'system' ? t('跟随系统') : theme === 'light' ? t('浅色') : theme === 'dark' ? t('深色') : t('壁纸')))(themeChosen(prefs)),
  zoom: ({ zoom }) => `${String(Math.round(zoom * 100))}%`,
  text: ({ textSize }) => String(textSize),
  code: ({ codeSize }) => String(codeSize),
  density: ({ density }) => (density === 'compact' ? t('紧凑') : density === 'normal' ? t('标准') : t('宽松')),
  language: ({ language }) => (language === 'zh' ? t('简体中文') : 'English'),
  still: ({ still }) => onOff(still),
  tellKey: ({ tellKey, tellAnswer }) => onOff(tellKey || tellAnswer),
  tellDone: ({ tellDone }) => onOff(tellDone),
  stay: ({ stay }) => onOff(stay),
};
/** What a setting is set to now, for the end of its row. */
export const settingNow = (id: EntryId, prefs = getPrefs()): string | undefined => NOW[id]?.(prefs);
