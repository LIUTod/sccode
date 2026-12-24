/**
 * The form that makes a scheduled task or changes one: what to do, when, in which project; what is seldom changed under
 * one line that says how it stands. When it runs is read back as a sentence with the next times, worked out by the host;
 * what its runs may do with nobody there is said before it is saved. What is typed is kept until saved or thrown away.
 */

import { useEffect, useId, useRef, useState, type KeyboardEvent } from 'react';

import { projectOf } from '../belongs.ts';
import { bench } from '../bench.ts';
import { Choose } from '../choose.tsx';
import { failure } from '../client.ts';
import { Segmented } from '../controls.tsx';
import { everyOf, everyWords, ruleFor, timeOf, WEEK, type EveryForm } from '../every.ts';
import { folderNames } from '../historyrows.ts';
import { phrase, sentences, t } from '../i18n.ts';
import { MODES } from '../modes.ts';
import { More } from '../sections.tsx';
import { Field, Stands } from '../settings/parts.tsx';
import { useShutIn } from '../shutin.ts';
import { actions, BENCH, getState, useStore } from '../store.ts';
import { differs, draftOf, drafts, grouped, keepDraft, type Draft, type RunMode, type Schedule } from '../taskdrafts.ts';
import { amountOf, daysAhead } from '../taskrows.ts';
import { openTasks } from '../taskview.ts';
import { dayAndTime } from '../when.ts';
import { localZone, useZones, zoneName } from '../zones.ts';
import { nameOf, TasksPage } from './taskparts.tsx';

const RUN_MODES: readonly RunMode[] = ['ask', 'read-only'];
const KINDS: readonly { readonly value: EveryForm['kind']; readonly name: string }[] = [
  { value: 'day', name: phrase('每天') },
  { value: 'workdays', name: phrase('工作日') },
  { value: 'week', name: phrase('每周') },
  { value: 'hours', name: phrase('间隔') },
  { value: 'once', name: phrase('一次') },
  { value: 'rule', name: phrase('自定义') },
];
const HOURS = [1, 2, 3, 4, 6, 8, 12];
const LATE = [1, 3, 6, 12, 24, 48];
const OTHER = '\u0000other';
const inHours = (all: readonly number[]) => [...new Set(all)].sort((a, b) => a - b).map((n) => ({ value: String(n), name: t('{n} 小时', { n }) }));

/** What a run may do while nobody is there: what would be asked about is not done. */
export const alone = (mode: RunMode, shutIn: boolean): string =>
  mode === 'read-only'
    ? shutIn
      ? t('只读取文件、运行不写入的命令，不做修改。')
      : t('只读取文件，不做修改，也不运行命令。')
    : sentences(shutIn ? t('可修改项目内的文件、运行命令。') : t('可修改项目内的文件、运行命令；本机没有沙箱，命令可写入项目外。'), t('需要批准的操作不执行，留待处理。'));

/** The project a new one is for: the one in front, or the last one worked in. */
function here(): string {
  const { active, sessions, projects, projectViews } = getState();
  return (active === BENCH ? projects[0] : sessions[active] === undefined ? undefined : projectOf(sessions[active])) ?? projectViews.find((one) => one.there)?.path ?? '';
}

/** The next time, and those after it. */
const nextWords = ([first, ...after]: readonly string[]): string => `${t('下一次：')}${dayAndTime(first!)}${after.length === 0 ? '' : t('，之后 {times}', { times: after.map((one) => dayAndTime(one)).join(t('、')) })}`;

