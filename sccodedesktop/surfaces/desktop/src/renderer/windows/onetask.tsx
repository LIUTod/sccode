/**
 * One scheduled task: what it does, and in one sentence what holds for it, each changed where it stands and counted at
 * once; when it runs next; and its runs of the last month, a dot for each day, with the last each one said.
 */

import { useEffect, useLayoutEffect, useRef, useState, type KeyboardEvent } from 'react';

import { taskName } from '@sccode/session/titles';

import { amountOf, budgetWords } from '../amounts.ts';
import { bench } from '../bench.ts';
import { Switch, Waiting } from '../controls.tsx';
import { Confirm, Floating, Menu, type At } from '../floating.tsx';
import { t } from '../i18n.ts';
import { Icon } from '../icons.tsx';
import { tokens } from '../meters.ts';
import { Part } from '../sections.tsx';
import { Sentence, Typing, useChanges } from '../sentence.tsx';
import { useMinute } from '../still.ts';
import { tookOf } from '../stepview.ts';
import { actions } from '../store.ts';
import { countWords, daysOf, dayWords } from '../taskdays.ts';
import { changesIn, draftOf, drafts, keepDraft, unsavedOf, type Draft, type Schedule, type ScheduleForm } from '../taskdrafts.ts';
import { isOver, runWords, type Run } from '../taskrows.ts';
import { useRuns } from '../taskruns.ts';
import { openTasks } from '../taskview.ts';
import { amid, dayAndTime, dayName, soon, weekdayOf } from '../when.ts';
import { Month } from './taskdots.tsx';
import { again, isLeft, runAgain, saveTask, TasksPage, useHeld } from './taskparts.tsx';
import { Alone, modeWords, taskSays, useProjects, useWords, whenWhole, whenWords } from './tasksays.tsx';
import { PauseAll } from './taskstogether.tsx';
import { askNext, hoursOf, useNext, When } from './taskwhen.tsx';

/** How many of its last runs are listed, and of how many days there is a dot. */
const RUNS = 10;
const DAYS = 30;

/** One change of the task: under which word, what it was and is, and what is saved for it and for the way back. */
interface Step {
  readonly word: string;
  readonly label: string;
  readonly was: string;
  readonly whole?: string;
  readonly now: string;
  readonly to: ScheduleForm;
  readonly from: ScheduleForm;
}

/** What is changed of when it runs counts by itself, what is typed once the field is left; nothing by which it would never run. */
function Rhythm({ schedule, count, close }: { readonly schedule: Schedule; readonly count: (mine: Partial<Draft>) => Promise<boolean>; readonly close: () => void }) {
  /** What was changed here; all else is as the task has it by now. */
  const [mine, setMine] = useState<Partial<Draft>>({});
  const draft = { ...draftOf(schedule), ...mine };
  const next = useNext(draft);
  /** Changed here, and not counted yet. */
  const owed = useRef<Partial<Draft>>({});
  /** One after the other: each is counted against the task as the one before it left it. */
  const going = useRef(Promise.resolve());
  const settle = (): void => {
    const its = owed.current;
    if (Object.keys(its).length === 0) return;
    owed.current = {};
    going.current = going.current.then(async () => {
      if (!(await count(its))) owed.current = { ...its, ...owed.current };
    });
  };
  useEffect(() => settle, []);
  const put = (to: Partial<Draft>, typing = false): void => {
    owed.current = { ...owed.current, ...to };
    setMine((had) => ({ ...had, ...to }));
    if (!typing) settle();
  };
  return <When draft={draft} next={next} put={put} done={settle} drop={() => (owed.current = {})} close={close} />;
}

