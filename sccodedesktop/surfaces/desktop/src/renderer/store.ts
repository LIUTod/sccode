/**
 * What the window knows, and what the person can do. One store; components read it with `useStore`. Records come from
 * the host whole when a session is opened, then fact by fact by line number (a gap means: fetch it whole again). The
 * model's words are held as they come until they are written as a fact. What the window itself remembers between
 * launches (the tabs, where the small window sits, the choices for new sessions) is kept in the page's own storage.
 */

import { useSyncExternalStore } from 'react';

import { notWritten } from '@sccode/session/cutoff';
import type { NextGoal } from '@sccode/session/goal';
import type { FolderNow } from '@sccode/session/requests/folders';
import { spokenAfter, type Spoken } from '@sccode/session/spoken';
import type { Asked, Attachment, Carried, GivenAnswer, MemberView, Notice, Request, Response, SessionSummary, SettingsView, Thinking } from '@sccode/session/protocol';

import { transcript } from '@sccode/session/transcript';
import { leftLine } from '@sccode/session/words';

import { isArmed, letGoOf, together } from './answering.ts';
import { giveBack, takeOver, typedIn } from './inputs.ts';
import { onDraftsKept } from './keeping.ts';
import { projectOf } from './belongs.ts';
import { KEY_WHAT } from './approving.ts';
import { bridge } from './bridge.ts';
import { keyOf } from './keyed.ts';
import { docks, folded, openAt, putAt, putDown, standsAt, takenFrom, waits, wide, type Side } from './dock.ts';
import { back, closed, lately, type Closed } from './lasttabs.ts';
import { ahead, arrived, openInParts, whenAhead } from './opening.ts';
import { getPrefs, onKept } from './prefs.ts';
import { connectClient, cutOff, failure, type Asking } from './client.ts';
import { failureWords } from './failures.ts';
import { causeOf, whyOf } from './problems.ts';
import { t } from './i18n.ts';
import { modelTitle } from './settings/whose.ts';
import { modelName } from './switches.ts';
import { grouped, placedIn } from './tabgroups.ts';

export type Line = Extract<Notice, { notice: 'fact' }>['line'];
export type Mode = Extract<Request, { kind: 'mode' }>['mode'];
export type Tool = 'changes' | 'turns' | 'members' | 'jobs' | 'browser' | 'terminal' | 'files' | 'budget' | 'skills' | 'memory' | 'tasks' | 'usage' | 'grown' | 'sessions' | 'projects' | 'settings' | 'aside' | 'servers';
export type Pick = 'model' | 'thinking' | 'mode';
export type Corner = 'tl' | 'tr' | 'bl' | 'br';
export const BENCH = 'bench';

export interface SessionState {
  readonly id: string;
  readonly project: string;
  /** `project` is a copy of the project `of`, made for a session to work in (`copies.tsx`). */
  readonly copy?: Extract<Line, { kind: 'session' }>['copy'] | undefined;
  /** The folders worked in beside the project (`folders.tsx`). */
  readonly folders?: readonly FolderNow[] | undefined;
  /** The person's servers it is joined to, by name (`servers.ts`). */
  readonly servers?: readonly string[] | undefined;
  readonly lines: readonly Line[];
  /** What was said to it and is not in the record yet, in order. */
  readonly spoken: readonly Spoken[];
  /** A goal set while the turn runs: it begins when that ends. */
  readonly goalNext?: NextGoal | undefined;
  /** Why its record could not be written, while something of it is missing there. */
  readonly unsaved?: string | undefined;
  readonly running: boolean;
  /** Between its turns: something at work in it begins the next one when it ends. */
  readonly goesOn: boolean;
  readonly mode: Mode;
  /** The model in use as the host names it: `main (model-large)`. */
  readonly model: string;
  /** Its context window, in tokens. */
  readonly window: number;
  readonly thinking?: Thinking | undefined;
  /** The model's words as they come, until they are written as a fact. */
  readonly live: string;
  /** The model's thinking as it comes, until its words are written as a fact (shown, so it is not taken for stuck). */
  readonly liveThought: string;
  /** The answer broke off and is asked again: what came of it stays in view until the new one begins, and goes then. */
  readonly broken?: boolean | undefined;
  /** A turn ended while the person was looking elsewhere. */
  readonly unread: boolean;
  /** For a fork: the records it carries on from, oldest first (`protocol.ts`, `Carried`). */
  readonly carried?: readonly Carried[] | undefined;
  /** This is a member's session: whose, and what that session calls it. */
  readonly member?: { readonly lead: string; readonly name: string } | undefined;
}

/** What waits for the person, as the host told it (`protocol.ts`, `Asked`). */
export type Question = Asked;

/** A session's members, and what was spent beside its own record since its budget was set (`purse.ts`). */
export interface CrewState {
  readonly members: readonly MemberView[];
  readonly beside: number;
}

export interface Panel {
  readonly tool: Tool;
  readonly full: boolean;
  /** For the changes: one turn's only. */
  readonly turn?: number | undefined;
  /** Of one about the whole app: the session's own that was open, which is there again when this one closes. */
  readonly under?: Panel | undefined;
}

/** Where a conversation is to be shown: at one of its turns, with words marked in it (`place.ts`). */
export interface Place {
  readonly session: string;
  readonly turn: number;
  readonly words?: readonly string[] | undefined;
  /** Each asking has its own number: the same place asked for again is gone to again. */
  readonly asked: number;
}

/** What can be done about a message, in one button. */
export interface MessageAct {
  readonly label: string;
  run(): void;
}

/** Said at the top for a moment: a fact, or (`ok`) that something asked for was done; `path`: where, set in type of its own. */
export interface Message {
  readonly text: string;
  readonly ok?: true | undefined;
  readonly path?: string | undefined;
  readonly act?: MessageAct | undefined;
}
/** What could not be done, until it is closed: what, why when that is known, the words as they came, what holds all the same. */
export interface Problem {
  readonly what: string;
  readonly why?: string | undefined;
  readonly raw: readonly string[];
  readonly note?: string | undefined;
}

/** What new sessions start with beside the model, which is the settings' default. */
export interface Defaults {
  /** From an earlier version, which kept a model here: until it is handed to the settings (`handOverModel`). */
  readonly model?: string | undefined;
  readonly thinking?: Thinking | undefined;
  readonly mode: Mode;
  /** By project, where the person chose one in a session of it: its new ones begin in that. Gone when `mode` is chosen anew. */
  readonly modes?: Readonly<Record<string, Mode>> | undefined;
}

export interface State {
  readonly connected: boolean;
  /** The host stopped and is being started again. */
  readonly hostDown: boolean;
  /** The service ended without meaning to: said, once it runs again, until the person closes it. */
  readonly fell: boolean;
  readonly summaries: readonly SessionSummary[];
  /** They have been listed: none there means there are none. */
  readonly listedOnce: boolean;
  readonly tabs: readonly string[];
  readonly active: string;
  /** Tabs in the order they were last in front, the latest first; and those closed, the latest last (`lasttabs.ts`). */
  readonly used: readonly string[];
  readonly closed: readonly Closed[];
  readonly sessions: Readonly<Record<string, SessionState>>;
  readonly questions: readonly Question[];
  /** By session: the members it gave tasks, once asked for or told of. */
  readonly members: Readonly<Record<string, CrewState | undefined>>;
  readonly settings?: SettingsView | undefined;
  readonly panels: Readonly<Record<string, Panel | undefined>>;
  readonly pop?: Pick | 'goal' | undefined;
  readonly corner: Corner;
  /** By tab: the windows docked at its right. */
  readonly docks: Readonly<Record<string, Side | undefined>>;
  /** By tab: the side question's card is open over its input (`asides.ts`). What is a small window for the others is this card for it. */
  readonly asideCards: Readonly<Record<string, boolean | undefined>>;
  /** By tab: the windows the person closed since they were last open. What is in them and at rest has no mark at the right. */
  readonly away: Readonly<Record<string, readonly Tool[] | undefined>>;
  /** The width docked windows were last given, and the tools last used docked: they open docked again. */
  readonly dockWidth?: number | undefined;
  readonly docked: readonly Tool[];
  /** Projects worked in, the latest first. */
  readonly projects: readonly string[];
  /** The same as the host keeps them: pinned first, whether each folder is there, how many sessions. */
  readonly projectViews: readonly ProjectView[];
  /** What a new session starts with. */
  readonly defaults: Defaults;
  readonly message?: Message | undefined;
  readonly problem?: Problem | undefined;
  /** The turn last asked for (`actions.openAt`). */
  readonly place?: Place | undefined;
}

