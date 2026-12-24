/**
 * Which page is in front of the person: decided here and nowhere else. The window follows
 * what this says and never sets a page of its own, so the two cannot answer each other back and forth.
 *
 * The page in front follows the one the agent works on, and the one that comes of it (`born`), under four rules
 * (`front.test.ts` holds them over any order of events):
 * - the person comes first: what they chose or used is not taken from them for 8 s;
 * - a page the agent acted on is not left within 2 s, so what it did can be seen;
 * - a page stays at least 4 s, so pages never flicker past;
 * - a page the person pinned, or has in their hands, is not left at all.
 * One the agent asks to be shown (`show`) in a turn the person's words began is what they last wished for: of the four
 * only what they did after they spoke holds it back.
 *
 * Pure: it is given the time, and says when it wants to be asked again (`dueAt`).
 */

export const PERSON_MS = 8000;
export const ACTED_MS = 2000;
export const STAY_MS = 4000;

export interface Front {
  /** The page in front; none while no page is open. */
  readonly page: number | undefined;
  /** When it came there. */
  readonly since: number;
  /** When the person last chose or used it; long ago when they never did. */
  readonly person: number;
  /** When the agent last acted on it. */
  readonly agent: number;
  /** The person keeps it in front. */
  readonly pinned: boolean;
  /** When they pinned it, or chose it with the pin on. */
  readonly pinnedAt: number;
  /** The person has the pages in their hands. */
  readonly held: boolean;
  /** When the person said the words the agent is at work on; long ago when it works unasked. */
  readonly spoke: number;
  /** The page that comes to the front as soon as this one may be left. */
  readonly next: number | undefined;
  /** It was asked for on the person's words, said after they pinned the one in front. */
  readonly asked: boolean;
}

const NEVER = Number.NEGATIVE_INFINITY;
export const NOTHING: Front = { page: undefined, since: NEVER, person: NEVER, agent: NEVER, pinned: false, pinnedAt: NEVER, held: false, spoke: NEVER, next: undefined, asked: false };

/** When the page in front may be left; infinite while the person keeps it. */
export function freeAt(front: Front): number {
  if (front.page === undefined) return NEVER;
  if (front.held || (front.pinned && !front.asked)) return Number.POSITIVE_INFINITY;
  if (front.asked) return front.person > front.spoke ? front.person + PERSON_MS : NEVER;
  return Math.max(front.since + STAY_MS, front.person + PERSON_MS, front.agent + ACTED_MS);
}

/** When the page waiting is to come to the front; undefined when none waits, or it waits on the person. */
export const dueAt = (front: Front): number | undefined => {
  if (front.next === undefined) return undefined;
  const at = freeAt(front);
  return at === Number.POSITIVE_INFINITY ? undefined : at;
};

/** The page waiting comes to the front, if the one there may be left by now. */
export function settled(front: Front, at: number): Front {
  if (front.next === undefined || at < freeAt(front)) return front;
  return { ...front, page: front.next, since: at, person: NEVER, agent: NEVER, next: undefined, asked: false };
}

/** The agent works on a page: in front now, or as soon as the one there may be left. One the person asked for comes first. */
export function follow(front: Front, page: number, at: number): Front {
  if (page === front.page) return { ...front, agent: at, ...(front.asked ? {} : { next: undefined }) };
  return front.asked ? front : comes({ ...front, next: page }, at);
}
const comes = (front: Front, at: number): Front => {
  const moved = settled(front, at);
  return moved.next === undefined ? { ...moved, agent: at } : moved;
};

/** The person's words begin what the agent does now, said at `at`; or the program does (undefined). */
export const speak = (front: Front, at: number | undefined): Front => ({ ...front, spoke: at ?? NEVER });

/** The agent asks for a page to be shown. On the person's words, it is as if they chose it: a pin goes with it. */
export function show(front: Front, page: number, at: number): Front {
  if (page === front.page) return { ...front, agent: at, next: undefined, asked: false };
  return comes({ ...front, next: page, asked: front.spoke !== NEVER && !(front.pinned && front.pinnedAt > front.spoke) }, at);
}

/**
 * A page comes of another (a link of it opens one, a sign-in): where that one is in front, the new one is at once, as in
 * any browser. It is what became of the last thing done there, so neither the 4 s nor the 2 s hold it back; the person's
 * claim and pin do.
 */
export function born(front: Front, page: number, from: number, at: number): Front {
  if (front.page !== from) return front;
  if (front.pinned || front.held || at < front.person + PERSON_MS) return follow(front, page, at);
  return { ...front, page, since: at, person: NEVER, agent: at, next: undefined, asked: false };
}

/** The person chooses a page: in front at once. A pin goes with the choice. */
export const choose = (front: Front, page: number, at: number): Front => ({ ...front, page, since: page === front.page ? front.since : at, person: at, agent: page === front.page ? front.agent : NEVER, pinnedAt: at, next: undefined, asked: false });

/** The person uses the page in front. */
export const use = (front: Front, at: number): Front => (front.page === undefined ? front : { ...front, person: at });

/** The person keeps the page in front; or lets it follow the agent again, and with that gives up their claim to it. */
export const pin = (front: Front, on: boolean, at: number): Front => (front.page === undefined || front.pinned === on ? front : on ? { ...front, pinned: true, pinnedAt: at, asked: false } : settled({ ...front, pinned: false, person: NEVER }, at));

/** The person takes the pages into their hands; or gives them back, and with that their claim to the one in front. */
export const hold = (front: Front, on: boolean, at: number): Front => (front.held === on ? front : on ? { ...front, held: true } : settled({ ...front, held: false, person: NEVER }, at));

/** A page is gone. When it was in front: the one waiting comes, or the last of those left (the newest number). */
export function closed(front: Front, page: number, left: readonly number[], at: number): Front {
  const next = front.next === page ? undefined : front.next;
  if (front.page !== page) return { ...front, next, asked: front.asked && next !== undefined };
  const then = next ?? left.at(-1);
  return { ...NOTHING, spoke: front.spoke, held: front.held && then !== undefined, page: then, since: then === undefined ? NEVER : at };
}
