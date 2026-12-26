/**
 * An agent's pointer over the picture of a page (`windows/browserpointer.tsx`): what is drawn of the acts as the
 * service tells them (`ActView`), from its coming to its going, and what stands beside it. The service waits for none
 * of it. Pure.
 */

import type { ActView, StepView } from '@sccode/session/requests/browser';

import { doingOf } from './doing.ts';

/** An act that is over is still shown for so long, with its thing and its words: the quickest can be read. */
export const SEEN_MS = 700;
/** Then the pointer alone rests, while the agent goes on: as long as a page counts as in an agent's use (`front.ts`). */
export const RESTS_MS = 8000;
/** It fades in so long. */
export const GOES_MS = 200;

export interface Told {
  /** The last act, when it was on this page and the page is still the one it was done on. */
  readonly act: ActView | undefined;
  readonly step: StepView | undefined;
  /** The page's own measure, and how much of it one point of the picture's is. */
  readonly size: { readonly width: number; readonly height: number };
  readonly scale: number;
  /** The agent's turn goes on. */
  readonly busy: boolean;
  /** The person has the pages, or chooses an element there; or there is no picture. */
  readonly hidden: boolean;
}

export interface Shown {
  readonly act: ActView;
  readonly step: StepView | undefined;
  readonly size: Told['size'];
  /** Another one each time it comes anew: then it stands there at once, and does not glide from where it was long ago. */
  readonly life: number;
  /** How long it glides to its place, and since when. */
  readonly glide: number;
  readonly since: number;
  /** Its place has changed while it was held down: from then on it goes with what it drags. A click is held down too, for a moment, and may be told only then. */
  readonly drags: boolean;
  /** The last press: where it was, and how long after it was told the ring begins. */
  readonly ring?: { readonly key: string; readonly x: number; readonly y: number; readonly after: number };
  /** When its act was over. */
  readonly over?: number;
  readonly rests: boolean;
  /** Since when it fades. */
  readonly going?: number;
}

/** By how far it is in the picture. The service is on its way with the act meanwhile, so this is short. */
export const glideFor = (distance: number): number => (distance < 1 ? 0 : Math.round(Math.min(260, 120 + distance * 0.2)));
/** The part of the glide after which the pointer is about there: it slows down from the beginning. */
const ABOUT = 0.5;

const ringOf = (act: ActView, { glide, since }: Pick<Shown, 'glide' | 'since'>, now: number): NonNullable<Shown['ring']> => ({ key: `${String(act.n)}.${String(act.presses)}`, x: act.x, y: act.y, after: Math.max(0, Math.round(since + glide * ABOUT - now)) });

export function follow(was: Shown | undefined, told: Told, now: number): Shown | undefined {
  const { act, step, size, scale, busy, hidden } = told;
  if (hidden) return undefined;
  if (was?.going !== undefined && now >= was.going + GOES_MS) was = undefined;
  const alive = was?.going === undefined ? was : undefined;
  if (act !== undefined && act.n !== was?.act.n) {
    // One that was over before anything was shown is of before this window looked, or of before the person took the pages.
    if (!act.now && was === undefined) return undefined;
    const glide = alive === undefined ? 0 : glideFor(Math.hypot(act.x - alive.act.x, act.y - alive.act.y) * scale);
    const way = { glide, since: now };
    return { act, step, size, life: alive?.life ?? act.n, ...way, ...(act.presses === 0 ? {} : { ring: ringOf(act, way, now) }), ...(act.now ? {} : { over: now }), drags: false, rests: false };
  }
  if (was === undefined || alive === undefined) return was;
  if (act === undefined || size.width !== was.size.width || size.height !== was.size.height) return { ...was, going: now };
  const over = act.now ? undefined : (was.over ?? now);
  const { over: _over, ...rest } = was;
  const drags = was.drags || (act.down && (act.x !== was.act.x || act.y !== was.act.y));
  const next: Shown = { ...rest, act, step: step ?? was.step, drags, ...(act.presses > was.act.presses ? { ring: ringOf(act, was, now) } : {}), ...(over === undefined ? {} : { over }), rests: over !== undefined && now >= over + SEEN_MS };
  return next.rests && (!busy || now >= over! + RESTS_MS) ? { ...next, going: now } : next;
}

/** When it changes next with nothing told; undefined while its act goes on. */
export function nextAt({ going, over, rests }: Shown, busy: boolean): number | undefined {
  if (going !== undefined) return going + GOES_MS;
  return over === undefined ? undefined : over + (rests && busy ? RESTS_MS : SEEN_MS);
}

/** What is acted on, while it is: not what is dragged, which is no longer where it was. */
export const outlined = ({ act, step, rests, going }: Shown): ActView['box'] => (rests || going !== undefined || (step?.what === 'drag' && act.presses > 0) ? undefined : act.box);

/** The words beside it, as the list of steps has them. What was typed stands in its field. */
export function saidOf(step: StepView | undefined): { readonly who?: string; readonly what: string } | undefined {
  if (step === undefined) return undefined;
  const { what, name } = doingOf(step);
  return { ...(step.member === undefined ? {} : { who: step.member }), what: step.what === 'type' ? what : `${what}${name ?? ''}` };
}

/** The height of the words' line, how far it stands from the pointer's tip across and down, and from the picture's edge. */
const LINE = 20;
const ACROSS = 14;
const DOWN = 18;
const EDGE = 4;
/** Where the words stand, from the pointer's tip: on the side with more room, under it or, near the lower edge, over it. */
export function besideAt({ x, y }: { readonly x: number; readonly y: number }, { width, height }: { readonly width: number; readonly height: number }): { readonly left?: number; readonly right?: number; readonly top?: number; readonly bottom?: number; readonly maxWidth: number } {
  const down = y + DOWN + LINE + EDGE <= height ? { top: DOWN } : { bottom: EDGE };
  return x > width / 2 ? { right: EDGE, ...down, maxWidth: Math.floor(x - EDGE * 2) } : { left: ACROSS, ...down, maxWidth: Math.floor(width - x - ACROSS - EDGE) };
}
