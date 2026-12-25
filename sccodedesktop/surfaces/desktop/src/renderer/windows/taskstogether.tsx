/**
 * What holds for the scheduled tasks together, in their list: all paused and going on with one key, and what their runs
 * spent today with what they may spend in a day.
 */

import { useState } from 'react';

import { bench } from '../bench.ts';
import { t } from '../i18n.ts';
import { HANDOFF, tokens } from '../meters.ts';
import { Sentence, useChanges } from '../sentence.tsx';
import { actions } from '../store.ts';
import { budgetWords, grouped, isRound } from '../taskdrafts.ts';
import { amountOf } from '../taskrows.ts';
import { dayAndTime } from '../when.ts';

/** Answers why it could not be changed. */
async function setTogether(change: { readonly paused?: boolean; readonly cap?: number | null }): Promise<string | undefined> {
  const answer = await actions.ask({ kind: 'all-schedules', ...change });
  if ('together' in answer) bench.set({ together: answer.together });
  return 'error' in answer ? answer.error : undefined;
}

/** The key that pauses all of them, or lets them go on. `small`: beside words of that size, not beside another key. */
export function PauseAll({ small = false }: { readonly small?: boolean }) {
  const paused = bench.use((now) => now.together.paused !== undefined);
  const [busy, setBusy] = useState(false);
  return (
    <button
      type="button"
      className={small ? 'btn quiet small' : 'btn quiet'}
      data-act="pause-all"
      disabled={busy}
      onClick={() => {
        setBusy(true);
        void setTogether({ paused: !paused })
          .then((why) => actions.fail(paused ? t('未能继续定时任务') : t('未能暂停定时任务'), why))
          .finally(() => setBusy(false));
      }}
    >
      {paused ? t('全部继续') : t('全部暂停')}
    </button>
  );
}

/** Why none runs by itself now, over the list, with the way to go on; nothing while they do. */
export function Held() {
  const { paused, problem: settings } = bench.use((now) => now.together);
  // The file they are kept in: what is listed then is how they were.
  const unread = bench.use((now) => now.unread);
  const problem = settings ?? unread;
  if (paused === undefined && problem === undefined) return null;
  return (
    <div className="all-held" role="status">
      <i className={`dot ${problem === undefined ? 'hold' : 'bad'}`} />
      <span className="set-name" title={problem}>
        <span>{problem === undefined ? t('全部定时任务已暂停') : settings === undefined ? t('任务文件 schedules.json 无法使用') : t('设置文件 settings.json 无法使用')}</span>
        <small>{problem === undefined ? t('{when} 起已暂停；继续后不补做错过的运行。', { when: dayAndTime(paused!) }) : t('修复前不按时运行。')}</small>
      </span>
      {problem === undefined ? <PauseAll small /> : null}
    </div>
  );
}

const capWords = (cap: number | undefined): string => (cap === undefined ? t('不限|cap') : budgetWords(cap));

/** What the runs spent today, and what they may in a day: that word is changed where it stands, none when it is empty. */
export function DayCap() {
  const { cap, spent, problem } = bench.use((now) => now.together);
  const changes = useChanges();
  if (problem !== undefined) return null;
  const over = cap !== undefined && spent >= cap;
  const set = (to: number | undefined): void =>
    void changes.change({ word: 'cap', label: t('每日上限'), was: capWords(cap), now: capWords(to), back: () => setTogether({ cap: cap ?? null }) }, () => setTogether({ cap: to ?? null }));
  return (
    <div className={over ? 'day-cap over' : 'day-cap'}>
      <Sentence
        label={t('每日上限')}
        text={over ? t('今天已用 {spent}，已达到每日上限{cap}；今天之后的任务不运行。') : t('今天已用 {spent}，每日上限{cap}。')}
        words={{
          // As exact as the cap beside it.
          spent: t('{n} token', { n: cap === undefined || isRound(cap) ? tokens(spent) : grouped(spent) }),
          cap: {
            label: t('按时运行的任务每天最多使用的 token'),
            shown: capWords(cap),
            typed: cap === undefined ? '' : grouped(cap),
            placeholder: t('不限'),
            hint: t('留空为不限。'),
            refuse: (typed) => (typed.trim() !== '' && amountOf(typed) === undefined ? t('填写 token 数，例如 1,000,000') : undefined),
            onChange: (typed) => set(amountOf(typed)),
          },
        }}
        changes={changes}
      />
      {cap === undefined ? null : (
        <div className={`meter thin${spent >= cap * HANDOFF ? ' warn' : ''}`}>
          <i style={{ width: `${String(Math.min(100, (spent / cap) * 100))}%` }} />
        </div>
      )}
    </div>
  );
}
