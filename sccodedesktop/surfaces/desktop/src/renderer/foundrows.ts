/**
 * What words find, as rows of the sessions' window (`windows/sessions.tsx`): sessions by title, then by what was said
 * in them, then notes, projects, functions and settings — each group under its name and always in this order. While
 * the first answer about what was said is on its way, what comes under it waits too: nothing on the page is moved by it.
 */

import type { MemoryView, SessionSummary } from '@sccode/session/protocol';

import { showPart } from './extending.ts';
import { runFunction, type Said } from './finding.ts';
import { marked, nameOf, notesFound, projectsFound, saidGroups, sayable, settingNow, settingsFound, titlesFound, type Marked, type SearchHit } from './found.ts';
import { NOTE_NAMES } from './grown.ts';
import { askingOf, countsOf, fits, rowsOf, runsIn, taskOf, type Filter, type Folds, type HistoryItem, type Listed } from './historyrows.ts';
import { phrase, t } from './i18n.ts';
import type { IconName } from './icons.tsx';
import { showMemory, showSkill, TITLES } from './panels.tsx';
import { openTool } from './review.ts';
import { openSettings } from './settings/nav.ts';
import { narrowed, type Fn } from './slash.ts';
import { actions, type ProjectView, type Tool } from './store.ts';

export type FoundItem =
  /** Something said: in which session, where in it, the words around. */
  | { readonly kind: 'hit'; readonly key: string; readonly hit: SearchHit; /** Its session is said by the row over it. */ readonly run?: true }
  /** Said in several runs of one task: they are under it once it is open. */
  | { readonly kind: 'hits'; readonly key: string; readonly fold: string; readonly open: boolean; readonly hit: SearchHit; readonly n: number }
  /** Anything else that is opened, done or gone to. */
  | { readonly kind: 'found'; readonly key: string; readonly icon: IconName; readonly title: Marked; /** A note: what is in backticks is code. */ readonly told?: true; /** Before the title, quieter: where it is. */ readonly path?: string; readonly before?: string; readonly under?: Marked; readonly meta?: string; readonly run: () => void; /** What else can be done with it, at its end. */ readonly also?: { readonly name: string; readonly run: () => void } }
  | { readonly kind: 'rest'; readonly key: string; readonly of: Group; readonly n: number };
export type Group = 'titles' | 'said';

/** What is asked of the host at once; how much of it, and how many titles, stand before the rest is asked for. */
export const ASKED = 60;
const SAID_SHOWN = 8;
const TITLES_SHOWN = 6;
/** The windows that are about no session in particular: opened by name as well. */
const WINDOWS: readonly (readonly [Tool, IconName, ...also: string[]])[] = [['projects', 'folder'], ['memory', 'book'], ['skills', 'bolt'], ['tasks', 'calendar', phrase('定时任务'), phrase('目标')], ['usage', 'bars'], ['grown', 'branch'], ['settings', 'sliders']];

export interface Looked {
  readonly query: string;
  readonly words: readonly string[];
  /** The sessions looked through; `narrowed`: only some of them, by how they stand. */
  readonly summaries: readonly SessionSummary[];
  readonly narrowed: boolean;
  /** Nothing but sessions is wanted: they are being chosen. */
  readonly choosing: boolean;
  /** What was said; undefined while the first answer is on its way. */
  readonly said: Said | undefined;
  readonly more: Readonly<Partial<Record<Group, boolean>>>;
  readonly open: Folds;
  readonly projects: readonly ProjectView[];
  readonly memory: MemoryView | undefined;
  /** The project the notes are of. */
  readonly here: string | undefined;
  readonly functions: readonly Fn[];
}

/** The skills' window has two parts: it opens at the one looked for. */
function openWindow(tool: Tool, words: string): void {
  if (tool === 'skills') showPart(t('MCP 服务').toLowerCase().includes(words) && !t('技能').toLowerCase().includes(words) ? 'services' : 'skills');
  openTool(tool);
}

