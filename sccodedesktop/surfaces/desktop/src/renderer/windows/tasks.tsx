/**
 * The tasks' window: what runs by itself and the goals being worked on in one list down the left (`tasklist.tsx`); at
 * the right the one that is chosen, with what holds for it, changed where it stands, and its runs (`onetask.tsx`), a
 * goal (`goalpage.tsx`), a new task (`taskform.tsx`), or all of them together (`timetable.tsx`). Where there is no room
 * for both, the list, then the one. Which page is shown is `taskview.ts`'s, so other places open it too.
 */

import { useEffect, useMemo, useRef } from 'react';

import { bench } from '../bench.ts';
import { t } from '../i18n.ts';
import { HeadAdd, keysLost } from '../sections.tsx';
import { parted } from '../taskrows.ts';
import { useLastRuns } from '../taskruns.ts';
import { openTasks, taskView } from '../taskview.ts';
import { GoalPage } from './goalpage.tsx';
import { OneTask } from './onetask.tsx';
import { TaskForm } from './taskform.tsx';
import { TaskList } from './tasklist.tsx';
import { again, DAYS, useGoals, useHeld } from './taskparts.tsx';
import { Timetable } from './timetable.tsx';

/** In the window's head: a new task. */
export function TasksHead() {
  const on = taskView.use((now) => now.at.page === 'form');
  return (
    <span className="head-acts">
      <HeadAdd name={t('新建任务')} act="new" on={on} onPress={() => openTasks({ page: 'form' })} />
    </span>
  );
}

export function Tasks() {
  const at = taskView.use((now) => now.at);
  const schedules = bench.use((now) => now.schedules);
  const goals = useGoals();
  const lasts = useLastRuns(DAYS);
  const held = useHeld();
  const under = again.use((now) => now.of);
  const parts = useMemo(() => parted(schedules, lasts?.of ?? {}, held, new Set(under.keys())), [schedules, lasts, held, under]);
  useEffect(() => {
    const goes = ([id, was]: readonly [string, string]): boolean => ((last) => last === undefined || last.at === was || last.state === 'running')(lasts?.of[id]);
    if (lasts !== undefined && ![...under].every(goes)) again.set({ of: new Map([...under].filter(goes)) });
  }, [lasts, under]);

  // One taken away meanwhile (by the agent, in another window), or a goal that was reached: all of them.
  const one = at.page === 'one' ? schedules.find((schedule) => schedule.id === at.id) : undefined;
  const goal = at.page === 'goal' ? goals.find((each) => each.session === at.session) : undefined;
  const on = one?.id ?? goal?.session ?? (at.page === 'form' ? 'form' : 'all');
  const inside = on !== 'all' || at.page === 'all';
  const box = useRef<HTMLDivElement>(null);
  const was = useRef(on);
  // Back in the list, the keys go on from the row of the one that was shown; and on the page that came over the list, in it.
  useEffect(() => {
    const from = was.current;
    was.current = on;
    if (inside) {
      if (keysLost()) box.current?.querySelector<HTMLElement>('.sectioned-page')?.focus({ preventScroll: true });
      return;
    }
    const frame = requestAnimationFrame(() => {
      const side = box.current?.firstElementChild;
      if (side?.checkVisibility() === true && !side.contains(document.activeElement)) side.querySelector<HTMLElement>(`[data-pick="${from}"]`)?.focus({ preventScroll: true });
    });
    return () => cancelAnimationFrame(frame);
  }, [on, inside]);
  return (
    <div className={inside ? 'ext in' : 'ext'} ref={box}>
      <TaskList on={on} parts={parts} goals={goals} lasts={lasts} />
      <section className="ext-main">
        {one !== undefined ? (
          <OneTask key={`${one.id} ${at.page === 'one' ? (at.day ?? '') : ''}`} schedule={one} day={at.page === 'one' ? at.day : undefined} last={parts.needs.includes(one) ? lasts?.of[one.id] : undefined} />
        ) : goal !== undefined ? (
          <GoalPage key={goal.session} goal={goal} />
        ) : at.page === 'form' ? (
          <TaskForm />
        ) : (
          <Timetable parts={parts} lasts={lasts} />
        )}
      </section>
    </div>
  );
}