// ---------- what the window remembers between launches

interface Saved {
  tabs?: readonly string[];
  used?: readonly string[];
  closed?: readonly Closed[];
  corner?: Corner;
  dockWidth?: number;
  docked?: readonly Tool[];
  projects?: readonly string[];
  defaults?: Defaults;
  seen?: string;
}
const SAVED = 'sccode.window';
const saved: Saved = (() => {
  try {
    return JSON.parse(localStorage.getItem(SAVED) ?? '{}') as Saved;
  } catch {
    return {};
  }
})();
let saveTimer: number | undefined;
const saveNow = (): void => {
  window.clearTimeout(saveTimer);
  saveTimer = undefined;
  try {
    localStorage.setItem(SAVED, JSON.stringify({ tabs: state.tabs, used: state.used, closed: state.closed, corner: state.corner, docked: state.docked, ...(state.dockWidth === undefined ? {} : { dockWidth: state.dockWidth }), projects: state.projects, defaults: state.defaults, ...(saved.seen === undefined ? {} : { seen: saved.seen }) } satisfies Saved));
  } catch {
    // A window that cannot keep this starts fresh next time; nothing else depends on it.
  }
};
const save = (): void => {
  window.clearTimeout(saveTimer);
  saveTimer = window.setTimeout(saveNow, 300);
};
/** The moment the person last looked: what happened after it is told on the workbench (`bench.ts`). */
const markSeen = (): void => {
  saved.seen = new Date().toISOString();
  save();
};
/** As it was when the window opened: from there on it is the window's to follow. */
export const seenBefore: string | undefined = saved.seen;
window.addEventListener('beforeunload', () => {
  if (document.hasFocus()) markSeen();
  // Closing, there is no moment later.
  if (saveTimer !== undefined) saveNow();
});
window.addEventListener('blur', markSeen);

// ---------- the store

let state: State = {
  connected: false,
  hostDown: false,
  fell: false,
  summaries: [],
  listedOnce: false,
  tabs: saved.tabs ?? [],
  // Opened: first what happened while the person was away, so the workbench.
  active: BENCH,
  used: saved.used ?? [],
  closed: saved.closed ?? [],
  sessions: {},
  questions: [],
  members: {},
  panels: {},
  corner: saved.corner ?? 'tr',
  docks: {},
  asideCards: {},
  away: {},
  dockWidth: saved.dockWidth,
  docked: (saved.docked ?? []).filter(docks),
  projects: saved.projects ?? [],
  projectViews: [],
  // A new session starts in the first tier, which asks each time.
  defaults: saved.defaults ?? { mode: 'careful' },
};
const listeners = new Set<() => void>();
/** What the window keeps between launches; only a change to one of these is saved. */
const KEPT = ['tabs', 'used', 'closed', 'corner', 'dockWidth', 'docked', 'projects', 'defaults'] as const;
const set = (patch: Partial<State>): void => {
  state = { ...state, ...patch };
  for (const listener of listeners) listener();
  if (KEPT.some((key) => key in patch)) save();
};
const patchSession = (id: string, patch: Partial<SessionState>): void => {
  const session = state.sessions[id];
  if (session !== undefined) set({ sessions: { ...state.sessions, [id]: { ...session, ...patch } } });
};
/** Hears of every change, for what follows the window's state outside the views. */
export const subscribe = (listener: () => void): (() => void) => {
  listeners.add(listener);
  return () => listeners.delete(listener);
};
export const getState = (): State => state;
/** A session's name for a notification: its title, or the first thing the person said in it. */
function titleFor(id: string): string {
  const summary = state.summaries.find((one) => one.id === id)?.title;
  if (summary !== undefined && summary !== '') return summary;
  const first = state.sessions[id]?.lines.find((line) => line.kind === 'said' && line.who === 'person');
  return first?.kind === 'said' && first.text !== undefined && first.text !== '' ? first.text.slice(0, 60) : t('会话');
}

/** Asked later: whether the page still shows the session it shows now. What goes as it is asked is seen to go only then (`leaving.ts`). */
export const stays = (): (() => boolean) => {
  const { active } = getState();
  return () => getState().active === active;
};

/**
 * A system notification, when the person allows them and the window is not in front: clicked, the window comes to the
 * front with that session.
 */
function tell(what: 'tellKey' | 'tellAnswer' | 'tellDone', session: string, body: string): void {
  if (getPrefs()[what]) notice(titleFor(session), body, () => void actions.open(session));
}
function notice(title: string, body: string, open: () => void): void {
  if (bridge.shot || document.hasFocus() || typeof Notification === 'undefined') return;
  const shown = new Notification(title, { body: body.length > 140 ? `${body.slice(0, 140)}…` : body });
  shown.onclick = () => {
    void bridge.focus();
    open();
  };
}
/** Something beside the sessions waits for the person: told as a session's is. */
export const notify = (title: string, body: string, open: () => void): void => void (getPrefs().tellKey && notice(title, body, open));

export function useStore<T>(select: (state: State) => T): T {
  return useSyncExternalStore(subscribe, () => select(state));
}

/** The record's `main (model-large) thinking=high`, as a session holds it. */
export function modelOf(label: string): { readonly model: string; readonly thinking: Thinking | undefined } {
  const thinking = / thinking=(\S+)$/.exec(label);
  return { model: thinking === null ? label : label.slice(0, thinking.index), thinking: thinking?.[1] as Thinking | undefined };
}

/** Changes a session's goal, and with it the permission it is worked on in, at once: the record says so only between turns. */
async function changeGoal(session: string, change: Omit<Extract<Request, { kind: 'goal' }>, 'id' | 'kind' | 'session'>): Promise<boolean> {
  const answer = await askOf({ kind: 'goal', session, ...change });
  if ('goal' in answer) patchSession(session, { mode: answer.mode });
  fail(inSession(t('未能更改目标'), session), failure(answer));
  return 'goal' in answer;
}

/**
 * The model asked next in a session, by its name in the settings; on the workbench, the one new sessions begin with.
 * `gone`: it is not there any more, or none was chosen: the person chooses before anything is asked.
 */
export function modelIn({ settings, sessions }: { readonly settings?: SettingsView | undefined; readonly sessions: State['sessions'] }, id: string): { readonly name: string; readonly gone: boolean } {
  const session = sessions[id];
  const name = session === undefined ? (settings?.default ?? '') : modelName(session.model);
  // A member's is its lead's to choose; and nothing is known of any while the settings cannot be read.
  const known = settings !== undefined && settings.problem === undefined && session?.member === undefined && (session !== undefined || id === BENCH);
  return { name, gone: known && settings.models[name] === undefined };
}

/** The project a tab is about: one not read yet by what the list says of it; on the workbench, and where neither knows, the one worked in last. */
export const projectIn = (state: State, id: string): string | undefined => tabOf(state)(id) ?? state.projects[0];

/** The project a tab stands with, undefined while it is not known. */
const tabOf = (from: { readonly sessions: State['sessions']; readonly summaries: State['summaries'] }) => (id: string): string | undefined => {
  // The workbench is no session: nothing to look for among thousands.
  const its = from.sessions[id] ?? (id === BENCH ? undefined : from.summaries.find((one) => one.id === id));
  return its === undefined || projectOf(its) === '' ? undefined : projectOf(its);
};
/** The tabs with one more, at its project's. */
const withTab = (id: string, at?: number, sessions = state.sessions): readonly string[] => placedIn(state.tabs, id, tabOf({ sessions, summaries: state.summaries }), at);

