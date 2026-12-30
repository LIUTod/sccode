/**
 * How this sccode became what it is: what it comes to now, then one line of steps, the latest first, down to the day it began. Each
 * says what is so since, in the words it is kept in, and under it what the person said that it came from; opened, what
 * changed, how its trial went, and the way back. A step taken back stays where it was, faded: it happened too.
 */

import { useState, type ReactNode } from 'react';

import type { GrowthStep, GrowthView } from '@sccode/session/protocol';

import { Empty, Waiting } from '../controls.tsx';
import { NOTE_NAMES } from '../grown.ts';
import { cancelSchedule, endTrial, growth, moreSteps, putBackSkill, revert, useGrowth } from '../growth.ts';
import { Against, Numbers, Said, SeedChanges } from '../growthparts.tsx';
import { beganWords, costWords, effectOf, endedWords, foundWhen, harmWords, isHeading, linesOf, madeNow, noteLine, stepTitle } from '../growthwords.ts';
import { t } from '../i18n.ts';
import { Icon } from '../icons.tsx';
import { notes } from '../notes.ts';
import { causeOf } from '../problems.ts';
import { useStore } from '../store.ts';
import { Told } from '../told.tsx';
import { clock, dayName } from '../when.ts';

/** What sort of step it is, in a word; nothing where its title says so already. */
function sort(step: GrowthStep): string {
  switch (step.kind) {
    case 'note': {
      const name = NOTE_NAMES[step.notes?.[0]?.kind ?? ''];
      return name === undefined ? t('笔记|kind') : t(name);
    }
    case 'seed':
    case 'stopped':
      return t('长期要求');
    case 'skill':
    case 'aside':
      return t('技能');
    case 'schedule':
      return t('定时任务');
    default:
      return '';
  }
}

/** Where it stands, after its sort: on trial, kept, taken back. */
function standing(step: GrowthStep): string | undefined {
  const { trial } = step;
  if (step.kind === 'began' || step.kind === 'stopped') return undefined;
  if (step.back !== undefined) return trial?.ended?.to === 'back' ? (trial.ended.by === 'person' ? t('已手动改回') : t('试行后未保留，已改回')) : step.kind === 'aside' ? t('已恢复使用') : t('已撤销|step');
  if (step.kind === 'note' && step.by === 'app') return t('自动记录|tag');
  if (trial === undefined) return foundWhen(step);
  if (trial.ended === undefined) return t('试行中，第 {n} / {of} 轮', { n: trial.after?.turns ?? 0, of: trial.of });
  return trial.ended.to === 'kept' ? t('试行后保留') : trial.ended.to === 'changed' ? t('试行期间内容被修改') : t('试行期间手动修改');
}

/** The way back from a step, or back to it. */
function wayBack(step: GrowthStep): { readonly name: string; readonly go: () => Promise<boolean> } | undefined {
  if (step.back?.change !== undefined) return { name: t('恢复'), go: () => revert(step.id, step.back!.change!) };
  switch (step.can) {
    case 'revert':
      return { name: t('撤销'), go: () => revert(step.id, step.id) };
    case 'trial':
      return { name: t('立即改回'), go: endTrial };
    case 'skill':
      return { name: step.aside?.former === undefined ? t('恢复使用') : t('恢复使用新版本'), go: () => putBackSkill(step.skill ?? '') };
    case 'schedule':
      return { name: t('取消'), go: () => cancelSchedule(step.id, step.schedule ?? '') };
    default:
      return undefined;
  }
}

/** Notes put in and taken out, as they are read: their date, words and origin are in the file. */
function NoteLines({ file }: { readonly file: GrowthStep['files'][number] }) {
  return (
    <ul className="g-lines">
      {file.lines.flatMap((line, at) => {
        const note = noteLine(line.text);
        return note === undefined
          ? []
          : [
              <li key={at} className={line.kind}>
                <span className="g-mark" aria-label={line.kind === 'add' ? t('新增') : t('删除|mark')}>
                  {line.kind === 'add' ? '+' : '−'}
                </span>
                <span>
                  <Told text={note.text} />
                </span>
              </li>,
            ];
      })}
      {file.more > 0 ? <li className="muted small">{t('还有 {n} 行', { n: file.more })}</li> : null}
    </ul>
  );
}

