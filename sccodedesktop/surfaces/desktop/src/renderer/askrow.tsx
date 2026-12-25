/**
 * Something that waits for the person, answered where it is seen: a step on its key with the thing itself and a yes or a
 * no for this once, a question with its few answers. What needs more (several questions, words, a rule to keep, a check on
 * a page) is one press away, in its session. Answered, a row says so and keeps its place until the list is let go, so the
 * next one never comes under a press meant for this one. On the workbench, and in the small window of the system's bar.
 */

import type { MouseEvent } from 'react';

import { answerOf, type Card } from './answering.ts';
import { KeySaid, lookAt } from './approve.tsx';
import { askedFor, KEY_WHAT } from './approving.ts';
import { WAITING_DOTS, WAITING_TAGS, type WaitingRow } from './benchrows.ts';
import { t } from './i18n.ts';
import { live } from './live.ts';
import { actions } from './store.ts';

/** What was answered here, by the row's name: its row says so while it still stands. */
const answered = live<{ readonly said: Readonly<Record<string, string>> }>({ said: {} });

/** So many answers have a button of their own; more are read in the session. */
const FEW = 4;
/** The answers of a question that one press answers; none where it takes more than that. */
const answersOf = (card: Card): readonly string[] => {
  const [only, ...more] = card.questions;
  return card.kind !== 'answer' || more.length > 0 || only.multiple === true || (only.options?.length ?? 0) > FEW ? [] : (only.options ?? []);
};

/** To where it waits: the card of it open, or the turn it came up in. */
async function goTo(row: WaitingRow): Promise<void> {
  await (row.turn === undefined ? actions.open(row.session) : actions.openAt(row.session, row.turn));
  if (row.card !== undefined) lookAt(row.card.id);
}

export function AskRow({ row, gone, project, where, leave }: { /** Said before the session is opened: what this is drawn in makes room for it. */ readonly leave?: (() => void) | undefined; readonly row: WaitingRow; readonly gone: boolean; /** Its folder. */ readonly project: string; /** What the project is called, where it is worth saying. */ readonly where?: string | undefined }) {
  const said = answered.use((now) => now.said[row.key]);
  const { card } = row;
  const question = card?.questions[0];
  const key = card?.kind === 'key' ? question : undefined;
  const danger = (key?.dangers ?? []).length > 0;
  const quick = card === undefined ? [] : answersOf(card);
  const open = (): void => {
    leave?.();
    void goTo(row);
  };
  const give = (event: MouseEvent<HTMLButtonElement>, words: string, send: () => void): void => {
    // The buttons go with the answer: the keys stay in the row.
    event.currentTarget.closest('li')?.querySelector<HTMLElement>('.b-title')?.focus({ preventScroll: true });
    answered.set((now) => ({ said: { ...now.said, [row.key]: words } }));
    send();
  };
  const about = [key === undefined ? undefined : t(KEY_WHAT[askedFor(key.text).what]), question?.member === undefined ? undefined : t('成员 {name}', { name: question.member }), where].filter((one) => one !== undefined).join(' · ');
  return (
    <li className={gone ? 'b-ask gone' : 'b-ask'} data-of={row.session} data-kind={row.kind}>
      <div className="b-head">
        <i className={`dot ${gone ? 'ok' : WAITING_DOTS[row.kind]}`} role="img" aria-label={gone ? t('已处理') : t(WAITING_TAGS[row.kind])} />
        <button type="button" className="b-title" title={t('打开会话')} onClick={open}>
          {row.title}
        </button>
        <span className="b-about ell" title={project}>
          {about}
        </span>
      </div>
      {key === undefined ? <p className="b-why">{card?.kind === 'answer' && card.questions.length === 1 ? question!.text : row.why}</p> : <KeySaid question={key} project={project} />}
      <div className="b-acts">
        {gone ? (
          <span className="b-said" role="status">
            {said ?? t('已处理')}
          </span>
        ) : key !== undefined ? (
          <>
            <button type="button" className={danger ? 'btn quiet danger small' : 'btn primary small'} data-act="yes" onClick={(event) => give(event, t('已批准'), () => actions.answer(key.question, true))}>
              {danger ? t('仅批准这一次') : t('批准')}
            </button>
            <button type="button" className="btn quiet small" data-act="no" onClick={(event) => give(event, t('已拒绝'), () => actions.answer(key.question, false))}>
              {t('拒绝')}
            </button>
          </>
        ) : (
          quick.map((option) => (
            <button key={option} type="button" className="btn quiet small" data-act="option" title={option} onClick={(event) => give(event, t('已回答：{answer}', { answer: option }), () => actions.answer(question!.question, answerOf(question!, { chosen: [option], words: '' }).value))}>
              <span className="ell">{option}</span>
            </button>
          ))
        )}
        <button type="button" className={key === undefined && quick.length === 0 ? 'btn quiet small' : 'btn plain small'} data-act="open" onClick={open}>
          {quick.length > 0 ? t('其他回答') : t('打开会话')}
        </button>
      </div>
    </li>
  );
}