export function TaskForm({ had }: { readonly had: Schedule | undefined }) {
  const id = had?.id ?? '';
  const form = useId();
  const box = useRef<HTMLFormElement>(null);
  const shutIn = useShutIn();
  const [first] = useState(() => draftOf(had, here()));
  const kept = drafts.use((now) => now.of[id]);
  /** It was left with something typed in it, and opens so. */
  const [came, setCame] = useState(kept !== undefined);
  const draft = kept ?? first;
  const { every } = draft;
  const change = (to: Partial<Draft>): void => {
    const next = { ...draft, ...to };
    keepDraft(id, differs(next, first) ? next : undefined);
  };
  const when = (to: Partial<EveryForm>): void => change({ every: { ...every, ...to } });
  const projects = useStore((state) => state.projectViews);
  const zones = useZones(draft.timeZone);
  const [tried, setTried] = useState(0);
  const [problem, setProblem] = useState<string | undefined>();
  const [busy, setBusy] = useState(false);
  /** Being saved: known at once, where `busy` is only with the next drawing. */
  const saving = useRef(false);
  useEffect(() => {
    if (had === undefined) box.current?.querySelector('textarea')?.focus({ preventScroll: true });
    void actions.refreshProjects();
  }, []);

  // ---------- what it says, and when that is
  const written = everyOf(every);
  const said = written === undefined ? '' : JSON.stringify(written);
  const [next, setNext] = useState<{ readonly said: string; readonly zone: string; readonly times: readonly string[]; readonly bad?: string } | undefined>();
  useEffect(() => {
    if (written === undefined) return;
    let live = true;
    void actions.ask({ kind: 'when-next', every: written, timeZone: draft.timeZone }).then((answer) => live && 'next' in answer && setNext({ said, zone: draft.timeZone, times: answer.next, ...(answer.bad === undefined ? {} : { bad: answer.bad }) }));
    return () => {
      live = false;
    };
  }, [said, draft.timeZone]);
  const known = next !== undefined && next.said === said && next.zone === draft.timeZone ? next : undefined;

  const names = folderNames([...new Set([...projects.map((one) => one.path), draft.project])].filter((path) => path !== ''));
  const gone = projects.find((one) => one.path === draft.project)?.there === false;
  const budget = amountOf(draft.budget);
  const timed = every.kind !== 'hours' && every.kind !== 'rule';
  const over = known !== undefined && known.bad === undefined && known.times.length === 0;
  const wrong = {
    task: draft.task.trim() === '' ? t('填写任务内容') : undefined,
    time: timed && timeOf(every.time) === undefined ? t('填写时间，例如 09:00') : undefined,
    minute: every.kind === 'hours' && !(Number.isInteger(every.minute) && every.minute >= 0 && every.minute < 60) ? t('填写 0 至 59') : undefined,
    days: every.kind === 'week' && every.days.length === 0 ? t('至少选择一天') : undefined,
    rule: every.kind !== 'rule' ? undefined : every.rule.trim() === '' ? t('填写日历规则') : known?.bad === undefined ? undefined : t('规则无法使用：{why}', { why: known.bad }),
    project: draft.project === '' ? t('选择一个项目') : gone ? t('文件夹不存在，需选择其他项目') : undefined,
    budget: budget === undefined ? t('填写 token 数，例如 200,000') : undefined,
  };
  const ready = Object.values(wrong).every((one) => one === undefined) && !over;
  /** Said once it was tried, or as soon as something is written that cannot be read. */
  const say = (field: keyof typeof wrong, begun: boolean): string | undefined => (tried > 0 || begun ? wrong[field] : undefined);
  // Tried with something missing: to the first of it.
  useEffect(() => {
    if (tried > 0) box.current?.querySelector<HTMLElement>(over ? '.task-pair :is(button, input)' : '.set-field.wrong :is(textarea, input, button)')?.focus();
  }, [tried]);

  const leave = (): void => openTasks(had === undefined ? { page: 'list' } : { page: 'one', id: had.id });
  const save = async (): Promise<void> => {
    if (saving.current) return;
    if (!ready || written === undefined) return setTried((n) => n + 1);
    saving.current = true;
    setBusy(true);
    setProblem(undefined);
    const answer = await actions
      .ask({
        kind: 'save-schedule',
        ...(had === undefined ? {} : { schedule: had.id }),
        set: { name: draft.name, task: draft.task, project: draft.project, every: written, timeZone: draft.timeZone, budget: budget!, lateHours: Number(draft.lateHours), mode: draft.mode === 'ask' ? null : draft.mode },
      })
      .finally(() => (saving.current = false));
    setBusy(false);
    if (!('schedule' in answer)) return setProblem(t('未能保存：{why}', { why: failure(answer) ?? '' }));
    // There at once, whichever of the answer and the notice comes first.
    bench.set((now) => ({ schedules: [...now.schedules.filter((one) => one.id !== answer.schedule.id), answer.schedule] }));
    keepDraft(id, undefined);
    openTasks({ page: 'one', id: answer.schedule.id });
  };
  const pickProject = async (value: string): Promise<void> => {
    const chosen = value === OTHER ? await actions.addProject() : value;
    if (chosen !== undefined) change({ project: chosen });
  };
  /** Up and down move a time by a quarter of an hour. */
  const nudge = (event: KeyboardEvent): void => {
    const time = timeOf(every.time);
    const by = event.key === 'ArrowUp' ? 15 : event.key === 'ArrowDown' ? -15 : 0;
    if (by === 0 || time === undefined) return;
    event.preventDefault();
    const minutes = (Number(time.slice(0, 2)) * 60 + Number(time.slice(3)) + by + 1440) % 1440;
    when({ time: timeOf(`${String(Math.floor(minutes / 60))}:${String(minutes % 60).padStart(2, '0')}`)! });
  };
  const zone = draft.timeZone === localZone() ? undefined : zoneName(draft.timeZone);
  const reads = written === undefined || wrong.rule !== undefined ? undefined : zone === undefined ? everyWords(written) : t('{when}，{zone}', { when: everyWords(written), zone });
  const changed = kept !== undefined;

  return (
    <TasksPage
      name={had === undefined ? t('新建任务') : t('编辑任务')}
      back={{ name: had === undefined ? t('定时任务') : nameOf(had), run: leave }}
      foot={
        <>
          <span className="grow">{problem === undefined ? null : <Stands how="bad">{problem}</Stands>}</span>
          <button
            type="button"
            className="btn quiet"
            data-act="cancel"
            onClick={() => {
              keepDraft(id, undefined);
              leave();
            }}
          >
            {!changed ? t('取消') : had === undefined ? t('放弃') : t('放弃修改')}
          </button>
          <button type="submit" form={form} className="btn primary" data-act="save" disabled={busy}>
            {had === undefined ? t('创建任务') : t('保存修改')}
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
            <button type="button" className="link quiet" onClick={() => (setCame(false), keepDraft(id, undefined))}>
              {had === undefined ? t('重新填写') : t('恢复原内容')}
            </button>
          </div>
        ) : null}
        <Field label={t('任务内容')} wrong={say('task', false)}>
          <textarea rows={3} value={draft.task} placeholder={t('例如：运行完整测试，整理失败原因；不修改代码')} onChange={(event) => change({ task: event.target.value })} />
        </Field>
        <div className="task-when">
          <Field group label={t('运行时间')} wrong={say('days', true)}>
            <Segmented label={t('运行时间')} options={KINDS.map(({ value, name }) => ({ value, name: t(name) }))} value={every.kind} onChange={(kind) => when({ kind, ...(kind === 'rule' && every.rule === '' && written !== undefined ? { rule: ruleFor(written) } : {}) })} />
            {every.kind === 'week' ? (
              <div className="week-days" role="group" aria-label={t('星期')}>
                {WEEK.map((name, index) => {
                  const on = every.days.includes(index + 1);
                  return (
                    <button key={name} type="button" className="btn quiet small" aria-pressed={on} onClick={() => when({ days: on ? every.days.filter((one) => one !== index + 1) : [...every.days, index + 1] })}>
                      {t(name)}
                    </button>
                  );
                })}
              </div>
            ) : null}
          </Field>
          {every.kind === 'rule' ? (
            <Field label={t('日历规则')} wrong={say('rule', every.rule.trim() !== '')} hint={t('使用 RFC 5545 格式。每月 1 日 9:00：FREQ=MONTHLY;BYMONTHDAY=1;BYHOUR=9;BYMINUTE=0。可用 INTERVAL、BYDAY、COUNT、UNTIL。')}>
              <input type="text" className="mono" value={every.rule} spellCheck={false} onChange={(event) => when({ rule: event.target.value })} />
            </Field>
          ) : null}
          <div className="task-at">
            {every.kind === 'rule' ? null : (
              <div className="task-pair">
                {every.kind === 'hours' ? (
                  <>
                    <Field group label={t('每隔')}>
                      <Choose label={t('每隔')} value={String(every.hours)} options={inHours([...HOURS, every.hours])} onChange={(hours) => when({ hours: Number(hours) })} />
                    </Field>
                    <Field label={t('第几分')} wrong={say('minute', true)}>
                      <input type="text" inputMode="numeric" value={Number.isNaN(every.minute) ? '' : String(every.minute)} onChange={(event) => when({ minute: /^\d{1,2}$/.test(event.target.value.trim()) ? Number(event.target.value) : Number.NaN })} />
                    </Field>
                  </>
                ) : (
                  <>
                    {every.kind === 'once' ? (
                      <Field group label={t('日期')}>
                        <Choose label={t('日期')} value={every.date} options={daysAhead(new Date(), every.date)} onChange={(date) => when({ date })} />
                      </Field>
                    ) : null}
                    <Field label={t('时间')} wrong={say('time', every.time.trim().length >= 3)}>
                      <input type="text" inputMode="numeric" value={every.time} spellCheck={false} onChange={(event) => when({ time: event.target.value })} onKeyDown={nudge} onBlur={() => when({ time: timeOf(every.time) ?? every.time })} />
                    </Field>
                  </>
                )}
              </div>
            )}
            <p className={over ? 'say wrong' : 'say'} aria-live="polite">
              <b>{reads ?? t('时间尚未填写完整')}</b>
              <span>{reads === undefined || known === undefined || known.bad !== undefined ? '\u00a0' : over ? t('此时间已过，不会运行') : nextWords(known.times)}</span>
            </p>
          </div>
        </div>
        <Field group label={t('所在项目')} wrong={say('project', gone)}>
          <Choose
            label={t('所在项目')}
            value={draft.project}
            {...(draft.project === '' ? { shown: t('选择项目') } : {})}
            options={[...[...names].map(([path, name]) => ({ value: path, name, ...(projects.find((one) => one.path === path)?.there === false ? { note: t('文件夹不存在') } : {}) })), { value: OTHER, name: t('选择其他文件夹…') }]}
            onChange={(value) => void pickProject(value)}
          />
        </Field>
        <p className="task-alone">
          <b>{t('运行时无人值守')}</b>
          <span>{alone(draft.mode, shutIn)}</span>
        </p>
        <More
          name={t('更多选项')}
          open={tried > 0 && wrong.budget !== undefined}
          now={[t('权限：{mode}', { mode: t(MODES[draft.mode].name) }), t('每次最多 {n} token', { n: budget === undefined ? '—' : grouped(budget) }), t('错过 {n} 小时内补做', { n: Number(draft.lateHours) }), zoneName(draft.timeZone)].join(' · ')}
        >
          <div className="task-more">
            <Field group label={t('权限')}>
              <Segmented label={t('权限')} options={RUN_MODES.map((value) => ({ value, name: t(MODES[value].name) }))} value={draft.mode} onChange={(mode) => change({ mode })} />
            </Field>
            <Field label={t('每次的预算（token）')} wrong={say('budget', draft.budget.trim() !== '')} hint={t('用完即停止。')}>
              <input type="text" inputMode="numeric" value={draft.budget} onChange={(event) => change({ budget: event.target.value })} onBlur={() => budget !== undefined && change({ budget: grouped(budget) })} />
            </Field>
            <Field group label={t('错过后的补做时限')} hint={t('电脑休眠或 sccode 未运行时会错过，只补做最近一次。')}>
              <Choose label={t('错过后的补做时限')} value={draft.lateHours} options={inHours([...LATE, Number(draft.lateHours)])} onChange={(lateHours) => change({ lateHours })} />
            </Field>
            <Field group label={t('时区')}>
              <Choose label={t('时区')} value={draft.timeZone} shown={zoneName(draft.timeZone)} options={zones} onChange={(timeZone) => change({ timeZone })} />
            </Field>
            <Field label={t('名称（可选）')}>
              <input type="text" value={draft.name} placeholder={t('默认取第一行')} onChange={(event) => change({ name: event.target.value })} />
            </Field>
          </div>
        </More>
      </form>
    </TasksPage>
  );
}
