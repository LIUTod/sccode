/**
 * The program's words to the model (`said app`: English, written for the model) as the conversation shows them. What
 * the person would want to know there is one line in the window's words: a turn of the goal, a scheduled task, a turn
 * carried on after a restart or gone on with, an answer the model service cut off or that was no end, a background command or a member that ended. What
 * only the model needs (how full its memory is, the budget left, a setting changed, the person away, a handoff asked
 * for) is not shown: the window shows those states where they live, and an imported conversation at the top
 * (`imported.tsx`). The sentences matched are the core's own (`session/goal.ts`, `session/cutoff.ts`, `session/host.ts`,
 * `session/session.ts`, `session/allowance.ts`, `hands/jobs.ts`, `kernel/turn.ts`, `kernel/noend.ts`).
 */

import { goneOnWith } from '@sccode/session/cutoff';
import { goalTurnOf } from '@sccode/session/goal';

import { t } from './i18n.ts';
import { tokens } from './meters.ts';

/** The day's limit for scheduled tasks, where it ended a run; undefined for other words. */
export const dayLimitIn = (text: string): number | undefined => {
  const found = /^The daily limit for scheduled tasks \((\d+) tokens, set by the person\) is spent;/.exec(text)?.[1];
  return found === undefined ? undefined : Number(found);
};

/** The goal's own words, where these begin it: they are the person's, and stand as theirs before the line. */
export const goalBegun = (text: string): string | undefined => (goalTurnOf(text) === 1 ? /^The goal the person set: ([\s\S]*?)\nTurn 1 of it\./.exec(text)?.[1] : undefined);

/** The line the conversation shows for the program's words; undefined when they are not shown. */
export function appWords(text: string): string | undefined {
  const turn = goalTurnOf(text);
  if (turn !== undefined) {
    // Of how many, where turns are part of the budget: this one and those left after it.
    const left = /Left: [^\n]*?(\d+) turns after this one/.exec(text)?.[1];
    const nth = left === undefined ? String(turn) : `${String(turn)}/${String(turn + Number(left))}`;
    return turn === 1 ? t('目标 · 第 {nth} 轮', { nth }) : t('目标继续 · 第 {nth} 轮', { nth });
  }
  const scheduled = /^A scheduled task \([^)]*\)\. No one is watching this run\. ([\s\S]*)$/.exec(text);
  if (scheduled !== null) return t('定时任务：{task}', { task: scheduled[1]!.trim() });
  if (/^The model service cut that answer off/.test(text)) return t('回复达到模型的输出上限，已自动继续');
  if (/^That answer (?:held a tool call written as words|came back empty|ended by naming a next step|was words on the way)/.test(text)) return t('回复未完成，已自动继续');
  const limit = dayLimitIn(text);
  if (limit !== undefined) return t('已达到定时任务的每日上限（{n} token），本次运行到此结束', { n: tokens(limit) });
  const restarted = /^sccode stopped at \S+ and started again at \S+; turn (\d+) did not finish\./.exec(text);
  if (restarted !== null) return t('程序重启后继续第 {n} 轮', { n: restarted[1]! });
  const gone = goneOnWith(text);
  if (gone !== undefined) return gone.set ? t('按设定时间继续第 {n} 轮', { n: gone.turn }) : t('继续第 {n} 轮', { n: gone.turn });
  const job = /^Background job \S+ (?:\(left [^)]*\) )?(.+?)(?: after [\d.]+ s)?: (.*)$/m.exec(text);
  if (job !== null) {
    if (job[1]!.startsWith('was stopped')) return t('后台命令已停止：{command}', { command: job[2]! });
    if (job[1] === 'ended when sccode stopped') return t('sccode 后台停止，命令随之结束：{command}', { command: job[2]! });
    if (job[1]!.startsWith('was running when')) return t('sccode 后台停止时命令仍在运行，结果不明：{command}', { command: job[2]! });
    const code = /^ended with exit code (\d+)$/.exec(job[1]!)?.[1];
    return code === undefined || code === '0' ? t('后台命令已结束：{command}', { command: job[2]! }) : t('后台命令失败（退出码 {code}）：{command}', { code, command: job[2]! });
  }
  const member = /^Member (.+?): (\w+)[^\n]*?, (\d+) steps?\./.exec(text);
  if (member !== null) return member[2] === 'done' ? t('成员 {name} 已结束 · {n} 步', { name: member[1]!, n: member[3]! }) : t('成员 {name} 未完成 · {n} 步', { name: member[1]!, n: member[3]! });
  return undefined;
}