/** The end of the head over what was said: how many, or why there are not all of them. */
function saidNote(said: Said | undefined, n: number): { readonly note: string; readonly hint?: string; readonly busy?: true } {
  if (said === undefined) return { note: t('搜索中…'), busy: true };
  if (said.problem !== undefined && said.problem !== '') return { note: t('会话内容无法搜索'), hint: said.problem };
  if (said.reading !== undefined) return { note: t('正在建立索引：{read}/{of} 个会话', said.reading) };
  return { note: said.close === true ? t('没有包含全部关键词的结果，以下为最接近的结果') : `${String(n)}${said.hits.length >= ASKED ? '+' : ''}`, hint: t('会话内容按词匹配，最新的在前') };
}

/** What a member said was said in the session it works for. */
const sessionOf = (hit: SearchHit): string => hit.member?.lead ?? hit.session;

/** How many sessions each filter would leave of those the words find, by their names or by what was said in them. */
export function countsFound({ summaries, waiting, tabs }: Listed, words: readonly string[], said: Said | undefined): ReturnType<typeof countsOf> {
  const its = new Set([...titlesFound(summaries, words).map((one) => one.id), ...(said?.hits ?? []).map(sessionOf)]);
  const asking = askingOf(waiting);
  const opened = new Set(tabs.map((tab) => tab.id));
  const found = summaries.filter((one) => its.has(one.id));
  const left = (filter: Filter): number => found.filter((one) => (filter === 'open' ? opened.has(one.id) : fits(one, filter, asking))).length;
  return { waiting: left('waiting'), running: left('running'), failed: left('failed'), open: left('open'), schedule: left('schedule') };
}

