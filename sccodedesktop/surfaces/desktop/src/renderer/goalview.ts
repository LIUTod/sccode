/**
 * A goal as the window shows it: the one the record set last, its pill's words, and the program's
 * reasons on it (`session/session.ts`, English for the model) in the window's words. The model's own words on it
 * (done, blocked) are shown as they are. What it has used comes from the host (`goal` request), which also counts
 * what its members spent.
 */

import { goalOf, goalTurnOf, NO_STEP, type Goal, type GoalUse, type NextGoal } from '@sccode/session/goal';

import { phrase, t } from './i18n.ts';
import { tokens } from './meters.ts';
import { getPrefs } from './prefs.ts';
import { causeOf } from './problems.ts';
import { scanned } from './scanned.ts';
import type { Line, SessionState } from './store.ts';

export { goalTurnOf };

/** The goal the record set last; none when none was set, it was taken away, or it ended. */
export function goalIn(lines: readonly Line[]): Goal | undefined {
  const goal = goalOf(setIn(lines).goal);
  return goal === undefined || goal.state === 'ended' ? undefined : goal;
}
/** The goal there is for the person: one set while a turn runs is it already, though it begins when that ends (`next`). */
export type GoalNow = Goal & { readonly next?: true };
export const asGoal = ({ text, budget, auto, held, check, checked }: NextGoal): GoalNow => ({ text, budget, state: held === true ? 'paused' : 'active', from: 0, ...(auto === true ? { before: 'careful' as const } : {}), ...(check === undefined ? {} : { check }), ...(checked === undefined ? {} : { checked }), next: true });
export const goalNow = (session: Pick<SessionState, 'lines' | 'goalNext'> | undefined): GoalNow | undefined => (session?.goalNext === undefined ? goalIn(session?.lines ?? []) : asGoal(session.goalNext));
/** What it was last set to work on, reached or not; empty when it never was. */
export const goalWords = (lines: readonly Line[] | undefined): string => (goalOf(setIn(lines ?? []).goal)?.text ?? '').replace(/\s+/g, ' ').trim();
const setIn = scanned<{ goal: unknown }>(() => ({ goal: undefined }), (seen, line) => {
  if (line.kind === 'set' && line.what === 'goal') seen.goal = line.to;
});

/** Counts what changes how much of a goal is used, or what came of its check: a turn begun, ended or taken back, the goal itself, an answer to the word that it is done. The host is asked again then, not for each line written. */
export const goalMarks = scanned(() => ({ n: 0, said: new Set<string>() }), (seen, line) => {
  if (line.kind === 'call' && line.tool === 'goal.done') seen.said.add(line.id);
  else if (line.kind === 'result' && seen.said.delete(line.call)) seen.n += 1;
  else if (line.kind === 'turn-start' || line.kind === 'turn-end' || line.kind === 'undo' || (line.kind === 'set' && line.what === 'goal')) seen.n += 1;
});

/** How it stands, in the window's words. */
export const goalState = ({ state, next }: GoalNow): string => (next === true && state === 'active' ? t('本轮结束后开始') : t(GOAL_STATES[state]));

/** The pill's words: the part of the budget that counts first, used of given; with no limit, the turns it has had; for one that has not begun, when it does. */
export function goalPill(goal: GoalNow, use: GoalUse | undefined): string {
  if (goal.next === true) return `${t('目标')} · ${goalState(goal)}`;
  if (use === undefined) return t('目标');
  const { budget } = goal;
  if (budget.turns !== undefined) return t('目标 · {used}/{all} 轮', { used: use.turns, all: budget.turns });
  if (budget.tokens !== undefined) return t('目标 · {used}/{all}', { used: tokens(use.tokens), all: tokens(budget.tokens) });
  if (budget.minutes !== undefined) return t('目标 · {used}/{all} 分钟', { used: Math.round(use.minutes), all: budget.minutes });
  return use.turns === 0 ? t('目标') : t('目标 · {n} 轮', { n: use.turns });
}

