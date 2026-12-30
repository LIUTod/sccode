/**
 * The side questions of the window, by session (the core's part is `session/side.ts`), and what the person can do.
 * Those asked beside a session are a list, there again after a restart; one of them is in front, on the card over the
 * input or in the column at the right, wherever they were shown last. Closed, one goes on answering. `aside.tsx` draws
 * them; which place is open is the window's (`store.ts`).
 */

import type { Notice } from '@sccode/session/protocol';

import { asideView, heardAside, inOne, NO_TALK, readAside, type AsideNotice, type AsideView, type Talk } from './asideview.ts';
import { failure } from './client.ts';
import { roomToDock } from './dock.ts';
import { t } from './i18n.ts';
import { addQuote, backIn, draftOf, focusInput, intoInput, keepDraft, leaveGoal, setDraft, typedIn, withQuotes, type Draft, type Quote } from './inputs.ts';
import { live } from './live.ts';
import { standing } from './mention.ts';
import { morph } from './motion.ts';
import { actions, getState, onConnected, onNotice, projectIn, useStore } from './store.ts';

type Told = Extract<Awaited<ReturnType<typeof actions.ask>>, { asides: unknown }>['asides'][number];

interface Asides {
  /** Those the host has, once it was asked. */
  readonly told?: readonly Told[] | undefined;
  /** Those read or asked here. */
  readonly talks: readonly Talk[];
  /** The one in front, by its key; `null`: a new one is to be written; undefined: none was chosen yet. */
  readonly front?: string | null | undefined;
}
const NONE: Asides = { talks: [] };

const all = live<{ readonly by: Readonly<Record<string, Asides | undefined>> }>({ by: {} });
const of = (session: string): Asides => all.get().by[session] ?? NONE;
const change = (session: string, to: Partial<Asides>): void => all.set(({ by }) => ({ by: { ...by, [session]: { ...(by[session] ?? NONE), ...to } } }));
/** One of them as it is now, changed; gone meanwhile, nothing is. */
const changeTalk = (session: string, key: string, to: (talk: Talk) => Talk): void => {
  const { talks } = of(session);
  const next = talks.map((one) => (one.key === key ? to(one) : one));
  if (next.some((one, at) => one !== talks[at])) change(session, { talks: next });
};

const inFront = ({ talks, front }: Asides): Talk | undefined => talks.find((one) => one.key === front);
export const talkOf = (session: string): Talk | undefined => inFront(of(session));
export const useTalk = (session: string): Talk | undefined => all.use(({ by }) => inFront(by[session] ?? NONE));
export const useFront = (session: string): string | null | undefined => all.use(({ by }) => by[session]?.front);

/** Each as it stands is worked out once, however many show it. */
const views = new WeakMap<Talk, AsideView>();
export function viewOf(talk: Talk): AsideView {
  const had = views.get(talk);
  if (had !== undefined) return had;
  const view = asideView(talk);
  views.set(talk, view);
  return view;
}

/** One of them in the list: what was asked first in it, and when; `at`: empty for one on its way to the host. */
export interface AsideRow {
  readonly key: string;
  readonly text: string;
  readonly at: string;
  readonly questions: number;
  readonly running: boolean;
  readonly unseen: boolean;
}
/** The latest first. */
export function rowsOf({ told = [], talks }: Asides): AsideRow[] {
  const here = talks.map((talk): AsideRow => {
    const view = viewOf(talk);
    const said = talk.lines.find((line) => line.kind === 'said' && line.who === 'person');
    return { key: talk.key, text: view.questions[0]?.text ?? '', at: said?.at ?? '', questions: view.questions.length, running: view.running, unseen: talk.unseen === true };
  });
  const others = told.filter((one) => !talks.some((talk) => talk.id === one.id)).map(({ id, text, at, questions, running }): AsideRow => ({ key: id, text, at, questions, running, unseen: false }));
  return [...here, ...others].sort((a, b) => (a.at === b.at ? 0 : a.at === '' ? -1 : b.at === '' ? 1 : a.at < b.at ? 1 : -1));
}
/** As words: one being answered draws the list again only when something in it reads otherwise. */
export const useRows = (session: string): string => all.use(({ by }) => JSON.stringify(rowsOf(by[session] ?? NONE)));
/** What the mark at the edge says of them: one is being answered, or was while none of them was in sight. */
export const useNews = (session: string): 'running' | 'new' | undefined =>
  all.use(({ by }) => {
    const rows = rowsOf(by[session] ?? NONE);
    return rows.some((one) => one.running) ? 'running' : rows.some((one) => one.unseen) ? 'new' : undefined;
  });

