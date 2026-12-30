/**
 * The rules of the windows docked at the right: which may, how
 * wide, when there is room, and what the strip at the edge holds.
 */

import type { Tool } from './store.ts';

/** The width it begins with, and its least. */
export const DOCK_WIDTH = 440;
export const DOCK_LEAST = 360;
/** What the conversation keeps beside it. */
export const CHAT_LEAST = 480;
const DOCK_MOST = 0.6;

/**
 * What may stand at the right: what is open in this session's work, changes by itself, and is
 * looked at while one goes on talking. What is glanced at or pressed once (the turns, the budget) and what is about the
 * whole application (memory, skills, tasks, history, usage, settings, projects) stays a small window, or fills the page.
 */
const AT_RIGHT: readonly Tool[] = ['browser', 'terminal', 'files', 'changes', 'members', 'jobs', 'aside'];
export const docks = (tool: Tool): boolean => AT_RIGHT.includes(tool);
/**
 * Which can be put in the background, into the strip: what is worth finding as it was left, a page,
 * a terminal, the file being read, a side question. Members and commands are there by themselves while they are at work, and only then.
 * The changes are a list, one press away in the second row.
 */
const WAITS: readonly Tool[] = ['browser', 'terminal', 'files', 'aside'];
export const waits = (tool: Tool): boolean => WAITS.includes(tool);

/** Those about the whole app, not the session in front: larger, in the middle of the page (`styles/sections.css`). */
const WIDE: readonly Tool[] = ['settings', 'memory', 'grown', 'skills', 'sessions', 'tasks', 'usage', 'projects', 'servers'];
export const wide = (tool: Tool): boolean => WIDE.includes(tool);

/**
 * Those that are a screen of their own. Enlarged, one has the page to itself, over the tools and the input
 * (`enlarged.tsx`); any other window leaves both in sight.
 */
const SCREENS: readonly Tool[] = ['browser', 'terminal'];
export const fillsPage = (panel: { readonly tool: Tool; readonly full: boolean } | undefined): boolean => panel?.full === true && SCREENS.includes(panel.tool);

/** Whether a page this wide holds a docked window and the conversation. */
export const roomToDock = (page: number): boolean => page >= DOCK_LEAST + CHAT_LEAST;

/** How near the page's right edge the pointer lets a small window go for it to dock there. */
const EDGE = 28;
export const atRight = (x: number, edge: number): boolean => x >= edge - EDGE;

/** The width asked for, as this page allows it. */
export const dockWidth = (asked: number | undefined, page: number): number => Math.round(Math.max(DOCK_LEAST, Math.min(asked ?? DOCK_WIDTH, page * DOCK_MOST, page - CHAT_LEAST)));

/** One window put at the right. */
export interface Docked {
  readonly tool: Tool;
  /** For the changes: one turn's only. */
  readonly turn?: number | undefined;
}
/** What the person put at the right of a tab's page: the one open beside the conversation, and those in the background. */
export interface Side {
  readonly tools: readonly Docked[];
  readonly open?: Tool | undefined;
}

export const openAt = (side: Side | undefined): Docked | undefined => side?.tools.find((one) => one.tool === side.open);
export const standsAt = (side: Side | undefined, tool: Tool): boolean => side?.tools.some((one) => one.tool === tool) === true;
const among = (side: Side | undefined, put: Docked): readonly Docked[] =>
  standsAt(side, put.tool) ? side!.tools.map((one) => (one.tool === put.tool ? { ...one, ...(put.turn === undefined ? {} : { turn: put.turn }) } : one)) : [...(side?.tools ?? []), put];
