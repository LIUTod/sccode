/**
 * The goal in the input: a pill after the mode while the session has one, saying how far it is; opened,
 * a small window grown out of it with the goal, what it has used of each part of its budget, and its buttons. The
 * same window sets a goal (from the function menu) or changes one. The record says what the goal is (`goalview.ts`);
 * what it has used is asked of the host when a turn begins or ends and when the goal changes.
 */

import { useEffect, useMemo, useRef, useState } from 'react';

import { badBudget, type Goal, type GoalBudget } from '@sccode/session/goal';

import { GOAL_STATES, goalIn, goalPill, goalWhy, type GoalUse } from './goalview.ts';
import { Switch } from './controls.tsx';
import { sentences, t } from './i18n.ts';
import { useInputWords } from './inputroom.ts';
import { tokens } from './meters.ts';
import { scanned } from './scanned.ts';
import { useShutIn } from './shutin.ts';
import { actions, useStore, type Line } from './store.ts';

const NO_LINES: readonly Line[] = [];

/** The dot each state shows: at work, waiting on the person, done, or still. */
const DOTS: Readonly<Record<Goal['state'], string>> = { active: 'running', paused: 'unread', done: 'ok', blocked: 'waiting', out: 'unread', ended: 'unread' };

const marksIn = scanned(() => ({ n: 0 }), (seen, line) => {
  if (line.kind === 'turn-start' || line.kind === 'turn-end' || (line.kind === 'set' && line.what === 'goal')) seen.n += 1;
});

/** The session's goal, and what it has used as the host counts it. */
function useGoal(id: string): { readonly goal: Goal | undefined; readonly use: GoalUse | undefined } {
  const lines = useStore((state) => state.sessions[id]?.lines ?? NO_LINES);
  const goal = useMemo(() => goalIn(lines), [lines]);
  // Asked again when a turn begins or ends, or the goal changes: not for each line written.
  const marks = marksIn(lines).n;
  const [use, setUse] = useState<GoalUse | undefined>();
  const has = goal !== undefined;
  useEffect(() => {
    if (!has) {
      setUse(undefined);
      return;
    }
    let live = true;
    void actions.ask({ kind: 'goal', session: id }).then((answer) => {
      if (live && 'goal' in answer) setUse(answer.used);
    });
    return () => {
      live = false;
    };
  }, [id, has, marks]);
  return { goal, use };
}

/** The pill: shown only while the session has a goal. `row`: what it stands in, which has room for all of its words or not (`inputroom.ts`). */
export function GoalPill({ id, open, row, pickRef, onOpen }: { readonly id: string; readonly open: boolean; readonly row: HTMLElement | null; readonly pickRef: (element: HTMLButtonElement | null) => void; readonly onOpen: () => void }) {
  const { goal, use } = useGoal(id);
  const words = goal === undefined ? undefined : goalPill(goal, use);
  useInputWords(row, words);
  if (goal === undefined || words === undefined) return null;
  const said = `${words} · ${t(GOAL_STATES[goal.state])}`;
  // How far it is says enough beside its dot.
  const far = words.indexOf(' · ') + 1;
  return (
    <button ref={pickRef} type="button" className={`pick goal ${goal.state}`} aria-haspopup="dialog" aria-expanded={open} title={said} aria-label={said} onClick={onOpen}>
      <i className={`dot ${DOTS[goal.state]}`} />
      <span>
        {far === 0 ? null : <span className="what">{words.slice(0, far + 2)}</span>}
        {words.slice(far === 0 ? 0 : far + 2)}
      </span>
    </button>
  );
}

const whole = (text: string): number | undefined => (text.trim() === '' ? undefined : Number(text));

