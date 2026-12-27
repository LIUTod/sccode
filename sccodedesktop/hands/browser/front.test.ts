/**
 * Which page is in front (`front.ts`), held to its rules over any order of events: pages opening and closing, the agent
 * acting, the person choosing, using, pinning and holding a page, and time passing.
 */

import fc from 'fast-check';
import { describe, expect, it } from 'vitest';

import { ACTED_MS, born, choose, closed, dueAt, follow, freeAt, hold, NOTHING, PERSON_MS, pin, settled, show, speak, STAY_MS, use, type Front } from './front.ts';

type Event =
  | { readonly kind: 'open' }
  | { readonly kind: 'born'; readonly which: number }
  | { readonly kind: 'act'; readonly which: number }
  | { readonly kind: 'show'; readonly which: number }
  | { readonly kind: 'speak'; readonly on: boolean }
  | { readonly kind: 'choose'; readonly which: number }
  | { readonly kind: 'use' }
  | { readonly kind: 'pin'; readonly on: boolean }
  | { readonly kind: 'hold'; readonly on: boolean }
  | { readonly kind: 'close'; readonly which: number }
  | { readonly kind: 'wait' };

const event: fc.Arbitrary<Event> = fc.oneof(
  { weight: 3, arbitrary: fc.constant<Event>({ kind: 'open' }) },
  { weight: 2, arbitrary: fc.nat(9).map((which): Event => ({ kind: 'born', which })) },
  { weight: 6, arbitrary: fc.nat(9).map((which): Event => ({ kind: 'act', which })) },
  { weight: 3, arbitrary: fc.nat(9).map((which): Event => ({ kind: 'show', which })) },
  { weight: 2, arbitrary: fc.boolean().map((on): Event => ({ kind: 'speak', on })) },
  { weight: 2, arbitrary: fc.nat(9).map((which): Event => ({ kind: 'choose', which })) },
  { weight: 2, arbitrary: fc.constant<Event>({ kind: 'use' }) },
  { weight: 1, arbitrary: fc.boolean().map((on): Event => ({ kind: 'pin', on })) },
  { weight: 1, arbitrary: fc.boolean().map((on): Event => ({ kind: 'hold', on })) },
  { weight: 2, arbitrary: fc.nat(9).map((which): Event => ({ kind: 'close', which })) },
  { weight: 3, arbitrary: fc.constant<Event>({ kind: 'wait' }) },
);
/** Events, each some time after the one before. */
const story = fc.array(fc.tuple(fc.oneof(fc.nat(300), fc.nat(5000), fc.nat(12_000)), event), { maxLength: 60 });

/** A change of the page in front, and what was known just before it. */
interface Move {
  readonly at: number;
  readonly from: number | undefined;
  readonly to: number | undefined;
  readonly why: Event['kind'] | 'timer';
  readonly before: Front;
  /** The page in front was closed. */
  readonly gone: boolean;
}

/** Plays a story as the service would: events as they come, and its one timer in between. */
function play(steps: readonly (readonly [number, Event])[]): { moves: Move[]; states: { front: Front; open: number[]; at: number }[] } {
  let front: Front = NOTHING;
  let at = 1_000_000;
  let last = 0;
  let open: number[] = [];
  const moves: Move[] = [];
  const states: { front: Front; open: number[]; at: number }[] = [];
  const to = (next: Front, when: number, why: Move['why'], gone = false): void => {
    if (next.page !== front.page) moves.push({ at: when, from: front.page, to: next.page, why, before: front, gone });
    front = next;
  };
  const upTo = (until: number): void => {
    for (let due = dueAt(front); due !== undefined && due <= until; due = dueAt(front)) to(settled(front, due), due, 'timer');
  };
  for (const [after, what] of steps) {
    upTo(at + after);
    at += after;
    const pick = (which: number): number | undefined => (open.length === 0 ? undefined : open[which % open.length]);
    if (what.kind === 'open') {
      last += 1;
      open = [...open, last];
      to(follow(front, last, at), at, 'open');
    } else if (what.kind === 'born') {
      const from = pick(what.which);
      if (from !== undefined) {
        last += 1;
        open = [...open, last];
        to(born(front, last, from, at), at, 'born');
      }
    } else if (what.kind === 'act') {
      const page = pick(what.which);
      if (page !== undefined) to(follow(front, page, at), at, 'act');
    } else if (what.kind === 'show') {
      const page = pick(what.which);
      if (page !== undefined) to(show(front, page, at), at, 'show');
    } else if (what.kind === 'speak') {
      // The person's words begin a turn; or the program does.
      to(speak(front, what.on ? at : undefined), at, 'speak');
    } else if (what.kind === 'choose') {
      const page = pick(what.which);
      if (page !== undefined) to(choose(front, page, at), at, 'choose');
    } else if (what.kind === 'use') to(use(front, at), at, 'use');
    else if (what.kind === 'pin') to(pin(front, what.on, at), at, 'pin');
    else if (what.kind === 'hold') to(hold(front, what.on, at), at, 'hold');
    else if (what.kind === 'close') {
      const page = pick(what.which);
      if (page !== undefined) {
        open = open.filter((one) => one !== page);
        to(closed(front, page, open, at), at, 'close', page === front.page);
      }
    }
    // One that may be left by now, their newer words having let go of it, is left at once.
    upTo(at);
    states.push({ front, open, at });
  }
  return { moves, states };
}

