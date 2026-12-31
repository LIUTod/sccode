/** The notes as the memory window lists them: in order, looked through, with those just taken out in their place. Pure. */

import type { NoteEntry, NotesView } from '@sccode/session/protocol';

import { t } from './i18n.ts';
import { occurrences } from './occurrences.ts';
import { causeOf } from './problems.ts';
import { amid, dayAndTime } from './when.ts';

export type Section = 'person' | 'self' | 'project' | 'retired';
/** `all`, or a note's kind. */
export type Kind = 'all' | 'correction' | 'decision' | 'fact' | 'environment';

/** One taken out in this window: it stays in its place, to be put back, until the window is closed. */
export interface Gone {
  readonly section: Section;
  readonly entry: NoteEntry;
  /** The line under it in the file when it was taken out, one taken out before it included; none: it was the last. */
  readonly next?: string;
}

export interface NoteRow {
  readonly key: string;
  readonly entry: NoteEntry;
  /** Its place in the file, those taken out counted. */
  readonly at: number;
  readonly gone?: true;
}

/** A section's rows, the latest day first; of one day, the last in the file first. A line without a day goes by the one above it. */
export function rowsOf(entries: readonly NoteEntry[], gone: readonly Gone[]): NoteRow[] {
  const rows: { readonly entry: NoteEntry; readonly gone?: true }[] = entries.map((entry) => ({ entry }));
  const there = new Set(entries.map((entry) => entry.line));
  // Each before the line that followed it, which may be one taken out too: placed as soon as that one is.
  let left = gone.filter((one) => !there.has(one.entry.line));
  while (left.length > 0) {
    const later: Gone[] = [];
    for (const one of left) {
      const at = one.next === undefined ? rows.length : rows.findIndex((row) => row.entry.line === one.next);
      if (at < 0) later.push(one);
      else rows.splice(at, 0, { entry: one.entry, gone: true });
    }
    if (later.length === left.length) {
      rows.push(...later.map((one) => ({ entry: one.entry, gone: true as const })));
      break;
    }
    left = later;
  }
  const seen = new Map<string, number>();
  let day = '';
  return rows
    .map((row, at) => {
      const nth = seen.get(row.entry.line) ?? 0;
      seen.set(row.entry.line, nth + 1);
      day = row.entry.date ?? day;
      return { day, row: { key: `${String(nth)} ${row.entry.line}`, at, ...row } satisfies NoteRow as NoteRow };
    })
    .sort((a, b) => (a.day === b.day ? b.row.at - a.row.at : a.day < b.day ? 1 : -1))
    .map((one) => one.row);
}

/** What stands under a row in the file, one taken out included; undefined: it stands last. */
export function nextTo(rows: readonly NoteRow[], key: string): string | undefined {
  const at = rows.find((row) => row.key === key)?.at ?? rows.length;
  return rows.find((row) => row.at === at + 1)?.entry.line;
}

/** The nearest line under a row that is still in the file; undefined: there is none. */
export function liveAfter(rows: readonly NoteRow[], key: string): string | undefined {
  const at = rows.find((row) => row.key === key)?.at ?? rows.length;
  return rows.reduce<NoteRow | undefined>((nearest, row) => (row.gone === undefined && row.at > at && (nearest === undefined || row.at < nearest.at) ? row : nearest), undefined)?.entry.line;
}

/** Whether a note is of the kind asked for and holds every word (`wordsOf`: lower case). */
export function keeps(entry: NoteEntry, words: readonly string[], kind: Kind): boolean {
  if (kind !== 'all' && entry.kind !== kind) return false;
  if (words.length === 0) return true;
  const all = [entry.text, bare(entry.text), entry.quote, entry.title, ...(entry.files ?? []).map((file) => file.path)].filter((part) => part !== undefined).join('\n').toLowerCase();
  return words.every((word) => all.includes(word));
}
/** Whether the words looked for are found, but not all of them in the note's own: some stand in what it rests on. */
export const onlyBeneath = (entry: NoteEntry, words: readonly string[]): boolean => words.length > 0 && keeps(entry, words, 'all') && !words.every((word) => `${entry.text}\n${bare(entry.text)}`.toLowerCase().includes(word));

