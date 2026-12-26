/**
 * When a scheduled task runs, as the small field at its word in the sentence: every day, on some days of the week, every
 * few hours, once, or by a calendar rule; in which time zone, and how late a missed run is still made. The next times,
 * worked out by the host, stand under it as it is changed.
 */

import { useEffect, useState, type FocusEvent, type KeyboardEvent } from 'react';

import { Choose } from '../choose.tsx';
import { Segmented } from '../controls.tsx';
import { everyOf, ruleFor, timeOf, WEEK, type EveryForm } from '../every.ts';
import { phrase, t } from '../i18n.ts';
import { causeOf } from '../problems.ts';
import { Field } from '../settings/parts.tsx';
import { actions } from '../store.ts';
import type { Draft } from '../taskdrafts.ts';
import { daysAhead } from '../taskrows.ts';
import { dayAndTime } from '../when.ts';
import { useZones, zoneName } from '../zones.ts';
import { isLeft } from './taskparts.tsx';

const KINDS: readonly { readonly value: EveryForm['kind']; readonly name: string }[] = [
  { value: 'day', name: phrase('每天') },
  { value: 'workdays', name: phrase('工作日') },
  { value: 'week', name: phrase('每周') },
  { value: 'hours', name: phrase('间隔') },
  { value: 'once', name: phrase('一次') },
  { value: 'rule', name: phrase('自定义') },
];
const HOURS = [1, 2, 3, 4, 6, 8, 12];
const LATE = [1, 3, 6, 12, 24, 48];
const inHours = (all: readonly number[]) => [...new Set(all)].sort((a, b) => a - b).map((n) => ({ value: String(n), name: hoursOf(n) }));
export const hoursOf = (n: number): string => t('{n} 小时', { n });

/** The next times of what is written, or why it cannot be used; `known` is undefined while it is not worked out. */
export interface Next {
  readonly times: readonly string[];
  readonly bad?: string;
}
type When = Pick<Draft, 'every' | 'timeZone'>;
const keyOf = ({ every, timeZone }: When): string | undefined => ((written) => (written === undefined ? undefined : `${timeZone} ${JSON.stringify(written)}`))(everyOf(every));

export async function askNext({ every, timeZone }: When): Promise<Next | undefined> {
  const written = everyOf(every);
  if (written === undefined) return undefined;
  const answer = await actions.ask({ kind: 'when-next', every: written, timeZone });
  return 'next' in answer ? { times: answer.next, ...(answer.bad === undefined ? {} : { bad: answer.bad }) } : undefined;
}
export function useNext(when: When): Next | undefined {
  const key = keyOf(when);
  const [found, setFound] = useState<{ readonly key: string; readonly next: Next } | undefined>();
  useEffect(() => {
    if (key === undefined) return;
    let live = true;
    void askNext(when).then((next) => live && next !== undefined && setFound({ key, next }));
    return () => {
      live = false;
    };
  }, [key]);
  return found?.key === key ? found?.next : undefined;
}

/** What is wrong with when it runs, by the part of it that is; none when it can be used. `over`: its only time has gone by. */
export function wrongWhen({ every }: When, next: Next | undefined): { readonly time?: string; readonly minute?: string; readonly days?: string; readonly rule?: string; readonly over?: string } {
  const said = (what: string, when: boolean, words: string) => (when ? { [what]: words } : {});
  return {
    ...said('time', every.kind !== 'hours' && every.kind !== 'rule' && timeOf(every.time) === undefined, t('填写时间，例如 09:00')),
    ...said('minute', every.kind === 'hours' && !(Number.isInteger(every.minute) && every.minute >= 0 && every.minute < 60), t('填写 0 至 59')),
    ...said('days', every.kind === 'week' && every.days.length === 0, t('至少选择一天')),
    ...(every.kind !== 'rule' ? {} : every.rule.trim() === '' ? { rule: t('填写日历规则') } : next?.bad === undefined ? {} : { rule: t('规则无法使用：{why}', { why: causeOf(next.bad) }) }),
    ...said('over', next !== undefined && next.bad === undefined && next.times.length === 0, t('此时间已过，不会运行')),
  };
}

/**
 * `put`: what is changed; `typing`: a field is being written in, and `done` follows when it is left, or `drop` when
 * Escape lets go of it. Enter closes the whole.
 */