/** What the task says: whole where it is short; pressed, it is written on where it stands, and counts once it is left. */
function Words({ schedule, writing, onWriting, count }: { readonly schedule: Schedule; readonly writing: boolean; readonly onWriting: (on: boolean) => void; readonly count: (task: string) => Promise<boolean> }) {
  const [typed, setTyped] = useState(schedule.task);
  const field = useRef<HTMLTextAreaElement>(null);
  const box = useRef<HTMLParagraphElement>(null);
  const [long, setLong] = useState(false);
  const [whole, setWhole] = useState(false);
  /** Typed, and not counted yet. */
  const open = useRef<string | undefined>(undefined);
  /** What was not saved before this writing: it goes on from there, and Escape goes back to it. */
  const before = useRef<Draft | undefined>(undefined);
  const write = (text: string): void => {
    open.current = text;
    setTyped(text);
    // Kept as it is written: the program may end meanwhile.
    keepDraft(schedule.id, { ...(before.current ?? { ...draftOf(schedule), words: true }), task: text });
  };
  const end = (keep: boolean): void => {
    const its = open.current;
    open.current = undefined;
    if (its === undefined) return;
    const had = before.current;
    const task = its.trim();
    // Not when more was written meanwhile.
    const leaves = (to: Draft | undefined): void => (drafts.get().of[schedule.id]?.task === its ? keepDraft(schedule.id, to) : undefined);
    // Only the words are saved here: what else was not saved still is not.
    const rest = had !== undefined && unsavedOf(schedule, { ...had, task: schedule.task }) !== undefined ? { ...had, task } : undefined;
    if (!keep || task === '') leaves(had);
    else if (task === schedule.task) leaves(rest);
    else void count(task).then((saved) => (saved ? leaves(rest) : undefined));
  };
  const latest = useRef(end);
  latest.current = end;
  useEffect(() => () => latest.current(true), []);
  useLayoutEffect(() => {
    if (!writing) return;
    before.current = drafts.get().of[schedule.id];
    const kept = before.current?.task ?? '';
    open.current = kept.trim() === '' || kept === schedule.task ? undefined : kept;
    const from = open.current ?? schedule.task;
    setTyped(from);
    field.current?.focus({ preventScroll: true });
    field.current?.setSelectionRange(from.length, from.length);
  }, [writing]);
  useLayoutEffect(() => {
    const its = box.current;
    if (its === null) return;
    const look = (): void => setLong(its.scrollHeight > its.clientHeight + 1);
    look();
    const watch = new ResizeObserver(look);
    watch.observe(its);
    return () => watch.disconnect();
  }, [writing, whole, schedule.task]);
  const leave = (keep: boolean): void => {
    end(keep);
    onWriting(false);
  };
  const keys = (event: KeyboardEvent): void => {
    if (event.nativeEvent.isComposing) return;
    const done = event.key === 'Enter' && (event.metaKey || event.ctrlKey) && typed.trim() !== '';
    if (!done && event.key !== 'Escape') return;
    event.preventDefault();
    event.stopPropagation();
    leave(done);
  };
  if (writing)
    return (
      <div className="task-says-field">
        <textarea ref={field} rows={3} value={typed} aria-label={t('任务内容')} aria-invalid={typed.trim() === ''} onChange={(event) => write(event.target.value)} onKeyDown={keys} onBlur={(event) => isLeft(event) && leave(true)} />
        {typed.trim() === '' ? <small role="alert">{t('填写任务内容')}</small> : null}
      </div>
    );
  return (
    <div className="task-says">
      <p ref={box} className={whole ? undefined : 'cut'} onClick={() => getSelection()?.isCollapsed !== false && onWriting(true)}>
        {schedule.task}
      </p>
      <button type="button" className="icon" data-act="edit" aria-label={t('编辑任务内容')} title={t('编辑任务内容')} onClick={() => onWriting(true)}>
        <Icon name="rename" />
      </button>
      {!long && !whole ? null : (
        <button type="button" className="link" data-act="whole" aria-expanded={whole} onClick={() => setWhole(!whole)}>
          {whole ? t('收起') : t('显示全部')}
        </button>
      )}
    </div>
  );
}

/** When it runs next, or why it does not. */
function NextRun({ schedule, now, gone }: { readonly schedule: Schedule; readonly now: Date; readonly gone: boolean }) {
  const held = useHeld();
  const problem = bench.use((state) => state.together.problem);
  const next = schedule.next === undefined ? undefined : soon(schedule.next, now);
  if (gone) return <span className="bad">{t('文件夹不存在，需选择其他项目')}</span>;
  if (schedule.paused !== undefined) return <span data-next="">{t('{when} 起已停用', { when: amid(dayAndTime(schedule.paused, now)) })}</span>;
  if (held && !isOver(schedule, held))
    return (
      <>
        <span data-next="">{problem === undefined ? t('全部定时任务已暂停') : t('设置文件 settings.json 无法使用')}</span>
        {problem === undefined ? <PauseAll small /> : null}
      </>
    );
  if (next === undefined) return <span data-next="">{t('不再运行')}</span>;
  // Tomorrow has its date after it; a later day is its date already.
  const { date = '' } = dayName(schedule.next!, now);
  return (
    <span data-next="">
      {t('下次运行')} <b>{next.at}</b> {[[next.at.startsWith(date) ? '' : date, weekdayOf(new Date(schedule.next!))].filter((part) => part !== '').join(' '), next.left].join(t('，'))}
    </span>
  );
}

