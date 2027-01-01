/**
 * The card of the model's questions, in the place of the input. One question that takes one answer is answered by one
 * press. Otherwise nothing goes before it is sent: where several answers may be chosen each has a box to tick, and the
 * questions of one step stand in one list, the one looked at open and the others a line each with what was answered,
 * gone to by a press, by the arrows and by the keys. Words of the person's own go in the field of each question.
 * What was given so far is kept in `answering.ts`.
 */

import { useEffect, useId, useRef, type KeyboardEvent, type MouseEvent } from 'react';

import { answerOf, askedWords, give, givenTo, goOn, goTo, isAnswered, isDone, lacking, placeOf, press, useGiven, usePlace, type Card, type Given } from './answering.ts';
import { Mark } from './asked.tsx';
import { foldCard, OfMember, Pager, StopTurn, unfoldCard, useFolded } from './approve.tsx';
import type { Row } from './approving.ts';
import { t } from './i18n.ts';
import { Icon } from './icons.tsx';
import { actions, useStore, type Line, type Question } from './store.ts';

const NO_LINES: readonly Line[] = [];
/** After a press that chose the only answer, the mark is seen before the next question opens. */
const SEEN_MS = 180;
/** The second press of a double click comes within this: it was meant for what was there before. */
const DOUBLE_MS = 500;

/** One press answers it. */
const isQuick = ({ questions }: Card): boolean => questions.length === 1 && questions[0].multiple !== true;

function sendAll({ questions }: Card): void {
  for (const question of questions) {
    const { value, words } = answerOf(question, givenTo(question));
    actions.answer(question.question, value, undefined, words);
  }
}

/** The question looked at is passed over. Alone, that is its answer; among others it is sent with them. */
export function passOver(card: Card): void {
  const question = card.questions[placeOf(card)]!;
  if (card.questions.length === 1) return void actions.answer(question.question, null);
  give(question, { ...givenTo(question), skipped: true });
  goOn(card);
}

/** What a question was answered with, in one line. */
const givenWords = ({ chosen, words, skipped }: Given): string => (skipped === true ? t('已跳过') : [chosen.join(t('、')), words.trim().split('\n')[0]!].filter((one) => one !== '').join(' · '));