const always = (holds: (told: ReturnType<typeof play>) => void): void => void fc.assert(fc.property(story, (steps) => holds(play(steps))), { numRuns: 2000 });
/** The moves the program made by itself: not the person's own choice, and not because the page was closed. */
const byItself = (moves: readonly Move[]): Move[] => moves.filter((move) => move.from !== undefined && !move.gone && move.why !== 'choose');
/** Of those, the page the agent asked for in a turn the person's words began. */
const wished = (move: Move): boolean => (move.why === 'show' && move.before.spoke > Number.NEGATIVE_INFINITY) || move.before.asked;

describe('which page is in front', () => {
  it('is always one that is open, and one whenever there is any', () =>
    always(({ states }) => {
      for (const { front, open } of states) {
        if (open.length === 0) expect(front.page).toBeUndefined();
        else expect(open).toContain(front.page);
        if (front.next !== undefined) expect(open).toContain(front.next);
      }
    }));

  it('stays at least 4 s, unless the person chooses another or asks for it, it is closed, or another came from it', () =>
    always(({ moves }) => {
      for (const move of byItself(moves)) if (move.why !== 'born' && !wished(move)) expect(move.at - move.before.since).toBeGreaterThanOrEqual(STAY_MS);
    }));

  it('is not taken from the person for 8 s after they chose or used it, unless they let go of it', () =>
    always(({ moves }) => {
      for (const move of byItself(moves)) {
        // What they said since is the newer wish.
        const overtaken = wished(move) && move.before.spoke >= move.before.person;
        if (move.why !== 'pin' && move.why !== 'hold' && move.why !== 'speak' && !overtaken) expect(move.at - move.before.person).toBeGreaterThanOrEqual(PERSON_MS);
      }
    }));

  it('does not leave a page the agent acted on within 2 s, but for the page that came of it, or one the person asked for', () =>
    always(({ moves }) => {
      for (const move of byItself(moves)) if (move.why !== 'born' && !wished(move)) expect(move.at - move.before.agent).toBeGreaterThanOrEqual(ACTED_MS);
    }));

  it('never leaves a page the person has in their hands, or pinned after they last spoke', () =>
    always(({ moves }) => {
      for (const move of byItself(moves)) {
        // Letting go is the person's own doing.
        if (!(wished(move) && move.before.spoke >= move.before.pinnedAt)) expect(move.before.pinned && move.why !== 'pin').toBe(false);
        expect(move.before.held && move.why !== 'hold').toBe(false);
      }
    }));

  it('comes to rest: with nothing more happening it moves at most once, and nothing is left to wait for', () =>
    always(({ states }) => {
      const end = states.at(-1);
      if (end === undefined) return;
      const due = dueAt(end.front);
      if (due === undefined) return;
      expect(due).toBeGreaterThan(end.at);
      expect(due - end.at).toBeLessThanOrEqual(PERSON_MS);
      const rest = settled(end.front, due);
      expect(rest.page).toBe(end.front.next);
      expect(dueAt(rest)).toBeUndefined();
    }));

  it('goes to a page that comes of the one in front at once, and stays there though the agent goes on where it was', () => {
    let front = born(follow(NOTHING, 1, 0), 2, 1, 300);
    expect(front).toMatchObject({ page: 2, next: undefined });
    front = follow(front, 1, 400);
    expect(front).toMatchObject({ page: 2, next: 1 });
    expect(dueAt(front)).toBe(300 + STAY_MS);
    // One that comes of a page behind it stays behind; and the person's page is not taken from them.
    expect(born(front, 3, 1, 500)).toEqual(front);
    expect(born(use(follow(NOTHING, 1, 0), 200), 2, 1, 300)).toMatchObject({ page: 1, next: 2 });
    expect(born(pin(follow(NOTHING, 1, 0), true, 200), 2, 1, 9000).page).toBe(1);
  });

  it('comes to the page the agent works on, 8 s after the person at the latest', () => {
    // The person looks at page 1 and leaves it; the agent goes on with page 2.
    let front = follow(follow(NOTHING, 1, 0), 2, 0);
    front = choose(front, 1, 1000);
    front = follow(front, 2, 3000);
    expect(front).toMatchObject({ page: 1, next: 2 });
    expect(dueAt(front)).toBe(1000 + PERSON_MS);
    expect(settled(front, 1000 + PERSON_MS - 1).page).toBe(1);
    expect(settled(front, 1000 + PERSON_MS).page).toBe(2);
    // Left alone, a page the person chose stays: nothing happens on another.
    expect(dueAt(choose(front, 1, 4000))).toBeUndefined();
  });

  it('says when it may be left, and that it may not while it is pinned or held', () => {
    const front = follow(NOTHING, 1, 0);
    expect(freeAt(front)).toBe(STAY_MS);
    expect(dueAt(follow(front, 2, 1000))).toBe(STAY_MS);
    expect(dueAt(follow(pin(front, true, 0), 2, 9000))).toBeUndefined();
    expect(dueAt(follow(hold(front, true, 0), 2, 9000))).toBeUndefined();
  });

  it('a page asked for in a turn the person’s words began comes at once, though they had pinned another before', () => {
    const kept = pin(choose(follow(NOTHING, 1, 0), 3, 1000), true, 1100);
    // Unasked, it is refused.
    expect(show(kept, 1, 60_000)).toMatchObject({ page: 3, next: 1 });
    expect(dueAt(show(kept, 1, 60_000))).toBeUndefined();
    // Asked, it comes, and is the one that is kept; so does the next one of the same turn.
    const first = show(speak(kept, 1200), 1, 1300);
    expect(first).toMatchObject({ page: 1, pinned: true, next: undefined });
    expect(show(first, 2, 1400)).toMatchObject({ page: 2, pinned: true });
    // Work alone does not move it, and a turn the program begins has no such say.
    expect(follow(first, 2, 90_000).page).toBe(1);
    expect(show(speak(first, undefined), 2, 90_000).page).toBe(1);
  });

  it('what the person does after they spoke is newer again: a pin or a choice stays, one in use is left 8 s later', () => {
    const spoken = speak(pin(follow(follow(NOTHING, 1, 0), 3, 9000), true, 9100), 10_000);
    expect(show(pin(pin(spoken, false, 10_100), true, 10_200), 1, 60_000).page).toBe(3);
    expect(show(choose(spoken, 2, 10_100), 1, 60_000).page).toBe(2);
    const used = show(use(spoken, 11_000), 1, 12_000);
    expect(used).toMatchObject({ page: 3, next: 1 });
    expect(dueAt(used)).toBe(11_000 + PERSON_MS);
    // Work meanwhile does not take its place.
    expect(settled(follow(follow(used, 3, 13_000), 2, 14_000), 19_000)).toMatchObject({ page: 1, pinned: true });
    // In their hands, it comes when they give them back.
    const held = show(hold(spoken, true, 10_500), 1, 12_000);
    expect(dueAt(held)).toBeUndefined();
    expect(hold(held, false, 30_000)).toMatchObject({ page: 1, pinned: true });
  });

  it('let go of, the page the agent works on comes at once', () => {
    const waiting = follow(pin(follow(NOTHING, 1, 0), true, 0), 2, 9000);
    expect(waiting).toMatchObject({ page: 1, next: 2 });
    expect(pin(waiting, false, 10_000)).toMatchObject({ page: 2, pinned: false });
    expect(hold(follow(hold(use(follow(NOTHING, 1, 0), 8000), true, 8000), 2, 9000), false, 10_000)).toMatchObject({ page: 2, held: false });
  });

  it('a pin goes with its page: another is chosen and is pinned in its place; closed, nothing is pinned', () => {
    const front = pin(follow(NOTHING, 1, 0), true, 0);
    expect(choose(front, 2, 10)).toMatchObject({ page: 2, pinned: true });
    expect(closed(front, 1, [2, 3], 10)).toMatchObject({ page: 3, pinned: false });
    expect(closed(front, 1, [], 10)).toMatchObject({ page: undefined, pinned: false });
  });
});
