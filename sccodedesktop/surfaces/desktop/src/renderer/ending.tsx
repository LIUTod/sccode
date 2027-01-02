/**
 * How a turn ended, at its foot: how long it took and its steps, what goes on after the last one and begins the next,
 * how the goal did that ended with it, the rest (when, its tokens, copying the answer) once the pointer or the keyboard
 * is there; and, for one that failed or was cut off, what happened, the one thing that helps, going on with it, and
 * asking again from where it stood.
 */

import { memo, useState } from 'react';

import { canWaitUntil, cutOff, goesOnAt, notWritten } from '@sccode/session/cutoff';
import { goesByItself, type Goal } from '@sccode/session/goal';
import type { TurnView } from '@sccode/session/transcript';
import { tookWords, turnLine } from '@sccode/session/words';

import { bench } from './bench.ts';
import { clock } from './clock.ts';
import { dayLimitIn } from './appwords.ts';
import { behindWords, endedWell } from './endwords.ts';
import { failureWords, sinceWords, type Remedy } from './failures.ts';
import { Manage, usePlanTrouble } from './settings/plan.tsx';
import { holding } from './find.ts';
import { goalEnded, goalEndWords, goalIn } from './goalview.ts';
import { phrase, t } from './i18n.ts';
import { Icon } from './icons.tsx';
import { useKept } from './kept.ts';
import { CopiedSign, copiedWords, copyText, useCopied } from './copying.tsx';
import { tokens } from './meters.ts';
import { AnswerLineActs, type AnswerSaid } from './quote.tsx';
import { toggleSmallWindow } from './panels.tsx';
import { getPrefs } from './prefs.ts';
import { whyOf } from './problems.ts';
import { openSettings } from './settings/nav.ts';
import { goOn } from './stageparts.tsx';
import { useModelTitle } from './modeltitle.ts';
import { actions, useStore } from './store.ts';
import { stepsTold } from './stretches.ts';
import { modelAsked } from './switches.ts';
import { openTasks } from './taskview.ts';
import { continueTurn, retryTurn } from './work.ts';

/** A word that copies, and says for a moment how it went. */
export function CopyWords({ text, label, icon = false }: { readonly text: () => string; readonly label: string; readonly icon?: boolean }) {
  const { how, take } = useCopied();
  return (
    <button type="button" data-act="copy" title={label} onClick={() => take(copyText(text()))}>
      {icon ? <CopiedSign how={how} /> : null}
      {copiedWords(how, t('复制'))}
    </button>
  );
}

/** What the model said in a turn, as it wrote it. */
const wordsOf = (turn: TurnView): string =>
  turn.items
    .flatMap((item) => (item.kind === 'words' && item.who === 'agent' ? [item.parts.flatMap((part) => (part.type === 'text' ? [part.text] : [])).join('\n')] : []))
    .filter((text) => text.trim() !== '')
    .join('\n\n');

/** How long turns took, and their tokens. */
export interface Took {
  readonly ms: number;
  readonly tokens: number;
  readonly cached: number;
}
export const NOTHING_YET: Took = { ms: 0, tokens: 0, cached: 0 };
/** With this one. */
export const tookWith = (before: Took, turn: TurnView): Took => ({ ms: before.ms + (Date.parse(turn.ended ?? '') - Date.parse(turn.started) || 0), tokens: before.tokens + turn.tokens, cached: before.cached + (turn.cached ?? 0) });

interface FootProps {
  readonly turn: TurnView;
  /** The last, with nothing under way, and the person's to act on: gone on with or asked again when cut off, given more where the budget ran out. */
  readonly last: boolean;
  /** How long it took and its steps are said already, over its last words (`course.tsx`): only what is shown under the pointer is left. */
  readonly said?: boolean;
  /** The words that end it: what can be done with them is in this line, not over it. */
  readonly answer?: AnswerSaid | undefined;
  /** What the turns took that it goes on with: to the person they are one. */
  readonly before?: Took;
}