/** The small window: the goal as it stands, or the form that sets or changes it. */
export function GoalPop({ id, editing, given: typed, onEditing }: { readonly id: string; readonly editing: boolean; readonly given?: string | undefined; readonly onEditing: (editing: boolean) => void }) {
  const shutIn = useShutIn();
  const { goal, use } = useGoal(id);
  const form = editing || goal === undefined;
  // Words given with the command (`/goal fix the tests`) are there already.
  const [text, setText] = useState(typed ?? goal?.text ?? '');
  const [turns, setTurns] = useState(goal === undefined ? '10' : String(goal.budget.turns ?? ''));
  const [tokenLimit, setTokenLimit] = useState(String(goal?.budget.tokens ?? ''));
  const [minutes, setMinutes] = useState(String(goal?.budget.minutes ?? ''));
  // Where the person is asked each time (默认), the goal stops at the first thing to approve once they are away.
  const own = useStore((state) => state.sessions[id]?.mode);
  const careful = own === 'careful' || (goal?.state === 'active' && goal.before === 'careful');
  const [auto, setAuto] = useState(goal?.before === 'careful');
  const words = useRef<HTMLTextAreaElement>(null);
  useEffect(() => {
    if (form) words.current?.focus();
  }, [form]);

  const given = { turns: whole(turns), tokens: whole(tokenLimit), minutes: whole(minutes) };
  const budget = Object.fromEntries(Object.entries(given).filter(([, value]) => value !== undefined)) as GoalBudget;
  const ready = text.trim() !== '' && badBudget(budget) === undefined;
  const start = async (): Promise<void> => {
    if (ready && (await actions.setGoal(text.trim(), budget, careful && auto))) {
      onEditing(false);
      actions.setPop(undefined);
    }
  };

  if (form)
    return (
      <>
        <div className="pop-head">
          <span>{goal === undefined ? t('设定目标') : t('修改目标')}</span>
          <small>{t('逐轮执行，直至完成')}</small>
        </div>
        <label className="field">
          {t('要完成的任务')}
          <textarea
            ref={words}
            rows={3}
            value={text}
            placeholder={t('例如：修复登录超时，测试全部通过')}
            onChange={(event) => setText(event.target.value)}
            onKeyDown={(event) => {
              if (event.key === 'Enter' && (event.metaKey || event.ctrlKey)) {
                event.preventDefault();
                void start();
              }
            }}
          />
        </label>
        <div className="goal-budget">
          <label className="field">
            {t('轮数')}
            <input type="number" min="1" step="1" value={turns} onChange={(event) => setTurns(event.target.value)} />
          </label>
          <label className="field">
            token
            <input type="number" min="1" step="10000" placeholder="200000" value={tokenLimit} onChange={(event) => setTokenLimit(event.target.value)} />
          </label>
          <label className="field">
            {t('分钟')}
            <input type="number" min="1" step="5" value={minutes} onChange={(event) => setMinutes(event.target.value)} />
          </label>
        </div>
        {careful ? (
          <div className="goal-auto">
            <div>
              <span>{t('本目标使用「自动」')}</span>
              <small>{auto ? sentences(shutIn ? t('项目内的修改和命令直接执行；写入项目外、对外操作、无法撤销时仍请求批准。') : t('项目内的修改和命令直接执行；对外操作、无法撤销时仍请求批准。本机没有沙箱：命令可写入项目外。'), t('目标停止后恢复为「默认」。')) : t('当前权限为「默认」：修改文件、运行命令前需要批准，未批准时目标暂停在该处。')}</small>
            </div>
            <Switch label={t('本目标使用「自动」')} on={auto} onChange={setAuto} />
          </div>
        ) : null}
        <p className="pop-note">{t('至少设定一项预算，任意一项用完即停止；当前一轮结束后开始。')}</p>
        <div className="row">
          <button type="button" className="btn quiet small" onClick={() => (goal === undefined ? actions.setPop(undefined) : onEditing(false))}>
            {t('取消')}
          </button>
          <button type="button" className="btn primary small" disabled={!ready} onClick={() => void start()}>
            {goal === undefined ? t('开始') : t('保存')}
          </button>
        </div>
      </>
    );

  const why = goalWhy(goal);
  const parts = (['turns', 'tokens', 'minutes'] as const).filter((part) => goal.budget[part] !== undefined);
  const shown = (part: (typeof parts)[number], value: number): string => (part === 'tokens' ? tokens(value) : String(Math.round(value)));
  return (
    <>
      <div className="pop-head">
        <span>{t('目标')}</span>
        <small className="goal-state">
          <i className={`dot ${DOTS[goal.state]}`} />
          {t(GOAL_STATES[goal.state])}
          {goal.state === 'active' && goal.budget.turns !== undefined && use !== undefined ? ` · ${t('第 {n}/{all} 轮', { n: Math.min(goal.budget.turns, use.turns), all: goal.budget.turns })}` : null}
        </small>
      </div>
      <p className="goal-text">{goal.text}</p>
      {why === undefined ? null : <p className={`goal-why ${goal.state}`}>{why}</p>}
      <div className="goal-parts">
        {parts.map((part) => {
          const all = goal.budget[part]!;
          const used = use?.[part] ?? 0;
          return (
            <div key={part} className="goal-part">
              <span>{part === 'turns' ? t('轮数') : part === 'tokens' ? 'token' : t('分钟')}</span>
              <b>
                {use === undefined ? '—' : shown(part, used)}
                <span> / {shown(part, all)}</span>
              </b>
              <div className={`meter${used >= all ? ' warn' : ''}`}>
                <i style={{ width: `${String(Math.min(100, (used / all) * 100))}%` }} />
              </div>
            </div>
          );
        })}
      </div>
      <div className="row">
        <button type="button" className="btn quiet small danger" data-act="end" onClick={() => void actions.goalState('ended').then(() => actions.setPop(undefined))}>
          {t('结束')}
        </button>
        <span className="spacer" />
        <button type="button" className="btn quiet small" onClick={() => onEditing(true)}>
          {t('编辑')}
        </button>
        {goal.state === 'active' ? (
          <button type="button" className="btn quiet small" onClick={() => void actions.goalState('paused')}>
            {t('暂停')}
          </button>
        ) : goal.state === 'paused' || goal.state === 'blocked' ? (
          <button type="button" className="btn primary small" onClick={() => void actions.goalState('active')}>
            {t('继续')}
          </button>
        ) : null}
      </div>
      <p className="pop-note">
        {t('逐轮执行，直至完成、受阻或预算用完。按停止键暂停目标。')}
        {goal.state === 'active' && goal.before !== undefined ? t('目标停止后，权限恢复为「默认」。') : null}
      </p>
    </>
  );
}
