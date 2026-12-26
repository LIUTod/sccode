/**
 * Questions the model asks, on the way to their answers. What waits is put on cards: a key is one of its own, the
 * questions one asker put in one step are one together. What the person chose and wrote for each is kept here until they
 * send it, so a card can be gone back and forth in, left for another tab, and found again after a restart.
 * `answercard.tsx` draws it.
 */

import type { Answers } from '@sccode/session/words';

import { t } from './i18n.ts';
import { live } from './live.ts';
import type { Question } from './store.ts';

/** What waits for one press, or one sending: known by the number of its first question. */
export interface Card {
  readonly id: number;
  readonly kind: Question['kind'];
  readonly questions: readonly [Question, ...Question[]];
}

const askerOf = (question: Question): string => `${question.session}/${question.member ?? ''}`;
/** Whether two questions belong on one card: only what is asked in one step waits together. */
export const together = (a: Question, b: Question): boolean => a.kind === 'answer' && b.kind === 'answer' && askerOf(a) === askerOf(b);

export function cardsOf(waiting: readonly Question[]): Card[] {
  const cards: { id: number; kind: Question['kind']; questions: [Question, ...Question[]] }[] = [];
  for (const question of waiting) {
    const its = cards.find((card) => together(card.questions[0], question));
    if (its === undefined) cards.push({ id: question.question, kind: question.kind, questions: [question] });
    else its.questions.push(question);
  }
  return cards;
}

const firstLine = (text: string): string => text.trim().split('\n')[0]!.trim();
/** What a card of questions asks, in one line. */
export const askedWords = ({ questions }: Card): string => (questions.length === 1 ? firstLine(questions[0].text) : t('{n} 个问题：{first}', { n: questions.length, first: firstLine(questions[0].text) }));

/** What is given to a question so far. Passed over, what was chosen and written stays, for a change of mind. */
export interface Given extends Answers {
  readonly skipped?: true;
}
const NOTHING: Given = { chosen: [], words: '' };
export const isAnswered = (given: Given): boolean => given.skipped === undefined && (given.chosen.length > 0 || given.words.trim() !== '');
/** Nothing more is needed for it before sending. */
export const isDone = (given: Given): boolean => given.skipped === true || isAnswered(given);

/** An option pressed: a mark that was on goes off (after a skip, it stands again); where only one may be chosen, the new one takes the place of the other. */
export function press({ chosen, words, skipped }: Given, question: Question, option: string): Given {
  if (chosen.includes(option) && skipped === true) return { chosen, words };
  if (chosen.includes(option)) return { chosen: chosen.filter((one) => one !== option), words };
  return { chosen: question.multiple === true ? (question.options ?? []).filter((one) => one === option || chosen.includes(one)) : [option], words };
}

/** The next question that lacks an answer, from `at` on and round to the ones before; undefined: only this one, or none. */
export function lacking(all: readonly Given[], at: number): number | undefined {
  const others = all.map((_, n) => (at + n) % all.length).slice(1);
  return others.find((n) => !isDone(all[n]!));
}

/** What goes back to the agent: the words alone when they are all there is, one choice as it reads, null when it is passed over. */
export function answerOf(question: Question, given: Given): { readonly value: string | readonly string[] | null; readonly words?: string } {
  const { chosen } = given;
  const words = given.words.trim();
  if (!isAnswered(given)) return { value: null };
  if (chosen.length === 0) return { value: words };
  return words !== '' ? { value: chosen, words } : { value: question.multiple === true ? chosen : chosen[0]! };
}

// ---------- a press is for what was there to be read

/** So long after it came up a question is answered by a press: the second of two quick ones comes within this. */
export const ARMED_MS = 500;
/** When each that waits last came up where a press answers it. */
const came = new Map<number, number>();
/** Told by what draws them, as it does; `anew`: also of those that were drawn before, in a line or elsewhere. */
export function cameUp(questions: readonly Question[], anew = false): void {
  for (const { question } of questions) if (anew || !came.has(question)) came.set(question, performance.now());
}
/** Whether a press is for this question: made earlier, it was for what stood there before. */
export const isArmed = (question: number): boolean => performance.now() - (came.get(question) ?? Infinity) >= ARMED_MS;