/** Whether the person can have the last turn go on: it was cut off, and no goal goes on by itself. */
const useCanGoOn = (session: string, turn: TurnView, last: boolean): boolean => useStore((state) => last && cutOff(turn) !== undefined && !goesByItself(goalIn(state.sessions[session]?.lines ?? [])));
/** Whether they can by saying so: they stopped it, or its budget ran out and was changed since. With a goal that stands, going on is the goal's (`goalline.tsx`). */
const useCanSayOn = (session: string, turn: TurnView, last: boolean): boolean =>
  useStore((state) => {
    if (!last || cutOff(turn) !== undefined || (turn.state !== 'stopped' && turn.state !== 'budget')) return false;
    const lines = state.sessions[session]?.lines ?? [];
    const goal = goalIn(lines);
    if (goal !== undefined && goal.state !== 'done') return false;
    return turn.state === 'stopped' || lines.findLast((line) => (line.kind === 'set' && line.what === 'budget') || line.kind === 'turn-end')?.kind === 'set';
  });

/** The goal that ended, or stopped, with the last turn. */
const useGoalEnd = (session: string, last: boolean): Goal | undefined => useStore((state) => (last ? goalEnded(state.sessions[session]) : undefined));
/** The members and commands at work in the background whose end begins the next turn by itself, as the service tells of them. */
function useBehind(session: string, last: boolean): string | undefined {
  const members = bench.use((now) => (last ? (now.doing[session]?.awaits?.members ?? 0) : 0));
  const jobs = bench.use((now) => (last ? (now.doing[session]?.awaits?.jobs ?? 0) : 0));
  return members + jobs === 0 ? undefined : behindWords({ members, jobs });
}

export const Foot = memo(function Foot({ turn, last, said: told = false, answer, before = NOTHING_YET }: FootProps) {
  const session = useStore((state) => state.active);
  const goes = useCanGoOn(session, turn, last);
  const says = useCanSayOn(session, turn, last);
  const goal = useGoalEnd(session, last);
  const goalEnd = goal === undefined ? undefined : goalEndWords(goal);
  const behind = useBehind(session, last);
  const took = turn.ended === undefined ? undefined : tookWords(before.ms + Date.parse(turn.ended) - Date.parse(turn.started), getPrefs().language);
  const all = tookWith(before, turn);
  const steps = stepsTold(turn);
  const line = endedWell(turn) ? [took, ...(steps > 0 ? [t('{n} 步', { n: steps })] : [])].join(' · ') : turnLine({ ...turn, steps }, getPrefs().language);
  const said = wordsOf(turn);
  const limited = turn.state === 'budget' && turn.items.some((item) => item.kind === 'words' && item.who === 'app' && item.parts.some((part) => part.type === 'text' && dayLimitIn(part.text) !== undefined));
  return (
    <div className={`foot${endedWell(turn) ? '' : ' told'}`}>
      <div className="foot-line">
        {told ? null : <span>{line}</span>}
        {behind === undefined ? null : (
          <span className="foot-behind">
            <i className="dot running" />
            {behind}
          </span>
        )}
        {goalEnd === undefined ? null : <span className="foot-goal">{goalEnd.said}</span>}
        {/* One that ended otherwise says why itself. */}
        {goalEnd?.why === undefined || !endedWell(turn) ? null : <span className="ell">{goalEnd.why}</span>}
        {turn.error === undefined ? null : <span className="ell">{turn.error}</span>}
        {goes ? <GoOnButton look="link" /> : null}
        {says ? <SayOnButton /> : null}
        {last && turn.state === 'lost' && !goes ? <RetryButton look="link" /> : null}
        {turn.state === 'budget' && last ? (
          <button type="button" className="link" data-act="budget" onClick={() => (limited ? openTasks({ page: 'all' }) : toggleSmallWindow('budget'))}>
            {limited ? t('调整每日上限') : t('调整上限')}
          </button>
        ) : null}
      </div>
      <span className="more">
        {answer !== undefined ? <AnswerLineActs {...answer} /> : said === '' ? null : <CopyWords text={() => said} label={t('将本轮回复复制为 Markdown')} />}
        <time dateTime={turn.ended}>{clock(turn.ended)}</time>
        {all.tokens > 0 ? <span title={t('新增：本轮新发给模型和模型写出的内容。缓存：每次提问都要重发、模型服务已存有的内容，计费通常低得多。')}>{all.cached === 0 ? `${tokens(all.tokens)} token` : t('新增 {fresh} · 缓存 {cached} token', { fresh: tokens(all.tokens - all.cached), cached: tokens(all.cached) })}</span> : null}
      </span>
    </div>
  );
});