const say = (text: string, act?: MessageAct): void => set({ message: { text, act } });
/** `what` could not be done, `error` being the cause as it came; undefined: it was done, and what was said of it before goes. */
const fail = (what: string, error: string | undefined, note?: string): void => {
  const before = state.problem?.what === what ? state.problem : undefined;
  if (error === undefined) {
    if (before !== undefined) set({ problem: undefined });
    return;
  }
  const { why, raw } = whyOf(error);
  // The same thing tried again: one notice, with every cause that came.
  set({ problem: { what, why, raw: [...new Set([...(before?.raw ?? []), ...(raw === undefined ? [] : [raw])])], note } });
};

onKept((why) => fail(t('设置未保存'), why, t('重新打开 sccode 后恢复为之前的设置。')));
onDraftsKept((why) => fail(t('草稿未能保存'), why, t('输入的内容仍在，重新打开 sccode 后不再保留。')));

/** What could not be done, with the name of the session it was for where that is not the one in front. */
const inSession = (what: string, session: string): string => {
  const title = session === state.active ? undefined : state.summaries.find((one) => one.id === session)?.title;
  return title === undefined || title === '' ? what : t('{name}：{what}', { name: title, what });
};

const remember = (project: string): void => set({ projects: [project, ...state.projects.filter((known) => known !== project)] });

/**
 * The person chose a permission in a session: new ones of its project begin in it, from now on and after a crash too.
 * Full access is given to that one alone, and new ones begin in the tier before it, unless it is what all begin in. Not
 * from a member's, a scheduled run's or one sccode learns in, whose permission is about that work.
 */
function keepMode(id: string, mode: Mode): void {
  const its = state.summaries.find((one) => one.id === id);
  const project = tabOf(state)(id);
  if (project === undefined || state.sessions[id]?.member !== undefined || its?.learning === true || its?.titleBy === 'schedule' || its?.last?.by === 'schedule') return;
  const next = mode === 'trust' && state.defaults.mode !== 'trust' ? 'ask' : mode;
  set({ defaults: { ...state.defaults, modes: { ...state.defaults.modes, [project]: next } } });
  saveNow();
}
/** How often a permission was chosen for all new sessions: one chosen in a session before that, and taken after it, is not its project's. */
let forAll = 0;
/** What was kept for a project's folder by a path it had before is its own. */
function keepMoved(project: string, formerly: readonly string[] = []): void {
  const { modes = {}, ...defaults } = state.defaults;
  const from = modes[project] === undefined ? formerly.find((path) => modes[path] !== undefined) : undefined;
  if (from === undefined) return;
  const { [from]: its, ...others } = modes;
  set({ defaults: { ...defaults, modes: { ...others, [project]: its! } } });
}
/** The permission a new session is to have: one chosen in it stays; that of another it is to be like; else what new ones of its project begin in. */
function modeOfNew({ lines, mode }: { readonly lines: readonly Line[]; readonly mode: Mode }, like?: SessionState): Mode {
  if (lines.some((line) => line.kind === 'set' && line.what === 'permission')) return mode;
  const head = lines.find((line) => line.kind === 'session');
  return like?.mode ?? (head?.kind === 'session' ? state.defaults.modes?.[projectOf(head)] : undefined) ?? state.defaults.mode;
}

// ---------- talking to the host

const client = connectClient({
  notice: (notice) => heard(notice),
  connected: () => void connected(),
  host: (host) => set({ hostDown: !host.running, ...(host.fell === true ? { fell: true } : {}) }),
});
const ask = (request: Asking): Promise<Response> => client.ask(request);
/** A session no tab has, opened in the service for something, closes there once nothing goes on in it. */
const letGo = (session: string): void => void (state.tabs.includes(session) || ask({ kind: 'close', session }));
/**
 * Something for a session by its name, whether a tab has it or not. One the service has closed since, such as a
 * scheduled run that is over, is opened there for it, and gets no tab.
 */
async function askOf(request: Asking & { readonly session: string }): Promise<Response> {
  const answer = await ask(request);
  if (!('error' in answer) || !answer.error.endsWith('is not open')) return answer;
  const opened = await ask({ kind: 'open', session: request.session });
  if ('error' in opened) return opened;
  const done = ask(request);
  // How much is left of a budget is told of an open one alone, and closing ends a command of the person's own.
  if (request.kind !== 'budget' && request.kind !== 'run-command') letGo(request.session);
  return done;
}

/** Tells the service whether it goes on with no window (设置 → 后台服务); a service started since does not know. */
export const setStay = (on: boolean): void => client.stay(on);

/** How many times the service was reached: what was asked before the last of them is not answered any more. */
let reached = 0;
async function connected(): Promise<void> {
  const now = (reached += 1);
  // Members as they stood before the service was gone may be at work no more: those of a session with a tab are asked for as it is read (`load`), the others where they are shown.
  set({ connected: true, hostDown: false, members: Object.fromEntries(Object.entries(state.members).filter(([id]) => state.sessions[id] !== undefined)) });
  setStay(getPrefs().stay);
  await Promise.all([refreshSummaries(), refreshProjects(), refreshSettings().then(handOverModel), refreshQuestions()]);
  for (const listener of whenConnected) listener();
  for (const id of readFirst()) if (now === reached) await load(id);
}

/** So many of the tabs used last are read as the window opens. */
const READ_FIRST = 3;
/**
 * The tabs whose sessions are read once the service is reached; the others are read when they are gone to (`activate`),
 * or when something happens in them. Each one read is held whole here and in the service, and many tabs are never
 * gone to again. Read before: those there were, those in which something runs or waits, the ones used last, and what
 * the list does not know (a member's session, or one that is gone and leaves the tabs).
 */
function readFirst(): readonly string[] {
  const listed = new Map(state.summaries.map((one) => [one.id, one]));
  const last = new Set([state.active, ...state.used.filter((id) => state.tabs.includes(id)).slice(0, READ_FIRST)]);
  const first = (id: string): boolean => last.has(id) || state.sessions[id] !== undefined || (listed.get(id)?.running ?? true) || state.questions.some((question) => question.session === id);
  return state.tabs.filter(first).sort((a, b) => Number(last.has(b)) - Number(last.has(a)));
}

async function refreshSummaries(): Promise<void> {
  const answer = await ask({ kind: 'sessions' });
  if (!('sessions' in answer)) return;
  // The tabs kept from the last time get their names now: those of one project stand together from here on.
  const tabs = state.listedOnce ? state.tabs : grouped(state.tabs, tabOf({ ...state, summaries: answer.sessions }));
  set({ summaries: answer.sessions, listedOnce: true, tabs });
}

/** One session's line changed, or left the list: told by the host, so the whole of it is not fetched again. */
function listed(id: string, summary: SessionSummary | undefined): void {
  const rest = state.summaries.filter((one) => one.id !== id);
  if (summary === undefined) return set({ summaries: rest });
  // In its place by when it last grew: the others keep theirs.
  const at = rest.findIndex((one) => one.updated <= summary.updated);
  set({ summaries: at < 0 ? [...rest, summary] : [...rest.slice(0, at), summary, ...rest.slice(at)] });
}

/**
 * The projects as the host keeps them (`shelf.json`), in the order this window last used them. Ones only this window
 * remembers (chosen before they were kept there) are handed over once.
 */
async function refreshProjects(): Promise<void> {
  let answer = await ask({ kind: 'projects' });
  if (!('projects' in answer)) return;
  const known = new Set(answer.projects.map((project) => project.path));
  for (const path of handedOver ? [] : state.projects.filter((one) => !known.has(one))) answer = await ask({ kind: 'keep-project', project: path, added: true });
  handedOver = true;
  if ('projects' in answer) takeProjects(answer.projects);
}
let handedOver = false;
export type ProjectView = Extract<Response, { projects: unknown }>['projects'][number];
function takeProjects(all: readonly ProjectView[]): void {
  const there = new Set(all.map((project) => project.path));
  const latest = [...all].sort((a, b) => ((a.last ?? '') < (b.last ?? '') ? 1 : -1)).map((project) => project.path);
  set({ projectViews: all, projects: [...new Set([...state.projects.filter((path) => there.has(path)), ...latest])] });
}

