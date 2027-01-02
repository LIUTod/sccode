/**
 * What the agent works in now, of its browser and its terminals, for the small picture of it over the conversation
 * (`glancing.tsx`): which one, and for how long it is still shown once nothing is done in it. Between two acts the
 * model thinks, so it stays through that; gone back to its files, the agent needs no picture of the page.
 */

import type { TerminalView } from './terminals.ts';
import type { BrowserView } from './pages.ts';

/** For so long it stays with nothing done in it, while the turn goes on; and once the turn is over. */
export const RESTS_MS = 20_000;
export const OVER_MS = 4000;

export interface Spot {
  readonly tool: 'browser' | 'terminal';
  /** The page's number, or the terminal. */
  readonly id: string;
}
export interface Glance extends Spot {
  /** When something was last done there; while it is being done, no time. */
  readonly rested?: number;
  /** When the turn was over, if it is. */
  readonly over?: number;
}

/** The page the agent is at work in, or asks the person to see to. Only the one in front: another was kept there by the person. */
export function pageAtWork(view: BrowserView | undefined): string | undefined {
  const front = view?.pages.find((page) => page.page === view.front);
  if (view === undefined || front === undefined) return undefined;
  return front.proof === true || (view.working?.now === true && view.working.page === front.page) ? String(front.page) : undefined;
}
/** The session's own terminal that its agent types in, reads or waits for. */
export const terminalAtWork = (all: readonly TerminalView[], session: string): string | undefined =>
  all.find((one) => one.session === session && one.by === 'agent' && !one.taken && one.using !== undefined && one.exited === undefined)?.id;

/** What is shown, from what was and what is at work now. */
export function glance(was: Glance | undefined, now: Spot | undefined, running: boolean, at: number): Glance | undefined {
  if (now !== undefined) return was !== undefined && was.tool === now.tool && was.id === now.id && was.rested === undefined && was.over === undefined ? was : { tool: now.tool, id: now.id };
  if (was === undefined) return undefined;
  const { tool, id, rested = at, over = at } = was;
  const next: Glance = { tool, id, rested, ...(running ? {} : { over }) };
  if (at >= endsAt(next)) return undefined;
  return next.rested === was.rested && next.over === was.over ? was : next;
}
/** When it goes if nothing more is done there. */
export const endsAt = ({ rested = Number.POSITIVE_INFINITY, over = Number.POSITIVE_INFINITY }: Glance): number => Math.min(rested + RESTS_MS, over + OVER_MS);

/** Where the person put it: how far from which edges of the room it has. */
export interface Put {
  readonly side: 'left' | 'right';
  readonly edge: 'top' | 'bottom';
  readonly x: number;
  readonly y: number;
}
export const AT_FIRST: Put = { side: 'right', edge: 'top', x: 12, y: 10 };
/** Let go at a place in a room: kept from its nearest edges, so it stays by them when the window changes its size. */
export function putAt(box: { readonly left: number; readonly top: number; readonly width: number; readonly height: number }, room: { readonly width: number; readonly height: number }): Put {
  const right = room.width - box.left - box.width;
  const bottom = room.height - box.top - box.height;
  return {
    side: box.left < right ? 'left' : 'right',
    edge: box.top < bottom ? 'top' : 'bottom',
    x: Math.max(0, Math.round(Math.min(box.left, right))),
    y: Math.max(0, Math.round(Math.min(box.top, bottom))),
  };
}
export function readPut(kept: string | null): Put {
  try {
    const { side, edge, x, y } = JSON.parse(kept ?? '{}') as Partial<Put>;
    return (side === 'left' || side === 'right') && (edge === 'top' || edge === 'bottom') && typeof x === 'number' && typeof y === 'number' && x >= 0 && y >= 0 ? { side, edge, x, y } : AT_FIRST;
  } catch {
    return AT_FIRST;
  }
}