/** What begins a turn for the last one; begun, the turn that follows says so itself. */
function TurnButton({ look, act, title, name, run }: { readonly look: 'link' | 'button'; readonly act: string; readonly title: string; readonly name: string; readonly run: (session: string) => Promise<boolean> }) {
  const session = useStore((state) => state.active);
  const [asked, setAsked] = useState(false);
  return (
    <button
      type="button"
      className={look === 'link' ? 'link' : 'btn quiet small'}
      data-act={act}
      title={title}
      disabled={asked}
      onClick={() => {
        setAsked(true);
        void run(session).then((done) => done || setAsked(false));
      }}
    >
      {name}
    </button>
  );
}
const RetryButton = ({ look }: { readonly look: 'link' | 'button' }) => <TurnButton look={look} act="retry-turn" title={t('从中断处重试')} name={look === 'link' ? t('重试本轮') : t('重试')} run={retryTurn} />;
const GoOnButton = ({ look }: { readonly look: 'link' | 'button' }) => <TurnButton look={look} act="continue-turn" title={t('从中断处继续，已完成的步骤保留')} name={t('继续|turn')} run={continueTurn} />;
const SayOnButton = () => <TurnButton look="link" act="say-on" title={t('发送「继续」')} name={t('继续|turn')} run={(session) => goOn(session, false)} />;

/** The service's own words: a line or two, all of them on a click. */
function Raw({ text, name }: { readonly text: string; readonly name: string }) {
  const [open, setOpen] = useKept(`raw:${name}`, false);
  const long = text.length > RAW_CHARACTERS || text.split('\n').length > RAW_LINES;
  if (!long) return <p className="failure-raw">{text}</p>;
  return (
    <p className={open ? 'failure-raw open' : 'failure-raw folded'}>
      <span>{text}</span>
      <button type="button" className="link" aria-expanded={open} onClick={() => setOpen(!open)}>
        {open ? t('收起') : t('展开全部')}
      </button>
    </p>
  );
}
const RAW_LINES = 3;
const RAW_CHARACTERS = 280;