export async function refreshSettings(): Promise<void> {
  const answer = await ask({ kind: 'settings' });
  if ('settings' in answer) set({ settings: answer.settings });
}

/** The default model for new sessions, in the settings; why not, when it could not be set. */
async function setDefaultModel(name: string): Promise<string | undefined> {
  const answer = await ask({ kind: 'connections', change: { default: name } });
  if ('settings' in answer) set({ settings: answer.settings });
  return failure(answer);
}
/** An earlier version kept the model of new sessions in the window: the settings have it from now on, if it is still there. */
async function handOverModel(): Promise<void> {
  const { settings, defaults: { model, ...defaults } } = state;
  if (model === undefined || settings === undefined || settings.problem !== undefined) return;
  if (settings.models[model] === undefined || settings.default === model || (await setDefaultModel(model)) === undefined) set({ defaults });
}

/** The model settings as an answer to a change of them gave them. */
export const setSettings = (settings: SettingsView): void => set({ settings });

/** The questions waiting now: after a reconnect the ones asked meanwhile are fetched, not lost. */
async function refreshQuestions(): Promise<void> {
  const answer = await ask({ kind: 'questions' });
  if (!('questions' in answer)) return;
  set({ questions: answer.questions });
  toInput(letGoOf((question) => !answer.questions.some((one) => one.question === question)));
}
/** What was written for questions that were not answered with it is in the input again, by session. */
function toInput(words: ReadonlyMap<string, string>): void {
  for (const [session, text] of words) giveBack(session, { text });
}

/** How often the person said just this in a session, with what is on its way into the record. */
const timesSaid = (session: { readonly lines: readonly Line[]; readonly spoken?: readonly Spoken[] } | undefined, text: string): number =>
  [...(session?.lines ?? []).flatMap((line) => (line.kind === 'said' && line.who === 'person' ? [line.text ?? line.parts] : [])), ...(session?.spoken ?? []).map((one) => one.parts)].filter((said) => (typeof said === 'string' ? said : said?.find((part) => part.type === 'text')?.text) === text).length;

const fromOpen = (answer: Extract<Response, { lines: unknown }>, unread = false): SessionState => {
  const head = answer.lines.find((line) => line.kind === 'session');
  return {
    id: answer.session,
    project: head?.kind === 'session' ? head.project : '',
    copy: head?.kind === 'session' ? head.copy : undefined,
    folders: answer.folders,
    servers: answer.servers,
    lines: answer.lines,
    spoken: answer.spoken ?? [],
    unsaved: answer.unsaved,
    goalNext: answer.goalNext,
    running: answer.running,
    goesOn: false,
    mode: answer.mode,
    model: answer.model,
    window: answer.window,
    thinking: answer.thinking,
    carried: answer.carried,
    member: answer.member,
    live: answer.live?.text ?? '',
    liveThought: answer.live?.thought ?? '',
    unread,
  };
};

/** What the host says of a session that is not there any more. */
const GONE = /^there is no session |^session \S+ is not one of /;

/**
 * Fetches a session's record whole; undefined, or why it could not be. A session that is gone leaves the tabs. One that
 * cannot be read now (another sccode has it, the settings cannot be used) keeps its tab, and is read when it is gone to.
 */
function load(id: string): Promise<string | undefined> {
  const its = loading.get(id) ?? read(id);
  loading.set(id, its);
  return its;
}
/** Asked for and not answered yet: whoever asks meanwhile gets the same answer. */
const loading = new Map<string, Promise<string | undefined>>();
async function read(id: string): Promise<string | undefined> {
  const from = reached;
  const answer = await openInParts(id, ask, () => state.tabs.includes(id));
  // The service went away before it answered, and is back.
  if (!('lines' in answer) && from !== reached) return read(id);
  loading.delete(id);
  try {
    return await take(id, answer);
  } finally {
    arrived(id);
  }
}
async function take(id: string, answer: Response): Promise<string | undefined> {
  // Its tab was closed meanwhile: nothing of it is kept, so that it is read again when it is opened again.
  if (!state.tabs.includes(id)) return undefined;
  if (!('lines' in answer)) {
    const error = failure(answer) ?? '';
    const gone = GONE.test(error);
    set({ ...(gone ? { tabs: state.tabs.filter((tab) => tab !== id) } : {}), ...(state.active === id && (gone || state.sessions[id] === undefined) ? { active: BENCH } : {}) });
    return error;
  }
  // Nothing was done in it yet (a conversation brought in, a new one left as it was): it begins as a new one does. One
  // carried on from another session goes on with what that one had.
  const head = answer.lines[0];
  const carriedOn = head?.kind === 'session' && head.from != null && 'session' in head.from;
  const begins = !answer.running && !carriedOn && !answer.lines.some((line) => line.kind === 'turn-start');
  set({ sessions: { ...state.sessions, [id]: { ...fromOpen(answer, state.sessions[id]?.unread ?? false), ...(begins ? { mode: modeOfNew(answer) } : {}) } } });
  // What is known of it besides its record may be from before the service came back.
  if (state.members[id] !== undefined) void actions.refreshMembers(id);
  for (const listener of whenRead) listener(id);
  if (begins) await asNew(id, answer);
  return undefined;
}

/** A new session of a project, asked of the service; undefined, and it is said why, where there is none. */
async function openNew(project: string): Promise<Extract<Response, { lines: unknown }> | undefined> {
  const answer = await ask({ kind: 'open', project });
  if (!('lines' in answer)) {
    fail(t('未能新建会话'), failure(answer));
    return undefined;
  }
  // By the folder's own name, as the record has it: a link to it is the same project.
  const head = answer.lines[0];
  const its = head?.kind === 'session' ? projectOf(head) : project;
  remember(its);
  keepMoved(its, answer.formerly);
  return answer;
}

/**
 * What new sessions start with, where it is not what the session has and no one chose that in it; `like` another
 * session, what that one has. Sent all at once, before anything can be pressed in it: what the person chooses comes
 * after it, and holds. Its permission is shown from the first moment as it is to be (`modeOfNew`); not taken, it is as
 * the service has it.
 */
async function asNew(id: string, answer: { readonly lines: readonly Line[]; readonly mode: Mode; readonly model: string; readonly thinking?: Thinking | undefined }, like?: SessionState, mode = modeOfNew(answer, like)): Promise<void> {
  const chosen = new Set(answer.lines.flatMap((line) => (line.kind === 'set' ? [line.what] : [])));
  const { gone } = modelIn(state, like?.id ?? id);
  const { thinking } = like ?? state.defaults;
  await Promise.all([
    like !== undefined && !gone && modelName(like.model) !== modelName(answer.model) ? put('model', modelName(like.model), id) : undefined,
    !chosen.has('model') && !gone && (like === undefined ? thinking !== undefined : thinking !== answer.thinking) ? put('thinking', thinking ?? null, id) : undefined,
    mode !== answer.mode ? put('mode', mode, id).then((took) => took || patchSession(id, { mode: answer.mode })) : undefined,
  ]);
}

/** One of the three choices put to a session; false, and it is said why, where it was not taken. */
async function put(pick: Pick, value: string | null, session: string): Promise<boolean> {
  const answer =
    pick === 'model'
      ? await askOf({ kind: 'model', session, name: value ?? '' })
      : pick === 'thinking'
        ? await askOf({ kind: 'thinking', session, level: value as Thinking | null })
        : await askOf({ kind: 'mode', session, mode: value as Mode });
  const problem = failure(answer);
  if (problem !== undefined) {
    fail(inSession(pick === 'model' ? t('未能切换模型') : pick === 'thinking' ? t('未能更改思考强度') : t('未能更改权限'), session), problem);
    return false;
  }
  const model = state.settings?.models[value ?? ''];
  patchSession(session, pick === 'model' ? { model: `${value ?? ''} (${model?.model ?? ''})`, ...('window' in answer ? { window: answer.window } : {}) } : pick === 'thinking' ? { thinking: (value ?? undefined) as Thinking | undefined } : { mode: value as Mode });
  return true;
}

