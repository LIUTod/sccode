/**
 * The scheduled tasks as one table: a task a row, with how it ran on each of the last days under one another, and when it
 * runs next. Those whose last run needs the person stand first, with what happened and what can be done; those that are
 * off stand last. The goals are a page beside.
 */

import { useEffect, useMemo, useRef, useState, type CSSProperties, type MouseEvent, type ReactNode } from 'react';

import { bench, lateOf, type Schedules } from '../bench.ts';
import { Waiting } from '../controls.tsx';
import { everyWords } from '../every.ts';
import { t } from '../i18n.ts';
import { Icon } from '../icons.tsx';
import { Part } from '../sections.tsx';
import { useMinute } from '../still.ts';
import { actions, getState, useStore } from '../store.ts';
import { drafts, keepDraft } from '../taskdrafts.ts';
import { daysOf, dayWords } from '../taskdays.ts';
import { isOver, parted, runWords, type Run, type Stand } from '../taskrows.ts';
import { useLastRuns, type Lasts } from '../taskruns.ts';
import { openTasks } from '../taskview.ts';
import { amid, dayAndTime, dayName, soon } from '../when.ts';
import { folderName } from '../workbench.tsx';
import { Days } from './taskdots.tsx';
import { nameOf, TasksPage, useGoals, useHeld } from './taskparts.tsx';
import { DayCap, Held, PauseAll } from './taskstogether.tsx';

type Schedule = Schedules[number];

/** Since which day it is off: `今天起已停用`, `12-20 起已停用`. */
function offSince(paused: string, now: Date): string {
  const { name, date } = dayName(paused, now);
  return date === undefined ? t('{when} 起已停用', { when: name }) : t('{day}起已停用', { day: amid(name) });
}

/** So many days have a dot in a row. */
const DAYS = 14;
/** So many rows stand there at first: what holds for all of them, under them, stays near. */
const FIRST = 12;
/** From this many tasks on, a field to find one by. */
const MANY = 12;

/** The task whose page was opened: come back from it, the keys go on from its row. */
let left: string | undefined;

/** `went`: how it last went, for a wide page: on others the last of its days says it. `next`: when it runs next, and how soon; or what it is instead. `children`: what happened, and what can be done about it. */
function Row({ schedule, stand, says, went, lasts, now, next, children }: { readonly schedule: Schedule; readonly stand: Stand; readonly says: string; readonly went?: string | undefined; readonly lasts: Lasts; readonly now: Date; readonly next: ReactNode; readonly children?: ReactNode }) {
  const name = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    if (left === schedule.id) name.current?.focus();
  }, []);
  const open = (day?: string): void => {
    left = schedule.id;
    openTasks({ page: 'one', id: schedule.id, ...(day === undefined ? {} : { day }) });
  };
  const days = useMemo(() => daysOf(lasts.days[schedule.id], schedule.created, now, DAYS), [lasts, schedule, now]);
  return (
    <div className="task-line" data-schedule={schedule.id} data-stand={stand}>
      <button type="button" ref={name} className="task-name" onClick={() => open()}>
        <span className="ell">{nameOf(schedule)}</span>
      </button>
      <small className="task-of ell" title={went === undefined ? says : `${says} · ${went}`}>
        {says}
        {went === undefined ? null : <span className="task-went"> · {went}</span>}
      </small>
      <Days days={days} now={now} onDay={open} />
      {next}
      {children}
    </div>
  );
}

/** A new task begun before and not saved. */
function Unsaved() {
  const draft = drafts.use((now) => now.of['']);
  if (draft === undefined) return null;
  const about = draft.task.trim().split('\n')[0]!;
  return (
    <div className="task-draft" data-draft="">
      <span className="ell">{about === '' ? t('有未保存的新任务') : t('未保存的新任务：{task}', { task: about })}</span>
      <button type="button" className="link" onClick={() => openTasks({ page: 'form' })}>
        {t('继续填写')}
      </button>
      <button type="button" className="link quiet" onClick={() => keepDraft('', undefined)}>
        {t('放弃')}
      </button>
    </div>
  );
}

const New = () => (
  <button type="button" className="btn primary" data-act="new" onClick={() => openTasks({ page: 'form' })}>
    {t('新建任务')}
  </button>
);