// ---------- where they are shown

const onCard = (session: string): boolean => getState().asideCards[session] === true;
const beside = (session: string): boolean => getState().docks[session]?.open === 'aside' || getState().panels[session]?.tool === 'aside';
const inSight = (session: string): boolean => onCard(session) || beside(session);
/** The card is open. */
export const useOnCard = (session: string): boolean => useStore((state) => state.asideCards[session] === true);
const room = (): boolean => typeof document !== 'undefined' && roomToDock(document.querySelector<HTMLElement>('.page')?.offsetWidth ?? 0);
/** Where they are, or would open now: where they were last, while the page has room beside it. */
export const goesRight = (session: string): boolean => beside(session) || (!onCard(session) && getState().docked.includes('aside') && room());

/** Its own draft of the column's field, kept as the input's is. */
export const fieldOf = (session: string): string => `${session}/aside`;
/** All that is written there, as one question. */
export const questionOf = ({ text, quotes = [], pastes = [], mentions = [] }: Draft): string =>
  [withQuotes(quotes, text.trim()), ...pastes.map((one) => one.text), ...standing(text, mentions).flatMap(({ about }) => (about === undefined ? [] : [`${about.name}: ${about.text}`]))].filter((one) => one !== '').join('\n\n');

const field = (): HTMLElement | null => document.querySelector<HTMLElement>('.aside-say textarea');
/** The column is on its way: its field takes the keys as it comes. */
let wanted = false;
export function wantsKeys(): boolean {
  const now = wanted;
  wanted = false;
  return now;
}
function focusField(): void {
  const there = field();
  if (there === null) wanted = true;
  else there.focus();
}

/** What was being written to follow the question goes along with it: out of the input into the column's field, a long paste as words. */
function draftToField(session: string): void {
  const { chip, ...draft } = draftOf(session);
  if (chip?.kind !== 'aside') return;
  const { pastes = [], ...rest } = draft;
  const text = [draft.text, ...pastes.map((one) => one.text)].filter((one) => one !== '').join('\n\n');
  setDraft(fieldOf(session), backIn(draftOf(fieldOf(session)), { ...rest, text }));
  intoInput(session, () => ({ text: '' }), { stays: true });
}
/**
 * And back; where the input holds words for the conversation they stay, and these are kept until the column is there
 * again. With nothing written, the input is marked only as the person moves a question over it: when there was only no
 * room any more, or no question is on the card, what they write next is the conversation's.
 */
function draftToInput(session: string, forced: boolean): void {
  if (typedIn(session)) return;
  const its = draftOf(fieldOf(session));
  if (questionOf(its) === '' && (forced || talkOf(session) === undefined)) return;
  setDraft(fieldOf(session), { text: '' });
  intoInput(session, () => ({ ...its, chip: { kind: 'aside', name: '' } }), { stays: forced });
}
/** Takes the mark out of an input nothing is written in. */
function unmark(session: string): void {
  const draft = draftOf(session);
  if (draft.chip?.kind === 'aside' && draft.text.trim() === '') keepDraft(session, { chip: undefined });
}

const seen = (session: string): void => {
  const { front } = of(session);
  if (typeof front === 'string') changeTalk(session, front, (talk) => (talk.unseen === true ? { ...talk, unseen: false } : talk));
};
function open(session: string): void {
  if (!inSight(session)) {
    const right = goesRight(session);
    const come = (): void => actions.placeAside(session, right ? 'right' : 'card');
    if (right && getState().active === session) morph(come);
    else come();
  }
  seen(session);
  if (of(session).told === undefined) void list(session);
}

// ---------- the host

/** Told of one whose name is not known here yet: kept until the answer to a question on its way says whose it is. */
const early = new Map<string, AsideNotice[]>();
const onTheWay = (talk: Talk): boolean => talk.id === undefined && talk.gone !== true;

function hear(session: string, key: string, notice: AsideNotice): void {
  changeTalk(session, key, (talk) => {
    const now = heardAside(talk, notice);
    const ended = notice.line?.kind === 'turn-end' || notice.problem !== undefined;
    return now === talk || !ended || (inSight(session) && of(session).front === key) ? now : { ...now, unseen: true };
  });
}
onNotice((notice: Notice) => {
  if (notice.notice !== 'aside') return;
  const { talks, told } = of(notice.session);
  const talk = talks.find((one) => one.id === notice.aside);
  if (talk !== undefined) return hear(notice.session, talk.key, notice);
  if (talks.some(onTheWay)) early.set(notice.aside, [...(early.get(notice.aside) ?? []), notice]);
  const ended = notice.line?.kind === 'turn-end' || notice.problem !== undefined;
  if (ended && told?.some((one) => one.id === notice.aside && one.running) === true) change(notice.session, { told: told.map((one) => (one.id === notice.aside ? { ...one, running: false } : one)) });
});