function Ran({ run, now }: { readonly run: Run; readonly now: Date }) {
  const { dot, label, why, bad } = runWords(run);
  // Its last words say how it went better than that it is done; what went wrong, and what was refused, is said first.
  const words = [run.state === 'done' && run.said !== undefined ? undefined : label, why, bad === true ? undefined : run.said].filter((part) => part !== undefined);
  const said = `${words.length > 1 && (bad === true || run.session === undefined) ? `${words[0]!}${t('：')}${words.slice(1).join(' · ')}` : words.join(' · ')}`;
  const gone = run.gone === true ? ` · ${t('会话已删除')}` : '';
  return (
    <div className="run" role="row" data-state={run.state ?? (run.session === undefined ? 'missed' : 'unknown')}>
      <span className="slot" role="cell">
        <i className={`dot ${dot}`} role="img" aria-label={label} title={label} />
      </span>
      <span className="time" role="cell">
        {dayAndTime(run.due ?? run.at, now)}
      </span>
      <span role="cell" className="run-said">
        {run.session === undefined || run.gone === true ? (
          <span className="ell" title={said}>
            {said}
            {gone}
          </span>
        ) : (
          <button type="button" className={bad === true ? 'ell bad' : 'ell'} title={said} aria-label={`${said}, ${t('查看会话|run')}`} onClick={() => void actions.open(run.session!)}>
            {said}
          </button>
        )}
        {run.due === undefined && run.session !== undefined ? <small>{t('手动')}</small> : null}
      </span>
      <span className="time r" role="cell">
        {run.ms === undefined ? '—' : tookOf(run.ms)}
      </span>
      <span className="time r" role="cell">
        {run.tokens === undefined ? '—' : tokens(run.tokens)}
      </span>
    </div>
  );
}

/** What its last run came to, where that needs the person, and what can be done about it. */
function Call({ schedule, last, now, gone }: { readonly schedule: Schedule; readonly last: Run; readonly now: Date; readonly gone: boolean }) {
  const running = again.use((state) => state.of.has(schedule.id)) || last.state === 'running';
  const said = runWords(last);
  const words = running ? t('正在重新运行') : `${t('{when} {how}', { when: dayAndTime(last.due ?? last.at, now), how: said.label })}${said.why === undefined ? '' : `${t('：')}${said.why}`}`;
  return (
    <div className="task-call" role="status">
      <p className={said.bad === true && !running ? 'bad' : undefined}>{words}</p>
      <div className="task-does">
        {running ? null : gone ? (
          <button type="button" className="btn quiet small" data-act="move" onClick={() => document.querySelector<HTMLElement>('.task-what [data-word="project"]')?.click()}>
            {t('更换项目')}
          </button>
        ) : (
          <button type="button" className="btn quiet small" data-act="run" onClick={() => void runAgain(schedule.id, last.at)}>
            {last.session === undefined ? t('立即运行') : t('重新运行')}
          </button>
        )}
        {last.session === undefined || last.gone === true ? null : (
          <button type="button" className="btn plain small" data-act="session" onClick={() => void actions.open(last.session!)}>
            {t('查看会话|run')}
          </button>
        )}
      </div>
    </div>
  );
}

