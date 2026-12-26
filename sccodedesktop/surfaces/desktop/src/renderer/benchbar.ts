/**
 * The foot of the workbench, where words are written for sessions without going to them (`benchbar.tsx`): who they go
 * to, and what each function does for those. The words are kept under a name of their own, so they are in no session's
 * input until they are sent. Several sessions are told one after another; one that does not take them keeps none of the
 * others from it, and the words come back for it alone. Nothing is sent before a session is chosen.
 */

import type { Attachment } from '@sccode/session/protocol';

import type { Pending } from './attach.tsx';
import { bench } from './bench.ts';
import { waitingRows } from './benchrows.ts';
import { projectOf } from './belongs.ts';
import { listsNow, runCommand } from './commands.ts';
import { runFunction } from './finding.ts';
import { askingOf, folderNames, outcomeOf, stateOf, type Asking } from './historyrows.ts';
import { phrase, t } from './i18n.ts';
import type { Others } from './input.tsx';
import { addFiles, filesOf, giveBack, typedIn } from './inputs.ts';
import { DEPTHS, LEVEL_NAMES, levelsFor } from './levels.ts';
import { live } from './live.ts';
import type { MentionRow } from './mention.ts';
import { MODES, TIERS } from './modes.ts';
import { sayLater } from './queued.ts';
import type { Fn, Lists } from './slash.ts';
import { staged } from './staged.ts';
import { actions, BENCH, getState, onConnected, type Mode, type SessionState } from './store.ts';
import { modelName } from './switches.ts';
import { called } from './tabwords.ts';
import { dayAndTime } from './when.ts';

/** What its words and files are kept by (`inputs.ts`). */
export const FOOT = 'bench:foot';

interface Foot {
  /** Words can be written; else it is a line that says so. */
  readonly on: boolean;
  /** Who they go to, in the order they were chosen. */
  readonly ids: readonly string[];
  /** Those are chosen only because it was the one in sight. */
  readonly itself: boolean;
  /** The list of sessions is open, asked for by its key. */
  readonly who: boolean;
  /** Something was to be sent, and nobody was chosen. */
  readonly lacks: boolean;
  /** How many times light has run round it: it opened, or knows of one more session. */
  readonly lit: number;
  /** A function chosen before any session was. */
  readonly fn?: { readonly item: Fn; readonly words: string } | undefined;
}
const KEPT = 'sccode.foot';
const kept = ((): readonly string[] => {
  try {
    const ids = JSON.parse(localStorage.getItem(KEPT) ?? '[]') as unknown;
    return Array.isArray(ids) ? ids.filter((one): one is string => typeof one === 'string') : [];
  } catch {
    return [];
  }
})();
export const foot = live<Foot>({ on: false, ids: kept, itself: false, who: false, lacks: false, lit: 0 });
/** Who the words are for lasts as long as the words do. */
function choose(ids: readonly string[], itself = false): void {
  foot.set({ ids, itself, lacks: false });
  try {
    localStorage.setItem(KEPT, JSON.stringify(ids));
  } catch {
    // Then it is known only while the window is open; the draft says what cannot be kept (`inputs.ts`).
  }
}

/** Something is written there, or chosen to be done. */
export const written = (): boolean => typedIn(FOOT) || filesOf(FOOT).length > 0 || foot.get().fn !== undefined;

/** It opens; with one session alone in sight, that is the one meant until another is chosen. */
export function raise(who = false): void {
  const { on, ids, lit } = foot.get();
  const alone = staged.get().on;
  if (ids.length === 0 && alone !== undefined) {
    choose([alone], true);
    void lookAt(alone);
  }
  foot.set({ on: true, who: who && foot.get().ids.length === 0, ...(on ? {} : { lit: lit + 1 }) });
}
/** It is a line again. What was written stays, with who it is for. */
export function lower(): void {
  if (!written()) choose([]);
  foot.set({ on: false, who: false, lacks: false });
}
/** One more session; chosen already, it stays. */
export function add(id: string): void {
  const { ids, lit } = foot.get();
  if (!ids.includes(id)) {
    choose([...ids, id]);
    void lookAt(id);
  }
  foot.set({ on: true, who: false, ...(ids.includes(id) ? {} : { lit: lit + 1 }) });
}
/** One fewer. */
export function drop(id: string): void {
  choose(foot.get().ids.filter((one) => one !== id));
}
/** What a press on its card does. */
export const aim = (id: string): void => (foot.get().ids.includes(id) ? drop(id) : add(id));
export const dropFn = (): void => foot.set({ fn: undefined });
/** One deleted since is written to no more. */
export function stillThere(ids: readonly string[]): void {
  if (ids.length < foot.get().ids.length) choose(ids, foot.get().itself);
}
/** While words are written there, a press on a session's card chooses it for them; the card's own keys stay its own. */
export function chosenBy(target: EventTarget): string | undefined {
  if (!foot.get().on || !(target instanceof Element) || target.closest('button:not(.st-name), .st-asked, .st-say') !== null) return undefined;
  return target.closest<HTMLElement>('.st-in[data-all] .st-card')?.dataset['node'];
}