/** Those asked beside a session, ever; the latest comes in front where none is. */
async function list(session: string): Promise<void> {
  const answer = await actions.ask({ kind: 'asides', session });
  if (!('asides' in answer)) return;
  change(session, { told: answer.asides });
  if (of(session).front === undefined) await latest(session);
}
/** The latest in front; none: a new one is to be written. */
async function latest(session: string): Promise<void> {
  const [first] = rowsOf(of(session));
  change(session, { front: first === undefined ? null : first.key });
  if (first !== undefined) await read(session, first.key);
}
/** One of before, or (`again`) one that is here, as its record has it now. */
async function read(session: string, key: string, again = false): Promise<void> {
  const had = of(session).talks.find((one) => one.key === key);
  const id = had === undefined ? key : had.id;
  if (id === undefined || (had !== undefined && !again)) return;
  const answer = await actions.ask({ kind: 'aside-read', session, aside: id });
  if (!('record' in answer)) return had === undefined && of(session).front === key ? actions.fail(t('未能读取单独问的内容'), failure(answer)) : undefined;
  const { talks } = of(session);
  const now = talks.find((one) => one.id === id);
  const next = readAside(now ?? { ...NO_TALK, key: id, id }, answer.record, answer.soFar, t('已重新连接，可重试'));
  change(session, { talks: now === undefined ? [...talks, next] : talks.map((one) => (one === now ? next : one)) });
}
// The service came back: what it was answering is over, and what it still answers was told to no one meanwhile.
onConnected(() => {
  for (const [session, its] of Object.entries(all.get().by)) {
    if (its === undefined) continue;
    void list(session);
    for (const one of its.talks) void read(session, one.key, true);
  }
});

/** Out of sight, the one that has something new comes in front. */
function newest(session: string): void {
  const fresh = of(session).talks.find((one) => one.unseen === true);
  if (fresh !== undefined && !inSight(session)) change(session, { front: fresh.key });
}

/** Names given here to those the host has not named yet. */
let made = 0;
/** The host's name for each of those, once it has given it. */
const naming = new Map<string, Promise<string | undefined>>();