/** `last`: its last run, where that needs the person. */
export function OneTask({ schedule, day, last }: { readonly schedule: Schedule; readonly day: string | undefined; readonly last: Run | undefined }) {
  const now = useMinute(true);
  const [chosen, setChosen] = useState(day);
  const known = useRuns(schedule.id, { limit: RUNS, days: DAYS, day: chosen });
  const [busy, setBusy] = useState(false);
  const [writing, setWriting] = useState(false);
  const [menu, setMenu] = useState<At | undefined>();
  const [asking, setAsking] = useState<'name' | 'remove' | undefined>();
  const more = useRef<HTMLButtonElement>(null);
  const changes = useChanges();
  const draft = draftOf(schedule);
  const { called, gone } = useProjects(schedule.project);
  const list = (): void => openTasks({ page: 'list' });

  const why = async (set: ScheduleForm): Promise<string | undefined> => ((answer) => ('why' in answer ? answer.why : undefined))(await saveTask(set, schedule.id));
  /** Whether it was saved; why not is said under the sentence. */
  const change = async ({ to, from, ...step }: Step): Promise<boolean> => {
    let failed: string | undefined;
    await changes.change({ ...step, back: () => why(from) }, async () => (failed = await why(to)));
    return failed === undefined;
  };
  const put = (to: Partial<Draft>): void => {
    if (to.project !== undefined) void change({ word: 'project', label: t('所在项目'), was: called(schedule.project), now: called(to.project), to: { project: to.project }, from: { project: schedule.project } });
    if (to.mode !== undefined) void change({ word: 'mode', label: t('权限'), was: modeWords(draft.mode), now: modeWords(to.mode), to: { mode: to.mode === 'ask' ? null : to.mode }, from: { mode: schedule.mode ?? null } });
    if (to.budget !== undefined) void change({ word: 'budget', label: t('每次的用量上限'), was: budgetWords(schedule.budget), now: budgetWords(amountOf(to.budget)!), to: { budget: amountOf(to.budget)! }, from: { budget: schedule.budget } });
  };
  /** What was changed of when it runs, against the task as it stands by now: what was changed a moment ago, here or by the agent, stays. False: it cannot be used yet. */
  const count = async (mine: Partial<Draft>): Promise<boolean> => {
    const stands = bench.get().schedules.find((one) => one.id === schedule.id);
    if (stands === undefined) return false;
    const was = draftOf(stands);
    const its = { ...was, ...mine };
    if (its.lateHours !== was.lateHours) await change({ word: 'late', label: t('错过后多久内补做'), was: hoursOf(Number(was.lateHours)), now: hoursOf(Number(its.lateHours)), to: { lateHours: Number(its.lateHours) }, from: { lateHours: stands.lateHours ?? null } });
    const set = changesIn(stands, its);
    if (set === undefined) return false;
    const { every, timeZone } = set;
    if (every === undefined && timeZone === undefined) return true;
    const next = await askNext(its);
    if (next === undefined || next.bad !== undefined || next.times.length === 0) return false;
    const to = { ...(every === undefined ? {} : { every }), ...(timeZone === undefined ? {} : { timeZone }) };
    await change({ word: 'when', label: t('运行时间'), was: whenWords(was), whole: whenWhole(was), now: whenWhole(its), to, from: { every: stands.every, timeZone: was.timeZone } });
    return true;
  };
  const [saving, setSaving] = useState(false);
  const write = async (task: string): Promise<boolean> => {
    setSaving(true);
    return change({ word: 'task', label: t('任务内容'), was: schedule.task, now: task, to: { task }, from: { task: schedule.task } }).finally(() => setSaving(false));
  };
  const words = useWords(draft, { put, opens: (close) => <Rhythm schedule={schedule} count={count} close={close} /> });
  const ask = async (request: Parameters<typeof actions.ask>[0]): Promise<void> => {
    setBusy(true);
    const answer = await actions.ask(request);
    setBusy(false);
    actions.fail(t('操作未完成'), 'error' in answer ? answer.error : undefined);
  };

  /** Written and not saved: the program ended meanwhile, or it could not be saved. */
  const kept = unsavedOf(schedule, drafts.use((now) => now.of[schedule.id]));
  const unsaved = writing || saving ? undefined : kept;
  const saveKept = async (set: ScheduleForm): Promise<void> => {
    const failed = await why(set);
    if (failed === undefined) keepDraft(schedule.id, undefined);
    actions.fail(t('未能更改任务'), failed);
  };

  const days = daysOf(known?.days[schedule.id], schedule.created, now, DAYS);
  const counted = countWords(days);
  const off = schedule.paused !== undefined;
  return (
    <TasksPage
      name={taskName(schedule)}
      side={
        <span className="task-acts">
          {last !== undefined ? null : (
            <button type="button" className="btn quiet small" data-act="run" disabled={busy || gone.has(schedule.project)} title={t('在新会话中运行一次，不改变下次运行的时间')} onClick={() => void ask({ kind: 'run-schedule', schedule: schedule.id })}>
              {t('立即运行')}
            </button>
          )}
          <span className="task-switch" data-act="pause" title={off ? undefined : t('停用后不再按时运行，重新启用后恢复')}>
            <Switch label={t('按时运行')} on={!off} disabled={busy} onChange={(on) => void ask({ kind: 'save-schedule', schedule: schedule.id, set: { paused: !on } })} />
          </span>
          <button type="button" className="icon" ref={more} data-act="more" aria-haspopup="menu" aria-label={t('{name}：更多操作', { name: taskName(schedule) })} title={t('更多操作')} onClick={(event) => setMenu(event.currentTarget)}>
            <Icon name="more" />
          </button>
        </span>
      }
    >
      {unsaved === undefined ? null : (
        <div className="task-draft" role="status">
          <span className="ell">{t('有未保存的修改')}</span>
          <button type="button" className="link" data-act="save-kept" onClick={() => void saveKept(unsaved)}>
            {t('保存修改')}
          </button>
          <button type="button" className="link quiet" onClick={() => keepDraft(schedule.id, undefined)}>
            {t('放弃修改')}
          </button>
        </div>
      )}
      {last === undefined ? null : <Call schedule={schedule} last={last} now={now} gone={gone.has(schedule.project)} />}
      <div className="task-what">
        <Words schedule={schedule} writing={writing} onWriting={setWriting} count={write} />
        <Sentence label={taskName(schedule)} text={taskSays()} words={words} changes={changes}>
          <NextRun schedule={schedule} now={now} gone={gone.has(schedule.project)} />
        </Sentence>
        <Alone mode={draft.mode} />
      </div>
      <Part
        name={chosen === undefined ? t('最近的运行') : t('{day}的运行', { day: dayWords(chosen, now) })}
        note={chosen !== undefined || counted === '' ? undefined : `${t('近 {n} 天', { n: DAYS })}${t('：')}${counted}`}
        side={
          chosen === undefined ? undefined : (
            <button type="button" className="link" data-act="all-days" onClick={() => setChosen(undefined)}>
              {t('最近的运行')}
            </button>
          )
        }
      >
        {known === undefined ? (
          <div className="late">
            <Waiting />
          </div>
        ) : known.runs.length === 0 && chosen === undefined ? (
          <p className="part-none">{t('尚未运行。')}</p>
        ) : (
          <>
            <Month days={days} now={now} value={chosen} onChange={setChosen} />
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
              </div>
              {known.runs.map((run) => (
                <Ran key={run.at} run={run} now={now} />
              ))}
            </div>
          </>
        )}
      </Part>
      {menu === undefined ? null : (
        <Menu
          at={menu}
          label={t('更多操作')}
          items={[
            { id: 'edit', icon: 'doc', name: t('编辑任务内容'), run: () => setWriting(true) },
            { id: 'name', icon: 'rename', name: t('重命名'), run: () => setAsking('name') },
            null,
            { id: 'remove', icon: 'trash', name: t('删除'), danger: true, run: () => setAsking('remove') },
          ]}
          onClose={() => setMenu(undefined)}
        />
      )}
      {asking !== 'name' ? null : (
        <Floating at={more.current!} role="dialog" className="sentence-field" label={t('名称')} first="input" inside onClose={() => setAsking(undefined)}>
          <Typing
            its={{
              label: t('名称'),
              shown: taskName(schedule),
              typed: schedule.name ?? '',
              placeholder: t('默认取第一句'),
              refuse: () => undefined,
              onChange: (typed) => {
                const [name, none] = [typed.trim(), t('默认取第一句')];
                void change({ word: 'name', label: t('名称'), was: name === taskName(schedule) ? none : taskName(schedule), whole: schedule.name ?? none, now: name === '' ? none : name, to: { name }, from: { name: schedule.name ?? '' } });
              },
            }}
            close={() => setAsking(undefined)}
          />
        </Floating>
      )}
      {asking !== 'remove' ? null : (
        <Confirm
          at={more.current!}
          title={t('删除「{name}」？', { name: taskName(schedule) })}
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