/** `last`: nothing came after it, so it can be asked again. */
export const FailureCard = memo(function FailureCard({ turn, last }: { readonly turn: TurnView; readonly last: boolean }) {
  const session = useStore((state) => state.active);
  const [open, setOpen] = useKept(`raw-line:${session}:${turn.started}`, false);
  const model = useStore((state) => (last ? modelAsked(state.sessions[session]?.lines ?? [], turn.ended, state.sessions[session]?.model) : ''));
  const titled = useModelTitle();
  const goes = useCanGoOn(session, turn, last);
  const goesAt = useStore((state) => (last ? goesOnAt(state.sessions[session]?.lines ?? [])?.at : undefined));
  const goal = useGoalEnd(session, last);
  const { title: named, what, remedy } = failureWords(turn.failure, turn.error);
  const planned = usePlanTrouble(model, turn.failure);
  // A plan signed in to has no key that could be wrong.
  const title = planned !== undefined && turn.failure === 'key' ? phrase('需要重新登录') : named;
  const steps = stepsTold(turn);
  const record = notWritten(turn.error);
  /** What kept the record from being written, in words. */
  const why = record ? whyOf(turn.error!).why : undefined;
  // Asked again since, or gone past: what it was in a line.
  if (!last)
    return (
      <div className="foot told">
        <div className="foot-line">
          <span data-told="">{turnLine({ ...turn, steps }, getPrefs().language)}</span>
          <span data-told="">{t(title)}</span>
          {turn.error === undefined ? null : (
            <button type="button" className="link quiet" aria-expanded={open} ref={open ? undefined : holding(() => turn.error!)} onClick={() => setOpen(!open)}>
              <Icon name="right" className={open ? 'chev open' : 'chev'} />
              {record ? t('错误信息') : t('服务返回的内容')}
            </button>
          )}
          {open ? <pre className="failure-said">{turn.error}</pre> : null}
        </div>
      </div>
    );
  const took = turn.ended === undefined ? undefined : tookWords(Date.parse(turn.ended) - Date.parse(turn.started), getPrefs().language);
  const go = REMEDIES[remedy];
  const until = goes ? canWaitUntil(turn) : undefined;
  const canWait = until !== undefined && Date.parse(until) > Date.now() ? until : undefined;
  // One sentence after another: in English with a space between.
  const gap = getPrefs().language === 'en' ? ' ' : '';
  return (
    <section className="failure" role="alert" aria-label={t(title)}>
      <header data-told="">
        <span className="slot"><i className="dot bad" /></span>
        <b>{t(title)}</b>
        <span className="when">{[t('失败'), ...(took === undefined ? [] : [took])].join(' · ')}</span>
      </header>
      <p data-told="">
        {why === undefined ? null : t('原因：{why}。', { why })}
        {gap}
        {(planned ?? t(what)).split('{model}').flatMap((part, at) => (at === 0 ? [part] : [model === '' ? t('当前模型') : <code key="model">{titled(model)}</code>, part]))}
        {gap}
        {goesAt !== undefined ? t('将于 {time} 自动继续。', { time: clock(goesAt) }) : turn.until !== undefined ? t('模型服务给出的恢复时间：{time}。', { time: clock(turn.until) }) : turn.since !== undefined ? sinceWords(turn.failure, clock(turn.since)) : null}
        {gap}
        {steps > 0 ? t('已完成的 {n} 步保留，可从中断处继续。', { n: steps }) : null}
        {gap}
        {turn.changed.length === 0 && !record ? t('本轮未修改文件。') : null}
        {gap}
        {goal === undefined ? null : goal.resumeAt === undefined ? t('{said}。', { said: goalEndWords(goal).said }) : t('目标等待模型服务，{time} 重试。', { time: clock(goal.resumeAt) })}
      </p>
      {turn.error === undefined ? null : <Raw text={turn.error} name={`${session}:${turn.started}`} />}
      <div className="row start" data-told="">
        {goes ? <GoOnButton look="button" /> : null}
        {goesAt !== undefined ? (
          <button type="button" className="btn quiet small" data-act="continue-not" onClick={() => void continueTurn(session, false)}>
            {t('取消自动继续')}
          </button>
        ) : canWait !== undefined ? (
          <button type="button" className="btn quiet small" data-act="continue-later" title={t('到时自动继续，sccode 需保持运行')} onClick={() => void continueTurn(session, true)}>
            {t('{time} 自动继续', { time: clock(canWait) })}
          </button>
        ) : null}
        {goes ? null : <RetryButton look="button" />}
        {planned !== undefined && turn.failure === 'quota' ? <Manage /> : null}
        {go === undefined ? null : (
          <button type="button" className="btn quiet small" data-act={remedy} onClick={go.run}>
            {t(go.name)}
          </button>
        )}
      </div>
    </section>
  );
});

/** The other thing that helps, besides asking again. */
const REMEDIES: Readonly<Partial<Record<Remedy, { readonly name: string; readonly run: () => void }>>> = {
  models: { name: phrase('打开模型设置'), run: () => openSettings('models') },
  model: { name: phrase('更换模型'), run: () => actions.setPop('model') },
  computer: { name: phrase('查看本机环境'), run: () => openSettings('computer') },
};