export interface Piece {
  readonly text: string;
  readonly code?: true;
  readonly mark?: true;
}
/** A note's words in pieces: what stands between backticks is code, the words looked for are marked, over the backticks too. */
export function pieces(text: string, words: readonly string[]): Piece[] {
  const parts = text.split(/(?<!`)`([^`]+)`(?!`)/);
  const marks = occurrences(parts.join(''), words);
  let begins = 0;
  return parts.flatMap((part, at): Piece[] => {
    const as = at % 2 === 1 ? { code: true as const } : {};
    const from = begins;
    begins += part.length;
    const found: Piece[] = [];
    let end = 0;
    for (const mark of marks) {
      const [starts, stops] = [Math.max(mark[0] - from, 0), Math.min(mark[1] - from, part.length)];
      if (starts >= stops) continue;
      if (starts > end) found.push({ text: part.slice(end, starts), ...as });
      found.push({ text: part.slice(starts, stops), ...as, mark: true });
      end = stops;
    }
    if (end < part.length) found.push({ text: part.slice(end), ...as });
    return found;
  });
}

/** The same words where nothing can be drawn (a tooltip): without the backticks. */
export const bare = (text: string): string => pieces(text, []).map((piece) => piece.text).join('');

/** What a tidying did, in a line: only what was done, so one that moved nothing does not say so. `cut`: by the names of the tree. */
export const tidyCounts = (done: { readonly merged: number; readonly moved: number; readonly retired: number }, cut = false): string =>
  [done.merged > 0 ? t('合并 {n} 条', { n: done.merged }) : '', done.moved > 0 ? t('移动 {n} 条', { n: done.moved }) : '', done.retired > 0 ? (cut ? t('裁剪 {n} 条', { n: done.retired }) : t('停用 {n} 条', { n: done.retired })) : ''].filter((part) => part !== '').join(t('，|list'));

/** Why a tidying was not applied, as the host says it, in the window's words. */
export function tidyWhy(refused: string): string {
  switch (refused) {
    case 'nothing needed doing':
      return t('没有需要整理的内容');
    case 'there are no notes to tidy':
      return t('暂无可整理的笔记');
    case 'the notes changed while the draft was made':
      return t('整理期间笔记有修改');
    case 'the notes are being tidied already':
      return t('正在整理…');
    case 'no model is set up':
      return t('尚未设置模型');
    case 'no draft could be read from the answer':
      return t('模型的回复无法读取');
    default: {
      const failed = /^the model did not answer: (.*)$/s.exec(refused);
      return failed === null ? t('整理结果不符合规则') : t('模型没有回复：{why}', { why: causeOf(failed[1]!) });
    }
  }
}

/** Since when nothing is added by itself, and why not. */
export function failingWords({ since, why, said = '' }: NonNullable<NotesView['failing']>, now = new Date()): string {
  const cause = causeOf(said);
  const words = why === 'answer' ? t('模型的回复无法读取') : why === 'service' ? t('模型没有回复：{why}', { why: cause }) : t('笔记文件无法写入：{why}', { why: cause });
  return `${t('从 {when} 起未能记录', { when: amid(dayAndTime(since, now)) })} · ${words}`;
}

/** A notes file (its path in the notes folder) by the name of its section; a project's by the project's. */
export function fileWords(file: string, project: { readonly name: string; readonly path: string } | undefined): string {
  if (file === 'person.md') return t('用户信息');
  if (file === 'self.md') return t('协作约定');
  const own = project !== undefined && project.path.replaceAll('\\', '/').endsWith(`/${file}`);
  return t('项目 · {name}', { name: own ? project.name : file.replace(/^projects\//, '').replace(/(?:-[0-9a-f]{8})?\.md$/, '') });
}

/** The host has no such line to change (`session/notebook.ts`). */
export const NOT_THERE = 'that note is not there any more';
/** What the host says when the person's change to a note cannot be made, in the window's words. */
export function noteRefusal(error: string): string {
  if (error === 'a note needs words') return t('内容为空');
  const most = /^a note is at most (\d+) characters$/.exec(error);
  if (most !== null) return t('一条笔记最多 {n} 个字符', { n: Number(most[1]) });
  if (error.startsWith('it holds what looks like a key')) return t('内容疑似包含密钥或密码，未保存。笔记会随每个会话发送给模型');
  if (error === 'it is noted already') return t('已有相同的笔记');
  if (error === NOT_THERE) return t('该笔记已不在文件中');
  return error;
}