// ---------- kept in the page's own storage

interface Kept extends Given {
  readonly session: string;
}
/** At most this many questions, the latest. */
const MOST = 60;
const KEY = 'sccode.answers';
const read = (): Readonly<Record<string, Kept>> => {
  try {
    return (JSON.parse(localStorage.getItem(KEY) ?? 'null') as Record<string, Kept> | null) ?? {};
  } catch {
    return {};
  }
};
/** `at`: the question looked at on each asker's card. */
const answers = live<{ readonly all: Readonly<Record<string, Kept>>; readonly at: Readonly<Record<string, number>> }>({ all: read(), at: {} });
let timer: ReturnType<typeof setTimeout> | undefined;
const flush = (): void => {
  clearTimeout(timer);
  timer = undefined;
  try {
    localStorage.setItem(KEY, JSON.stringify(answers.get().all));
  } catch {
    // Storage full or not there: they live as long as the window.
  }
};
if (typeof window !== 'undefined') window.addEventListener('beforeunload', () => timer !== undefined && flush());
const change = (all: Readonly<Record<string, Kept>>): void => {
  answers.set({ all });
  timer ??= setTimeout(flush, 400);
};

const givenIn = (all: Readonly<Record<string, Kept>>, { question }: Question): Given => all[question] ?? NOTHING;
export const givenTo = (question: Question): Given => givenIn(answers.get().all, question);
export const useGiven = (questions: readonly Question[]): Given[] => {
  const all = answers.use((now) => now.all);
  return questions.map((one) => givenIn(all, one));
};
export function give({ question, session }: Question, given: Given): void {
  clearTimeout(moving);
  // Numbers as keys are in their order: the oldest first.
  change(Object.fromEntries(Object.entries<Kept>({ ...answers.get().all, [question]: { ...given, session } }).slice(-MOST)));
}

const placeIn = (at: Readonly<Record<string, number>>, { questions }: Card): number => Math.max(0, questions.findIndex((one) => one.question === at[askerOf(one)]));
/** Which question of the card is open, by its place. */
export const placeOf = (card: Card): number => placeIn(answers.get().at, card);
export const usePlace = (card: Card): number => placeIn(answers.use((now) => now.at), card);
/** Set by `goOn`: what the person does meanwhile takes its place, so one press never moves two questions on. */
let moving: ReturnType<typeof setTimeout> | undefined;
export function goTo(question: Question): void {
  clearTimeout(moving);
  answers.set(({ at }) => ({ at: { ...at, [askerOf(question)]: question.question } }));
}
/** On to the next question that lacks an answer, now or in `after` ms; the last one stays, with the button that sends. */
export function goOn(card: Card, after = 0): void {
  if (after > 0) {
    clearTimeout(moving);
    moving = setTimeout(() => goOn(card), after);
    return;
  }
  const next = lacking(card.questions.map(givenTo), placeOf(card));
  if (next !== undefined) goTo(card.questions[next]!);
}

/**
 * Those that no longer wait are let go. What was written for one that was not sent from here (the turn was stopped, it
 * was answered in another window) is given back by session: the words are still the person's.
 */
export function letGoOf(gone: (question: number) => boolean): ReadonlyMap<string, string> {
  for (const question of came.keys()) if (gone(question)) came.delete(question);
  const back = new Map<string, string>();
  const all = Object.entries(answers.get().all);
  const left = all.filter(([question]) => !gone(Number(question)));
  if (left.length === all.length) return back;
  for (const [question, { session, words, skipped }] of all) {
    if (!gone(Number(question)) || skipped === true || words.trim() === '') continue;
    const before = back.get(session);
    back.set(session, before === undefined ? words.trim() : `${before}\n${words.trim()}`);
  }
  change(Object.fromEntries(left));
  return back;
}
