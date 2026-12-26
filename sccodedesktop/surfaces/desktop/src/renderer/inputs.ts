/**
 * What the input keeps: a draft for each session, which outlasts a change of tab and a restart; its files; the
 * words said before, for ↑ in an empty input; a long paste as one piece beside the words; quoted parts of an answer;
 * and what Enter means when something waits for the person. The rules are here; the input (`input.tsx`) draws them.
 */

import type { Pending } from './attach.tsx';
import { changedIn, putBack } from './goaldraft.ts';
import { live } from './live.ts';
import type { Mention } from './mention.ts';
import type { Chip } from './slash.ts';

/** A part of an answer, quoted into the input. */
export interface Quote {
  readonly text: string;
  /** The turn it is from, when it is known. */
  readonly turn?: number | undefined;
  /** It is a side question and its answer. */
  readonly aside?: true | undefined;
}

/** A long text pasted in, kept beside the words. */
export interface Paste {
  readonly key: string;
  readonly text: string;
  /** Not pasted but handed over by the program, under this name: words from outside, marked as such. They are looked at or left out, not changed. */
  readonly name?: string | undefined;
}
/** The names the texts go by with what is sent. */
export function pasteNames(pastes: readonly Paste[]): string[] {
  const pasted = pastes.filter((one) => one.name === undefined);
  return pastes.map((one) => one.name ?? (pasted.length === 1 ? 'pasted text' : `pasted text ${String(pasted.indexOf(one) + 1)}`));
}
/** With one handed over: in the place of an earlier one of the same name. */
export const handedOver = (pastes: readonly Paste[], name: string, text: string): readonly Paste[] => [...pastes.filter((one) => one.name !== name), { key: `${name} ${String(Date.now())}`, name, text }];

export interface Draft {
  readonly text: string;
  readonly chip?: Chip | undefined;
  readonly quotes?: readonly Quote[] | undefined;
  readonly pastes?: readonly Paste[] | undefined;
  /** What its `@` names stand for. */
  readonly mentions?: readonly Mention[] | undefined;
  /** Where the caret was when these words were set aside: it stands there again when they are back, once. */
  readonly at?: readonly [number, number] | undefined;
}

const empty = (draft: Draft): boolean => draft.text.trim() === '' && draft.chip === undefined && (draft.quotes ?? []).length === 0 && (draft.pastes ?? []).length === 0;

/** At most this many drafts, the latest. */
export const DRAFTS = 40;
/** A draft longer than this, all in, lives as long as the window: it is not written down at every pause. */
export const DRAFT_CHARACTERS = 200_000;

/** The drafts with this session's changed: the latest last, an empty one gone, the oldest let go. */
export function drafted(all: Readonly<Record<string, Draft>>, id: string, draft: Draft): Readonly<Record<string, Draft>> {
  const { [id]: _was, ...others } = all;
  return Object.fromEntries(Object.entries(empty(draft) ? others : { ...others, [id]: draft }).slice(-DRAFTS));
}

const NO_DRAFT: Draft = { text: '' };

/** Words and all that goes with them, after what is written there (`gap`: what is between); a name stands for the later of two things. */
export function backIn(now: Draft, was: Draft, gap = '\n'): Draft {
  const typed = now.text.trimEnd();
  const both = <T,>(some: readonly T[] | undefined, more: readonly T[] | undefined): readonly T[] | undefined => (some === undefined ? more : more === undefined ? some : [...some, ...more]);
  const names = now.mentions?.filter((one) => was.mentions?.some((more) => more.text === one.text) !== true);
  return { text: was.text === '' ? now.text : typed === '' ? was.text : `${typed}${gap}${was.text}`, chip: now.chip ?? was.chip, quotes: both(now.quotes, was.quotes), pastes: both(now.pastes, was.pastes), mentions: both(names, was.mentions), at: now.at };
}
/** A change to the message an input holds: where a goal is being changed there (`goaldraft.ts`), to the one set aside for it, `files` with it. */
export function inMessage(now: Draft, change: (message: Draft) => Draft, files: readonly string[] = []): Draft {
  const goal = now.chip?.goal;
  if (goal?.stood === undefined) return change(now);
  return { ...now, chip: { ...now.chip!, goal: { ...goal, stood: { ...goal.stood, draft: inMessage(goal.stood.draft, change), files: [...goal.stood.files, ...files] } } } };
}

/** How long it is, all in: with what is set aside while a goal is changed. */
const charactersOf = ({ text, pastes = [], quotes = [], chip }: Draft): number => [...pastes, ...quotes].reduce((sum, one) => sum + one.text.length, text.length) + (chip?.goal?.stood === undefined ? 0 : charactersOf(chip.goal.stood.draft));
/** Those that outlast a restart. */
export const lasting = (all: Readonly<Record<string, Draft>>): Readonly<Record<string, Draft>> => Object.fromEntries(Object.entries(all).filter(([, draft]) => charactersOf(draft) <= DRAFT_CHARACTERS));

