/**
 * All scheduled tasks together: which run in the next day and when, how each went on each of the last days, the days of
 * all under one another, and what their runs may use in a day. Why none runs by itself now stands over it.
 */

import { useMemo, useState, type CSSProperties, type ReactNode } from 'react';

import { taskName } from '@sccode/session/titles';

import { bench, type Schedules } from '../bench.ts';
import { formOf } from '../every.ts';
import { t } from '../i18n.ts';
import { Icon } from '../icons.tsx';
import { Part } from '../sections.tsx';
import { useMinute } from '../still.ts';
import { ahead, DAY, HOUR, marksOf, type Ahead } from '../taskahead.ts';
import { daysOf, dayWords } from '../taskdays.ts';
import { runWords } from '../taskrows.ts';
import type { Lasts } from '../taskruns.ts';
import { openTasks } from '../taskview.ts';
import { dayAndTime, soon } from '../when.ts';
import { localZone } from '../zones.ts';
import { Days } from './taskdots.tsx';
import type { Parts } from './tasklist.tsx';
import { DAYS, TasksPage, useHeld } from './taskparts.tsx';
import { whenWords } from './tasksays.tsx';
import { DayCap, Held, PauseAll } from './taskstogether.tsx';

type Schedule = Schedules[number];

/** Every so many hours of the day has a mark over the axis. */
const EVERY = 4;
/** So many rows stand there at first: what holds for all of them, under them, stays near. */
const FIRST = 12;

/** A list whose rows after the first few come on asking; one more is no longer than the line that would say so. */
function Few({ rows, children }: { readonly rows: readonly ReactNode[]; readonly children: (shown: readonly ReactNode[]) => ReactNode }) {
  const [whole, setWhole] = useState(false);
  const all = whole || rows.length <= FIRST + 1;
  return (
    <>
      {children(all ? rows : rows.slice(0, FIRST))}
      {all ? null : (
        <button type="button" className="part-way show-all" onClick={() => setWhole(true)}>
          <span>{t('显示全部 {n} 个', { n: rows.length })}</span>
          <Icon name="down" />
        </button>
      )}
    </>
  );
}

/** Which it is, and how often it runs. */
function Name({ schedule }: { readonly schedule: Schedule }) {
  const often = schedule.every.kind === 'once' ? t('一次') : whenWords({ every: formOf(schedule.every), timeZone: schedule.timeZone ?? localZone() });
  return (
    <div className="task-who">
      <button type="button" className="task-name" onClick={() => openTasks({ page: 'one', id: schedule.id })}>
        <span className="ell">{taskName(schedule)}</span>
      </button>
      <small className="task-often ell" title={often}>
        {often}
      </small>
    </div>
  );
}

function Next({ schedules, now }: { readonly schedules: readonly Ahead<Schedule>[]; readonly now: Date }) {
  const share = (time: number): number => Math.max(0, Math.min(100, ((time - now.getTime()) / DAY) * 100));
  const at = (time: number): string => `${String(share(time))}%`;
  const first = new Date(now);
  first.setHours(Math.floor(now.getHours() / EVERY) * EVERY, 0, 0, 0);
  const marks = Array.from({ length: DAY / HOUR / EVERY }, (_, n) => first.getTime() + (n + 1) * EVERY * HOUR);
  return (
    <Part name={t('接下来 24 小时')}>
      {schedules.length === 0 ? (
        <p className="part-none">{t('24 小时内没有运行')}</p>
      ) : (
        <Few
          rows={schedules.map((one) => {
            const next = soon(one.next, now);
            const { as, at: drawn } = marksOf(one.runs);
            return (
              <li key={one.id} data-ahead={one.id}>
                <Name schedule={one} />
                <span className={`task-axis ${as}`} aria-hidden="true">
                  {drawn.map(({ from, to }) => (to === undefined ? <i key={from} style={{ left: at(from) }} /> : <b key={from} style={{ left: at(from), width: `${String(share(to) - share(from))}%` }} />))}
                </span>
                <span className="task-when-next" title={`${next.left} · ${t('24 小时内 {n} 次', { n: one.runs.length })}`}>
                  {next.at}
                </span>
              </li>
            );
          })}
        >
          {(shown) => (
            <div className="task-ahead">
              <p className="task-hours" aria-hidden="true">
                {marks.map((mark) => (
                  <span key={mark} style={{ left: at(mark) }}>
                    {`${String(new Date(mark).getHours()).padStart(2, '0')}:00`}
                  </span>
                ))}
              </p>
              <ul aria-label={t('接下来 24 小时')}>{shown}</ul>
            </div>
          )}
        </Few>
      )}
    </Part>
  );
}