export function foundRows(looked: Looked): (HistoryItem | FoundItem)[] {
  const { query, words, summaries, said, more, open, projects, memory, here } = looked;
  const only = looked.narrowed || looked.choosing;
  const items: (HistoryItem | FoundItem)[] = [];
  const group = (key: string, name: string, rows: readonly (HistoryItem | FoundItem)[], rest: object = {}): void => {
    if (rows.length > 0) items.push({ kind: 'head', key: `in:${key}`, name, ...rest }, ...rows);
  };
  const byId = new Map(summaries.map((one) => [one.id, one]));

  const titled = titlesFound(summaries, words);
  const names = rowsOf(titled, runsIn(titled), open, { project: true, today: false }, (summary) => marked(summary.title, words));
  const all = more.titles === true || only || names.length <= TITLES_SHOWN + 1;
  group('titles', t('会话|tabs'), all ? names : [...names.slice(0, TITLES_SHOWN), { kind: 'rest', key: 'rest:titles', of: 'titles', n: names.length - TITLES_SHOWN }], { note: String(titled.length) });

  const hits = sayable(said?.hits ?? [], new Set(titled.map((one) => one.id))).filter((hit) => !looked.narrowed || byId.has(sessionOf(hit)));
  const groups = saidGroups(hits, (hit) => ((one) => (one === undefined ? undefined : taskOf(one)))(byId.get(sessionOf(hit))));
  const shown = more.said === true || groups.length <= SAID_SHOWN + 1 ? groups : groups.slice(0, SAID_SHOWN);
  const hitOf = (hit: SearchHit, run?: true): FoundItem => ({ kind: 'hit', key: `h:${hit.session}:${String(hit.turn)}:${hit.at}:${hit.snippet.text}`, hit, ...(run === undefined ? {} : { run }) });
  const rows = shown.flatMap(({ hit, fold, its }): FoundItem[] => {
    if (fold === undefined) return [hitOf(hit)];
    const opened = open[fold] ?? false;
    return [{ kind: 'hits', key: fold, fold, open: opened, hit, n: its.length }, ...(opened ? its.map((one) => hitOf(one, true)) : [])];
  });
  if (shown.length < groups.length) rows.push({ kind: 'rest', key: 'rest:said', of: 'said', n: groups.length - shown.length });
  const { note, hint, busy } = saidNote(said, hits.length);
  if (rows.length > 0 || said === undefined || said.reading !== undefined || (said.problem ?? '') !== '') items.push({ kind: 'head', key: 'in:said', name: t('对话内容'), note, ...(hint === undefined ? {} : { hint }), ...(busy === undefined ? {} : { busy }) }, ...rows);
  if (only || said === undefined) return items;

  /** Where a note came from: its session by name, while there is one. */
  const fromWords = (from: { readonly session: string; readonly turn: number }): string => {
    const title = byId.get(from.session)?.title ?? '';
    return title === '' ? t('来自第 {n} 轮对话', { n: from.turn }) : t('来自「{title}」第 {n} 轮', { title, n: from.turn });
  };
  const files = memory === undefined ? [] : [[memory.person, t('用户')] as const, [memory.self, t('协作')] as const, [memory.project, nameOf(here ?? '')] as const].flatMap(([file, where]) => (file === undefined ? [] : [{ text: file.text, where }]));
  group(
    'notes',
    t('笔记'),
    notesFound(files, words)
      .slice(0, 5)
      .map((one, at): FoundItem => ({ kind: 'found', key: `n:${String(at)}`, icon: 'book', title: one.text, told: true, before: [NOTE_NAMES[one.kind] === undefined ? one.kind : t(NOTE_NAMES[one.kind]!), one.where, one.from === undefined ? undefined : fromWords(one.from)].filter((part) => part !== undefined).join(' · '), meta: one.date.slice(5), run: () => (one.from === undefined ? showMemory('notes') : void actions.openAt(one.from.session, one.from.turn)) })),
  );
  group(
    'projects',
    t('项目'),
    projectsFound(projects, words)
      .slice(0, 5)
      .map(({ project, name }): FoundItem => ({ kind: 'found', key: `p:${project.path}`, icon: 'folder', title: name, before: project.path, meta: project.there ? t('新建会话') : t('文件夹不存在'), run: () => (project.there ? void actions.newSession(project.path) : openTool('projects')) })),
  );
  const lower = query.trim().toLowerCase();
  const windows = WINDOWS.filter(([tool, , ...also]) => [tool, ...[TITLES[tool], ...also].map((name) => t(name).toLowerCase())].some((name) => name.includes(lower)));
  group('functions', t('功能'), [
    ...narrowed(looked.functions, query)
      .slice(0, 6)
      .map((item): FoundItem => {
        const what = { kind: 'found', key: `f:${item.id}`, icon: item.icon } as const;
        // A skill is gone to, as a note is; put to use, it goes into the input as from the menu there.
        if (item.own === true) return { ...what, title: marked(item.name, words), before: t('技能'), under: marked(item.hint, words), run: () => showSkill(memory?.skills.find((one) => one.name === item.name)?.path), also: { name: t('使用|act'), run: () => runFunction(item) } };
        return { ...what, title: marked(t(item.name), words), under: marked(t(item.hint), words), meta: item.how === 'agent' ? t('交给 Agent') : t('当前会话'), run: () => runFunction(item) };
      }),
    ...windows.map(([tool, icon]): FoundItem => ({ kind: 'found', key: `w:${tool}`, icon, title: marked(t(TITLES[tool]), words), meta: t('打开'), run: () => openWindow(tool, lower) })),
  ]);
  group(
    'settings',
    t('设置项'),
    settingsFound(words)
      .slice(0, 6)
      .map((one): FoundItem => ({ kind: 'found', key: `g:${one.id}`, icon: 'sliders', title: one.name, path: `${t('设置')} › ${one.section} ›`, ...(one.note === undefined ? {} : { under: marked(one.note, words) }), ...((now) => (now === undefined ? {} : { meta: now }))(settingNow(one.id)), run: () => openSettings(one.in, one.id) })),
  );
  return items;
}