// ---------- what is known of the sessions

const summaryOf = (id: string) => getState().summaries.find((one) => one.id === id);
export const nameOf = (id: string): string => {
  const summary = summaryOf(id);
  return summary === undefined ? t('会话') : called(summary);
};
export const runs = (id: string): boolean => getState().sessions[id]?.running ?? summaryOf(id)?.running === true;

type Known = Pick<SessionState, 'model' | 'thinking'>;
/** Of sessions no tab has read: the model and the level each goes by. Undefined while it is not known. */
const known = live<{ readonly by: Readonly<Record<string, Known | undefined>> }>({ by: {} });
/** Asks for it when such a session is chosen; one with a tab is known, and followed, there. */
export async function lookAt(id: string): Promise<void> {
  if (getState().sessions[id] !== undefined || known.get().by[id] !== undefined) return;
  const answer = await actions.ask({ kind: 'open', session: id });
  if (!('lines' in answer)) return;
  known.set(({ by }) => ({ by: { ...by, [id]: { model: answer.model, thinking: answer.thinking } } }));
  if (!getState().tabs.includes(id)) void actions.ask({ kind: 'close', session: id });
}
// What it knew may have changed while the service was away; who was chosen before the window opened is asked for now.
onConnected(() => {
  known.set({ by: {} });
  for (const id of foot.get().ids) void lookAt(id);
});
const knownOf = (id: string): Known | undefined => getState().sessions[id] ?? known.get().by[id];
const modelOf = (id: string): string | undefined => {
  const model = knownOf(id)?.model;
  return model === undefined ? undefined : modelName(model);
};
/** Those whose model is known to take no pictures, by name. */
export const useBlind = (ids: readonly string[]): readonly string[] => {
  const models = getState().settings?.models;
  known.use((now) => now.by);
  return ids.filter((id) => models?.[modelOf(id) ?? '']?.sees === false).map(nameOf);
};

/** How the sessions chosen stand, for what the empty input says: one that waits for a yes takes words after it, one at work before its next step. */
export function says(ids: readonly string[], asking: Asking): string {
  const [id] = ids;
  if (id === undefined) return t('输入指令');
  if (ids.length > 1) return t('同时发送给 {n} 个会话', { n: ids.length });
  return asking.get(id) === 'key' ? t('补充说明，批准后加入') : runs(id) ? t('补充说明，下一步前加入') : t('输入任务，会话继续运行');
}

/** So many of the sessions that are over are offered, and so many when some are looked for by name. */
const [RECENT, FOUND] = [6, 10];
/** The sessions words can go to: those on the stage in their places, then the ones used last. Those chosen already are not among them. */
export function whoRows(query: string, chosen: readonly string[]): MentionRow[] {
  const { summaries, questions } = getState();
  const asking = askingOf(waitingRows({ questions, summaries, owed: bench.get().owed }));
  const names = folderNames(summaries.map(projectOf));
  const wanted = query.toLowerCase();
  const { stood, on } = staged.get();
  const there = [...new Set([...(on === undefined ? [] : [on]), ...stood])];
  const place = (one: (typeof summaries)[number]): string => names.get(projectOf(one)) ?? projectOf(one);
  const free = summaries.filter((one) => !chosen.includes(one.id) && (one.archived === undefined || there.includes(one.id)) && (wanted === '' || called(one).toLowerCase().includes(wanted) || place(one).toLowerCase().includes(wanted)));
  const row = (one: (typeof summaries)[number], under: string): MentionRow => ({
    key: one.id,
    kind: 'session',
    name: called(one),
    where: place(one),
    when: there.includes(one.id) ? outcomeOf(one, asking) : dayAndTime(one.updated),
    mention: { text: '', kind: 'session' },
    to: { under, dot: stateOf(one, asking, new Set())?.dot ?? 'ok' },
  });
  return [
    ...there.flatMap((id) => free.filter((one) => one.id === id)).map((one) => row(one, t('发送给'))),
    ...free
      .filter((one) => !there.includes(one.id) && one.last !== undefined)
      .sort((a, b) => (a.updated < b.updated ? 1 : -1))
      .slice(0, wanted === '' ? RECENT : FOUND)
      .map((one) => row(one, t('最近结束'))),
  ];
}

