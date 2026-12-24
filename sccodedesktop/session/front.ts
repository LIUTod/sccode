/**
 * Which terminal is in front of the person in a session's terminal window: decided here, in the
 * service, and only here; the window shows it and says what the person did. It follows where the session's agent works,
 * without jumping: one stays for 4 seconds, and for 2 after the agent did something in it. The person comes first: what
 * they chose stays while their cursor is in it — a key must never land in another terminal than the one they were
 * looking at — and 8 seconds after they last did something, no longer; pinned, until they unpin it. The agent showing
 * one on purpose moves it even so, once the person is not typing. Pure: a state, what happened, when.
 */

export const STAYS_MS = 4000;
export const ACTED_MS = 2000;
export const PERSON_MS = 8000;
/** After the person's last key, how long one shown on purpose waits. */
export const TYPING_MS = 1500;

export interface Front {
  /** The one in front; none before there is any. */
  readonly id?: string;
  readonly since: number;
  /** When the agent, and the person, last did something in it. */
  readonly acted?: number;
  readonly person?: number;
  /** The person's cursor is in it. */
  readonly held: boolean;
  readonly pinned: boolean;
  /** Where the agent works, when that is another; `asked`: it said to show it. */
  readonly wanted?: string;
  readonly asked?: true;
}

export type FrontEvent =
  /** The agent did something in one, or said to show it. */
  | { readonly kind: 'acts' | 'show'; readonly id: string }
  /** The person chose one (or opened it), or did something in one: typed, scrolled, clicked. */
  | { readonly kind: 'picks' | 'touches'; readonly id: string }
  /** The person's cursor came into the one in front, or left it; they pinned it, or let it go. */
  | { readonly kind: 'holds' | 'pins'; readonly on: boolean }
  /** One was closed; `next` takes its place if it was in front. */
  | { readonly kind: 'gone'; readonly id: string; readonly next?: string }
  | { readonly kind: 'time' };

export const NO_FRONT: Front = { since: 0, held: false, pinned: false };

/** When, from the beginning of time, the one wanted may take the front; never while the person holds or pinned it. */
function mayMoveAt(front: Front): number | undefined {
  if (front.asked === true) return front.held && front.person !== undefined ? front.person + TYPING_MS : front.since;
  if (front.held || front.pinned) return undefined;
  return Math.max(front.since + STAYS_MS, (front.acted ?? -Infinity) + ACTED_MS, (front.person ?? -Infinity) + PERSON_MS);
}

/** Puts the wanted one in front when it may be. */
function moved(front: Front, now: number): Front {
  if (front.wanted === undefined) return front;
  const at = front.id === undefined ? now : mayMoveAt(front);
  if (at === undefined || now < at) return front;
  return { id: front.wanted, since: now, acted: now, held: false, pinned: front.asked === true ? false : front.pinned };
}

export function frontAfter(front: Front, event: FrontEvent, now: number): Front {
  switch (event.kind) {
    case 'acts': {
      if (event.id !== front.id) return moved(front.asked === true && front.wanted === event.id ? front : { ...without(front), wanted: event.id }, now);
      return { ...without(front), acted: now };
    }
    case 'show': {
      if (event.id === front.id) return { ...without(front), acted: now, pinned: false };
      return moved({ ...front, wanted: event.id, asked: true }, now);
    }
    case 'picks':
      return { id: event.id, since: now, person: now, held: false, pinned: front.pinned };
    case 'touches':
      return event.id === front.id ? { ...front, person: now } : front;
    case 'holds':
      // Leaving it is the last thing they did in it.
      return front.held === event.on ? front : moved({ ...front, held: event.on, ...(event.on ? {} : { person: now }) }, now);
    case 'pins':
      return moved({ ...front, pinned: event.on }, now);
    case 'gone': {
      const left = front.wanted === event.id ? without(front) : front;
      if (left.id !== event.id) return left;
      return { ...(event.next === undefined ? {} : { id: event.next }), since: now, held: false, pinned: false, ...(left.wanted === undefined || left.wanted === event.next ? {} : { wanted: left.wanted }) };
    }
    case 'time':
      return moved(front, now);
  }
}

function without(front: Front): Front {
  const { wanted: _wanted, asked: _asked, ...rest } = front;
  return rest;
}

/** How long until it is to be looked at again (`time`); undefined: nothing will change by itself. */
export function again(front: Front, now: number): number | undefined {
  if (front.wanted === undefined) return undefined;
  const at = mayMoveAt(front);
  return at === undefined ? undefined : Math.max(0, at - now);
}
