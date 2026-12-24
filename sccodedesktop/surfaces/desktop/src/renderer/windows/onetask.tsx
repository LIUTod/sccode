/** One scheduled task: what can be done with it, when it runs next, what it does and may do, how its last runs went. */

import { useState } from 'react';

import { duration } from '@sccode/session/words';

import { bench } from '../bench.ts';
import { Waiting } from '../controls.tsx';
import { everyWords } from '../every.ts';
import { Confirm, type At } from '../floating.tsx';
import { t } from '../i18n.ts';
import { tokens } from '../meters.ts';
import { MODES } from '../modes.ts';
import { Part } from '../sections.tsx';
import { useShutIn } from '../shutin.ts';
import { useMinute } from '../still.ts';
import { actions, useStore } from '../store.ts';
import { keepDraft, LATE_HOURS, type Schedule } from '../taskdrafts.ts';
import { isOver, runWords, type Run } from '../taskrows.ts';
import { useRuns } from '../taskruns.ts';
import { openTasks } from '../taskview.ts';
import { dayAndTime, dayName, soon, weekdayOf } from '../when.ts';
import { folderName } from '../workbench.tsx';
import { localZone, zoneName } from '../zones.ts';
import { alone } from './taskform.tsx';
import { Fact, nameOf, TasksPage, useHeld } from './taskparts.tsx';
import { PauseAll } from './taskstogether.tsx';

/** How many of its last runs are listed. */
const RUNS = 10;

function Ran({ run, late, now }: { readonly run: Run; readonly late: number; readonly now: Date }) {
  const said = runWords(run, late);
  return (
    <div className="run" role="row">
      <span className="slot" role="cell">
        <i className={`dot ${said.dot}`} />
      </span>
      <span className="time" role="cell">
        {dayAndTime(run.due ?? run.at, now)}
      </span>
      <span className="st" role="cell">
        <span className={said.bad === true ? 'bad' : undefined}>{run.due === undefined && run.session !== undefined ? t('{how}（手动）', { how: said.label }) : said.label}</span>
        {said.why === undefined ? null : (
          <small className="ell" title={said.why}>
            {said.why}
          </small>
        )}
      </span>
      <span className="time r" role="cell">
        {run.ms === undefined ? '—' : duration(run.ms)}
      </span>
      <span className="time r" role="cell">
        {run.tokens === undefined ? '—' : tokens(run.tokens)}
      </span>
      <span role="cell">
        {run.session === undefined ? null : (
          <button type="button" className="link" onClick={() => void actions.open(run.session!)}>
            {t('查看会话|run')}
          </button>
        )}
      </span>
    </div>
  );
}