// ---------- the functions

/** What a slash alone lists: all that is done for a session without being in it. The others are found by their names. */
const LISTED = ['stop', 'goal', 'compact', 'run', 'remember', 'schedule', 'init', 'model', 'thinking', 'mode'];
/** Done for each of the sessions chosen, one after another. */
const EACH = ['stop', 'compact', 'model', 'thinking', 'mode'];
/** What one session is told at a time: it is about that one, or what comes of it would be done twice. */
const ALONE = ['goal', 'run', 'remember', 'schedule', 'init'];
/** Seen or written in the session itself, which is opened for it. */
const THERE = ['aside', 'find', 'folder', 'fork', 'clear', 'undo', 'copy', 'export', 'context', 'changes', 'files', 'members'];

const idOf = (item: Fn): string => item.of?.id ?? item.id;
/** The name of one that takes a session at a time. */
export const aloneName = (item: Fn): string | undefined => ([...ALONE, ...THERE].includes(idOf(item)) ? t(item.of === undefined ? item.name : (NAMES[idOf(item)] ?? item.name)).replace(/…$/, '') : undefined);
const NAMES: Readonly<Record<string, string>> = { goal: phrase('目标') };

export function listed(all: readonly Fn[], typed: string, ids: readonly string[]): readonly Fn[] {
  const its = typed === '' ? all.filter((item) => LISTED.includes(item.id) || item.group === 'skills') : all;
  const some = ids.length === 0 || ids.some(runs);
  return its
    .filter((item) => item.id !== 'stop' || some)
    .map((item) => (ids.length > 1 && aloneName(item) !== undefined ? { ...item, off: true, hint: phrase('一次只能用于一个会话') } : item));
}
/** The `+` menu's: what goes into the words, a goal, and everything. */
export const added = (all: readonly Fn[], ids: readonly string[]): readonly Fn[] =>
  all
    .filter((item) => item.id !== 'aside' && item.id !== 'compact')
    .map((item) => (item.id === 'mention' ? { ...item, name: phrase('引用文件'), hint: phrase('所选会话的项目文件') } : item.id === 'goal' && ids.length > 1 ? { ...item, off: true, hint: phrase('一次只能用于一个会话') } : item));

/** What the commands' words are chosen from, for the sessions chosen; a level one of them does not have is its nearest there. */
export function valuesFor(ids: readonly string[]): Lists {
  const { settings } = getState();
  const [id = BENCH] = ids;
  const goal = ids.length === 1 && summaryOf(id)?.goal !== undefined;
  const offered = new Set(ids.flatMap((one) => levelsFor(settings?.models[modelOf(one) ?? ''], undefined).offered));
  return {
    ...listsNow(id, { modes: TIERS.map((one) => ({ value: one, name: MODES[one].name })), goal }),
    ...(ids.length === 0 ? {} : { thinking: DEPTHS.filter((one) => offered.has(one)).map((value) => ({ value, name: t(LEVEL_NAMES[value]), also: [value] })) }),
  };
}

/** Told one after another; those that did not take it. */
export async function toEach(ids: readonly string[], tell: (id: string) => Promise<boolean>): Promise<string[]> {
  const not: string[] = [];
  for (const id of ids) if (!(await tell(id))) not.push(id);
  return not;
}

/** Someone is chosen, and one alone where it takes that (`one`: its name); else it is said. */
function refuses(one?: string): boolean {
  const { ids } = foot.get();
  if (ids.length === 0) foot.set({ lacks: true, who: true });
  else if (one !== undefined && ids.length > 1) actions.say(t('「{name}」一次只能用于一个会话', { name: one }));
  else return false;
  return true;
}

