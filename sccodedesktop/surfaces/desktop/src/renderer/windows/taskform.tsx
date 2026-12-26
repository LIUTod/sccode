/**
 * A new scheduled task: what to do, and under it the same sentence as a task has, whose words say when, where and with
 * what; the next times, and what its runs may do with nobody there, are said before it is made. What is typed is kept
 * until it is made or thrown away.
 */

import { useEffect, useId, useRef, useState } from 'react';

import { projectOf } from '../belongs.ts';
import { everyOf } from '../every.ts';
import { t } from '../i18n.ts';
import { causeOf } from '../problems.ts';
import { Sentence } from '../sentence.tsx';
import { Field, Stands } from '../settings/parts.tsx';
import { BENCH, getState } from '../store.ts';
import { differs, draftOf, drafts, keepDraft, type Draft } from '../taskdrafts.ts';
import { amountOf } from '../taskrows.ts';
import { openTasks } from '../taskview.ts';
import { dayAndTime } from '../when.ts';
import { saveTask, TasksPage } from './taskparts.tsx';
import { Alone, taskSays, useProjects, useWords } from './tasksays.tsx';
import { useNext, When, wrongWhen } from './taskwhen.tsx';

/** The project a new one is for: the one in front, or the last one worked in. */
function here(): string {
  const { active, sessions, projects, projectViews } = getState();
  return (active === BENCH ? projects[0] : sessions[active] === undefined ? undefined : projectOf(sessions[active])) ?? projectViews.find((one) => one.there)?.path ?? '';
}

export function TaskForm() {
  const form = useId();
  const box = useRef<HTMLFormElement>(null);
  const [first] = useState(() => draftOf(undefined, here()));
  const kept = drafts.use((now) => now.of['']);
  /** It was left with something typed in it, and opens so. */
  const [came, setCame] = useState(kept !== undefined);
  const draft = kept ?? first;
  /** As it is by now, whichever drawing a change comes from: a field that is closed may be the last to say something. */
  const latest = useRef(draft);
  latest.current = draft;
  const put = (to: Partial<Draft>): void => {
    latest.current = { ...latest.current, ...to };
    keepDraft('', differs(latest.current, first) ? latest.current : undefined);
  };
  const [tried, setTried] = useState(0);
  const [problem, setProblem] = useState<string | undefined>();
  const [busy, setBusy] = useState(false);
  /** Being saved: known at once, where `busy` is only with the next drawing. */
  const saving = useRef(false);
  useEffect(() => box.current?.querySelector('textarea')?.focus({ preventScroll: true }), []);

  const next = useNext(draft);
  const { gone } = useProjects(draft.project);
  const written = everyOf(draft.every);
  const budget = amountOf(draft.budget);
  const wrong = {
    task: draft.task.trim() === '' ? t('填写任务内容') : undefined,
    when: Object.values(wrongWhen(draft, next))[0],
    project: draft.project === '' ? t('选择一个项目') : gone.has(draft.project) ? t('文件夹不存在，需选择其他项目') : undefined,
  };
  const ready = written !== undefined && budget !== undefined && Object.values(wrong).every((one) => one === undefined);
  // Tried with something missing: to the first of it.
  useEffect(() => {
    if (tried > 0) box.current?.querySelector<HTMLElement>('.set-field.wrong textarea, .sentence-word.wrong')?.focus();
  }, [tried]);
  const words = useWords(draft, {
    put,
    opens: (close) => <When draft={draft} next={next} put={put} close={close} />,
    wrong: { when: wrong.when, project: tried > 0 ? wrong.project : undefined },
  });

  const leave = (): void => openTasks({ page: 'list' });
  const save = async (): Promise<void> => {
    if (saving.current) return;
    if (!ready) return setTried((n) => n + 1);
    saving.current = true;
    setBusy(true);
    setProblem(undefined);
    const answer = await saveTask({ name: draft.name, task: draft.task, project: draft.project, every: written, timeZone: draft.timeZone, budget, lateHours: Number(draft.lateHours), mode: draft.mode === 'ask' ? null : draft.mode }).finally(() => (saving.current = false));
    setBusy(false);
    if ('why' in answer) return setProblem(t('未能保存：{why}', { why: causeOf(answer.why) }));
    keepDraft('', undefined);
    openTasks({ page: 'one', id: answer.saved.id });
  };
  const changed = kept !== undefined;
  const [soon, ...after] = next?.times ?? [];

  return (
    <TasksPage
      name={t('新建任务')}
      back={{ name: t('定时任务'), run: leave }}
      foot={
        <>
          <span className="grow">{problem === undefined ? null : <Stands how="bad">{problem}</Stands>}</span>
          <button
            type="button"
            className="btn quiet"
            data-act="cancel"
            onClick={() => {
              keepDraft('', undefined);
              leave();
            }}
          >
            {changed ? t('放弃') : t('取消')}
          </button>
          <button type="submit" form={form} className="btn primary" data-act="save" disabled={busy}>
            {t('创建任务')}
          </button>
        </>
      }
    >
      <form
        id={form}
        ref={box}
        className="task-form"
        onSubmit={(event) => {
          event.preventDefault();
          void save();
        }}
        onKeyDown={(event) => {
          if (event.key !== 'Enter' || !(event.metaKey || event.ctrlKey)) return;
          event.preventDefault();
          void save();
        }}
      >
        {came && changed ? (
          <div className="task-draft" role="status">
            <span className="ell">{t('已恢复上次未保存的内容')}</span>
            <button type="button" className="link quiet" onClick={() => (setCame(false), keepDraft('', undefined))}>
              {t('重新填写')}
            </button>
          </div>
        ) : null}
        <div className="task-what">
          <Field label={t('任务内容')} wrong={tried > 0 ? wrong.task : undefined}>
            <textarea rows={3} value={draft.task} placeholder={t('例如：运行完整测试，整理失败原因；不修改代码')} onChange={(event) => put({ task: event.target.value })} />
          </Field>
          <Sentence label={t('新建任务')} text={taskSays()} words={words}>
            {wrong.when !== undefined || (tried > 0 && wrong.project !== undefined) ? (
              <span className="bad" role="alert">
                {wrong.when ?? wrong.project}
              </span>
            ) : (
              <span data-next="">
                {soon === undefined ? null : (
                  <>
                    {t('下次运行')} <b>{dayAndTime(soon)}</b>
                    {after.length === 0 ? null : t('，之后 {times}', { times: after.map((one) => dayAndTime(one)).join(t('、')) })}
                  </>
                )}
              </span>
            )}
          </Sentence>
          <Alone mode={draft.mode} />
        </div>
        <Field label={t('名称（可选）')}>
          <input type="text" className="task-named" value={draft.name} placeholder={t('默认取第一行')} onChange={(event) => put({ name: event.target.value })} />
        </Field>
      </form>
    </TasksPage>
  );
}
