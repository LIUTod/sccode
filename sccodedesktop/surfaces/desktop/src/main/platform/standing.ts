/**
 * How the work stands, as the page says it (`platform.state`, only when it changes): the main process carries none of
 * the sessions' messages, so the tray's menu, the badge and the word before quitting are made from this. Everything
 * here is plain data to plain data; the system's own menus and icons are in `tray.ts`.
 */

export interface Waiting {
  readonly session: string;
  /** A yes is asked for (`key`), an answer, or a page asks for proof that a person is there. */
  readonly kind: 'key' | 'answer' | 'page';
  readonly title: string;
  readonly words: string;
}

export interface Standing {
  readonly waiting: readonly Waiting[];
  /** The person's sessions with a turn under way. */
  readonly running: number;
  /** Sessions with commands running in the background. */
  readonly jobs: number;
  /** Programs that run in terminals: they end with the service, unlike a turn, which it finishes. */
  readonly programs: number;
  /** Goals at work or waiting for their model service, and turns set to go on later: they rest while the service does not stay. */
  readonly goals: number;
  readonly later: number;
}

export type Language = 'zh' | 'en';

/** A menu's line holds this much without being cut by the system in a place of its own choosing. */
const TITLE = 40;
const WORDS = 60;
const short = (text: unknown, most: number): string => {
  const line = typeof text === 'string' ? text.replace(/\s+/g, ' ').trim() : '';
  return line.length > most ? `${line.slice(0, most - 1)}…` : line;
};
const whole = (value: unknown): number => (typeof value === 'number' && value > 0 ? Math.floor(value) : 0);

export function standingFrom(value: unknown): Standing {
  const said = (typeof value === 'object' && value !== null ? value : {}) as { waiting?: unknown; running?: unknown; jobs?: unknown; programs?: unknown; goals?: unknown; later?: unknown };
  const waiting = (Array.isArray(said.waiting) ? said.waiting : []) as { session?: unknown; kind?: unknown; title?: unknown; words?: unknown }[];
  return {
    waiting: waiting.flatMap((one): Waiting[] => (typeof one?.session === 'string' ? [{ session: one.session, kind: one.kind === 'key' || one.kind === 'page' ? one.kind : 'answer', title: short(one.title, TITLE), words: short(one.words, WORDS) }] : [])),
    running: whole(said.running),
    jobs: whole(said.jobs),
    programs: whole(said.programs),
    goals: whole(said.goals),
    later: whole(said.later),
  };
}

const many = (n: number, language: Language): string => (language === 'zh' ? `${String(n)} 项待处理` : `${String(n)} pending`);

/** What the icon says under the pointer. */
export const trayTip = (standing: Standing, language: Language): string => (standing.waiting.length === 0 ? 'sccode' : `sccode · ${many(standing.waiting.length, language)}`);

export interface Entry {
  readonly does: 'nothing' | 'line' | 'session' | 'open' | 'new' | 'quit';
  readonly label?: string;
  readonly sublabel?: string;
  readonly session?: string;
  readonly dot?: 'waiting' | 'running';
}

/** The most sessions listed: a menu longer than a screen is not read. */
const ROWS = 8;

/** The tray's menu, top to bottom. `two`: the system's menus have a second, smaller line. */
export function trayEntries(standing: Standing, language: Language, two: boolean): Entry[] {
  const zh = language === 'zh';
  // In a menu's label one ampersand marks a key; two are one.
  const plain = (text: string): string => text.replaceAll('&', '&&');
  const state = (one: Waiting): string => ({ key: zh ? '待批准' : 'Approval needed', page: zh ? '待人工验证' : 'Verification needed', answer: zh ? '待回答' : 'Awaiting answer' })[one.kind];
  const row = (one: Waiting): Entry => {
    const label = plain(`${one.title} · ${state(one)}`);
    const base = { does: 'session', session: one.session, dot: 'waiting' } as const;
    if (two) return { ...base, label, ...(one.words === '' ? {} : { sublabel: one.words }) };
    return { ...base, label: one.words === '' ? label : `${label}${zh ? '：' : ': '}${plain(one.words)}` };
  };
  const over = standing.waiting.length - ROWS;
  const groups: Entry[][] = [
    standing.waiting.length === 0
      ? []
      : [{ does: 'nothing', label: many(standing.waiting.length, language) }, ...standing.waiting.slice(0, ROWS).map(row), ...(over > 0 ? [{ does: 'open' as const, label: zh ? `另有 ${String(over)} 项` : `${String(over)} more` }] : [])],
    standing.running === 0 ? [] : [{ does: 'open', dot: 'running', label: zh ? `运行中 ${String(standing.running)}` : `Running: ${String(standing.running)}` }],
    [
      { does: 'new', label: zh ? '新会话' : 'New session' },
      { does: 'open', label: zh ? '打开 sccode' : 'Open sccode' },
    ],
    [{ does: 'quit', label: zh ? '退出' : 'Quit' }],
  ];
  return groups.filter((group) => group.length > 0).flatMap((group, at) => (at === 0 ? group : [{ does: 'line' as const }, ...group]));
}

/** The number on the app's icon: what waits for the person, not what runs or is done. */
export const badgeOf = (standing: Standing): number => standing.waiting.length;

/** What closing the window does: hidden, its page kept, where there is a way back to it; otherwise the app quits. */
export const closing = (platform: string, tray: boolean): 'hide' | 'quit' => (platform === 'darwin' || tray ? 'hide' : 'quit');

/** Whether quitting says first what happens. `stays`: the service goes on after the window, so what runs is not touched. */
export const asksFirst = (standing: Standing, stays: boolean): boolean => standing.waiting.length > 0 || (!stays && [standing.running, standing.jobs, standing.programs, standing.goals, standing.later].some((n) => n > 0));
