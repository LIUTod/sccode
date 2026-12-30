/**
 * The goal in the input: a pill after the mode while the session has one, saying how far it is; opened,
 * a small window grown out of it with the goal, what it has used of each part of its budget, its turns and its
 * buttons. One is written, or changed, in the input itself (`goalline.tsx`). The record says what the goal is
 * (`goalview.ts`); what it has used is asked of the host when a turn begins or ends and when the goal changes.
 */

import { memo, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';

import type { Checked, Goal, GoalUse } from '@sccode/session/goal';
import { longWords } from '@sccode/session/words';

import { clock } from './clock.ts';
import { goalRounds, MOST_SQUARES } from './goaldraft.ts';
import { asGoal, checkWords, goalIn, goalMarks, goalPill, goalState, goalWhy, type GoalNow } from './goalview.ts';
import { t } from './i18n.ts';
import { useInputWords } from './inputroom.ts';
import { tokens } from './meters.ts';
import { getPrefs } from './prefs.ts';
import { goneOn } from './stepview.ts';
import { transcriptOf } from './steady.ts';
import { useSeconds } from './still.ts';
import { actions, useStore, type Line } from './store.ts';

const NO_LINES: readonly Line[] = [];

/** The dot each state shows: at work, waiting on the person, done, or still. */
const DOTS: Readonly<Record<Goal['state'], string>> = { active: 'running', paused: 'unread', done: 'ok', blocked: 'waiting', out: 'unread', ended: 'unread' };
const dotOf = ({ state, next }: GoalNow): string => (next === true ? 'unread' : DOTS[state]);
/** What it has used, and which turns are its own; and what came of its check, which the record is told of only as the turn ends. */
type Used = GoalUse & { readonly its: readonly number[]; readonly checked?: Checked };
const UNUSED: Used = { turns: 0, minutes: 0, tokens: 0, its: [] };

/** The session's goal, and what it has used as the host counts it; `alone`: the permission is this goal's, while it is worked on. */
function useGoal(id: string): { readonly goal: GoalNow | undefined; readonly use: Used | undefined; readonly alone: boolean } {
  const lines = useStore((state) => state.sessions[id]?.lines ?? NO_LINES);
  const goal = useMemo(() => goalIn(lines), [lines]);
  const waits = useStore((state) => state.sessions[id]?.goalNext);
  const next = useMemo(() => (waits === undefined ? undefined : asGoal(waits)), [waits]);
  const marks = goalMarks(lines).n;
  const [use, setUse] = useState<Used | undefined>();
  const has = goal !== undefined;
  useEffect(() => {
    if (!has) {
      setUse(undefined);
      return;
    }
    let live = true;
    void actions.ask({ kind: 'goal', session: id }).then((answer) => {
      if (live && 'goal' in answer) setUse(answer.used === undefined ? undefined : { ...answer.used, ...(answer.goal?.checked === undefined ? {} : { checked: answer.goal.checked }) });
    });
    return () => {
      live = false;
    };
  }, [id, has, marks]);
  return { goal: next ?? goal, use: next === undefined ? use : UNUSED, alone: goal?.state === 'active' && goal.before !== undefined };
}

/** The pill: shown only while the session has a goal. `row`: what it stands in, which has room for all of its words or not (`inputroom.ts`). */
export function GoalPill({ id, open, row, pickRef, onOpen }: { readonly id: string; readonly open: boolean; readonly row: HTMLElement | null; readonly pickRef: (element: HTMLButtonElement | null) => void; readonly onOpen: () => void }) {
  const { goal, use, alone } = useGoal(id);
  const words = goal === undefined ? undefined : goalPill(goal, use);
  useInputWords(row, words === undefined ? undefined : `${words}\n${String(alone)}`);
  if (goal === undefined || words === undefined) return null;
  const said = goal.next === true ? words : `${words} · ${goalState(goal)}`;
  // How far it is says enough beside its dot.
  const far = words.indexOf(' · ') + 1;
  return (
    <>
      {alone ? <span className="goal-only" title={t('目标停止后，权限恢复为「默认」。').trim()}>{t('仅本目标')}</span> : null}
      <button ref={pickRef} type="button" className={`pick goal ${goal.state}`} aria-haspopup="dialog" aria-expanded={open} title={said} aria-label={said} onClick={onOpen}>
        <i className={`dot ${dotOf(goal)}`} />
        <span>
          {far === 0 ? null : <span className="what">{words.slice(0, far + 2)}</span>}
          {words.slice(far === 0 ? 0 : far + 2)}
        </span>
      </button>
    </>
  );
}

/** How long a turn at work has gone on, counted each second and drawn by itself. */
const Passing = memo(function Passing({ since }: { readonly since: string }) {
  useSeconds();
  return <>{goneOn(Date.now() - Date.parse(since))}</>;
});

/** How wide it is, where there is the room. */
export const GOAL_WIDE = 580;
const PARTS = ['turns', 'tokens', 'minutes'] as const;

/** The small window: the goal as it stands, how much of each part of its budget is used, and its turns so far, each a way to it. Changed, it is written in the input again (`onEdit`). */
export function GoalPop({ id, onEdit }: { readonly id: string; readonly onEdit: () => void }) {
  const { goal, use } = useGoal(id);
  const turns = useStore((state) => transcriptOf(state.sessions[id]?.lines ?? NO_LINES).turns);
  const rounds = useMemo(() => goalRounds(turns, use?.its ?? []), [turns, use?.its]);
  const list = useRef<HTMLUListElement>(null);
  // The latest is in view.
  useLayoutEffect(() => void list.current?.scrollTo(0, list.current.scrollHeight), [rounds.length]);
  const none = goal === undefined;
  useEffect(() => {
    if (none) actions.setPop(undefined);
  }, [none]);
  if (goal === undefined) return null;

  const why = goalWhy(goal);
  const checked = use?.checked ?? goal.checked;
  const { language } = getPrefs();
  const shown = (part: (typeof PARTS)[number], value: number): string => (part === 'tokens' ? tokens(value) : String(Math.round(value)));
  return (
    <>
      <div className="pop-head">
        <span>{t('目标')}</span>
        <small className="goal-state">
          <i className={`dot ${dotOf(goal)}`} />
          {goalState(goal)}
        </small>
      </div>
      <p className="goal-text">{goal.text}</p>
      {why === undefined ? null : <p className={`goal-why ${goal.state}`}>{why}</p>}
      {goal.check !== undefined ? (
        <p className="goal-checked">
          <span>{t('完成检查')}</span>
          <code title={goal.check}>{goal.check}</code>
          <b title={checked === undefined ? undefined : t('最近一次：{time}', { time: clock(checked.at) })}>
            <i className={`dot ${checked?.how === 'passed' ? 'ok' : 'unread'}`} />
            {checkWords(checked === undefined ? {} : { checked })}
          </b>
        </p>
      ) : goal.state !== 'done' ? null : (
        <p className="goal-checked">
          <span>{t('完成检查')}</span>
          <span>{t('未设置，由 Agent 判断为完成')}</span>
        </p>
      )}
      <div className="goal-parts">
        {PARTS.map((part) => {
          const all = goal.budget[part];
          const used = use?.[part] ?? 0;
          return (
            <div key={part} className="goal-part">
              <span>{part === 'turns' ? t('轮数') : part === 'tokens' ? t('token') : t('分钟')}</span>
              {all === undefined ? (
                <span />
              ) : part === 'turns' && all <= MOST_SQUARES ? (
                <span className="goal-squares" aria-hidden="true">
                  {Array.from({ length: all }, (_, n) => (
                    <i key={n} className={n >= used ? 'on' : (rounds.find((one) => one.n === n + 1)?.came ?? 'ran')} />
                  ))}
                </span>
              ) : (
                <span className={`meter${used >= all ? ' warn' : ''}`}>
                  <i style={{ width: `${String(Math.min(100, (used / all) * 100))}%` }} />
                </span>
              )}
              <b>
                {use === undefined ? '—' : shown(part, used)}
                <span> / {all === undefined ? t('不限') : shown(part, all)}</span>
              </b>
            </div>
          );
        })}
      </div>
      {rounds.length === 0 ? null : (
        <ul className="goal-rounds" aria-label={t('目标的各轮')} ref={list}>
          {rounds.map((one) => (
            <li key={one.key}>
              <button type="button" title={one.words === '' ? undefined : one.words} onClick={() => (actions.setPop(undefined), void actions.openAt(id, one.turn))}>
                <span className="nth">{one.n}</span>
                <i className={one.came} />
                <span className="ends">{one.words !== '' ? one.words : one.came === 'live' ? t('进行中') : t('没有文字回复')}</span>
                <span className="files">{one.files === 0 ? null : t('{n} 个文件', { n: one.files })}</span>
                <span className="took">{one.came === 'live' ? <Passing since={one.started} /> : one.ended === undefined ? null : longWords(Date.parse(one.ended) - Date.parse(one.started), language)}</span>
              </button>
            </li>
          ))}
        </ul>
      )}
      {goal.state === 'active' && goal.before !== undefined ? <p className="pop-note">{t('目标停止后，权限恢复为「默认」。')}</p> : null}
      <div className="row">
        <button type="button" className="btn quiet small danger" data-act="end" onClick={() => void actions.goalState('ended').then(() => actions.setPop(undefined))}>
          {t('结束')}
        </button>
        <span className="spacer" />
        <button type="button" className="btn quiet small" onClick={onEdit}>
          {t('编辑')}
        </button>
        {goal.state === 'active' ? (
          <button type="button" className="btn quiet small" title={t('自动逐轮执行，完成、需要处理或达到上限时停止。按停止键暂停目标。')} onClick={() => void actions.goalState('paused')}>
            {t('暂停')}
          </button>
        ) : goal.state === 'paused' || goal.state === 'blocked' ? (
          <button type="button" className="btn primary small" onClick={() => void actions.goalState('active')}>
            {t('继续')}
          </button>
        ) : null}
      </div>
    </>
  );
}