export const asides = {
  /** Asks beside the session: on from the one in sight, or a new one. */
  async ask(session: string, text: string): Promise<void> {
    const had = inSight(session) ? talkOf(session) : undefined;
    const goesOn = had !== undefined && had.gone !== true;
    // What its record did not take waits, and goes with this one; asked again, it is among that.
    const again = goesOn && had.problem !== undefined && had.asked.some((one) => one.text === text);
    // Where the service does not have it any more, they wait nowhere but here.
    const at = new Date().toISOString();
    const asked = goesOn ? [{ text, at }] : [...(had?.asked ?? []).filter((one) => one.text !== text).map((one) => ({ ...one, at })), { text, at }];
    const key = goesOn ? had.key : `new ${String((made += 1))}`;
    if (goesOn) changeTalk(session, key, (talk) => ({ ...talk, problem: undefined, asked: again ? talk.asked.map((one) => ({ ...one, at })) : [...talk.asked, ...asked] }));
    else change(session, { front: key, talks: [...of(session).talks.filter((one) => one !== had), { ...NO_TALK, key, asked }] });
    open(session);
    // Asked before the one it follows had its name: it goes once that is there. That could not be asked at all: this waits with it.
    const id = goesOn ? (had.id ?? (await naming.get(key))) : undefined;
    if (goesOn && id === undefined) return;
    const asking = actions.askOf({ kind: 'aside', session, text: inOne(asked), ...(id === undefined ? {} : { aside: id }) });
    if (!goesOn) naming.set(key, asking.then((answer) => ('aside' in answer ? answer.aside : undefined)));
    const answer = await asking;
    const problem = failure(answer);
    if (problem !== undefined) {
      changeTalk(session, key, (talk) => (talk.asked.some((one) => one.text === text) ? { ...talk, problem, gone: true } : talk));
      return;
    }
    if (goesOn || !('aside' in answer)) return;
    const named = answer.aside;
    changeTalk(session, key, (talk) => ({ ...talk, id: named }));
    for (const notice of early.get(named) ?? []) hear(session, key, notice);
    early.delete(named);
    if (!Object.values(all.get().by).some((its) => its?.talks.some(onTheWay) === true)) early.clear();
  },
  /** A question again, by its words, after it failed or was stopped. */
  again(session: string, text: string): void {
    const asked = talkOf(session)?.asked ?? [];
    // Several its record did not take may be shown as one: they wait each by itself, and the last brings all of them.
    const waits = asked.some((one) => one.text === text) || inOne(asked) === text;
    const words = waits ? asked.at(-1)?.text : text;
    if (words !== undefined && words !== '') void asides.ask(session, words);
  },
  stop(session: string): void {
    const id = talkOf(session)?.id;
    if (id !== undefined) void actions.ask({ kind: 'aside-stop', aside: id });
  },
  /**
   * `/btw` with nothing after it: opens them where they were last, at the one that has something new, else at the one
   * looked at last. None was looked at since the window opened: the column begins at a new one, its list over it; the
   * card, which has no list, brings the latest of before. Words go on from what is in sight, and are a new one where none is.
   */
  async show(session: string, keys = false): Promise<void> {
    if (!goesRight(session)) return asides.look(session);
    newest(session);
    if (!inSight(session) && of(session).front === undefined) change(session, { front: null });
    open(session);
    if (keys) focusField();
  },
  /** The mark at the edge: the same, and the latest of before where none was looked at yet. A card with nothing to show stays away. */
  async look(session: string): Promise<void> {
    newest(session);
    if (goesRight(session)) return open(session);
    if (talkOf(session) === undefined) await (of(session).told === undefined ? list(session) : latest(session));
    if (talkOf(session) !== undefined) open(session);
  },
  /** Another of them comes in front. */
  pick(session: string, key: string): void {
    change(session, { front: key });
    seen(session);
    void read(session, key);
  },
  /** The next words are a new one. */
  fresh(session: string): void {
    change(session, { front: null });
    focusField();
  },
  /** Closes the card, and takes the mark out of an input nothing is written in; says whether there was one. */
  closeCard(session: string): boolean {
    if (!onCard(session)) return false;
    actions.placeAside(session, undefined);
    unmark(session);
    focusInput();
    return true;
  },
  /** From the card to the right, and there from now on. */
  toRight(session: string): void {
    if (!room()) return actions.say(t('窗口宽度不足，无法在侧边打开'));
    draftToField(session);
    wanted = true;
    morph(() => actions.placeAside(session, 'right', true));
  },
  /** From the right onto the card; `forced`: only because the page has no room, so it opens at the right again next time. */
  toCard(session: string, forced = false): void {
    draftToInput(session, forced);
    // With nothing asked there is nothing for a card to show: the input alone takes the question.
    morph(() => actions.placeAside(session, talkOf(session) === undefined ? undefined : 'card', !forced));
    if (!forced) focusInput();
  },
  /** Words of an answer go with the next question: in the column's field where that is the place, else in the input, under its mark. */
  quote(session: string, quote: Quote): void {
    if (goesRight(session)) {
      const its = draftOf(fieldOf(session));
      setDraft(fieldOf(session), { ...its, quotes: [...(its.quotes ?? []), quote] });
      if (!inSight(session)) change(session, { front: null });
      open(session);
      return focusField();
    }
    // A question goes with what stood in the input before a goal that is being changed.
    leaveGoal(session, projectIn(getState(), session) ?? '');
    keepDraft(session, { chip: { kind: 'aside', name: '' } });
    addQuote(session, quote);
    focusInput();
  },
  /** Makes a session of its own of it, and opens that. */
  async keep(session: string): Promise<void> {
    const talk = talkOf(session);
    if (talk?.id === undefined) return;
    const { id } = talk;
    const answer = await actions.ask({ kind: 'aside-keep', aside: id, session });
    if (!('kept' in answer) || typeof answer.kept !== 'string') return actions.fail(t('未能保存为会话'), failure(answer));
    const { talks, told, front } = of(session);
    change(session, { talks: talks.filter((one) => one.id !== id), told: told?.filter((one) => one.id !== id), ...(front === talk.key ? { front: null } : {}) });
    if (onCard(session) && talkOf(session) === undefined) {
      actions.placeAside(session, undefined);
      unmark(session);
    }
    void actions.refreshSummaries();
    await actions.open(answer.kept);
  },
};
