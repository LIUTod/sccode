/** A goal a session is working on: why it stands still, when it does, and what it has used so far, as far as that is known. */

import { t } from '../i18n.ts';
import { Part } from '../sections.tsx';
import { actions } from '../store.ts';
import type { GoalRow } from '../taskrows.ts';
import { TasksPage } from './taskparts.tsx';

export function GoalPage({ goal }: { readonly goal: GoalRow }) {
  const { session, name, text, why, act } = goal;
  const facts = [
    [t('状态'), goal.state],
    [t('轮次'), goal.turns === undefined ? undefined : goal.turns.of === undefined ? String(goal.turns.used) : `${String(goal.turns.used)} / ${String(goal.turns.of)}`],
    [t('用量'), goal.used],
    [t('项目|memory'), goal.project],
  ].filter((fact): fact is [string, string] => fact[1] !== undefined && fact[1] !== '');
  return (
    <TasksPage
      name={name}
      side={
        <span className="task-acts">
          <button type="button" className="btn quiet small" data-act="open" onClick={() => void actions.open(session)}>
            {t('打开会话')}
          </button>
          <button type="button" className={act === 'pause' ? 'btn quiet small' : 'btn primary small'} data-act={act} onClick={() => void actions.goalState(act === 'pause' ? 'paused' : 'active', session)}>
            {act === 'pause' ? t('暂停') : t('继续')}
          </button>
        </span>
      }
    >
      {why === undefined ? null : (
        <div className="task-call">
          <p>{why}</p>
        </div>
      )}
      {name === text ? null : <p className="task-goal">{text}</p>}
      <Part name={t('进度')}>
        <dl className="task-facts">
          {facts.map(([what, said]) => (
            <div key={what}>
              <dt>{what}</dt>
              <dd>{said}</dd>
            </div>
          ))}
        </dl>
      </Part>
    </TasksPage>
  );
}
