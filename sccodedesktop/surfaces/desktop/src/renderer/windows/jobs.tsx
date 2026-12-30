/**
 * Background commands: those running, with how long, their last lines and stopping them, and those
 * that ended, with how; each one's whole output on asking. This session's (its members' with it), or those of every
 * session open in the service. They belong to the service: when it stops they end with it, and that is said as it is.
 */

import { useEffect, useMemo, useState } from 'react';

import { tellingLine } from '@sccode/session/words';

import { settled } from '../ansi.ts';
import { clock } from '../clock.ts';
import { Empty, Hint, Segmented } from '../controls.tsx';
import { t } from '../i18n.ts';
import { useKept } from '../kept.ts';
import { Inked, Output } from '../printed.tsx';
import { goneOn, tookOf } from '../stepview.ts';
import { useSeconds } from '../still.ts';
import { actions, useStore } from '../store.ts';
import { refreshJobs, stopJob, work, type Job } from '../work.ts';

/** One that has run this long is asked about before it is stopped: what it did would be lost. */
const LONG_RUN_MS = 60_000;
/** The question goes away by itself. */
const ASK_MS = 5000;
const NONE: readonly Job[] = [];

const tookBy = ({ began, ended }: Job, now: number): string => (ended === undefined ? goneOn(now - Date.parse(began)) : tookOf(Date.parse(ended.at) - Date.parse(began)));

/** How it ended, in a word, and whether that is a failure. */
export function endingOf(job: Job): { readonly word: string; readonly bad: boolean } {
  const { ended } = job;
  if (ended === undefined) return { word: t('运行中'), bad: false };
  if (ended.lost === 'unknown') return { word: t('状态不明'), bad: true };
  if (ended.lost === 'ended') return { word: t('随 sccode 后台停止'), bad: false };
  if (ended.broke !== undefined) return { word: t('连接中断'), bad: true };
  if (ended.error !== undefined) return { word: t('无法运行'), bad: true };
  if (ended.stopped !== undefined) return { word: ended.stopped === 'the session ended' ? t('随会话停止') : t('已停止'), bad: false };
  if (job.moved === 'left') return { word: t('已结束'), bad: false };
  if (ended.signal !== null) return { word: t('被 {signal} 结束', { signal: ended.signal }), bad: true };
  return ended.code === 0 ? { word: t('已完成'), bad: false } : { word: t('退出码 {code}', { code: ended.code ?? '' }), bad: true };
}

function StopButton({ job, now }: { readonly job: Job; readonly now: number }) {
  const [step, setStep] = useState<'idle' | 'sure' | 'asked'>('idle');
  useEffect(() => {
    if (step !== 'sure') return;
    const timer = setTimeout(() => setStep('idle'), ASK_MS);
    return () => clearTimeout(timer);
  }, [step]);
  const press = (): void => {
    if (step === 'idle' && now - Date.parse(job.began) >= LONG_RUN_MS) return setStep('sure');
    setStep('asked');
    void stopJob(job).then((done) => done || setStep('idle'));
  };
  return (
    <button type="button" className={`btn small ${step === 'sure' ? 'sure' : 'quiet'}`} data-act="stop-job" disabled={step === 'asked'} onClick={press}>
      {step === 'asked' ? t('正在停止') : step === 'sure' ? t('已运行 {time}，确认停止', { time: tookBy(job, now) }) : t('停止')}
    </button>
  );
}