export function OneTask({ schedule }: { readonly schedule: Schedule }) {
  const now = useMinute(true);
  const runs = useRuns(schedule.id, RUNS);
  const shutIn = useShutIn();
  const [busy, setBusy] = useState(false);
  const [asking, setAsking] = useState<At | undefined>();
  const held = useHeld();
  const problem = bench.use((state) => state.together.problem);
  const gone = useStore((state) => state.projectViews.find((one) => one.path === schedule.project)?.there === false);
  const next = schedule.next === undefined ? undefined : soon(schedule.next, now);
  const late = schedule.lateHours ?? LATE_HOURS;
  const list = (): void => openTasks({ page: 'list' });
  const ask = async (request: Parameters<typeof actions.ask>[0]): Promise<void> => {
    setBusy(true);
    const answer = await actions.ask(request);
    setBusy(false);
    actions.fail(t('操作未完成'), 'error' in answer ? answer.error : undefined);
  };
  return (
    <TasksPage name={nameOf(schedule)} back={{ name: t('定时任务'), run: list }}>
      <div className="task-acts">
        <button type="button" className="btn primary" data-act="run" disabled={busy || gone} title={t('在新会话中运行一次，不改变下次运行的时间')} onClick={() => void ask({ kind: 'run-schedule', schedule: schedule.id })}>
          {t('立即运行')}
        </button>
        <button type="button" className="btn quiet" data-act="edit" onClick={() => openTasks({ page: 'form', id: schedule.id })}>
          {t('编辑')}
        </button>
        <button type="button" className="btn quiet" data-act="pause" disabled={busy} title={schedule.paused === undefined ? t('停用后不再按时运行，重新启用后恢复') : undefined} onClick={() => void ask({ kind: 'save-schedule', schedule: schedule.id, set: { paused: schedule.paused === undefined } })}>
          {schedule.paused === undefined ? t('停用') : t('启用')}
        </button>
        <span className="spacer" />
        <button type="button" className="btn quiet danger" data-act="remove" disabled={busy} onClick={(event) => setAsking(event.currentTarget)}>
          {t('删除')}
        </button>
      </div>
      <Part name={t('运行时间')}>
        <Fact name={t('下次运行')}>
          <span data-next="">
            {schedule.paused !== undefined ? (
              t('已停用|tasks')
            ) : held && !isOver(schedule, held) ? (
              problem === undefined ? t('全部定时任务已暂停') : t('设置文件 settings.json 无法使用')
            ) : next === undefined ? (
              t('不再运行')
            ) : (
              <>
                <b>{next.at}</b>
                <small>{[dayName(schedule.next!, now).date, weekdayOf(new Date(schedule.next!)), next.left].filter((part) => part !== undefined).join(' · ')}</small>
              </>
            )}
          </span>
          {schedule.paused === undefined && held && problem === undefined ? <PauseAll /> : null}
        </Fact>
        <Fact name={t('频率')}>{schedule.timeZone === undefined || schedule.timeZone === localZone() ? everyWords(schedule.every) : t('{when}，{zone}', { when: everyWords(schedule.every), zone: zoneName(schedule.timeZone) })}</Fact>
        <Fact name={t('错过时')}>{t('{n} 小时内补做', { n: late })}</Fact>
      </Part>
      <Part name={t('任务内容')}>
        <div className="task-text">{schedule.task}</div>
        <Fact name={t('项目')} title={schedule.project}>
          {folderName(schedule.project)}
          {gone ? <small className="bad">{t('文件夹不存在，编辑后可更换')}</small> : null}
        </Fact>
        <Fact name={t('权限')}>
          {t(MODES[schedule.mode ?? 'ask'].name)}
          <small>{alone(schedule.mode ?? 'ask', shutIn)}</small>
        </Fact>
        <Fact name={t('每次的预算')}>{t('{n} token', { n: tokens(schedule.budget) })}</Fact>
      </Part>
      <Part name={runs !== undefined && runs.length === RUNS ? t('最近 {n} 次运行', { n: RUNS }) : t('最近的运行')}>
        {runs === undefined ? (
          <div className="late">
            <Waiting />
          </div>
        ) : runs.length === 0 ? (
          <p className="part-none">{t('尚未运行。')}</p>
        ) : (
          <div className="runs" role="table" aria-label={t('最近的运行')}>
            <div className="runs-head" role="row">
              <span role="columnheader" aria-label={t('状态')} />
              <span role="columnheader">{t('时间')}</span>
              <span role="columnheader">{t('结果')}</span>
              <span role="columnheader" className="r">
                {t('用时')}
              </span>
              <span role="columnheader" className="r">
                {t('用量')}
              </span>
              <span role="columnheader" aria-label={t('会话')} />
            </div>
            {runs.map((run) => (
              <Ran key={run.at} run={run} late={late} now={now} />
            ))}
          </div>
        )}
      </Part>
      {asking === undefined ? null : (
        <Confirm
          at={asking}
          title={t('删除「{name}」？', { name: nameOf(schedule) })}
          text={t('删除后不再运行，已运行的会话保留。')}
          yes={t('删除')}
          onClose={() => setAsking(undefined)}
          onYes={() => {
            list();
            keepDraft(schedule.id, undefined);
            void ask({ kind: 'remove-schedule', schedule: schedule.id });
          }}
        />
      )}
    </TasksPage>
  );
}
