/**
 * The scheduled tasks, each in the one part it belongs to: those whose last run needs the person, with what happened and
 * what can be done; those that run, with when next and how it went last; those that do not. The goals are a page beside.
 */

import { useEffect, useMemo, useRef, useState, type MouseEvent, type ReactNode } from 'react';

import { bench, lateOf, type Schedules } from '../bench.ts';
import { Waiting } from '../controls.tsx';
import { everyWords } from '../every.ts';
import { t } from '../i18n.ts';
import { Icon } from '../icons.tsx';
import { Part } from '../sections.tsx';
import { useMinute } from '../still.ts';
import { actions, getState, useStore } from '../store.ts';
import { drafts, keepDraft } from '../taskdrafts.ts';
import { isOver, parted, runWords, type Run, type Stand } from '../taskrows.ts';
import { useLastRuns } from '../taskruns.ts';
import { openTasks } from '../taskview.ts';
import { dayAndTime, soon } from '../when.ts';
import { FirstRows } from '../windowed.tsx';
import { folderName } from '../workbench.tsx';
import { nameOf, TasksPage, useGoals, useHeld } from './taskparts.tsx';
import { DayCap, Held, PauseAll } from './taskstogether.tsx';

type Schedule = Schedules[number];

/** The height of a row (`.task-row`). */
const ROW = 56;
/** So many of a part's rows stand there at first: the parts after it stay near. */
const FIRST: Readonly<Record<Stand, number>> = { needs: 5, on: 8, off: 5 };
/** From this many tasks on, a field to find one by. */
const MANY = 12;

/** The task whose page was opened: come back from it, the keys go on from its row. */
let left: string | undefined;

