/**
 * The scheduled tasks and the goals in one list: all of them together first, then what needs the person, whichever of
 * the two it is, then the tasks by when they run next, those that are off last, and the goals. Under it, a new task
 * begun before and not saved.
 */

import { useState, type ReactNode } from 'react';

import { taskName } from '@sccode/session/titles';

import { bench, type Schedules } from '../bench.ts';
import { Waiting } from '../controls.tsx';
import { sentences, t } from '../i18n.ts';
import { Icon } from '../icons.tsx';
import { FindField } from '../sections.tsx';
import { useMinute } from '../still.ts';
import { ahead } from '../taskahead.ts';
import { drafts, keepDraft } from '../taskdrafts.ts';
import { isOver, runWords, type GoalRow, type Stand } from '../taskrows.ts';
import type { Lasts } from '../taskruns.ts';
import { openTasks } from '../taskview.ts';
import { amid, dayName, soon } from '../when.ts';
import { projectName } from '../foldername.ts';
import { byArrows } from './byarrows.ts';
import { Cap, Row } from './extendparts.tsx';
import { again, useHeld } from './taskparts.tsx';

type Schedule = Schedules[number];
export type Parts = Readonly<Record<Stand, readonly Schedule[]>>;

/** From this many tasks on, a field to find one by. */
const MANY = 12;

/** A dot is for what is at work, waits for the person or went wrong; of any other the words say how it stands. */
const Mark = ({ dot }: { readonly dot?: string | undefined }) => <span className="task-lead">{dot === undefined || dot === 'unread' ? null : <i className={`dot ${dot}`} />}</span>;

/** Since which day it is off: `今天起已停用`, `12-20 起已停用`. */
function offSince(paused: string, now: Date): string {
  const { name, date } = dayName(paused, now);
  return date === undefined ? t('{when} 起已停用', { when: name }) : t('{day}起已停用', { day: amid(name) });
}

/** A new task begun before and not saved. */
function Unsaved() {
  const draft = drafts.use((now) => now.of['']);
  if (draft === undefined) return null;
  const about = draft.name.trim() || taskName({ task: draft.task });
  return (
    <div className="ext-foot">
      <div className="task-draft at-foot" data-draft="">
        <span className="ell" title={about}>
          {about === '' ? t('有未保存的新任务') : t('未保存的新任务：{task}', { task: about })}
        </span>
        <button type="button" className="link" onClick={() => openTasks({ page: 'form' })}>
          {t('继续填写')}
        </button>
        <button type="button" className="link quiet" onClick={() => keepDraft('', undefined)}>
          {t('放弃')}
        </button>
      </div>
    </div>
  );
}

