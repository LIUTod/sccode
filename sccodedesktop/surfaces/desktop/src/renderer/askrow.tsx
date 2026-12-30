/**
 * Something that waits for the person, answered where it is seen: a step on its key with the thing itself and a yes or a
 * no for this once, a question with its few answers. What needs more (several questions, words, a rule to keep, a check on
 * a page) is one press away, in its session. Answered, a row says so and keeps its place until the list is let go, so the
 * next one never comes under a press meant for this one. In a card of the workbench's stage (`stage.tsx`), in the small
 * window of the system's bar, and on the page the agent was given something on (`windows/handled.tsx`).
 */

import { useLayoutEffect, type MouseEvent, type PointerEvent, type ReactNode } from 'react';

import { answerOf, ARMED_MS, cameUp, type Card } from './answering.ts';
import { KeySaid, lookAt } from './approve.tsx';
import { askedFor, KEY_WHAT } from './approving.ts';
import { WAITING_DOTS, WAITING_TAGS, type WaitingRow } from './benchrows.ts';
import { shownPath } from './foldername.ts';
import { t } from './i18n.ts';
import { live } from './live.ts';
import { ServerIp, ServerMark } from './servermark.tsx';
import { askedThere } from './servers.ts';
import { thereWords } from './serverwords.ts';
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

/** When an answer was last given in any of them, and where: what is answered makes room, and the next stands under the pointer for the second press of two. */
let given = { at: -ARMED_MS, x: 0, y: 0 };
/** A press that has a place: of a pointer, not of a key. */
const again = ({ detail, clientX: x, clientY: y }: MouseEvent): boolean => detail > 0 && Math.hypot(x - given.x, y - given.y) < 8;
/** When a key last came under a pointer that stood still: the cards of the stage make room for one another. */
let cameUnder = -ARMED_MS;
/** Where on the stage the pointer was last moved to: `pointed` is for the place its cards are in. */
let last = { x: -1, y: -1 };
export const pointed = ({ clientX: x, clientY: y }: PointerEvent): void => void (last = { x, y });
const came = ({ clientX, clientY }: PointerEvent): void => {
  if (Math.abs(clientX - last.x) < 1 && Math.abs(clientY - last.y) < 1) cameUnder = performance.now();
};

/** What is asked, and its answers: in a row of the lists, in a card of the workbench's stage, and by itself. `gone`: it is answered, and the row stands still for now. */
export function AskBody({ row, project, gone = false, stage = false, apart = false, more, leave }: { /** The way to its session stands beside a yes or a no already. */ readonly apart?: boolean; /** One more key after its answers. */ readonly more?: ReactNode; /** In a card of the stage, which is as high as it is: what is asked is scrolled in it. */ readonly stage?: boolean; readonly row: WaitingRow; readonly project: string; readonly gone?: boolean; readonly leave?: (() => void) | undefined }) {
  const said = answered.use((now) => now.said[row.key]);
  const { card } = row;
  useLayoutEffect(() => {
    if (card !== undefined && !gone) cameUp(card.questions, true);
  }, [card?.id, gone]);
  const question = card?.questions[0];
  const key = card?.kind === 'key' ? question : undefined;
  const danger = (key?.dangers ?? []).length > 0;
  const quick = card === undefined ? [] : answersOf(card);
  const give = (event: MouseEvent<HTMLButtonElement>, words: string, send: () => boolean): void => {
    const now = performance.now();
    if (now - Math.max(cameUnder, again(event) ? given.at : -ARMED_MS) < ARMED_MS || !send()) return;
    given = { at: now, x: event.clientX, y: event.clientY };
    // The buttons go with the answer: the keys stay with what it was about.
    event.currentTarget.closest('.b-ask, .st-card')?.querySelector<HTMLElement>('.b-title, .st-name')?.focus({ preventScroll: true });
    answered.set((had) => ({ said: { ...had.said, [row.key]: words } }));
  };
  const asked = key === undefined ? <p className="b-why">{card?.kind === 'answer' && card.questions.length === 1 ? question!.text : row.why}</p> : (
    <>
      <There text={key.text} />
      <KeySaid question={key} project={project} />
    </>
  );
  return (
    <>
      {stage ? <div className="st-asked">{asked}</div> : asked}
      <div className={stage ? 'b-acts st-keys' : 'b-acts'} onPointerOver={came}>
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
        {apart && key !== undefined ? null : (
          <button
            type="button"
            className={key === undefined && quick.length === 0 ? 'btn quiet small' : 'btn plain small'}
            data-act="open"
            onClick={() => {
              leave?.();
              void goTo(row);
            }}
          >
            {quick.length > 0 ? t('其他回答') : t('打开会话')}
          </button>
        )}
        {more}
      </div>
    </>
  );
}

export function AskRow({ row, gone, project, where, leave }: { /** Said before the session is opened: what this is drawn in makes room for it. */ readonly leave?: (() => void) | undefined; readonly row: WaitingRow; readonly gone: boolean; /** Its folder. */ readonly project: string; /** What the project is called, where it is worth saying. */ readonly where?: string | undefined }) {
  const { card } = row;
  const question = card?.questions[0];
  const key = card?.kind === 'key' ? question : undefined;
  const open = (): void => {
    leave?.();
    void goTo(row);
  };
  const about = [key === undefined ? undefined : t(KEY_WHAT[askedFor(key.text).what]), question?.member === undefined ? undefined : t('成员 {name}', { name: question.member }), where].filter((one) => one !== undefined).join(' · ');
  return (
    <li className={gone ? 'b-ask gone' : 'b-ask'} data-of={row.session} data-kind={row.kind}>
      <div className="b-head">
        <i className={`dot ${gone ? 'ok' : WAITING_DOTS[row.kind]}`} role="img" aria-label={gone ? t('已处理') : t(WAITING_TAGS[row.kind])} />
        <button type="button" className="b-title" title={t('打开会话')} onClick={open}>
          {row.title}
        </button>
        <span className="b-about ell" title={shownPath(project)}>
          {about}
        </span>
      </div>
      <AskBody row={row} project={project} gone={gone} leave={leave} />
    </li>
  );
}

/** Where a command would run, when not on this computer. */
function There({ text }: { readonly text: string }) {
  const far = askedThere(text);
  return far === undefined ? null : (
    <p className="sv-on">
      <ServerMark name={far.server} />
      <ServerIp of={far.server} />
      {thereWords(far.joins)}
    </p>
  );
}