/** `dot`: how the last run went; none: it has not run. */
function Row({ schedule, dot = 'none', paused = false, words, bad = false, children }: { readonly schedule: Schedule; readonly dot?: string | undefined; readonly paused?: boolean; readonly words: string; readonly bad?: boolean; readonly children?: ReactNode }) {
  const name = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    if (left === schedule.id) name.current?.focus();
  }, []);
  return (
    <div className="task-row" data-schedule={schedule.id}>
      <span className="slot">{paused ? <Icon name="pause" /> : <i className={`dot ${dot}`} />}</span>
      <button
        type="button"
        ref={name}
        className="task-name"
        onClick={() => {
          left = schedule.id;
          openTasks({ page: 'one', id: schedule.id });
        }}
      >
        <span className="ell">{nameOf(schedule)}</span>
        <small className={bad ? 'ell bad' : 'ell'} title={words}>
          {words}
        </small>
      </button>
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
  const lasts = useLastRuns();
  const held = useHeld();
  const projects = useStore((state) => state.projectViews);
  const now = useMinute(schedules.length > 0);
  const [query, setQuery] = useState('');
  /** Run again from here, each with the run that stood there then: they stay where they were pressed until the new one has ended. */
  const [again, setAgain] = useState<ReadonlyMap<string, string>>(new Map());
  // Only the rows that stand there when the list comes up: none drawn later takes the keys.
  useEffect(() => void (left = undefined), []);
  useEffect(() => {
    const goes = ([id, was]: readonly [string, string]): boolean => ((last) => last === undefined || last.at === was || last.state === 'running')(lasts?.[id]);
    if (![...again].every(goes)) setAgain((had) => new Map([...had].filter(goes)));
  }, [lasts, again]);
  const word = query.trim().toLowerCase();
  const found = useMemo(() => (word === '' ? schedules : schedules.filter((one) => `${one.name ?? ''}\n${one.task}\n${one.project}`.toLowerCase().includes(word))), [schedules, word]);
  const parts = useMemo(() => {
    const { needs, on, off } = parted(found, lasts ?? {}, held, new Set(again.keys()));
    const keyed = (all: readonly Schedule[]) => all.map((one) => ({ key: one.id, one }));
    return { needs: keyed(needs), on: keyed(on), off: keyed(off) };
  }, [found, lasts, held, again]);
  const late = lateOf(schedules);
  /** The row a button was pressed in with the keys: that button goes, or the row goes to another part, and the keys go on from it. */
  const acted = useRef<string | undefined>(undefined);
  useEffect(() => {
    if (acted.current !== undefined && document.activeElement === document.body) document.querySelector<HTMLElement>(`[data-schedule="${acted.current}"] .task-name`)?.focus({ preventScroll: true });
  }, [parts]);
  const press = (event: MouseEvent, id: string, act: (id: string) => Promise<void>): void => {
    acted.current = event.detail === 0 ? id : undefined;
    void act(id);
  };

  const run = async (id: string): Promise<void> => {
    setAgain((had) => new Map([...had, [id, lasts?.[id]?.at ?? '']]));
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

  const needs = (one: Schedule): ReactNode => {
    const last = lasts![one.id]!;
    const said = runWords(last, late(one.id));
    const running = last.state === 'running' || again.has(one.id);
    const gone = projects.find((project) => project.path === one.project)?.there === false;
    return (
      <Row schedule={one} dot={said.dot} bad={said.bad === true} words={running ? t('正在重新运行') : `${t('{when} {how}', { when: when(last), how: said.label })}${said.why === undefined ? '' : `${t('：')}${said.why}`}`}>
        <span className="task-does">
          {last.session === undefined ? null : (
            <button type="button" className="btn quiet small" onClick={() => void actions.open(last.session!)}>
              {t('查看会话|run')}
            </button>
          )}
          {running ? null : gone ? (
            <button type="button" className="btn quiet small" data-act="edit" onClick={() => openTasks({ page: 'form', id: one.id })}>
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
  const on = (one: Schedule): ReactNode => {
    const last = lasts![one.id];
    const said = last === undefined ? undefined : runWords(last);
    const next = one.next === undefined ? undefined : soon(one.next, now);
    const went = last === undefined || said === undefined ? t('尚未运行') : last.state === 'running' ? said.label : `${t('上次：{when} {how}', { when: when(last), how: said.label })}${said.why === undefined ? '' : `${t('，')}${said.why}`}`;
    return (
      <Row schedule={one} dot={said?.dot} words={[everyWords(one.every), went, folderName(one.project)].join(' · ')}>
        <span className="time">
          {next === undefined ? (
            t('已暂停')
          ) : (
            <>
              {next.at}
              <small>{next.left}</small>
            </>
          )}
        </span>
      </Row>
    );
  };
  const off = (one: Schedule): ReactNode => (
    <Row schedule={one} paused={one.paused !== undefined && !isOver(one, held)} words={[everyWords(one.every), folderName(one.project)].join(' · ')}>
      {one.paused === undefined || isOver(one, held) ? (
        <span className="time">{t('不再运行')}</span>
      ) : (
        <span className="task-does">
          <button type="button" className="btn quiet small" data-act="enable" onClick={(event) => press(event, one.id, enable)}>
            {t('启用')}
          </button>
        </span>
      )}
    </Row>
  );

  if (schedules.length === 0)
    return (
      <TasksPage name={t('定时任务')}>
        <Unsaved />
        <Held />
        <div className="page-none">
          <p>{t('暂无定时任务。')}</p>
          <New />
          <small>{t('也可在会话中说明，例如「每天 9:00 运行测试」。')}</small>
        </div>
      </TasksPage>
    );
  return (
    <TasksPage name={t('定时任务')} side={<New />}>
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
        <>
          {parts.needs.length === 0 ? null : (
            <Part name={t('需要处理')} count={parts.needs.length}>
              <FirstRows key={word} items={parts.needs} first={FIRST.needs} height={ROW} label={t('需要处理')} className="task-rows">
                {({ one }) => needs(one)}
              </FirstRows>
            </Part>
          )}
          {parts.on.length === 0 ? null : (
            <Part name={t('已启用|tasks')} count={parts.on.length} side={held ? undefined : <PauseAll />}>
              <FirstRows key={word} items={parts.on} first={FIRST.on} height={ROW} label={t('已启用|tasks')} className="task-rows">
                {({ one }) => on(one)}
              </FirstRows>
            </Part>
          )}
          {parts.off.length === 0 ? null : (
            <Part name={t('已停用|tasks')} count={parts.off.length}>
              <FirstRows key={word} items={parts.off} first={FIRST.off} height={ROW} label={t('已停用|tasks')} className="task-rows">
                {({ one }) => off(one)}
              </FirstRows>
            </Part>
          )}
        </>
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
