/**
 * What holds for the scheduled tasks together, in their list: all paused and going on with one key, and the tokens their
 * runs may spend in a day, beside what they spent today.
 */

import { useEffect, useState } from 'react';

import { bench } from '../bench.ts';
import { t } from '../i18n.ts';
import { HANDOFF, tokens } from '../meters.ts';
import { Part } from '../sections.tsx';
import { Field } from '../settings/parts.tsx';
import { actions } from '../store.ts';
import { grouped } from '../taskdrafts.ts';
import { amountOf } from '../taskrows.ts';
import { dayAndTime } from '../when.ts';

async function setTogether(what: string, change: { readonly paused?: boolean; readonly cap?: number | null }): Promise<boolean> {
  const answer = await actions.ask({ kind: 'all-schedules', ...change });
  actions.fail(what, 'error' in answer ? answer.error : undefined);
  if ('together' in answer) bench.set({ together: answer.together });
  return 'together' in answer;
}

/** The key that pauses all of them, or lets them go on. */
export function PauseAll() {
  const paused = bench.use((now) => now.together.paused !== undefined);
  const [busy, setBusy] = useState(false);
  return (
    <button
      type="button"
      className="btn quiet small"
      data-act="pause-all"
      disabled={busy}
      onClick={() => {
        setBusy(true);
        void setTogether(paused ? t('未能继续定时任务') : t('未能暂停定时任务'), { paused: !paused }).finally(() => setBusy(false));
      }}
    >
      {paused ? t('全部继续') : t('全部暂停')}
    </button>
  );
}

/** Why none runs by itself now, over the list, with the way to go on; nothing while they do. */
export function Held() {
  const { paused, problem } = bench.use((now) => now.together);
  if (paused === undefined && problem === undefined) return null;
  return (
    <div className="all-held" role="status">
      <i className={`dot ${problem === undefined ? 'hold' : 'bad'}`} />
      <span className="set-name" title={problem}>
        <span>{problem === undefined ? t('全部定时任务已暂停') : t('设置文件 settings.json 无法使用')}</span>
        <small>{problem === undefined ? t('{when} 起已暂停；继续后不补做错过的运行。', { when: dayAndTime(paused!) }) : t('修复前不按时运行。')}</small>
      </span>
      {problem === undefined ? <PauseAll /> : null}
    </div>
  );
}

/** The tokens the runs may spend in a day: typed as a person types a number, none when empty; set with Enter or the key. */
export function DayCap() {
  const { cap, spent, problem } = bench.use((now) => now.together);
  const set = cap === undefined ? '' : grouped(cap);
  const [typed, setTyped] = useState(set);
  const [busy, setBusy] = useState(false);
  // Changed elsewhere (another window): what is set, not what was typed before.
  useEffect(() => setTyped(set), [set]);
  const amount = amountOf(typed);
  const none = typed.trim() === '';
  const wrong = !none && amount === undefined;
  const changed = none ? cap !== undefined : amount !== cap;
  const over = cap !== undefined && spent >= cap;
  if (problem !== undefined) return null;
  return (
    <Part name={t('每日上限')}>
      <form
        className="day-cap"
        onSubmit={(event) => {
          event.preventDefault();
          if (wrong || !changed || busy) return;
          setBusy(true);
          void setTogether(t('未能更改每日上限'), { cap: none ? null : amount! }).finally(() => setBusy(false));
        }}
      >
        <Field
          label={t('按时运行的任务每天最多使用的 token')}
          wrong={wrong ? t('填写 token 数，例如 1,000,000') : undefined}
          hint={<span className={over ? 'warn' : undefined}>{over ? t('今天已用 {n}，已达到上限；今天之后的任务不运行', { n: tokens(spent) }) : t('今天已用 {n}', { n: tokens(spent) })}</span>}
          side={
            <button type="submit" className="btn quiet" data-act="set-cap" disabled={wrong || !changed || busy}>
              {t('设定')}
            </button>
          }
        >
          <input
            id="day-cap"
            type="text"
            inputMode="numeric"
            spellCheck={false}
            autoComplete="off"
            placeholder={t('不限')}
            value={typed}
            aria-invalid={wrong}
            onChange={(event) => setTyped(event.target.value)}
            onKeyDown={(event) => {
              // Taken back first; the window closes with the next one.
              if (event.key !== 'Escape' || !changed) return;
              event.stopPropagation();
              setTyped(set);
            }}
          />
        </Field>
        {cap === undefined ? null : (
          <div className={`meter thin${spent >= cap * HANDOFF ? ' warn' : ''}`}>
            <i style={{ width: `${String(Math.min(100, (spent / cap) * 100))}%` }} />
          </div>
        )}
      </form>
    </Part>
  );
}