/** Areas that ask the host for something of their own once connected, and again after it came back. */
const whenConnected = new Set<() => void>();
export const onConnected = (listener: () => void): void => void whenConnected.add(listener);

/** Areas that hold something of a session's own, told once its record was fetched whole. */
const whenRead = new Set<(session: string) => void>();
export const onRead = (listener: (session: string) => void): void => void whenRead.add(listener);

/** Areas that listen to the host's notices for themselves (`live.ts`). */
const listening = new Set<(notice: Notice) => void>();
export const onNotice = (listener: (notice: Notice) => void): (() => void) => {
  listening.add(listener);
  return () => listening.delete(listener);
};

function heard(notice: Notice): void {
  for (const listener of listening) listener(notice);
  switch (notice.notice) {
    case 'fact': {
      const session = state.sessions[notice.session];
      if (session === undefined) return;
      const last = session.lines.at(-1)?.line ?? -1;
      if (notice.line.line <= last) return;
      // A line missed: the record is fetched whole again rather than shown with a hole.
      if (notice.line.line !== last + 1) {
        void load(notice.session);
        return;
      }
      // The program's words too: an answer nothing was kept of (a call written as words) is told of by them alone.
      const answered = notice.line.kind === 'said' && (notice.line.who === 'agent' || notice.line.who === 'app');
      // A picture did not go: what is known of its model may have changed with the service's answer.
      if (notice.line.kind === 'model' && notice.line.unseen !== undefined) void refreshSettings();
      // A goal changes the permission by itself, and gives it back (`session/goal.ts`).
      const mode = notice.line.kind === 'set' && notice.line.what === 'permission' ? { mode: notice.line.to as Mode } : {};
      // The service changes the model by itself where the session's own was taken away and one is left.
      const model = notice.line.kind === 'set' && notice.line.what === 'model' && typeof notice.line.to === 'string' ? modelOf(notice.line.to) : {};
      patchSession(notice.session, { lines: [...session.lines, notice.line], spoken: spokenAfter(session.spoken, notice.line), ...mode, ...model, ...(answered ? { live: '', liveThought: '', broken: false } : {}) });
      return;
    }
    case 'folders':
      return state.sessions[notice.session] === undefined ? undefined : patchSession(notice.session, { folders: notice.folders });
    case 'session-servers':
      return state.sessions[notice.session] === undefined ? undefined : patchSession(notice.session, { servers: notice.joined });
    case 'goal-next':
      return state.sessions[notice.session] === undefined ? undefined : patchSession(notice.session, { goalNext: notice.goal });
    case 'spoken':
      return state.sessions[notice.session] === undefined ? undefined : patchSession(notice.session, { spoken: notice.spoken });
    case 'unsaved':
      return state.sessions[notice.session] === undefined ? undefined : patchSession(notice.session, { unsaved: notice.why });
    case 'model':
      if (state.sessions[notice.session] !== undefined) patchSession(notice.session, { model: notice.model, window: notice.window });
      return;
    case 'live': {
      const session = state.sessions[notice.session];
      if (session === undefined) return;
      if (notice.live.kind === 'retry') return patchSession(notice.session, { broken: true });
      if (notice.live.kind !== 'delta') return;
      const from = session.broken === true ? { live: '', liveThought: '' } : session;
      if (notice.live.part.type === 'think') patchSession(notice.session, { live: from.live, liveThought: from.liveThought + notice.live.part.text, broken: false });
      else if (notice.live.part.type === 'text') patchSession(notice.session, { live: from.live + notice.live.part.text, liveThought: from.liveThought, broken: false });
      return;
    }
    case 'turn': {
      const goesOn = !notice.running && notice.goesOn === true && notice.end?.reason !== 'failed';
      const over = (): Partial<SessionState> => ({ goesOn, unread: !goesOn && state.active !== notice.session });
      // In a tab not read yet: from now on it is followed as the others are.
      if (state.sessions[notice.session] === undefined && state.tabs.includes(notice.session)) void load(notice.session).then(() => !notice.running && patchSession(notice.session, over()));
      patchSession(notice.session, notice.running ? { running: true, goesOn: false } : { running: false, live: '', liveThought: '', broken: false, ...over() });
      // A turn the person stopped needs no word; one that ended by itself does, if they are elsewhere.
      // A member's end is its lead's news. Where it goes on, what was asked for is not done yet. What came of learning
      // by itself is on the workbench when they are back.
      if (!notice.running && notice.learns !== true && notice.end !== undefined && notice.end.reason !== 'stopped' && !(goesOn && notice.end.reason === 'done') && state.sessions[notice.session]?.member === undefined) {
        const end = notice.end;
        tell('tellDone', notice.session, end.reason === 'done' ? (end.left === undefined ? t('已完成') : leftLine(end.left, getPrefs().language)) : end.reason === 'budget' ? t('已达到上限，已停止') : end.reason === 'cut' ? t('回复过长，未写完') : t('未完成：{error}', { error: notWritten(end.error) ? t(failureWords(end.failure, end.error).title) : (end.error === undefined ? t('发生错误') : causeOf(end.error)) }));
      }
      return;
    }
    case 'doing':
      // What it went on for has ended and began no turn (it was stopped): over after all.
      if (state.sessions[notice.session]?.goesOn === true && (notice.doing?.members?.working ?? 0) === 0 && (notice.doing?.jobs ?? 0) === 0) patchSession(notice.session, { goesOn: false, unread: state.active !== notice.session });
      return;
    case 'question': {
      const { notice: _notice, ...asked } = notice;
      // One card is told of once, with the first of its questions.
      const told = state.questions.some((question) => together(question, asked));
      set({ questions: [...state.questions.filter((question) => question.question !== asked.question), asked] });
      if (told) return;
      const key = keyOf(notice.text);
      tell(notice.kind === 'key' ? 'tellKey' : 'tellAnswer', notice.session, notice.kind === 'key' ? t('待批准：{text}', { text: `${t(KEY_WHAT[key.what])} ${key.subject}` }) : notice.kind === 'page' ? t('网页要求人工验证：{text}', { text: notice.text }) : notice.kind === 'server' ? t('服务器待登录：{text}', { text: notice.text }) : t('待回答：{text}', { text: notice.text }));
      return;
    }
    case 'settled':
      set({ questions: state.questions.filter((question) => question.question !== notice.question) });
      // Answered here, there is nothing left of it.
      toInput(letGoOf((question) => question === notice.question));
      return;
    case 'listed':
      listed(notice.session, notice.summary);
      return;
    case 'members':
      set({ members: { ...state.members, [notice.session]: { members: notice.members, beside: notice.beside } } });
      return;
  }
}

/** The questions that wait in a session: its own and its members'; in a member's own session, those it asks. */
export const questionsIn = (from: { readonly questions: readonly Question[]; readonly sessions: State['sessions'] }, id: string): Question[] => {
  const member = from.sessions[id]?.member;
  return from.questions.filter((one) => one.session === id || (member !== undefined && one.session === member.lead && one.member === member.name));
};
/** Whether the agent of a session itself waits for a yes: not a member of it, which waits in its own. */
export const waitsForYes = (from: Parameters<typeof questionsIn>[0], id: string): boolean => questionsIn(from, id).some((one) => one.kind === 'key' && one.member === from.sessions[id]?.member?.name);

// ---------- what the person does