function Row({ job, now, elsewhere }: { readonly job: Job; readonly now: number; /** Shown among other sessions': the session it is in. */ readonly elsewhere: string | undefined }) {
  const name = `job:${job.member?.session ?? job.session}:${job.id}`;
  // Kept by its name: a command that ends goes from one list to the other, and what was opened stays open.
  const [open, setOpen] = useKept(name, false);
  const running = job.ended === undefined;
  const { word, bad } = endingOf(job);
  const last = useMemo(() => settled(job.tail).replace(/\s+$/, '').split('\n').slice(running ? -3 : -1).join('\n'), [job.tail, running]);
  const facts = [
    running ? t('已运行 {time}', { time: tookBy(job, now) }) : t('用时 {time}', { time: tookBy(job, now) }),
    running ? t('{time} 开始', { time: clock(job.began) }) : t('{time} 结束', { time: clock(job.ended?.at) }),
    job.moved === 'person' ? t('由用户转到后台') : job.moved === 'heard' ? t('收到新消息后转到后台') : job.moved === 'time' ? t('运行时间较长，自动转到后台') : job.moved === 'left' ? t('命令结束后仍在运行的程序，不显示输出') : undefined,
    job.member === undefined ? undefined : t('成员 {name}', { name: job.member.name }),
    elsewhere,
  ].filter((fact) => fact !== undefined);
  return (
    <li className="block job" data-job={job.id}>
      <span className="slot">
        <i className={`dot ${running ? 'running' : bad ? 'bad' : job.ended?.code === 0 ? 'ok' : 'unread'}`} />
      </span>
      <div className="body">
        <div className="line">
          <span className="grow object ell" title={job.command}>
            {tellingLine(job.command)}
          </span>
          <span className={bad ? 'st bad' : 'st'}>{word}</span>
        </div>
        <span className="why">{facts.join(' · ')}</span>
        {open ? (
          <>
            {job.command.trim().includes('\n') ? <pre className="given">{job.command.trim()}</pre> : null}
            <Output name={name} text={job.tail} live={running} source={job.bytes > new TextEncoder().encode(job.tail).length ? { session: job.member?.session ?? job.session, job: job.id } : undefined} />
            {job.tail.trim() === '' && job.moved !== 'left' ? <p className="step-note">{t('没有输出')}</p> : null}
          </>
        ) : last === '' ? null : (
          <pre className="tail-box">
            <Inked text={last} />
          </pre>
        )}
        <div className="row start">
          <button type="button" className="btn quiet small" data-act="job-output" aria-expanded={open} onClick={() => setOpen(!open)}>
            {open ? t('收起输出') : t('查看输出')}
          </button>
          {running ? <StopButton job={job} now={now} /> : null}
          {elsewhere === undefined ? null : (
            <button type="button" className="btn quiet small" onClick={() => void actions.open(job.session)}>
              {t('打开会话')}
            </button>
          )}
        </div>
      </div>
    </li>
  );
}

export function Jobs({ session }: { readonly session: string }) {
  const [which, setWhich] = useState<'here' | 'all'>('here');
  const byId = work.use((now) => now.jobs);
  const summaries = useStore((state) => state.summaries);
  useEffect(() => void refreshJobs(which === 'here' ? session : undefined), [session, which]);
  const jobs = which === 'here' ? (byId[session] ?? NONE) : Object.values(byId).flatMap((one) => one ?? []);
  const running = jobs.filter((job) => job.ended === undefined);
  const ended = jobs.filter((job) => job.ended !== undefined).sort((a, b) => (b.ended?.at ?? '').localeCompare(a.ended?.at ?? ''));
  // The clock runs only while something does.
  const now = useSeconds(running.length > 0).getTime();
  const titleOf = (id: string): string => summaries.find((one) => one.id === id)?.title || t('会话');
  const groups = [
    { title: t('进行中'), rows: running },
    { title: t('已结束'), rows: ended },
  ].filter((group) => group.rows.length > 0);
  return (
    <>
      <Segmented label={t('范围')} options={[{ value: 'here', name: t('本会话') }, { value: 'all', name: t('全部会话') }]} value={which} onChange={setWhich} />
      {jobs.length === 0 ? <Empty>{which === 'here' ? t('本会话没有后台命令。运行较久的命令会自动转到后台，也可在步骤上选择「转到后台」。') : t('没有后台命令。')}</Empty> : null}
      {groups.map((group) => (
        <section className="group" key={group.title}>
          <h4 className="sub">
            {group.title} <b className="count">{group.rows.length}</b>
          </h4>
          <ul className="list">
            {group.rows.map((job) => (
              <Row key={`${job.member?.session ?? job.session}:${job.id}`} job={job} now={now} elsewhere={which === 'all' && job.session !== session ? titleOf(job.session) : undefined} />
            ))}
          </ul>
        </section>
      ))}
      <Hint>{t('关闭窗口或退出 sccode 后，后台命令继续运行；关机时一并结束。命令结束后，Agent 会收到结果。')}</Hint>
    </>
  );
}