function Past({ parts, lasts, now }: { readonly parts: Parts; readonly lasts: Lasts; readonly now: Date }) {
  const first = new Date(now.getFullYear(), now.getMonth(), now.getDate() - DAYS + 1, 12);
  const counts = [
    [parts.needs.length, t('{n} 个需要处理', { n: parts.needs.length })],
    [parts.on.length, t('{n} 个已启用', { n: parts.on.length })],
    [parts.off.length, t('{n} 个已停用', { n: parts.off.length })],
  ] as const;
  const all = [...parts.needs, ...parts.on, ...parts.off];
  const days = useMemo(() => new Map(all.map((one) => [one.id, daysOf(lasts.days[one.id], one.created, now, DAYS)])), [parts, lasts, now]);
  return (
    <Part name={t('过去 {n} 天', { n: DAYS })} note={counts.flatMap(([n, words]) => (n === 0 ? [] : [words])).join(' · ')}>
      <Few
        rows={all.map((one) => {
          const last = lasts.of[one.id];
          const said = last === undefined ? undefined : runWords(last);
          const words = last === undefined || said === undefined ? t('尚未运行') : last.state === 'running' ? said.label : t('{when} {how}', { when: dayAndTime(last.due ?? last.at, now), how: said.label });
          return (
            <li key={one.id} data-past={one.id}>
              <Name schedule={one} />
              <Days days={days.get(one.id) ?? []} now={now} onDay={(day) => openTasks({ page: 'one', id: one.id, ...(day === undefined ? {} : { day }) })} />
              <small className="ell" title={said?.why === undefined ? words : `${words}${t('：')}${said.why}`}>
                {words}
              </small>
            </li>
          );
        })}
      >
        {(shown) => (
          <div className="task-past" style={{ '--count': DAYS } as CSSProperties}>
            <p className="task-days" aria-hidden="true">
              <span>{dayWords(`${String(first.getFullYear())}-${String(first.getMonth() + 1).padStart(2, '0')}-${String(first.getDate()).padStart(2, '0')}`, now).split(' ')[0]}</span>
              <span>{t('今天')}</span>
            </p>
            <ul aria-label={t('过去 {n} 天', { n: DAYS })}>{shown}</ul>
            <p className="task-key">
              {([['ok', t('已完成')], ['bad', t('失败')], ['missed', t('错过')]] as const).map(([mark, name]) => (
                <span key={mark}>
                  <i className={`task-day ${mark}`} aria-hidden="true" />
                  {name}
                </span>
              ))}
            </p>
          </div>
        )}
      </Few>
    </Part>
  );
}

export function Timetable({ parts, lasts }: { readonly parts: Parts; readonly lasts: Lasts | undefined }) {
  const held = useHeld();
  const unread = bench.use((now) => now.unread !== undefined);
  const many = parts.needs.length + parts.on.length + parts.off.length;
  const now = useMinute(many > 0);
  return (
    <TasksPage name={t('时间表')} side={held || parts.on.length + parts.needs.length === 0 ? null : <PauseAll small />}>
      <Held />
      {many === 0 ? (
        unread ? null : (
          <div className="page-none">
            <p>{t('暂无定时任务。')}</p>
            <button type="button" className="btn primary" data-act="new" onClick={() => openTasks({ page: 'form' })}>
              {t('新建任务')}
            </button>
            <small>{t('也可在会话中说明，例如「每天 9:00 运行测试」。')}</small>
          </div>
        )
      ) : lasts === undefined ? null : (
        <>
          {held ? null : <Next schedules={ahead([...parts.needs, ...parts.on], now)} now={now} />}
          <Past parts={parts} lasts={lasts} now={now} />
          <DayCap />
        </>
      )}
    </TasksPage>
  );
}