/** Words said in a project: what was typed, and in which session. */
export interface Said {
  readonly text: string;
  readonly session: string;
}
export const SAID = 100;

export function saidMore(all: readonly Said[], one: Said): readonly Said[] {
  return [...all.filter((had) => had.text !== one.text || had.session !== one.session), one].slice(-SAID);
}

/**
 * What ↑ brings back, the latest first: this session's words, then the project's other sessions'. `record`: what the
 * session's record says the person said, oldest first, for a session whose words were typed before they were kept here.
 */
export function earlier(said: readonly Said[], session: string, record: readonly string[]): string[] {
  const here = said.filter((one) => one.session === session).map((one) => one.text);
  const elsewhere = said.filter((one) => one.session !== session).map((one) => one.text);
  return [...new Set([...here.reverse(), ...[...record].reverse(), ...elsewhere.reverse()])].filter((text) => text.trim() !== '');
}

/** A paste this long is a piece of its own beside the words, not poured into them. */
export const PASTE_CHARACTERS = 2000;
export const PASTE_LINES = 20;
export const isLong = (text: string): boolean => text.length > PASTE_CHARACTERS || text.split('\n').length > PASTE_LINES;

/** The quotes and the words, as what is sent: each quote as Markdown quotes it, then the words. */
export function withQuotes(quotes: readonly Quote[], text: string): string {
  const quoted = quotes.map((one) => one.text.trim().split('\n').map((line) => (line === '' ? '>' : `> ${line}`)).join('\n'));
  return [...quoted, text].filter((part) => part !== '').join('\n\n');
}

/** Sent words read back: the quotes they begin with, and the rest. */
export function splitQuotes(text: string): { readonly quotes: readonly string[]; readonly rest: string } {
  const quotes: string[] = [];
  let rest = text;
  for (;;) {
    const found = /^(?:>(?: [^\n]*)?(?:\n|$))+/.exec(rest);
    if (found === null) return { quotes, rest };
    quotes.push(found[0].replace(/\n$/, '').split('\n').map((line) => line.replace(/^> ?/, '')).join('\n'));
    rest = rest.slice(found[0].length).replace(/^\n+/, '');
  }
}

/**
 * What Enter does in the input, where a key may be asked for over it. A card that comes up while the person is writing
 * does not take what they wrote for its answer: those words go where they were going, and only what is written after is
 * a reason.
 */
export type EnterMeans =
  /** The words go to the agent (or aside), as they would without a card. */
  | 'send'
  | 'approve'
  | 'approve-session'
  /** The words are why not. */
  | 'refuse'
  /** The page that asks for the person comes into their hands. */
  | 'take'
  | 'nothing';

export function enterMeans(now: { readonly waiting?: { readonly kind: 'key' | 'page'; readonly rule: boolean; readonly danger: boolean }; readonly text: string; readonly command: boolean; readonly writing: boolean; readonly aside: boolean }): EnterMeans {
  const { waiting, text, command } = now;
  if (waiting === undefined || now.aside || (now.writing && text !== '')) return 'send';
  // A page is not answered in words.
  if (waiting.kind === 'page') return text === '' ? 'take' : 'send';
  if (text !== '') return 'refuse';
  // What cannot be taken back takes a press of its own button.
  if (waiting.danger) return 'nothing';
  return command && waiting.rule ? 'approve-session' : 'approve';
}

/**
 * What a press of Enter is, as the person set it (设置 → 语言和输入): it sends, it sends once the turn has ended, or it is
 * a new line. Sending with the command key leaves Enter alone, and with Shift, for new lines; later is both keys then.
 */
export function pressOf(sends: 'enter' | 'command', command: boolean, shift: boolean): 'send' | 'later' | 'line' {
  if (sends === 'enter') return shift ? 'line' : command ? 'later' : 'send';
  return !command ? 'line' : shift ? 'later' : 'send';
}

// ---------- kept in the page's own storage

const read = <T>(key: string, none: T): T => {
  try {
    return (JSON.parse(localStorage.getItem(key) ?? 'null') as T | null) ?? none;
  } catch {
    return none;
  }
};
/** Why it could not be written; undefined: it was. */
const write = (key: string, value: unknown): string | undefined => {
  try {
    localStorage.setItem(key, JSON.stringify(value));
    return undefined;
  } catch (error) {
    return error instanceof Error ? error.message : String(error);
  }
};
const DRAFTS_KEY = 'sccode.drafts';
const SAID_KEY = 'sccode.said';
/** Projects whose words are kept. */
const PROJECTS = 20;