/** The lines of the files a step changed; nothing for one a trial says better. */
function Files({ step }: { readonly step: GrowthStep }) {
  const files = step.files.filter((file) => file.lines.length > 0 || file.binary === true);
  if (files.length === 0) return null;
  return (
    <>
      {files.map((file) => (
        <div key={file.path} className="g-file">
          <span className="path">{file.path}</span>
          {file.path.startsWith('notes/') ? (
            <NoteLines file={file} />
          ) : file.binary === true ? (
            <p className="muted small">{t('不是文本文件，不显示内容。')}</p>
          ) : (
            <div className="diff">
              {file.lines.map((line, at) => (
                <span key={at} className={madeNow(file) ? undefined : line.kind}>
                  {line.text === '' ? ' ' : line.text}
                </span>
              ))}
              {file.more > 0 ? <span className="hunk">{t('还有 {n} 行', { n: file.more })}</span> : null}
            </div>
          )}
        </div>
      ))}
    </>
  );
}

/** What opening a step shows: the change itself, how it went, what it cost. */
function Detail({ step }: { readonly step: GrowthStep }) {
  const { trial, aside, offer } = step;
  const parts: ReactNode[] = [];
  if (trial !== undefined) {
    const ended = endedWords(trial);
    parts.push(
      <p key="why">
        <Told text={trial.why} />
      </p>,
      <p key="began" className="muted small">
        {beganWords(trial)}
      </p>,
    );
    if (trial.lines.length > 0) parts.push(<SeedChanges key="lines" trial={trial} />);
    else parts.push(<Files key="files" step={step} />);
    if (ended !== undefined) parts.push(<p key="ended">{ended}</p>);
    if (trial.before !== undefined && trial.after !== undefined) parts.push(<Numbers key="numbers" before={trial.before} after={trial.after} names={[t('试行前'), trial.ended === undefined ? t('试行中') : t('试行期间')]} />, <Against key="against" against={trial.against} />);
    if (trial.tokens !== undefined)
      parts.push(
        <p key="cost" className="muted small">
          {costWords(trial.tokens)}
        </p>,
      );
  } else if (aside !== undefined) {
    // Scripts that did not work are told by the lines they ended with; how the other turns went says nothing of them.
    if (aside.why !== 'broke') parts.push(<Numbers key="numbers" before={aside.others} after={aside.used} names={[t('未使用该技能的轮'), t('使用该技能的轮')]} />);
    parts.push(<Against key="against" against={aside.against} />);
  } else if (offer !== undefined) {
    parts.push(
      <p key="said" className="g-from">
        {step.words.map((words, at) => (
          <Said key={at} words={words} />
        ))}
      </p>,
    );
  } else parts.push(<Files key="files" step={step} />);
  return <div className="g-detail">{parts}</div>;
}

function Step({ step, open, onOpen }: { readonly step: GrowthStep; readonly open: boolean; readonly onOpen: () => void }) {
  const busy = growth.use((state) => state.busy);
  const title = stepTitle(step);
  const back = wayBack(step);
  const state = standing(step);
  const sorted = sort(step);
  // What there is to open: nothing under the day it began, nor under one that only says that drafting stopped.
  const opens = step.trial !== undefined || step.aside !== undefined || step.offer !== undefined || step.files.some((file) => file.lines.length > 0 || file.binary === true);
  const said = step.offer !== undefined ? [] : step.words.filter((words) => words.text !== '').slice(0, step.kind === 'note' ? 1 : 3);
  const { trial, aside } = step;
  const numbers =
    trial?.ended?.by === 'ruler' && trial.before !== undefined && trial.after !== undefined
      ? effectOf(trial.before, trial.after)
      : aside !== undefined
        ? harmWords(aside)
        : undefined;
  const meta = [sorted, state, numbers].filter((part) => part !== undefined && part !== '').join(' · ');
  // Opened, each new line of a trial has the words it rests on beside it.
  const inside = open && trial?.lines.some((line) => (line.notes?.length ?? 0) > 0) === true;
  const changes = step.kind !== 'note' && step.kind !== 'began' && step.kind !== 'tidy' && step.kind !== 'import';
  return (
    <li className={`g-step${changes ? ' weighs' : ''}${step.back === undefined ? '' : ' back'}${open ? ' open' : ''}`} data-kind={step.kind} data-step={step.id} data-live={step.trial !== undefined && step.trial.ended === undefined ? '' : undefined}>
      <i className="g-node" aria-hidden="true" />
      <div className="g-body">
        <div className="g-head">
          {opens ? (
            <button type="button" className="g-title" aria-expanded={open} onClick={onOpen}>
              <Told text={title} />
            </button>
          ) : (
            <span className="g-title">
              <Told text={title} />
            </span>
          )}
          <span className="g-end">
            <span className="time">{clock(step.at)}</span>
            {back === undefined || step.can === 'trial' ? null : (
              <button type="button" className="btn quiet small" disabled={busy !== undefined} onClick={() => void back.go()}>
                {busy === step.id ? t('正在处理…') : back.name}
              </button>
            )}
          </span>
        </div>
        {meta === '' ? null : (
          <p className="g-sort">
            <span>{meta}</span>
            {step.kind === 'note' ? said.map((words, at) => <Said key={at} words={words} />) : null}
            {step.can === 'trial' ? (
              <button type="button" className="btn quiet small g-keep" disabled={busy !== undefined} onClick={() => void endTrial()}>
                {busy === 'trial' ? t('正在改回…') : t('立即改回')}
              </button>
            ) : null}
          </p>
        )}
        {step.kind === 'note' || said.length === 0 || inside ? null : (
          <p className="g-from">
            {said.map((words, at) => (
              <Said key={at} words={words} />
            ))}
          </p>
        )}
        {open ? <Detail step={step} /> : null}
      </div>
    </li>
  );
}

