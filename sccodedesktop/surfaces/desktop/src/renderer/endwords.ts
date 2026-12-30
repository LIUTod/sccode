/** How a turn ended, in a word or two for the lists. Its own line in the conversation is longer (`session/words.ts`). */

import type { TurnView } from '@sccode/session/transcript';

import { phrase, t } from './i18n.ts';

export type TurnLeft = NonNullable<TurnView['left']>;

export const ENDS: Readonly<Record<string, string>> = { done: phrase('已完成'), cut: phrase('回复达到输出上限'), stopped: phrase('已停止'), budget: phrase('已达到上限'), lost: phrase('已中断|session'), failed: phrase('失败') };
const LEFT: Readonly<Record<TurnLeft, string>> = { named: phrase('只说了下一步，没有执行'), written: phrase('工具调用写成了文字，没有执行'), empty: phrase('没有最终回复'), commentary: phrase('没有最终回复') };

export interface Ended {
  readonly state?: string | undefined;
  readonly left?: TurnLeft | undefined;
}

export const endWord = ({ state, left }: Ended): string => (left === undefined ? t(ENDS[state ?? ''] ?? '') : t(LEFT[left]));
/** What goes on in the background once a turn is over, its end beginning the next: members and commands. */
export function behindWords({ members, jobs }: { readonly members: number; readonly jobs: number }): string {
  if (jobs === 0) return t('后台还有 {n} 个成员，结束后自动继续', { n: members });
  if (members === 0) return t('后台还有 {n} 条命令，结束后自动继续', { n: jobs });
  return t('后台还有 {n} 个成员、{m} 条命令，结束后自动继续', { n: members, m: jobs });
}
/** Whether it came to its own end, with nothing left undone that can be told by its form. */
export const endedWell = ({ state, left }: Ended): boolean => state === 'done' && left === undefined;