export function TaskList({ schedules }: { readonly schedules: Schedules }) {
  const lasts = useLastRuns(DAYS);
  const held = useHeld();
  const unread = bench.use((now) => now.unread !== undefined);
  const projects = useStore((state) => state.projectViews);
  const now = useMinute(schedules.length > 0);
  const [query, setQuery] = useState('');
  const [whole, setWhole] = useState(false);
  /** Run again from here, each with the run that stood there then: they stay where they were pressed until the new one has ended. */
  const [again, setAgain] = useState<ReadonlyMap<string, string>>(new Map());
  // Only the rows that stand there when the list comes up: none drawn later takes the keys.
  useEffect(() => void (left = undefined), []);
  useEffect(() => {
    const goes = ([id, was]: readonly [string, string]): boolean => ((last) => last === undefined || last.at === was || last.state === 'running')(lasts?.of[id]);
    if (![...again].every(goes)) setAgain((had) => new Map([...had].filter(goes)));
  }, [lasts, again]);
  const word = query.trim().toLowerCase();
  const found = useMemo(() => (word === '' ? schedules : schedules.filter((one) => `${one.name ?? ''}\n${one.task}\n${one.project}`.toLowerCase().includes(word))), [schedules, word]);
  const parts = useMemo(() => parted(found, lasts?.of ?? {}, held, new Set(again.keys())), [found, lasts, held, again]);
  const late = lateOf(schedules);
  /** The row a button was pressed in with the keys: that button goes, or the row goes to another place, and the keys go on from it. */
  const acted = useRef<string | undefined>(undefined);
  useEffect(() => {
    if (acted.current !== undefined && document.activeElement === document.body) document.querySelector<HTMLElement>(`[data-schedule="${acted.current}"] .task-name`)?.focus({ preventScroll: true });
  }, [parts]);
  const press = (event: MouseEvent, id: string, act: (id: string) => Promise<void>): void => {
    acted.current = event.detail === 0 ? id : undefined;
    void act(id);
  };

  const run = async (id: string): Promise<void> => {
    setAgain((had) => new Map([...had, [id, lasts?.of[id]?.at ?? '']]));
    const answer = await actions.ask({ kind: 'run-schedule', schedule: id });
    if (!('error' in answer)) return;
    setAgain((had) => new Map([...had].filter(([one]) => one !== id)));
    actions.fail(t('未能运行任务'), answer.error);
  };
  const enable = async (id: string): Promise<void> => {
    const answer = await actions.ask({ kind: 'save-schedule', schedule: id, set: { paused: false } });
    actions.fail(t('未能更改任务'), 'error' in answer ? answer.error : undefined);
  };
  const when = (its: Run): string => dayAndTime(its.due ?? its.at, now);
  /** When it runs, in which project, and what else there is to say in a word or two. */
  const says = (one: Schedule, more?: string): string => [everyWords(one.every), folderName(one.project), more].filter((part) => part !== undefined).join(' · ');
  const nextOf = (one: Schedule): ReactNode => {
    const next = one.next === undefined ? undefined : soon(one.next, now);
    // All are paused, or this one has no more: nothing is said of a time.
    if (next === undefined) return <span className="task-next none">{isOver(one, held) ? t('不再运行') : t('已暂停')}</span>;
    return (
      <>
        <span className="task-next">{next.at}</span>
        <small className="task-soon">{next.left}</small>
      </>
    );
  };

  const needs = (one: Schedule, its: Lasts): ReactNode => {
    const last = its.of[one.id]!;
    const said = runWords(last, late(one.id));
    const running = last.state === 'running' || again.has(one.id);
    const gone = projects.find((project) => project.path === one.project)?.there === false;
    const words = running ? t('正在重新运行') : `${t('{when} {how}', { when: when(last), how: said.label })}${said.why === undefined ? '' : `${t('：')}${said.why}`}`;
    return (
      <Row schedule={one} stand="needs" says={says(one)} lasts={its} now={now} next={nextOf(one)}>
        <span className={said.bad === true && !running ? 'task-why bad' : 'task-why'} title={words}>
          {words}
        </span>
        <span className="task-does">
          {last.session === undefined || last.gone === true ? null : (
            <button type="button" className="btn quiet small" onClick={() => void actions.open(last.session!)}>
              {t('查看会话|run')}
            </button>
          )}
          {running ? null : gone ? (
            <button type="button" className="btn quiet small" data-act="edit" onClick={() => openTasks({ page: 'one', id: one.id })}>
              {t('更换项目')}
            </button>
          ) : (
            <button type="button" className="btn quiet small" data-act="run" onClick={(event) => press(event, one.id, run)}>
              {last.session === undefined ? t('立即运行') : t('重新运行')}
            </button>
          )}
        </span>
      </Row>
    );
  };
  const on = (one: Schedule, its: Lasts): ReactNode => {
    const last = its.of[one.id];
    const said = last === undefined ? undefined : runWords(last);
    if (last === undefined || said === undefined || last.state === 'running') return <Row schedule={one} stand="on" says={says(one, said?.label ?? t('尚未运行'))} lasts={its} now={now} next={nextOf(one)} />;
    const went = `${t('上次：{when} {how}', { when: when(last), how: said.label })}${said.why === undefined ? '' : `${t('，')}${said.why}`}`;
    return <Row schedule={one} stand="on" says={says(one)} went={went} lasts={its} now={now} next={nextOf(one)} />;
  };
  const off = (one: Schedule, its: Lasts): ReactNode => {
    const over = one.paused === undefined || isOver(one, held);
    const next = over ? (
      <span className="task-next none">{t('不再运行')}</span>
    ) : (
      <button type="button" className="btn quiet small task-on" data-act="enable" onClick={(event) => press(event, one.id, enable)}>
        {t('启用')}
      </button>
    );
    return <Row schedule={one} stand="off" says={says(one, over ? undefined : offSince(one.paused, now))} lasts={its} now={now} next={next} />;
  };

  if (schedules.length === 0)
    return (
      <TasksPage name={t('定时任务')}>
        <Unsaved />
        <Held />
        {unread ? null : (
          <div className="page-none">
            <p>{t('暂无定时任务。')}</p>
            <New />
            <small>{t('也可在会话中说明，例如「每天 9:00 运行测试」。')}</small>
          </div>
        )}
      </TasksPage>
    );
  const rows = lasts === undefined ? [] : [...parts.needs.map((one) => ({ id: one.id, row: () => needs(one, lasts) })), ...parts.on.map((one) => ({ id: one.id, row: () => on(one, lasts) })), ...parts.off.map((one) => ({ id: one.id, row: () => off(one, lasts) }))];
  // One more is no longer than the line that would say so.
  const shown = whole || rows.length <= FIRST + 1 ? rows : rows.slice(0, Math.max(FIRST, parts.needs.length));
  const counts = [
    [parts.needs.length, t('{n} 个需要处理', { n: parts.needs.length })],
    [parts.on.length, t('{n} 个已启用', { n: parts.on.length })],
    [parts.off.length, t('{n} 个已停用', { n: parts.off.length })],
  ] as const;
  const first = new Date(now.getFullYear(), now.getMonth(), now.getDate() - DAYS + 1, 12);
  return (
    <TasksPage
      name={t('定时任务')}
      side={
        <span className="task-acts">
          {held || parts.on.length === 0 ? null : <PauseAll />}
          <New />
        </span>
      }
    >
      <Unsaved />
      <Held />
      {schedules.length < MANY ? null : <input className="search" type="search" placeholder={t('搜索任务')} aria-label={t('搜索任务')} value={query} onChange={(event) => setQuery(event.target.value)} />}
      {lasts === undefined ? (
        <div className="late">
          <Waiting />
        </div>
      ) : found.length === 0 ? (
        <p className="part-none">{t('没有匹配的任务。')}</p>
      ) : (
        <div className="task-table" style={{ '--count': DAYS } as CSSProperties}>
          <div className="task-head">
            <span>{counts.flatMap(([n, words]) => (n === 0 ? [] : [words])).join(' · ')}</span>
            <span className="task-days">
              <span>{dayWords(`${String(first.getFullYear())}-${String(first.getMonth() + 1).padStart(2, '0')}-${String(first.getDate()).padStart(2, '0')}`, now).split(' ')[0]}</span>
              <span>{t('今天')}</span>
            </span>
            <span className="task-next">{t('下次运行')}</span>
          </div>
          <ul className="task-list" aria-label={t('定时任务')}>
            {shown.map(({ id, row }) => (
              <li key={id}>{row()}</li>
            ))}
          </ul>
          {shown.length === rows.length ? null : (
            <button type="button" className="part-way show-all" onClick={() => setWhole(true)}>
              <span>{t('显示全部 {n} 个', { n: rows.length })}</span>
              <Icon name="down" />
            </button>
          )}
        </div>
      )}
      <DayCap />
    </TasksPage>
  );
}