export function When({ draft, next, put, done, drop, close }: { readonly draft: Draft; readonly next: Next | undefined; readonly put: (to: Partial<Draft>, typing?: boolean) => void; readonly done?: () => void; readonly drop?: () => void; readonly close: () => void }) {
  const { every } = draft;
  const zones = useZones(draft.timeZone);
  const wrong = wrongWhen(draft, next);
  const when = (to: Partial<EveryForm>, typing?: boolean): void => put({ every: { ...every, ...to } }, typing);
  const left = (event: FocusEvent<HTMLElement>): void => (isLeft(event) ? done?.() : undefined);
  /** Up and down move a time by a quarter of an hour. */
  const nudge = (event: KeyboardEvent): void => {
    const time = timeOf(every.time);
    const by = event.key === 'ArrowUp' ? 15 : event.key === 'ArrowDown' ? -15 : 0;
    if (by === 0 || time === undefined) return;
    event.preventDefault();
    const minutes = (Number(time.slice(0, 2)) * 60 + Number(time.slice(3)) + by + 1440) % 1440;
    when({ time: timeOf(`${String(Math.floor(minutes / 60))}:${String(minutes % 60).padStart(2, '0')}`)! }, true);
  };
  const keys = (event: KeyboardEvent): void => {
    if (event.key === 'Escape') drop?.();
    if (event.key !== 'Enter' || event.target instanceof HTMLButtonElement || event.nativeEvent.isComposing || Object.keys(wrong).length > 0) return;
    event.preventDefault();
    close();
  };
  const written = everyOf(every);
  const [first, ...after] = next?.times ?? [];
  return (
    <div className="task-when" onKeyDown={keys}>
      <Segmented label={t('运行时间')} options={KINDS.map(({ value, name }) => ({ value, name: t(name) }))} value={every.kind} onChange={(kind) => when({ kind, ...(kind === 'rule' && every.rule === '' && written !== undefined ? { rule: ruleFor(written) } : {}) })} />
      {every.kind === 'week' ? (
        <Field group label={t('星期')} wrong={wrong.days}>
          <div className="week-days">
            {WEEK.map((name, index) => {
              const on = every.days.includes(index + 1);
              return (
                <button key={name} type="button" className="btn quiet small" aria-pressed={on} onClick={() => when({ days: on ? every.days.filter((one) => one !== index + 1) : [...every.days, index + 1] })}>
                  {t(name)}
                </button>
              );
            })}
          </div>
        </Field>
      ) : null}
      {every.kind === 'rule' ? (
        <Field label={t('日历规则')} wrong={wrong.rule} hint={t('使用 RFC 5545 格式。每月 1 日 9:00：FREQ=MONTHLY;BYMONTHDAY=1;BYHOUR=9;BYMINUTE=0。可用 INTERVAL、BYDAY、COUNT、UNTIL。')}>
          <input type="text" className="mono" value={every.rule} spellCheck={false} onChange={(event) => when({ rule: event.target.value }, true)} onBlur={left} />
        </Field>
      ) : (
        <div className="task-pair">
          {every.kind === 'hours' ? (
            <>
              <Field group label={t('每隔')}>
                <Choose label={t('每隔')} value={String(every.hours)} options={inHours([...HOURS, every.hours])} onChange={(hours) => when({ hours: Number(hours) })} />
              </Field>
              <Field label={t('第几分')} wrong={wrong.minute}>
                <input type="text" inputMode="numeric" value={Number.isNaN(every.minute) ? '' : String(every.minute)} onChange={(event) => when({ minute: /^\d{1,2}$/.test(event.target.value.trim()) ? Number(event.target.value) : Number.NaN }, true)} onBlur={left} />
              </Field>
            </>
          ) : (
            <>
              {every.kind === 'once' ? (
                <Field group label={t('日期')}>
                  <Choose label={t('日期')} value={every.date} options={daysAhead(new Date(), every.date)} onChange={(date) => when({ date })} />
                </Field>
              ) : null}
              <Field label={t('时间')} wrong={wrong.time}>
                <input
                  type="text"
                  inputMode="numeric"
                  value={every.time}
                  spellCheck={false}
                  onFocus={(event) => event.currentTarget.select()}
                  onChange={(event) => when({ time: event.target.value }, true)}
                  onKeyDown={nudge}
                  onBlur={(event) => {
                    if (isLeft(event)) when({ time: timeOf(every.time) ?? every.time }, true);
                    left(event);
                  }}
                />
              </Field>
            </>
          )}
        </div>
      )}
      <p className={wrong.over === undefined ? 'task-next-times' : 'task-next-times wrong'} aria-live="polite">
        {wrong.over ?? (first === undefined ? '\u00a0' : `${t('下一次：')}${dayAndTime(first)}${after.length === 0 ? '' : t('，之后 {times}', { times: after.map((one) => dayAndTime(one)).join(t('、')) })}`)}
      </p>
      <div className="task-seldom">
        <span>{t('时区')}</span>
        <Choose label={t('时区')} value={draft.timeZone} shown={zoneName(draft.timeZone)} options={zones} onChange={(timeZone) => put({ timeZone })} />
        <span>{t('错过后的补做时限')}</span>
        <Choose label={t('错过后的补做时限')} value={draft.lateHours} options={inHours([...LATE, Number(draft.lateHours)])} onChange={(lateHours) => put({ lateHours })} />
        <small>{t('电脑休眠或 sccode 未运行时会错过，只补做最近一次。')}</small>
      </div>
    </div>
  );
}