/** A window opened again is not closed any more; one closed leaves the right. */
const seen = (id: string, tool: Tool): Partial<State> => ({ away: { ...state.away, [id]: state.away[id]?.filter((one) => one !== tool) } });
/** The tab that comes to the front. */
const front = (id: string): Partial<State> => ({ active: id, ...(id === BENCH ? {} : { used: lately(state.used, id) }) });
/** What came to the front is read, where it was not yet, and what is new in it is seen. */
function shown(id: string): void {
  if (id === BENCH) return;
  if (state.sessions[id] === undefined) void load(id).then((error) => fail(t('未能打开会话'), error));
  else patchSession(id, { unread: false });
}
/** Where the person asked to go last: a session read since then gets its tab, and the page stays where they are. */
let going = 0;
/** Whether the page of a session on its way has its last turns to show (`conversation.tsx`). */
let endShows = (_id: string): boolean => false;
export const onEnd = (shows: typeof endShows): void => void (endShows = shows);
/** Opened and not read yet; in front as soon as there is something of it to be seen, long before all of it is there. */
let onItsWay: { readonly id: string; readonly asked: number } | undefined;
const frontAhead = (id: string): void => {
  if (onItsWay?.id !== id || onItsWay.asked !== going || ahead.get().sessions[id] === undefined || !endShows(id)) return;
  set({ ...front(id), pop: undefined });
};
whenAhead(frontAhead);
/** Tabs come back one after another, however quickly they are asked for: the last asked for ends in front. */
let reopening: Promise<void> = Promise.resolve();
const shut = (id: string, tool: Tool): Partial<State> => (docks(tool) ? { docks: { ...state.docks, [id]: takenFrom(state.docks[id], tool) }, away: { ...state.away, [id]: [...new Set([...(state.away[id] ?? []), tool])] } } : {});
/** It stands at the right from now on, so the small window over it no longer keeps it under itself: a thing is in one place at a time. */
const uncovered = (id: string, tool: Tool): Partial<State> => {
  const open = state.panels[id];
  return open?.under?.tool === tool ? { panels: { ...state.panels, [id]: { ...open, under: undefined } } } : {};
};