const drafts = live<{ readonly all: Readonly<Record<string, Draft>> }>({ all: read<Record<string, Draft>>(DRAFTS_KEY, {}) });
let timer: ReturnType<typeof setTimeout> | undefined;
/** Told once why drafts cannot be written down, and once that they are again: till then they live as long as the window. */
let tellKept: (why: string | undefined) => void = () => {};
export const onDraftsKept = (tell: typeof tellKept): void => void (tellKept = tell);
let unkept = false;
const flush = (): void => {
  clearTimeout(timer);
  timer = undefined;
  const why = write(DRAFTS_KEY, lasting(drafts.get().all));
  if (unkept === (why !== undefined)) return;
  unkept = why !== undefined;
  tellKept(why);
};
if (typeof window !== 'undefined') window.addEventListener('beforeunload', () => timer !== undefined && flush());

/** The keys to where words are typed now: the input, or the field of a question in its place. */
export const focusInput = (): void => (document.querySelector<HTMLElement>('.capsule .words:not([hidden]) textarea') ?? document.querySelector<HTMLElement>('.capsule .q-own textarea'))?.focus();

export const draftOf = (id: string): Draft => drafts.get().all[id] ?? NO_DRAFT;
export const typedIn = (id: string): boolean => !empty(draftOf(id));
/** Follows one part of a session's draft: its mark, its quotes, its pastes, its names. */
export const useDraft = <P>(id: string, select: (draft: Draft) => P): P => drafts.use(({ all }) => select(all[id] ?? NO_DRAFT));
/** The whole of a session's draft, in the place of what it was. */
export function setDraft(id: string, draft: Draft): void {
  drafts.set(({ all }) => ({ all: drafted(all, id, draft) }));
  timer ??= setTimeout(flush, 400);
}
export const keepDraft = (id: string, change: Partial<Draft>): void => setDraft(id, { ...draftOf(id), ...change });

/** Pictures and files that go with the next words, by session: they live as long as the window. */
const files = live<Readonly<Record<string, readonly Pending[] | undefined>>>({});
const NO_FILES: readonly Pending[] = [];
export const filesOf = (id: string): readonly Pending[] => files.get()[id] ?? NO_FILES;
export const useFiles = (id: string): readonly Pending[] => files.use((all) => all[id] ?? NO_FILES);
/** Something was begun there and not sent. */
export function useLeft(id: string): boolean {
  const begun = drafts.use(({ all }) => !empty(all[id] ?? NO_DRAFT));
  return useFiles(id).length > 0 || begun;
}
export const setFiles = (id: string, its: readonly Pending[]): void => files.set({ [id]: its.length === 0 ? undefined : its });
/** After those that are there; one of the same place on disk goes once. */
export const addFiles = (id: string, more: readonly Pending[]): void => setFiles(id, [...filesOf(id), ...more.filter((item) => !filesOf(id).some((one) => one.key === item.key))]);

/** What was typed and added in one session is another's from here on: the one opened in its place. */
export function takeOver(from: string, to: string): void {
  keepDraft(to, draftOf(from));
  setDraft(from, NO_DRAFT);
  addFiles(to, filesOf(from));
  setFiles(from, NO_FILES);
}
/** The sessions into whose input something came from elsewhere that it has not shown yet; `stays`: the caret is left where the person writes. */
const came = live<Readonly<Record<string, { readonly stays: boolean } | undefined>>>({});
export const useCame = (id: string): { readonly stays: boolean } | undefined => came.use((all) => all[id]);
export const cameIsShown = (id: string): void => came.set({ [id]: undefined });
/** The one way into a session's input for what is not typed there: a change to its message (`inMessage`), which the input then shows (`input.tsx`). `files`: the keys of files that come with it. */
export function intoInput(id: string, change: (message: Draft) => Draft, { files, stays = false }: { readonly files?: readonly string[]; readonly stays?: boolean } = {}): void {
  setDraft(id, inMessage(draftOf(id), change, files));
  came.set({ [id]: { stays } });
}
/** Words given to a session's input, with all that goes with them: after what is there. */
export const giveBack = (id: string, was: Draft, { gap, ...how }: { readonly gap?: string; readonly files?: readonly string[]; readonly stays?: boolean } = {}): void => intoInput(id, (message) => backIn(message, was, gap), how);
export const addQuote = (id: string, quote: Quote): void => giveBack(id, { text: '', quotes: [quote] });

let said: Readonly<Record<string, readonly Said[]>> = read<Record<string, readonly Said[]>>(SAID_KEY, {});
export const saidIn = (project: string): readonly Said[] => said[project] ?? [];
export function noteSaid(project: string, one: Said): void {
  const { [project]: its, ...others } = said;
  said = Object.fromEntries([...Object.entries(others), [project, saidMore(its ?? [], one)] as const].slice(-PROJECTS));
  write(SAID_KEY, said);
}
/** A goal being changed is left: what was set aside for it is the input's again; words of it that were changed are among those ↑ brings back. */
export function leaveGoal(id: string, project: string): void {
  const now = draftOf(id);
  const text = changedIn(now);
  if (text !== '') noteSaid(project, { session: id, text });
  setDraft(id, putBack(now));
}
