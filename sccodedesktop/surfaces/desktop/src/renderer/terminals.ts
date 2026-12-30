/**
 * The window's knowledge of the terminals: those there are, which one is in front in each session's window (both the
 * service's to say: `session/requests/terminal.ts`), and following one. What the person chose for all of them, the
 * size of the letters and the shell, is kept on this computer.
 */

import { useEffect } from 'react';

import type { Notice, Response } from '@sccode/session/protocol';

import { bridge } from './bridge.ts';
import { failure, type Asking } from './client.ts';
import { t } from './i18n.ts';
import { live } from './live.ts';
import { actions, BENCH, getState, onConnected, onNotice, subscribe, useStore } from './store.ts';
import { endedIn } from './termnews.ts';

export type TerminalView = Extract<Notice, { notice: 'terminals' }>['terminals'][number];
export type Told = Extract<Notice, { notice: 'terminal-output' }>;
export interface Front {
  readonly front?: string | undefined;
  readonly pinned: boolean;
  /** Another one the agent works in, while this one stays in front. */
  readonly elsewhere?: string | undefined;
}
export interface Shell {
  readonly path: string;
  readonly name: string;
}

interface Kept {
  readonly size: number;
  /** The shell new ones start with; the person's own when none was chosen. */
  readonly shell?: string | undefined;
}
const KEPT = 'sccode.terminal';
/** The size of the letters, and those a person may take it to. */
export const FONT = 12.5;
export const FONTS = [9, 10, 11, 12.5, 14, 16, 18, 21, 24] as const;
const kept = ((): Kept => {
  try {
    const read = JSON.parse(localStorage.getItem(KEPT) ?? '{}') as Partial<Kept>;
    return { size: typeof read.size === 'number' && read.size >= 8 && read.size <= 32 ? read.size : FONT, ...(typeof read.shell === 'string' ? { shell: read.shell } : {}) };
  } catch {
    return { size: FONT };
  }
})();

/** `looked`: when each was last on this window's screen. `ended`: those that ended with the service, as they stood then. */
export const terms = live<{ readonly all: readonly TerminalView[]; readonly ended: readonly TerminalView[]; readonly fronts: Readonly<Record<string, Front | undefined>>; readonly shells: readonly Shell[]; readonly kept: Kept; readonly looked: Readonly<Record<string, number>> }>({ all: [], ended: [], fronts: {}, shells: [], kept, looked: {} });

export const lookedAt = (terminal: string): void => terms.set((now) => ({ looked: { ...now.looked, [terminal]: Date.now() } }));

export function keep(change: Partial<Kept>): void {
  const now = { ...terms.get().kept, ...change };
  terms.set({ kept: now });
  try {
    localStorage.setItem(KEPT, JSON.stringify(now));
  } catch {
    // Kept for this window's life only.
  }
}

const ask = (request: Asking): Promise<Response> => actions.ask(request);
/** Asks, and says at the top what could not be done. */
async function told(request: Asking): Promise<Response | undefined> {
  const answer = await ask(request);
  const problem = failure(answer);
  if (problem === undefined) return answer;
  actions.fail(t('终端操作未完成'), problem);
  return undefined;
}

/** The programs that run in them, by terminal: what quitting ends (`desk.tsx`). */
export const programs = (all: readonly TerminalView[]): readonly TerminalView[] => all.filter((one) => one.busy && one.exited === undefined);

const taking = new Map<string, (told: Told) => void>();
onNotice((notice) => {
  if (notice.notice === 'terminal-output') taking.get(notice.follow)?.(notice);
  else if (notice.notice === 'terminals') {
    const all = [...terms.get().all.filter((one) => one.project !== notice.project), ...notice.terminals];
    terms.set({ all });
  } else if (notice.notice === 'terminal-front') {
    terms.set((now) => ({ fronts: { ...now.fronts, [notice.session]: { front: notice.front, pinned: notice.pinned, elsewhere: notice.elsewhere } } }));
    // No window opens by itself: its mark stands at the right, also where the person had put it out of sight.
    if (notice.show === true) actions.markTool(notice.session, 'terminal');
  }
});

/** Those there were when the way to the service was lost. */
let before: readonly TerminalView[] | undefined;
subscribe(() => {
  if (getState().hostDown) before ??= terms.get().all;
});
onConnected(() => void (before === undefined ? undefined : terminals.refresh()));
export const forget = (gone: readonly TerminalView[]): void => terms.set((now) => ({ ended: now.ended.filter((one) => !gone.includes(one)) }));

export type Follow = (terminal: string, colors: { readonly foreground: string; readonly background: string; readonly dark: boolean }, take: (told: Told) => void) => { readonly seen: (characters: number) => void; readonly stop: () => void };
/** This window's own name before each following, so two windows never take each other's words. */
const WINDOW = crypto.randomUUID().slice(0, 8);
let followed = 0;
export const follow: Follow = (terminal, colors, take) => {
  const name = `${WINDOW}-${String((followed += 1))}`;
  taking.set(name, take);
  void ask({ kind: 'terminal-follow', terminal, follow: name, colors });
  return {
    seen: (characters) => void ask({ kind: 'terminal-seen', follow: name, characters }),
    stop: () => {
      taking.delete(name);
      void ask({ kind: 'terminal-unfollow', follow: name });
    },
  };
};