export const actions = {
  /** The pointer is on a tab whose session was not read yet: it is, so that it is there when the tab is pressed. */
  ready(id: string): void {
    if (state.connected && state.sessions[id] === undefined && state.tabs.includes(id)) void load(id);
  },
  activate(id: string): void {
    going += 1;
    if (id === state.active) return;
    set({ ...front(id), pop: undefined });
    shown(id);
  },

  async open(id: string): Promise<void> {
    const asked = (going += 1);
    const had = state.tabs.includes(id);
    const known = tabOf(state)(id) !== undefined;
    if (!had) set({ tabs: withTab(id) });
    if (state.sessions[id] === undefined) {
      if (had || known) onItsWay = { id, asked };
      frontAhead(id);
      const error = await load(id);
      fail(t('未能打开会话'), error);
      if (error !== undefined) return had ? undefined : set({ tabs: state.tabs.filter((tab) => tab !== id) });
      if (!state.tabs.includes(id)) return;
      if (!had && !known) set({ tabs: withTab(id, state.tabs.indexOf(id)) });
    }
    if (asked === going) actions.activate(id);
  },

  /** Opens a session at one of its turns, the words marked in it if any are given (a search result, a note's source). */
  async openAt(id: string, turn: number, words?: readonly string[]): Promise<void> {
    set({ place: { session: id, turn, words, asked: (state.place?.asked ?? 0) + 1 } });
    await actions.open(id);
  },

  /** Closing a tab keeps the session: it stays in the history, and one at work goes on working. */
  close(...ids: readonly string[]): void {
    const gone = new Set(ids);
    const stays = (id: string): boolean => !gone.has(id);
    const tabs = state.tabs.filter(stays);
    // In place of the one in front: the nearest before it that stays, else the first.
    const active = gone.has(state.active) ? (state.tabs.slice(0, state.tabs.indexOf(state.active)).findLast(stays) ?? tabs[0] ?? BENCH) : state.active;
    const other = active !== state.active;
    const used = (active === BENCH ? state.used : lately(state.used, active)).filter(stays);
    set({ tabs, active, used, closed: closed(state.closed, state.tabs, ids), sessions: Object.fromEntries(Object.entries(state.sessions).filter(([id]) => stays(id))) });
    for (const id of ids) void ask({ kind: 'close', session: id });
    if (other) shown(active);
  },

  /** The tab last closed, back where it stood; one whose session is gone is passed over. */
  reopen(): Promise<void> {
    const one = async (): Promise<void> => {
      for (let last = back(state.closed, state.tabs); last !== undefined; last = back(state.closed, state.tabs)) {
        const { tab } = last;
        set({ closed: last.closed, tabs: withTab(tab.id, tab.at) });
        if ((await load(tab.id)) !== undefined) {
          set({ tabs: state.tabs.filter((one) => one !== tab.id) });
          continue;
        }
        if (state.tabs.includes(tab.id)) actions.activate(tab.id);
        return;
      }
      say(t('没有可重新打开的标签'));
    };
    reopening = reopening.then(one, one);
    return reopening;
  },

  /** A new session in a project: the one in front, unless another is given; a folder is asked for when none is known. */
  async newSession(project?: string, /** What is typed in that one comes along. */ from?: string, /** The one in front stays there. */ behind = false, /** With the model, thinking and permission of this one. */ like?: SessionState): Promise<string | undefined> {
    const where = project ?? projectIn(state, state.active) ?? (await bridge.pickFolder());
    const answer = where === undefined ? undefined : await openNew(where);
    if (answer === undefined) return undefined;
    const id = answer.session;
    // What was left in the input where no session was in front comes into the first one there is.
    if (!behind && (from !== undefined || typedIn(BENCH))) takeOver(from ?? BENCH, id);
    if (!behind) going += 1;
    const open = state.panels[state.active];
    const sessions = { ...state.sessions, [id]: { ...fromOpen(answer), mode: modeOfNew(answer, like) } };
    set({ sessions, tabs: withTab(id, undefined, sessions), ...(behind ? {} : { ...front(id), panels: { ...state.panels, [state.active]: open === undefined || !wide(open.tool) ? open : open.under } }) });
    await asNew(id, answer, like);
    return id;
  },

  /** Words said in a new session of a project, behind the one in front; its id, undefined when they did not get there. */
  async begin(project: string, text: string): Promise<string | undefined> {
    const id = await actions.newSession(project, undefined, true);
    if (id === undefined || (await actions.send(text, [], id))) return id;
    // Nothing was said in it: the words are still where they were written.
    actions.close(id);
    return undefined;
  },

  /**
   * Words said in a new session of a project that gets no tab until it is gone to, being shown where it was begun. `mode`
   * stands before they are said, or they are not. The service has it for as long as something goes on in it, as one whose
   * tab was closed. Its id, undefined when they did not get there.
   */
  async beginApart(project: string, text: string, mode: Mode, /** One of the person's servers it is joined to. */ server?: string): Promise<string | undefined> {
    const answer = await openNew(project);
    if (answer === undefined) return undefined;
    const id = answer.session;
    const why = answer.mode === mode ? undefined : failure(await ask({ kind: 'mode', session: id, mode }));
    fail(t('未能更改权限'), why);
    // The permission is its own; how hard it thinks is as in any new one.
    if (why === undefined) await asNew(id, answer, undefined, answer.mode);
    const apart = why !== undefined || server === undefined ? undefined : failure(await ask({ kind: 'session-servers', session: id, join: server, only: true }));
    fail(t('未能接入服务器'), apart);
    const said = why === undefined && apart === undefined && (await actions.send(text, [], id));
    letGo(id);
    return said ? id : undefined;
  },

  /** A new session in place of this one's tab, with its model, thinking and permission; this one stays in the history. In another folder when one is given, and then with what is typed. */
  async startOver(id: string, project?: string): Promise<string | undefined> {
    const was = state.sessions[id];
    const at = state.tabs.indexOf(id);
    if (was === undefined || at < 0) return undefined;
    const made = await (project === undefined ? actions.newSession(was.project, undefined, false, was) : actions.newSession(project, id, false, was));
    if (made === undefined) return undefined;
    set({ tabs: withTab(made, state.tabs.filter((tab) => tab !== made).indexOf(id)) });
    actions.close(id);
    return made;
  },

  async pickProject(): Promise<void> {
    const folder = await bridge.pickFolder();
    if (folder === undefined) return;
    await actions.newSession(folder);
  },

  /** A project folder to work in, chosen now unless it is given; the session begins with the first words. The project, as the list has it. */
  async addProject(given?: string): Promise<string | undefined> {
    const folder = given ?? (await bridge.pickFolder());
    if (folder === undefined) return undefined;
    const answer = await ask({ kind: 'keep-project', project: folder, added: true });
    if (!('projects' in answer)) {
      fail(t('未能更改项目列表'), failure(answer));
      return undefined;
    }
    takeProjects(answer.projects);
    if (answer.project !== undefined) remember(answer.project);
    return answer.project ?? folder;
  },

  /** What the person sets about a project: pinned, or taken out of the list (its files and sessions stay). */
  async keepProject(project: string, change: { readonly pinned?: boolean; readonly removed?: true }): Promise<void> {
    const answer = await ask({ kind: 'keep-project', project, ...change });
    if ('projects' in answer) takeProjects(answer.projects);
    else fail(t('未能更改项目列表'), failure(answer));
  },

  /** Words for the input of the one in front, for the person to finish: what is typed there already stays, before them. */
  putDraft(text: string): void {
    giveBack(state.active, { text });
  },

  /** Says words in a session, the one in front unless another is named; false: they did not get there. */
  async send(text: string, attachments: readonly Attachment[] = [], id = state.active): Promise<boolean> {
    if (id === BENCH || (id === state.active && actions.lacksModel())) return false;
    const had = state.sessions[id];
    const since = new Date().toISOString();
    const answer = await askOf({ kind: 'send', session: id, text, ...(attachments.length === 0 ? {} : { attachments }) });
    // Given back though they arrived, they would be sent a second time.
    const arrived = async (): Promise<boolean> => {
      const now = await ask({ kind: 'open', session: id });
      if (!('lines' in now)) return false;
      letGo(id);
      // How often they were said in one that was not read before is not known: those said since count.
      return timesSaid({ ...now, lines: had === undefined ? now.lines.filter((line) => line.at >= since) : now.lines }, text) > timesSaid(had, text);
    };
    const problem = cutOff(answer) && (await arrived()) ? undefined : failure(answer);
    fail(inSession(t('消息未发送'), id), problem);
    return problem === undefined;
  },

  /** No model to ask in a session (`modelIn`): the choice is opened; it belongs to the one in front, so for another it is said, as the service would. */
  lacksModel(session = state.active): boolean {
    const { name, gone } = modelIn(state, session);
    if (gone && session === state.active) set({ pop: 'model' });
    else if (gone) fail(inSession(t('消息未发送'), session), name === '' ? 'no model is chosen' : `the model "${name}" is no longer in the settings`);
    return gone;
  },

  /** Stops what a session does, the one in front unless another is named; false: it was not told to. */
  async stop(session = state.active): Promise<boolean> {
    if (session === BENCH) return false;
    const problem = failure(await ask({ kind: 'stop', session }));
    fail(inSession(t('未能停止'), session), problem);
    return problem === undefined;
  },

  async refreshMembers(session: string): Promise<void> {
    const answer = await ask({ kind: 'members', session });
    if ('members' in answer) set({ members: { ...state.members, [session]: { members: answer.members, beside: answer.beside } } });
  },

  /** The person says more to a member: into the turn it is at, or a new one. False: the words did not get there. */
  async tellMember(lead: string, member: string, text: string): Promise<boolean> {
    const problem = failure(await ask({ kind: 'send', session: member, text }));
    fail(t('消息未发送'), problem);
    if (problem === undefined) void actions.refreshMembers(lead);
    return problem === undefined;
  },

  /** A new session carrying this one's conversation up to the turn it stands at, in a tab of its own. */
  async fork(): Promise<void> {
    const id = state.active;
    const lines = state.sessions[id]?.lines;
    if (id === BENCH || lines === undefined) return;
    const answer = await ask({ kind: 'fork', session: id, turn: transcript(lines).current });
    const problem = failure(answer);
    if (problem !== undefined) return fail(t('未能在新会话中继续'), problem);
    await actions.open((answer as { forked: string }).forked);
  },

  /** A new session that carries this one up to the turn a message was said after, with that message to say again (`then`); this one and the files stay. */
  async forkBefore(id: string, after: number, then: () => void): Promise<void> {
    if (after === 0) {
      // Said first: there is nothing before it to carry.
      if ((await actions.newSession(state.sessions[id]?.project)) !== undefined) then();
      return;
    }
    const answer = await ask({ kind: 'fork', session: id, turn: after });
    const problem = failure(answer);
    if (problem !== undefined) return fail(t('未能在新会话中继续'), problem);
    const { forked } = answer as { forked: string };
    await actions.open(forked);
    if (state.active === forked) then();
  },

  /** The person sets a session's working memory aside now, the one in front unless another is named; a turn of its own, or before the running one's next question. `words`: what to keep. */
  async compact(words?: string, session = state.active): Promise<void> {
    if (session === BENCH) return;
    const answer = await askOf({ kind: 'compact', session, ...(words === undefined || words === '' ? {} : { words }) });
    const problem = failure(answer);
    if (problem !== undefined) return fail(t('未能压缩上下文'), problem);
    const compacting = (answer as { compacting?: string }).compacting;
    if (compacting === 'nothing') say(t('暂无可压缩的内容'));
    else if (compacting === 'next') say(t('将在下一步前压缩'));
  },

  /**
   * The person's answer, by a press. `remember` with a yes: the rule the key offered holds for this session, or always
   * (`rules.json`); `words`: said with it, the reason of a no, or what was written beside the options chosen. False: the
   * question had only just come up, and the press was for what stood there before (`isArmed`).
   */
  answer(question: number, value: GivenAnswer, remember?: 'session' | 'always', words?: string): boolean {
    if (!isArmed(question)) return false;
    actions.giveAnswer(question, value, remember, words);
    return true;
  },

  /** An answer on its way to a question: it waits here no more, unless the answer did not arrive. */
  giveAnswer(question: number, value: GivenAnswer, remember?: 'session' | 'always', words?: string): void {
    const its = state.questions.find((waiting) => waiting.question === question);
    set({ questions: state.questions.filter((waiting) => waiting.question !== question) });
    const written = letGoOf((one) => one === question);
    if (value === null) toInput(written);
    void ask({ kind: 'answer', question, value, ...(remember === undefined ? {} : { remember }), ...(words === undefined || words === '' ? {} : { words }) }).then(async (answer) => {
      const why = failure(answer);
      if (why === undefined || its === undefined) return;
      // Still waiting there: it did not arrive.
      await refreshQuestions();
      if (!state.questions.some((one) => one.question === question)) return;
      if (words !== undefined && words !== '') toInput(new Map([[its.session, words]]));
      fail(t('回答未送达'), why);
    });
  },

  /**
   * The three choices in the input: for the session in front, or (on the workbench) for new sessions, whose model is the
   * settings' default. A model chosen
   * closes its menu; a level or a permission leaves it open, so the slide to the new place can be seen. A permission
   * chosen in a session is its project's from then on (`keepMode`), until one is chosen for all new sessions.
   */
  async choose(pick: Pick, value: string | null, session: string = state.active): Promise<void> {
    if (pick === 'model') set({ pop: undefined });
    if (session === BENCH && pick === 'model') return fail(t('未能切换模型'), await setDefaultModel(value ?? ''));
    if (session === BENCH) {
      const { modes, ...defaults } = state.defaults;
      if (pick === 'mode') forAll += 1;
      set({ defaults: pick === 'thinking' ? { ...state.defaults, thinking: (value ?? undefined) as Thinking | undefined } : { ...defaults, mode: value as Mode } });
      return;
    }
    const before = forAll;
    if ((await put(pick, value, session)) && pick === 'mode' && before === forAll) keepMode(session, value as Mode);
  },

  /** Sets a session's goal with its budget, the one in front unless another is named; begun at once, or when the turn running now ends. `auto`: worked on in `ask` where the session is `careful`, which it goes back to after. `check`: a command that passes when it is reached. */
  async setGoal(text: string, budget: { turns?: number; tokens?: number; minutes?: number }, auto = false, session = state.active, check?: string): Promise<boolean> {
    if (session === BENCH) return false;
    return changeGoal(session, { set: { text, budget, ...(auto ? { auto } : {}), ...(check === undefined ? {} : { check }) } });
  },

  /** Pauses the goal, sets it going again, or ends it. */
  async goalState(to: 'active' | 'paused' | 'ended', session = state.active): Promise<void> {
    if (session !== BENCH) await changeGoal(session, { state: to });
  },

  /** What a session may use from now on, in tokens; false: it stays as it was. */
  async setBudget(session: string, tokens: number): Promise<boolean> {
    const problem = failure(await askOf({ kind: 'budget', session, tokens }));
    fail(t('未能更改用量上限'), problem);
    return problem === undefined;
  },

  setPop(pop: Pick | 'goal' | undefined): void {
    set({ pop: state.pop === pop ? undefined : pop });
  },

  /** `room`: whether the page has room to dock it, should that be how it was last used. */
  togglePanel(tool: Tool, turn?: number, room = false): void {
    const side = state.docks[state.active];
    if (side?.open === tool) {
      set({ pop: undefined, docks: { ...state.docks, [state.active]: turn === undefined ? folded(side) : putAt(side, { tool, turn }) } });
      return;
    }
    const open = state.panels[state.active];
    if (room && open?.tool !== tool && state.docked.includes(tool)) {
      set({ pop: undefined, docks: { ...state.docks, [state.active]: putAt(side, { tool, turn }) }, ...uncovered(state.active, tool), ...seen(state.active, tool) });
      return;
    }
    const same = open?.tool === tool && turn === undefined;
    const under = open === undefined || wide(open.tool) ? open?.under : open;
    // One about the whole app keeps the session's own under it; that one, pressed, is there as it was.
    const next = same ? open.under : under?.tool === tool && turn === undefined ? under : { tool, full: open?.full ?? false, turn, ...(wide(tool) ? { under } : {}) };
    set({ pop: undefined, panels: { ...state.panels, [state.active]: next }, ...seen(state.active, tool) });
  },

  /** The side question of a tab beside the conversation, on its card, or out of sight; `chosen`: the person put it there, and it opens there next time. */
  placeAside(id: string, where: 'right' | 'card' | undefined, chosen = false): void {
    const side = state.docks[id];
    const open = state.panels[id];
    set({
      docks: { ...state.docks, [id]: where === 'right' ? putAt(side, { tool: 'aside' }) : takenFrom(side, 'aside') },
      asideCards: { ...state.asideCards, [id]: where === 'card' ? true : undefined },
      ...(open?.tool === 'aside' ? { panels: { ...state.panels, [id]: open.under } } : uncovered(id, 'aside')),
      ...(chosen ? { docked: [...state.docked.filter((tool) => tool !== 'aside'), ...(where === 'right' ? (['aside'] as const) : [])] } : {}),
    });
  },

  /** Shows a tool in a session's page if it is not there yet: the way it was last used, beside the conversation or in its small window. */
  showTool(id: string, tool: Tool): void {
    const side = state.docks[id];
    if (side?.open === tool) return;
    if (standsAt(side, tool) && state.docked.includes(tool)) set({ docks: { ...state.docks, [id]: putAt(side, { tool }) }, ...uncovered(id, tool), ...seen(id, tool) });
    else if (state.panels[id]?.tool !== tool) set({ panels: { ...state.panels, [id]: { tool, full: false } }, ...seen(id, tool) });
  },

  /** Its mark stands at the right again, where the person had closed it; no window opens. */
  markTool(id: string, tool: Tool): void {
    if (state.away[id]?.includes(tool) === true) set(seen(id, tool));
  },

  /** Closed: nothing of it stays at the right, but for what goes on in it by itself. Where one about the whole app was, the session's own is there again. */
  closePanel(): void {
    const open = state.panels[state.active];
    set({ panels: { ...state.panels, [state.active]: open?.under }, ...(open === undefined ? {} : shut(state.active, open.tool)) });
  },

  /** Out of sight and kept: its mark is in the strip until it is closed. Members and commands have theirs while they are at work. */
  suspendPanel(): void {
    const open = state.panels[state.active];
    if (open === undefined) return;
    set({ panels: { ...state.panels, [state.active]: undefined }, ...(waits(open.tool) ? { docks: { ...state.docks, [state.active]: putDown(state.docks[state.active], { tool: open.tool }) } } : {}) });
  },

  toggleFull(): void {
    const open = state.panels[state.active];
    // It has no small window: made small, it is at the right again.
    if (open?.tool === 'aside') actions.placeAside(state.active, 'right');
    else if (open !== undefined) set({ panels: { ...state.panels, [state.active]: { ...open, full: !open.full } } });
  },

  /** The small window open goes to the right and stands open there; those there before it stay in the strip. */
  dockPanel(): void {
    const open = state.panels[state.active];
    if (open === undefined) return;
    set({ panels: { ...state.panels, [state.active]: undefined }, docks: { ...state.docks, [state.active]: putAt(state.docks[state.active], { tool: open.tool, turn: open.turn }) }, docked: [...new Set([...state.docked, open.tool])] });
  },

  /** The one open at the right becomes a small window again; `keep`: only because there is no room now, so it docks again next time. */
  undock(keep = false): void {
    const side = state.docks[state.active];
    const dock = openAt(side);
    if (dock === undefined) return;
    set({ docks: { ...state.docks, [state.active]: takenFrom(side, dock.tool) }, panels: { ...state.panels, [state.active]: { tool: dock.tool, full: false, turn: dock.turn } }, ...(keep ? {} : { docked: state.docked.filter((tool) => tool !== dock.tool) }) });
  },

  /** One of those at the right opened beside the conversation; none: all of them in the strip. */
  openDock(tool: Tool | undefined): void {
    const side = state.docks[state.active];
    if (tool !== undefined) set({ docks: { ...state.docks, [state.active]: putAt(side, { tool }) }, ...uncovered(state.active, tool), ...seen(state.active, tool) });
    else if (side !== undefined) set({ docks: { ...state.docks, [state.active]: folded(side) } });
  },

  /** The one open at the right fills the page; made small, it is a small window. It opens at the right again next time. */
  growDock(): void {
    const side = state.docks[state.active];
    const dock = openAt(side);
    if (dock !== undefined) set({ docks: { ...state.docks, [state.active]: takenFrom(side, dock.tool) }, panels: { ...state.panels, [state.active]: { tool: dock.tool, full: true, turn: dock.turn } } });
  },

  /** The one open at the right closed, as a small window is (`closePanel`). */
  closeDock(): void {
    const open = state.docks[state.active]?.open;
    if (open !== undefined) set(shut(state.active, open));
  },

  setDockWidth(dockWidth: number): void {
    set({ dockWidth });
  },

  setCorner(corner: Corner): void {
    set({ corner });
  },

  say,
  /** The same, for something that was asked for and is done. */
  done: (text: string, rest: { readonly path?: string; readonly act?: MessageAct } = {}): void => set({ message: { text, ok: true, ...rest } }),
  unsay(message: Message): void {
    if (state.message === message) set({ message: undefined });
  },
  fail,
  closeFell(): void {
    set({ fell: false });
  },
  closeProblem(): void {
    set({ problem: undefined });
  },
  ask,
  askOf,
  listed,
  refreshSummaries,
  refreshProjects,
};