/** `on`: what is shown at the right: a task or a goal by its id, `form`, or `all`. */
export function TaskList({ on, parts, goals, lasts }: { readonly on: string; readonly parts: Parts; readonly goals: readonly GoalRow[]; readonly lasts: Lasts | undefined }) {
  const held = useHeld();
  const problem = bench.use((now) => (now.together.problem !== undefined ? 'settings' : now.unread !== undefined ? 'tasks' : undefined));
  const running = again.use((now) => now.of);
  const many = parts.needs.length + parts.on.length + parts.off.length;
  const now = useMinute(many > 0);
  const [query, setQuery] = useState('');
  const word = many < MANY ? '' : query.trim().toLowerCase();
  const finds = (...said: readonly (string | undefined)[]): boolean => word === '' || said.join('\n').toLowerCase().includes(word);

  const task = (schedule: Schedule, stand: Stand): ReactNode => {
    const last = lasts?.of[schedule.id];
    const runs = running.has(schedule.id) || last?.state === 'running';
    const said = last === undefined ? undefined : runWords(last);
    const next = schedule.next === undefined ? undefined : t('下次 {when}', { when: amid(soon(schedule.next, now).at) });
    const over = isOver(schedule, held);
    // Undefined: all are paused, which the first row says.
    const goes = next ?? (over ? t('不再运行') : undefined);
    const how = runs ? t('运行中') : stand === 'needs' && said !== undefined ? t('上次{how}|task', { how: said.label }) : stand === 'off' && !over && schedule.paused !== undefined ? offSince(schedule.paused, now) : undefined;
    // When it runs next is read whole where there is room for it: the project goes first.
    const [says, project] = [[how, stand === 'off' && !over ? undefined : goes].filter((part) => part !== undefined).join(' · '), projectName(schedule.project)];
    return (
      <li key={schedule.id}>
        <Row
          on={on === schedule.id}
          off={stand === 'off'}
          name={taskName(schedule)}
          words={says === '' ? project : says}
          after={says === '' ? undefined : project}
          tile={<Mark dot={runs ? 'running' : stand === 'needs' ? said?.dot : undefined} />}
          data={{ 'data-pick': schedule.id, 'data-schedule': schedule.id, 'data-stand': stand }}
          onPick={() => openTasks({ page: 'one', id: schedule.id })}
        />
      </li>
    );
  };
  const goalRow = (goal: GoalRow): ReactNode => (
    <li key={goal.session}>
      <Row on={on === goal.session} name={goal.name} words={[goal.state, goal.turns === undefined ? undefined : goal.turns.of === undefined ? t('第 {n} 轮', { n: goal.turns.used }) : t('第 {n}/{all} 轮', { n: goal.turns.used, all: goal.turns.of }), goal.project].filter((part) => part !== undefined && part !== '').join(' · ')} tile={<Mark dot={goal.dot} />} data={{ 'data-pick': goal.session, 'data-goal': goal.session }} onPick={() => openTasks({ page: 'goal', session: goal.session })} />
    </li>
  );
  const group = (id: string, name: string, rows: readonly ReactNode[], none?: string): ReactNode =>
    rows.length === 0 && (none === undefined || word !== '') ? null : (
      <div role="group" aria-label={name} data-group={id}>
        <Cap name={name} />
        {rows.length === 0 ? <p className="ext-note">{none}</p> : <ul className="task-rows">{rows}</ul>}
      </div>
    );
  const tasks = (stand: Stand): readonly ReactNode[] => parts[stand].filter((one) => finds(one.name, one.task, one.project)).map((one) => task(one, stand));
  const aims = goals.filter((one) => finds(one.text, one.project));
  const [needs, rest] = [[...tasks('needs'), ...aims.filter((one) => one.needs).map(goalRow)], [...tasks('on'), ...tasks('off')]];
  const others = aims.filter((one) => !one.needs).map(goalRow);
  const coming = ahead([...parts.needs, ...parts.on], now).length;
  return (
    <aside className="ext-side task-side">
      {many < MANY ? null : <FindField className="ext-find" label={t('搜索任务')} value={query} onChange={setQuery} />}
      {lasts === undefined ? (
        <div className="ext-list late">
          <Waiting />
        </div>
      ) : (
        <div className="ext-list" onKeyDown={byArrows}>
          <Row
            on={on === 'all'}
            name={t('时间表')}
            words={problem === 'settings' ? t('设置文件 settings.json 无法使用') : problem === 'tasks' ? t('任务文件 schedules.json 无法使用') : held ? t('全部定时任务已暂停') : coming === 0 ? t('24 小时内没有运行') : t('24 小时内运行 {n} 个任务', { n: coming })}
            look={problem !== undefined && on !== 'all' ? 'bad' : held && problem === undefined ? 'wait' : undefined}
            tile={
              <span className="task-lead">
                <Icon name="calendar" />
              </span>
            }
            data={{ 'data-pick': 'all' }}
            onPick={() => openTasks({ page: 'all' })}
          />
          {word !== '' && needs.length + rest.length + others.length === 0 ? <p className="ext-none">{t('没有匹配的任务。')}</p> : null}
          {group('needs', t('需要处理'), needs)}
          {group('tasks', t('定时任务'), rest, parts.needs.length > 0 || problem !== undefined ? undefined : t('暂无定时任务。'))}
          {group('goals', t('目标|tasks'), others, goals.length > 0 ? undefined : sentences(t('暂无未完成的目标。'), t('在会话的输入框中输入 /goal 设定。')))}
        </div>
      )}
      {on === 'form' ? null : <Unsaved />}
    </aside>
  );
}