export function AnswerCard({ card, cards, row, beside }: { readonly card: Card; readonly cards: readonly Card[]; readonly row: Row; /** The input is there as well, with words for the agent. */ readonly beside: boolean }) {
  const { questions } = card;
  const first = questions[0];
  const at = usePlace(card);
  const question = questions[at]!;
  const all = useGiven(questions);
  const given = all[at]!;
  const { options = [], multiple = false } = question;
  const quick = isQuick(card);
  const several = questions.length > 1;
  const folded = useFolded(card.id);
  // The questions of this turn so far, this one among them.
  const nth = useStore((state) => {
    if (first.member !== undefined) return 1;
    const lines = state.sessions[first.session]?.lines ?? NO_LINES;
    return lines.slice(lines.findLastIndex((line) => line.kind === 'turn-start') + 1).filter((line) => line.kind === 'call' && line.tool === 'ask').length;
  });
  const label = useId();
  const box = useRef<HTMLDivElement>(null);
  const field = useRef<HTMLTextAreaElement>(null);
  /** When what is under the pointer last changed. */
  const moved = useRef(performance.now());

  // Gone to another question from in here: its field has the keys, and it is in view.
  const shown = useRef(question.question);
  useEffect(() => {
    if (shown.current === question.question) return;
    shown.current = question.question;
    moved.current = performance.now();
    field.current?.focus({ preventScroll: true });
    field.current?.closest('.q-one')?.scrollIntoView({ block: 'nearest' });
  }, [question.question]);

  if (folded)
    return (
      <button type="button" className="ask-fold on-line" aria-expanded="false" onClick={unfoldCard}>
        <span className="w on-line">
          <Icon name="question" />
          {t('待回答')}
        </span>
        <span className="t">{askedWords(card)}</span>
        {row.of > 1 ? <span className="rest">{t('{at} / {of}', { at: row.at, of: row.of })}</span> : null}
        <Icon name="up" />
      </button>
    );

  const next = lacking(all, at);
  /** Every question has its answer or is passed over. */
  const ready = all.every(isDone);
  const goBy = (by: 1 | -1): void => {
    const to = questions[at + by];
    if (to !== undefined) goTo(to);
  };
  const choose = (option: string, after = 0): void => {
    // As it is now: two presses may come before it is drawn again.
    const before = givenTo(question);
    if (quick) {
      const { value, words } = answerOf(question, { chosen: [option], words: before.words });
      return void actions.answer(question.question, value, undefined, words);
    }
    give(question, press(before, question, option));
    // The first answer of a question that takes one goes on to the next; a change of it stays, to be looked at.
    if (multiple || !several || isDone(before)) return;
    goOn(card, after);
  };
  const clicked = (event: MouseEvent, option: string): void => {
    if (event.detail > 1 && (!multiple || performance.now() - moved.current < DOUBLE_MS)) return;
    choose(option, event.detail === 0 ? 0 : SEEN_MS);
    if (!quick) field.current?.focus({ preventScroll: true });
  };
  /** The button that goes on, or sends. */
  const forward = (): void => {
    if (questions.map(givenTo).every(isDone)) sendAll(card);
    else goOn(card);
  };

  const keys = (event: KeyboardEvent<HTMLDivElement>): void => {
    if (event.nativeEvent.isComposing || event.altKey) return;
    const here = event.target as HTMLElement;
    const inField = here === field.current;
    const option = here.matches('[data-option]') ? options[Number(here.dataset['option'])] : undefined;
    if (event.key === 'Enter') {
      // It ends the letters an input method was putting together.
      if (event.keyCode === 229) return;
      // Held down, it is one press.
      if (event.repeat) return event.preventDefault();
      // Other buttons are pressed by it, and so is an option not chosen yet; of several, the first one.
      if (!inField && (option === undefined || quick || (multiple ? !isAnswered(given) : !given.chosen.includes(option)))) return;
      if (inField && event.shiftKey) return;
      event.preventDefault();
      forward();
      return;
    }
    if (event.metaKey || event.ctrlKey || event.shiftKey) return;
    // Within words the keys are the words'.
    if (inField && field.current?.value !== '') return;
    const digit = /^[1-9]$/.test(event.key) ? options[Number(event.key) - 1] : undefined;
    if (digit !== undefined) {
      event.preventDefault();
      if (!event.repeat) choose(digit);
    } else if (several && (event.key === 'ArrowLeft' || event.key === 'ArrowRight')) {
      event.preventDefault();
      goBy(event.key === 'ArrowRight' ? 1 : -1);
    } else if (event.key === 'ArrowUp' || event.key === 'ArrowDown') {
      const stops = [...(box.current?.querySelectorAll<HTMLElement>('[data-option], .q-own textarea') ?? [])];
      const to = stops[stops.indexOf(here) + (event.key === 'ArrowDown' ? 1 : -1)];
      if (!stops.includes(here)) return;
      event.preventDefault();
      to?.focus();
    }
  };

  const one = (
    <div className={given.skipped === true ? 'q-one skipped' : 'q-one'} key={question.question} aria-current={several ? 'step' : undefined}>
      <p className="q-text" id={label}>
        {several ? <span className="q-n">{at + 1}</span> : null}
        <span>{question.text}</span>
        {given.skipped === true ? <small>{t('已跳过')}</small> : multiple ? <small>{t('可多选')}</small> : null}
      </p>
      {options.length === 0 ? null : (
        <div className="opts" role={quick ? 'listbox' : multiple ? 'group' : 'radiogroup'} aria-labelledby={label}>
          {options.map((text, n) => {
            const on = given.chosen.includes(text);
            return (
              <button key={text} type="button" className="opt on-line" data-option={n} {...(quick ? { role: 'option', 'aria-selected': false } : { role: multiple ? 'checkbox' : 'radio', 'aria-checked': on })} onClick={(event) => clicked(event, text)}>
                {quick ? null : <Mark on={on} multiple={multiple} />}
                <kbd>{n + 1}</kbd>
                <span className="t">{text}</span>
              </button>
            );
          })}
        </div>
      )}
      <div className="q-own">
        <textarea
          ref={field}
          rows={1}
          aria-labelledby={label}
          placeholder={options.length === 0 ? t('输入回答') : given.chosen.length > 0 && !quick ? t('补充说明（选填）') : t('或输入其他回答')}
          value={given.words}
          onChange={(event) => give(question, { chosen: givenTo(question).chosen, words: event.currentTarget.value })}
        />
        {quick ? (
          <button type="button" className="btn primary small" data-act="send" disabled={!ready} onClick={forward}>
            {t('发送')} <kbd>Enter</kbd>
          </button>
        ) : null}
      </div>
    </div>
  );

  return (
    // The buttons are pressed without taking the keys from the words.
    <div className={beside ? 'ask asking with-input' : 'ask asking'} role="group" aria-label={t('待回答')} ref={box} onKeyDown={keys} onMouseDown={(event) => (event.target as Element).closest('button') !== null && event.preventDefault()}>
      <div className="q-head">
        <Icon name="question" />
        <span>{several ? `${t('待回答')} · ${t('{n} 个问题', { n: questions.length })}` : nth > 1 ? `${t('待回答')} · ${t('本轮第 {n} 个问题', { n: nth })}` : t('待回答')}</span>
        <OfMember name={first.member} />
        <span className="spacer" />
        <Pager card={card} cards={cards} row={row} />
        {several ? null : (
          <button type="button" className="btn quiet small" data-act="skip" onClick={() => passOver(card)}>
            {t('跳过')} <kbd>Esc</kbd>
          </button>
        )}
        {beside ? null : <StopTurn />}
        <button type="button" className="icon q-fold" aria-expanded="true" aria-label={t('收起，稍后处理')} title={t('收起，稍后处理')} onClick={() => foldCard(card.id)}>
          <Icon name="down" />
        </button>
      </div>
      <div className="q-list">
        {questions.map((its, n) =>
          n === at ? (
            one
          ) : (
            <button key={its.question} type="button" className="q-line" onClick={() => goTo(its)}>
              <span className="q-n">{n + 1}</span>
              <span className="t">{its.text}</span>
              <span className={isAnswered(all[n]!) ? 'a' : 'a none'}>{isDone(all[n]!) ? givenWords(all[n]!) : t('未回答')}</span>
            </button>
          ),
        )}
      </div>
      {beside ? <p className="rule">{t('下方输入框中的文字将发送给 Agent，不作为回答。')}</p> : null}
      {quick ? null : (
        <div className="row">
          {several ? (
            <span className="pager">
              <button type="button" className="icon" data-act="before" aria-label={t('上一题')} title={`${t('上一题')} (←)`} disabled={at === 0} onClick={() => goBy(-1)}>
                <Icon name="left" />
              </button>
              <span className="rest" aria-live="polite">
                {t('{at} / {of}', { at: at + 1, of: questions.length })}
              </span>
              <button type="button" className="icon" data-act="after" aria-label={t('下一题')} title={`${t('下一题')} (→)`} disabled={at === questions.length - 1} onClick={() => goBy(1)}>
                <Icon name="right" />
              </button>
            </span>
          ) : null}
          <span className="spacer" />
          {!several ? null : given.skipped === true ? (
            <button type="button" className="btn quiet" data-act="unskip" onClick={() => give(question, { chosen: given.chosen, words: given.words })}>
              {t('取消跳过')}
            </button>
          ) : (
            <button type="button" className="btn quiet" data-act="skip" onClick={() => passOver(card)}>
              {t('跳过此题')} <kbd>Esc</kbd>
            </button>
          )}
          <button type="button" className="btn primary" data-act={ready || next === undefined ? 'send' : 'next'} disabled={!ready && next === undefined} title={ready || next !== undefined ? undefined : t('回答或跳过此题后可发送')} onClick={forward}>
            {ready ? (all.some(isAnswered) ? t('发送回答') : t('全部跳过')) : next === undefined ? t('发送回答') : next > at ? t('下一题|act') : t('前往第 {n} 题', { n: next + 1 })} <kbd>Enter</kbd>
          </button>
        </div>
      )}
    </div>
  );
}