export const GOAL_STATES: Readonly<Record<Goal['state'], string>> = {
  active: phrase('进行中'),
  paused: phrase('已暂停'),
  done: phrase('已完成'),
  blocked: phrase('需要处理'),
  out: phrase('已达到上限'),
  ended: phrase('已结束'),
};

/** What came of its check when that last ran, and at which run it did. */
export function checkWords({ checked }: Pick<Goal, 'checked'>): string {
  if (checked === undefined) return t('尚未运行');
  const { how, times: n } = checked;
  if (how === 'not-run') return t('未能运行');
  if (how === 'passed') return n > 1 ? t('第 {n} 次运行通过', { n }) : t('已通过');
  return n > 1 ? t('第 {n} 次运行未通过', { n }) : t('未通过');
}

/** Why the goal stands as it does, in the window's words; the model's own words as they are; none without a reason. */
export function goalWhy(goal: Goal): string | undefined {
  const why = goal.why;
  if (why === undefined || why === '') return undefined;
  if (why === 'the person stopped it') return t('已按停止键暂停');
  if (why === 'sccode was closed, and it was not taken up again') return t('sccode 退出后未自动继续');
  if (why === "the session's budget is spent") return t('已达到本会话的用量上限');
  if (why === NO_STEP) return t('连续 3 轮没有执行任何步骤，等待处理');
  const failed = /^the last turn failed: ([\s\S]*)$/.exec(why);
  if (failed !== null) return t('上一轮失败：{error}', { error: causeOf(failed[1]!) });
  const later = /^the model service could not be reached \(([\s\S]*)\); trying again at /.exec(why);
  if (later !== null && goal.resumeAt !== undefined) {
    const at = new Date(goal.resumeAt).toLocaleTimeString(getPrefs().language === 'en' ? 'en-US' : 'zh-CN', { hour: '2-digit', minute: '2-digit' });
    return t('模型服务暂时无法连接（{error}），{at} 重试', { error: causeOf(later[1]!), at });
  }
  const gaveUp = /^the model service could not be reached \(([\s\S]*)\); tried (\d+) times, now waiting for the person$/.exec(why);
  if (gaveUp !== null) return t('模型服务无法连接（{error}），已重试 {n} 次，等待处理', { error: causeOf(gaveUp[1]!), n: gaveUp[2]! });
  const out = /^its ([\d,]+) (tokens are spent|turns are used|minutes are used)$/.exec(why);
  if (out !== null) return out[2] === 'tokens are spent' ? t('{n} token 已用完', { n: out[1]! }) : out[2] === 'turns are used' ? t('{n} 轮已用完', { n: out[1]! }) : t('{n} 分钟已用完', { n: out[1]! });
  return why;
}

/** Whether the conversation has gone on with something else since the goal was last set: a turn the person began, or turns taken back. */
const goneOn = scanned(() => ({ since: false }), (seen, line) => {
  if (line.kind === 'set' && line.what === 'goal') seen.since = false;
  else if (line.kind === 'undo' || (line.kind === 'turn-start' && line.by !== 'app')) seen.since = true;
});
/** The goal that ended, or stopped, with the last turn: none while one goes on or is to begin, nor once the conversation is about something else. */
export function goalEnded(session: Pick<SessionState, 'lines' | 'goalNext'> | undefined): Goal | undefined {
  if (session === undefined || session.goalNext !== undefined) return undefined;
  const goal = goalIn(session.lines);
  return goal === undefined || goal.state === 'active' || goneOn(session.lines).since ? undefined : goal;
}
/** How it did, for the line that turn ends with; and why, where the program stopped it. What the model needs, or did, it has said there itself. */
export function goalEndWords(goal: Goal): { readonly said: string; readonly why?: string } {
  if (goal.state === 'done') return { said: goal.check === undefined ? t('目标已完成（Agent 的判断，未设检查）') : t('目标已完成，检查已通过') };
  if (goal.state === 'blocked') return { said: t('目标需要处理') };
  const why = goalWhy(goal);
  return { said: goal.state === 'out' ? t('目标已达到上限，尚未完成') : t('目标已暂停，尚未完成'), ...(why === undefined ? {} : { why }) };
}