/** Put there and opened; one that stands there already keeps its place. The one it takes the place of goes into the background if it can wait there. */
export const putAt = (side: Side | undefined, put: Docked): Side => ({ tools: among(side, put).filter(({ tool }) => tool === put.tool || waits(tool)), open: put.tool });
/** Put into the strip only: what is open beside the conversation stays. */
export const putDown = (side: Side | undefined, put: Docked): Side => ({ tools: among(side, put), open: side?.open === put.tool ? undefined : side?.open });
/** Without one of them: nothing when it was the last, and nothing opens in its place. */
export const takenFrom = (side: Side | undefined, tool: Tool): Side | undefined => {
  const tools = side?.tools.filter((one) => one.tool !== tool) ?? [];
  return tools.length === 0 ? undefined : { tools, open: side!.open === tool ? undefined : side!.open };
};
/** The one open goes into the background, or, when it cannot wait there, away. */
export const folded = (side: Side): Side | undefined => (side.open === undefined || waits(side.open) ? { ...side, open: undefined } : takenFrom(side, side.open));

/** What a mark goes on saying of what it stands for: at work, waiting for the person, ended well or badly, not looked at yet (itself, or what it printed), holding what the person did not save. */
export type Standing = 'running' | 'waiting' | 'ok' | 'bad' | 'new' | 'unread' | 'unsaved';
/** One mark in the strip: a window, or one page of the browser, or one terminal. */
export interface Mark {
  readonly key: string;
  readonly tool: Tool;
  /** Its number among its kind, and its own name (a page's, a program's, the open file's); a window without either is called by its title. */
  readonly n?: number | undefined;
  readonly name?: string | undefined;
  /** How many the window holds, for those whose things have no mark of their own. */
  readonly count?: number | undefined;
  /** The page or the terminal a press brings to the front. */
  readonly page?: number | undefined;
  readonly terminal?: string | undefined;
  readonly icon?: string | undefined;
  readonly dot?: Standing | undefined;
  /** What its window shows now, when it is open. */
  readonly front: boolean;
}
type One = Omit<Mark, 'key' | 'tool' | 'count'>;
/** Whether it has something to say of its own accord: this is told although its window was closed. */
export const speaks = (one: Pick<Mark, 'dot'>): boolean => one.dot === 'running' || one.dot === 'waiting' || one.dot === 'new' || one.dot === 'unread' || one.dot === 'unsaved';
/** What the windows hold now. One that is not named here has nothing in it. */
export interface Held {
  /** Those with something in them that goes on when their window is closed: a page, a terminal, a member at work, a command, a file not saved. */
  readonly live: readonly Tool[];
  readonly browser: readonly One[];
  readonly terminal: readonly One[];
  readonly others: Readonly<Partial<Record<Tool, Pick<Mark, 'name' | 'count' | 'dot'>>>>;
}

/**
 * The strip's marks, always in the same order: what goes on with its window closed is there by itself, and what the
 * person put there stays, with something in it or not. Every page and every terminal has its own, any other window one.
 * What is shown in the small window (`small`) has none meanwhile: a thing is in one place at a time.
 */
export function marksOf(placed: readonly Docked[], held: Held, small?: Tool): Mark[] {
  return AT_RIGHT.filter((tool) => tool !== small && (held.live.includes(tool) || placed.some((one) => one.tool === tool))).flatMap((tool): Mark[] => {
    if ((tool === 'browser' || tool === 'terminal') && held[tool].length > 0) return held[tool].map((one) => ({ ...one, key: `${tool} ${String(one.n)}`, tool }));
    const own = held.others[tool] ?? {};
    return [{ ...own, key: tool, tool, front: true, count: own.count === 0 ? undefined : own.count }];
  });
}

/** What a mark takes beside its name (its icon, its dot whether it has one now or not, the space around), and the most its name takes (`.side-strip span`). */
const AROUND = 65;
const NAME_MOST = 78;
/** Whether the strip is high enough for every mark with its name; where it is not, only icons and numbers are left. */
export const namesFit = (names: readonly string[], height: number): boolean =>
  names.reduce((sum, name) => sum + AROUND + Math.min(NAME_MOST, [...name].reduce((long, letter) => long + (letter.codePointAt(0)! >= 0x2e80 ? 12 : 7), 0)), 12) <= height;