/** What it comes to: how much is in use of what the person said, and how much was tried and not kept. */
function Learnt({ view, steps, more }: { readonly view: GrowthView; readonly steps: readonly GrowthStep[]; readonly more: boolean }) {
  const kept = notes.use((state) => state.view);
  const asks = linesOf(view.seed.rows).filter((row) => !isHeading(row.text)).length;
  const noted = kept === undefined || kept === null ? undefined : [kept.person, kept.self, kept.project].reduce((sum, one) => sum + (one?.entries.length ?? 0), 0);
  const back = steps.filter((step) => step.trial?.ended?.to === 'back' || step.kind === 'aside').length;
  const figures: readonly (readonly [name: string, count: string, beside?: string])[] = [
    view.trial === undefined ? [t('长期要求'), String(asks)] : [t('长期要求'), String(asks), t('{n} 条试行中', { n: 1 })],
    ...(noted === undefined ? [] : [[t('Agent 笔记'), String(noted)] as const]),
    ...(view.drafting.state === 'going' ? [[t('Agent 编写的技能'), String(view.skills.length)] as const] : []),
    [t('试行后未保留'), more ? `${String(back)}+` : String(back)],
  ];
  return (
    <section className="l-sum" aria-label={t('自进化')}>
      <p>{t('sccode 从对话中的要求、决定和纠正中学习，用于以后的会话。来自对话的条目注明原话；试行得出结果后，注明撤销、停止、纠正的次数变化。')}</p>
      <dl>
        {figures.map(([name, count, beside]) => (
          <div key={name}>
            <dt>{name}</dt>
            <dd>
              {count}
              {beside === undefined ? null : <small>{beside}</small>}
            </dd>
          </div>
        ))}
      </dl>
    </section>
  );
}

export function Grown() {
  const connected = useStore((state) => state.connected);
  useGrowth('view', connected);
  useGrowth('steps', connected);
  const view = growth.use((state) => state.view);
  const steps = growth.use((state) => state.steps);
  const more = growth.use((state) => state.more);
  const problem = growth.use((state) => state.problem);
  const [open, setOpen] = useState<string | undefined>();
  if (view === undefined || steps === undefined)
    return (
      <div className="late">
        <Waiting />
      </div>
    );
  const days: { day: string; steps: GrowthStep[] }[] = [];
  for (const step of steps) {
    const day = dayName(step.at).name;
    if (days.at(-1)?.day === day) days.at(-1)!.steps.push(step);
    else days.push({ day, steps: [step] });
  }
  return (
    <div className="g-line">
      {problem === undefined ? null : <p className="muted small">{t('自进化记录不可用：{why}', { why: causeOf(problem) })}</p>}
      {steps.length === 0 || view === null ? null : <Learnt view={view} steps={steps} more={more} />}
      {steps.length === 0 ? <Empty>{t('暂无记录。笔记、长期要求和技能的变化记录在此，可以撤销。')}</Empty> : <p className="part-foot">{t('带「撤销」的记录可单独撤销，撤销后可再恢复。')}</p>}
      <div className="g-days">
        {days.map(({ day, steps: its }) => (
          <section key={day} className="g-day" aria-label={day}>
            <h4>{day}</h4>
            <ol>
              {its.map((step) => (
                <Step key={step.id} step={step} open={open === step.id} onOpen={() => setOpen(open === step.id ? undefined : step.id)} />
              ))}
            </ol>
          </section>
        ))}
      </div>
      {more ? (
        <button type="button" className="btn quiet small g-more" onClick={() => void moreSteps()}>
          <Icon name="down" />
          {t('更早的记录')}
        </button>
      ) : null}
    </div>
  );
}