export const terminals = {
  /** Every terminal there is; asked for when the window is connected to the service. */
  async refresh(): Promise<void> {
    const answer = await ask({ kind: 'terminals' });
    if (!('terminals' in answer)) return;
    const gone = endedIn(before ?? [], answer.terminals);
    before = undefined;
    terms.set((now) => ({ all: answer.terminals, ended: gone.length === 0 ? now.ended : [...now.ended, ...gone] }));
  },
  /** Which one is in front in a session's window; the project as the terminals name it. */
  async enter(session: string, project: string): Promise<{ readonly project: string; readonly any: boolean } | undefined> {
    const answer = await ask({ kind: 'terminals', project, session });
    if (!('terminals' in answer)) return undefined;
    const named = answer.project ?? project;
    terms.set((now) => ({
      all: [...now.all.filter((one) => one.project !== named), ...answer.terminals],
      fronts: { ...now.fronts, [session]: { front: answer.front, pinned: answer.pinned, elsewhere: answer.elsewhere } },
    }));
    return { project: named, any: answer.terminals.length > 0 };
  },
  /** `gone`: one that ended, whose place it takes. */
  async open(session: string, project: string, size?: { readonly cols: number; readonly rows: number }, gone?: Pick<TerminalView, 'cwd' | 'on'>): Promise<TerminalView | undefined> {
    const { shell } = terms.get().kept;
    // A window just opened has not read which there are: without it the chosen one would be left out.
    if (shell !== undefined) await terminals.shells();
    const known = shell !== undefined && terms.get().shells.some((one) => one.path === shell);
    const answer = await told({ kind: 'terminal-open', session, project, ...(known ? { shell } : {}), ...(gone === undefined ? {} : { cwd: gone.cwd, ...(gone.on === undefined ? {} : { on: gone.on }) }), ...size });
    return answer !== undefined && 'terminal' in answer ? answer.terminal : undefined;
  },
  pick(session: string, terminal: string): void {
    // Shown at once; the service says the same a moment later.
    terms.set((now) => ({ fronts: { ...now.fronts, [session]: { pinned: false, ...now.fronts[session], front: terminal, elsewhere: undefined } } }));
    void told({ kind: 'terminal-front', session, pick: terminal });
  },
  touch: (session: string, terminal: string): void => void ask({ kind: 'terminal-front', session, touch: terminal }),
  hold: (session: string, held: boolean): void => void ask({ kind: 'terminal-front', session, held }),
  pin: (session: string, pinned: boolean): void => void ask({ kind: 'terminal-front', session, pinned }),
  write: (terminal: string, data: string): void => void ask({ kind: 'terminal-write', terminal, data }),
  resize: (terminal: string, cols: number, rows: number): void => void ask({ kind: 'terminal-resize', terminal, cols, rows }),
  giveBack: (terminal: string): void => void told({ kind: 'terminal-give-back', terminal }),
  clear: (terminal: string): void => void told({ kind: 'terminal-clear', terminal }),
  rename: (terminal: string, name: string): void => void told({ kind: 'terminal-rename', terminal, name }),
  close: (terminal: string): void => void told({ kind: 'terminal-close', terminal }),
  async shells(): Promise<void> {
    if (terms.get().shells.length > 0) return;
    const answer = await ask({ kind: 'terminal-shells' });
    if ('shells' in answer) terms.set({ shells: answer.shells });
  },
};

/** The terminals a session's tools row speaks of: how many there are in its project, and whether its agent uses one now. */
export function useTerminals(session: string, project: string | undefined): { readonly open: number; readonly using: boolean } {
  const all = terms.use((now) => now.all);
  const connected = useStore((state) => state.connected && !state.hostDown);
  useEffect(() => {
    if (connected) void terminals.refresh();
  }, [connected]);
  // ⌃` goes to the terminal and, from inside it, back to the input (`termkeys.ts`, "leave").
  useEffect(() => {
    const keys = (event: KeyboardEvent): void => {
      if (!event.ctrlKey || event.metaKey || event.altKey || event.shiftKey || event.code !== 'Backquote' || getState().active === BENCH) return;
      event.preventDefault();
      const box = document.querySelector<HTMLElement>('.terminal .xterm-helper-textarea');
      if (box !== null) return box.focus();
      const button = document.querySelector<HTMLElement>('[data-tool="terminal"]');
      button?.focus();
      button?.click();
    };
    window.addEventListener('keydown', keys);
    return () => window.removeEventListener('keydown', keys);
  }, []);
  const here = all.filter((one) => one.project === project);
  return { open: here.length, using: here.some((one) => one.using !== undefined && (one.session === session || one.by === 'person')) };
}
