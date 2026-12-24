/**
 * How the work stands, for what is outside the page (`main/areas/platform.ts`): the tray's menu, the number on the
 * app's icon, and what is said before quitting. The page is the only one that hears the sessions, so it says what
 * waits and how many run, in the person's words, and only when that changed.
 */

import type { SessionSummary } from '@sccode/session/protocol';

import { askedWords, cardsOf, type Card } from './answering.ts';
import { KEY_WHAT } from './approving.ts';
import type { Doings } from './benchrows.ts';
import { t } from './i18n.ts';
import { keyOf } from './keyed.ts';
import type { Question, State } from './store.ts';

export interface Standing {
  readonly waiting: readonly { readonly session: string; readonly kind: Question['kind']; readonly title: string; readonly words: string }[];
  readonly running: number;
  readonly jobs: number;
  /** Goals at work or waiting for their model service, and turns set to go on later: what goes on by itself. */
  readonly goals: number;
  readonly later: number;
}

const titleOf = (state: Pick<State, 'summaries' | 'sessions'>, id: string): string => {
  const kept = state.summaries.find((summary) => summary.id === id)?.title;
  if (kept !== undefined && kept !== '') return kept;
  const first = state.sessions[id]?.lines.find((line) => line.kind === 'said' && line.who === 'person');
  return first?.kind === 'said' && first.text !== undefined && first.text !== '' ? first.text : t('新会话');
};

/** What a key asks for, in the words of its card; or what questions are asked. */
const wordsOf = (card: Card): string => {
  if (card.kind !== 'key') return askedWords(card);
  const { what, subject } = keyOf(card.questions[0].text);
  return what === 'other' ? subject : `${t(KEY_WHAT[what])} ${subject}`;
};

/** How many of the person's sessions have a turn under way, how many commands in the background, and in how many something goes on by itself. Members' count with their lead's. */
export const atWork = (doing: Doings): Omit<Standing, 'waiting'> => {
  const all = Object.values(doing);
  const many = (which: (one: Doings[string]) => boolean): number => all.filter(which).length;
  return {
    running: many((one) => one.turn !== undefined || (one.members?.working ?? 0) > 0),
    jobs: many((one) => (one.jobs ?? 0) > 0),
    goals: many((one) => one.goal?.state === 'active' || one.goal?.resumeAt !== undefined),
    later: many((one) => one.resumeAt !== undefined),
  };
};

export const standingOf = (state: Pick<State, 'summaries' | 'sessions' | 'questions'>, doing: Doings): Standing => ({
  waiting: cardsOf(state.questions).map((card) => ({ session: card.questions[0].session, kind: card.kind, title: titleOf(state, card.questions[0].session), words: wordsOf(card) })),
  ...atWork(doing),
});
