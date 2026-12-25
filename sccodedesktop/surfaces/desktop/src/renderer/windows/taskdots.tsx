/**
 * The last days of a scheduled task as dots, a day to each, today at the end: green where its runs went well, larger and
 * red where one failed, a ring where one was missed, a speck where there was nothing to run. In the list the days of all
 * tasks stand under one another; on a task's own page each day is pressed for its runs.
 */

import { useRef, type KeyboardEvent, type MouseEvent } from 'react';

import { t } from '../i18n.ts';
import { countWords, dayTold, dayWords, type Day, type Mark } from '../taskdays.ts';

/** From one day to the next, and the largest dot there is: the first and the last touch the ends of the row (`--days` in `tasks.css`). */
const STEP = 14;
const MOST = 9;
/** Those a narrow page shows of a task's own (`.month` in `tasks.css`). */
const FEW = 14;
/** An odd number of pixels across, as the largest is: each stands on whole ones, sharp on a screen of plain density. */
const RADIUS: Readonly<Partial<Record<Mark, number>>> = { ok: 3.5, still: 3.5, bad: 4.5, hold: 4.5, missed: 3.75, idle: 1.5 };
const DRAWN = Object.keys(RADIUS) as readonly Mark[];

/** All dots of one kind as one path: a row is a few marks, however many days it has. */
function pathOf(days: readonly Day[], mark: Mark): string {
  const r = RADIUS[mark]!;
  return days.map((day, at) => (day.mark === mark ? `M${String(MOST / 2 + at * STEP - r)} ${String(MOST / 2)}a${String(r)} ${String(r)} 0 1 0 ${String(2 * r)} 0a${String(r)} ${String(r)} 0 1 0 ${String(-2 * r)} 0` : '')).join('');
}

/** The days of a row of the list. `onDay`: one of them was pressed; the keys have them on the task's page. */
export function Days({ days, now, onDay }: { readonly days: readonly Day[]; readonly now: Date; readonly onDay: (day: string | undefined) => void }) {
  const said = countWords(days);
  const width = MOST + (days.length - 1) * STEP;
  const under = (event: MouseEvent): Day => days[Math.max(0, Math.min(days.length - 1, Math.round((event.clientX - event.currentTarget.getBoundingClientRect().left - MOST / 2) / STEP)))]!;
  const running = days.findIndex((day) => day.mark === 'running');
  return (
    <span
      className="days"
      role="img"
      aria-label={`${t('近 {n} 天', { n: days.length })}${t('：')}${said === '' ? t('没有运行') : said}`}
      onPointerMove={(event) => {
        const day = under(event);
        event.currentTarget.title = day.mark === 'none' ? '' : dayTold(day, now);
      }}
      onClick={(event) => {
        const day = under(event);
        onDay(day.counts === undefined ? undefined : day.day);
      }}
    >
      <svg width={width} height={MOST} viewBox={`0 0 ${String(width)} ${String(MOST)}`} aria-hidden="true">
        {DRAWN.map((mark) => {
          const path = pathOf(days, mark);
          return path === '' ? null : <path key={mark} className={mark} d={path} />;
        })}
      </svg>
      {running < 0 ? null : <i className="dot running" style={{ left: running * STEP - 1 }} />}
    </span>
  );
}

/** The days of one task, each pressed for its runs: one stop for Tab, the arrows go along those that have some. */
export function Month({ days, now, value, onChange }: { readonly days: readonly Day[]; readonly now: Date; readonly value: string | undefined; readonly onChange: (day: string | undefined) => void }) {
  const box = useRef<HTMLDivElement>(null);
  const ran = days.filter((day) => day.counts !== undefined);
  const stop = value ?? ran.at(-1)?.day;
  const move = (event: KeyboardEvent): void => {
    const buttons = [...(box.current?.querySelectorAll<HTMLElement>('button') ?? [])];
    const at = buttons.indexOf(document.activeElement as HTMLElement);
    const to = { ArrowLeft: at - 1, ArrowRight: at + 1, Home: 0, End: buttons.length - 1 }[event.key];
    if (to === undefined || at < 0) return;
    event.preventDefault();
    buttons[Math.max(0, Math.min(to, buttons.length - 1))]!.focus();
  };
  const from = (many: number): string => ((day) => (day === undefined ? '' : dayWords(day.day, now).split(' ')[0]!))(days.at(-many));
  return (
    <>
    <div className="month" role="group" aria-label={t('近 {n} 天', { n: days.length })} ref={box} onKeyDown={move}>
      {days.map((day) =>
        day.counts === undefined ? (
          <span key={day.day} title={day.mark === 'none' ? undefined : dayTold(day, now)}>
            {day.mark === 'none' ? null : <i className="task-day idle" />}
          </span>
        ) : (
          <button key={day.day} type="button" data-day={day.day} tabIndex={day.day === stop ? 0 : -1} aria-pressed={day.day === value} aria-label={dayTold(day, now)} title={dayTold(day, now)} onClick={() => onChange(day.day === value ? undefined : day.day)}>
            <i className={day.mark === 'running' ? 'dot running' : `task-day ${day.mark}`} />
          </button>
        ),
      )}
    </div>
    {/* A narrow page has the last fourteen. */}
    <p className="month-ends" aria-hidden="true">
      <span className="all">{from(days.length)}</span>
      <span className="few">{from(FEW)}</span>
      <span>{t('今天')}</span>
    </p>
    </>
  );
}