const isThere = (item: Fn): boolean => THERE.includes(idOf(item));
const isEach = (item: Fn): boolean => EACH.includes(idOf(item)) || (idOf(item) === 'goal' && item.of !== undefined);
/** A function done for the sessions chosen; false: it goes on in the input. */
function does(item: Fn, words: string): boolean {
  // Words of the window's own are for none of them.
  if (!isThere(item) && !isEach(item) && idOf(item) !== 'init') return false;
  const { ids } = foot.get();
  if (ids.length === 0) {
    foot.set({ fn: { item, words }, who: true });
    return true;
  }
  return refuses(aloneName(item)) || doneFor(ids, item, words, lower);
}
/** The same for these sessions; `leave`: the writing here ends, for it is seen in the session. */
function doneFor(ids: readonly string[], item: Fn, words: string, leave: () => void): boolean {
  const id = idOf(item);
  if (isThere(item)) {
    const [session] = ids as [string];
    leave();
    void actions.open(session).then(() => getState().active === session && runFunction(item, words));
    return true;
  }
  if (!isEach(item)) return false;
  const nothing = (): void => {};
  void toEach(ids, async (session) => {
    if (id === 'stop') return !runs(session) || actions.stop(session);
    if (id === 'compact') return actions.compact(words, session).then(() => true);
    if (item.of?.value === undefined) return true;
    if (id === 'goal') runCommand(item, words, { session, mark: nothing, goal: nothing, send: nothing, run: nothing, list: nothing });
    else await actions.choose(id as 'model' | 'thinking' | 'mode', item.of.value as Mode, session);
    // What is known of one no tab has read is what it was before.
    if (known.get().by[session] !== undefined) known.set(({ by }) => ({ by: { ...by, [session]: undefined } }));
    void lookAt(session);
    return true;
  });
  return true;
}

/** What the input is told of where its words go. `sent`: they are on their way to these. */
export function othersOf(ids: readonly string[], sent: (text: string, ids: readonly string[]) => void): Others {
  return {
    ids,
    rows: (query) => whoRows(query, ids),
    add,
    refuses,
    async say(text: string, attachments: readonly Attachment[], { later, draft, files }) {
      sent(text === '' ? files.map((one: Pending) => one.name).join(t('、')) : text, ids);
      const not = await toEach(ids, (id) => (later && runs(id) ? sayLater(id, text, attachments) : actions.send(text, attachments, id)));
      if (not.length === 0) return true;
      if (!written() && foot.get().ids === ids) {
        choose(not);
        foot.set({ on: true });
        return false;
      }
      // Other words are written here by then, for others perhaps: these go into the inputs of those they were for.
      for (const id of not) {
        giveBack(id, draft, { files: files.map((one: Pending) => one.key), stays: true });
        addFiles(id, files);
      }
      actions.say(t('未发送的文字已放入「{name}」的输入框', { name: not.map(nameOf).join(t('」、「')) }));
      return 'kept';
    },
    lists: (all, typed) => listed(all, typed, ids),
    adds: (all) => added(all, ids),
    get values() {
      return valuesFor(ids);
    },
    does,
    alone: aloneName,
    first() {
      const { fn } = foot.get();
      if (fn === undefined) return false;
      if (refuses(aloneName(fn.item))) return true;
      dropFn();
      if (!does(fn.item, fn.words)) onFn(fn.item, fn.words);
      return true;
    },
    whom: ids.length === 0 ? t('随后选择会话') : ids.length === 1 ? t('用于「{name}」', { name: nameOf(ids[0]!) }) : t('用于所选的 {n} 个会话', { n: ids.length }),
  };
}
/** The same for one session on its own card, which is not chosen. `leave`: the writing there ends; `back`: what was written is there again, for it was not taken. */
export function onlyTo(id: string, leave: () => void, back: () => void): Others {
  const ids = [id];
  return {
    ids,
    given: true,
    rows: () => [],
    add: () => {},
    refuses: () => false,
    async say(text, attachments, { later }) {
      if (!later || !runs(id)) return actions.send(text, attachments, id);
      const taken = await sayLater(id, text, attachments);
      // It stands in no card before it is said.
      if (taken) actions.done(t('本轮结束后发送给「{name}」', { name: nameOf(id) }));
      return taken;
    },
    went(taken) {
      leave();
      void taken.then((ok) => ok !== false || back());
    },
    lists: (all, typed) => listed(all, typed, ids),
    adds: (all) => all.filter((item) => item.id !== 'aside' && item.id !== 'compact'),
    get values() {
      return valuesFor(ids);
    },
    does(item, words) {
      const done = doneFor(ids, item, words, leave);
      if (done) leave();
      return done;
    },
    alone: aloneName,
    first: () => false,
    whom: t('用于「{name}」', { name: nameOf(id) }),
  };
}
/** What only the input can do of a function chosen first: it is there as long as the foot is open. */
let onFn: (item: Fn, words: string) => void = () => {};
export const setOnFn = (to: typeof onFn): void => void (onFn = to);
