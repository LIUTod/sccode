/**
 * How the work stands, as the page says it (`platform.state`, only when it changes): the main process carries none of
 * the sessions' messages, so the tray's menu, the badge and the word before quitting are made from this. Everything
 * here is plain data to plain data; the system's own menus and icons are in `tray.ts`.
 */

export interface Waiting {
  readonly session: string;
  /** A yes is asked for (`key`), an answer, a page asks for proof that a person is there, or a server for what lets one in. */
  readonly kind: 'key' | 'answer' | 'page' | 'server';
  readonly title: string;
}

export interface Standing {
  readonly waiting: readonly Waiting[];
  /** The icon has how many wait beside it or on it, not only that something does. */
  readonly counted: boolean;
  /** The sessions something goes on in, but for those that wait. */
  readonly going: readonly { readonly session: string; readonly title: string }[];
  /** The scheduled task that runs next, and when, in the person's words; none where the person does not want it shown. */
  readonly next?: { readonly title: string; readonly at: string };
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
const short = (text: unknown, most: number): string => {
  const line = typeof text === 'string' ? text.replace(/\s+/g, ' ').trim() : '';
  return line.length > most ? `${line.slice(0, most - 1)}…` : line;
};
const whole = (value: unknown): number => (typeof value === 'number' && value > 0 ? Math.floor(value) : 0);

export function standingFrom(value: unknown): Standing {
  const said = (typeof value === 'object' && value !== null ? value : {}) as { waiting?: unknown; counted?: unknown; going?: unknown; next?: unknown; running?: unknown; jobs?: unknown; programs?: unknown; goals?: unknown; later?: unknown };
  const waiting = (Array.isArray(said.waiting) ? said.waiting : []) as { session?: unknown; kind?: unknown; title?: unknown }[];
  const going = (Array.isArray(said.going) ? said.going : []) as { session?: unknown; title?: unknown }[];
  const { title, at } = (typeof said.next === 'object' && said.next !== null ? said.next : {}) as { title?: unknown; at?: unknown };
  const next = { title: short(title, TITLE), at: short(at, TITLE) };
  return {
    waiting: waiting.flatMap((one): Waiting[] => (typeof one?.session === 'string' ? [{ session: one.session, kind: one.kind === 'key' || one.kind === 'page' || one.kind === 'server' ? one.kind : 'answer', title: short(one.title, TITLE) }] : [])),
    counted: said.counted === true,
    going: going.flatMap((one) => (typeof one?.session === 'string' ? [{ session: one.session, title: short(one.title, TITLE) }] : [])),
    ...(next.title === '' || next.at === '' ? {} : { next }),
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
  readonly does: 'nothing' | 'line' | 'session' | 'open' | 'new' | 'settings' | 'quit';
  readonly label?: string;
  readonly session?: string;
  readonly dot?: 'waiting' | 'running';
}

/** The most sessions listed: a menu longer than a screen is not read. */
const ROWS = 8;

/**
 * The tray's menu, top to bottom: the way into the app and out of it. `list`: there is no small window beside it, so it
 * names what waits, what runs and the task that comes next.
 */
export function trayEntries(standing: Standing, language: Language, list = false): Entry[] {
  const zh = language === 'zh';
  // In a menu's label one ampersand marks a key; two are one.
  const plain = (text: string): string => text.replaceAll('&', '&&');
  const state = (one: Waiting): string => ({ key: zh ? '待批准' : 'Approval needed', page: zh ? '待人工验证' : 'Verification needed', server: zh ? '待登录' : 'Sign-in needed', answer: zh ? '待回答' : 'Awaiting answer' })[one.kind];
  const rows = [
    ...standing.waiting.map((one): Entry => ({ does: 'session', session: one.session, dot: 'waiting', label: plain(`${one.title} · ${state(one)}`) })),
    ...standing.going.map((one): Entry => ({ does: 'session', session: one.session, dot: 'running', label: plain(one.title) })),
  ];
  const over = rows.length - ROWS;
  const { next } = standing;
  const groups: Entry[][] = [
    !list ? [] : [...rows.slice(0, ROWS), ...(over > 0 ? [{ does: 'open' as const, label: zh ? `另有 ${String(over)} 项` : `${String(over)} more` }] : [])],
    !list || next === undefined ? [] : [{ does: 'nothing', label: `${zh ? '接下来：' : 'Next: '}${plain(`${next.title} ${next.at}`)}` }],
    [
      { does: 'open', label: zh ? '打开 sccode' : 'Open sccode' },
      { does: 'new', label: zh ? '新建会话' : 'New session' },
      { does: 'settings', label: zh ? '设置' : 'Settings' },
    ],
    [{ does: 'quit', label: zh ? '退出 sccode' : 'Quit sccode' }],
  ];
  return groups.filter((group) => group.length > 0).flatMap((group, at) => (at === 0 ? group : [{ does: 'line' as const }, ...group]));
}

/** The number on the app's icon: what waits for the person, not what runs or is done. */
export const badgeOf = (standing: Standing): number => standing.waiting.length;

/** What closing the window does: hidden, its page kept, where there is a way back to it; otherwise the app quits. */
export const closing = (platform: string, tray: boolean): 'hide' | 'quit' => (platform === 'darwin' || tray ? 'hide' : 'quit');

/** Whether quitting says first what happens. `stays`: the service goes on after the window, so what runs is not touched. */
export const asksFirst = (standing: Standing, stays: boolean): boolean => standing.waiting.length > 0 || (!stays && [standing.running, standing.jobs, standing.programs, standing.goals, standing.later].some((n) => n > 0));