/** A session closed is not at work in the service: it is opened there first, without a tab. */
async function setGoal(session: string, state: 'active' | 'paused'): Promise<void> {
  if (getState().sessions[session] === undefined) await actions.ask({ kind: 'open', session });
  const answer = await actions.ask({ kind: 'goal', session, state });
  actions.fail(t('未能更改目标'), 'error' in answer ? answer.error : undefined);
}

export function GoalList() {
  const goals = useGoals();
  return (
    <TasksPage at="goals" name={t('目标|tasks')}>
      {goals.length === 0 ? (
        <div className="page-none">
          <p>{t('暂无未完成的目标。')}</p>
          <small>{t('在会话的输入框中输入 /goal 设定。')}</small>
        </div>
      ) : (
        <Part name={t('未完成')} count={goals.length}>
          <ul className="task-rows" data-group="goals">
            {goals.map((goal) => (
              <li key={goal.session}>
                <div className="task-row">
                  <span className="slot">
                    <i className={`dot ${goal.dot}`} />
                  </span>
                  <button type="button" className="task-name" onClick={() => void actions.open(goal.session)}>
                    <span className="ell">{goal.text}</span>
                    <small className="ell">{goal.facts.join(' · ')}</small>
                  </button>
                  <span className="task-does">
                    <button type="button" className="btn quiet small" onClick={() => void setGoal(goal.session, goal.act === 'pause' ? 'paused' : 'active')}>
                      {goal.act === 'pause' ? t('暂停') : t('继续')}
                    </button>
                  </span>
                </div>
              </li>
            ))}
          </ul>
        </Part>
      )}
    </TasksPage>
  );
}
