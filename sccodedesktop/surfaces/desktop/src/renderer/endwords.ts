/** How a turn ended, in a word or two for the lists. Its own line in the conversation is longer (`session/words.ts`). */

import type { TurnView } from '@sccode/session/transcript';

import { phrase, t } from './i18n.ts';

export type TurnLeft = NonNullable<TurnView['left']>;

export const ENDS: Readonly<Record<string, string>> = { done: phrase('已完成'), cut: phrase('回复达到输出上限'), stopped: phrase('已停止'), budget: phrase('预算已用完'), lost: phrase('已中断|session'), failed: phrase('失败') };
const LEFT: Readonly<Record<TurnLeft, string>> = { named: phrase('未执行下一步'), written: phrase('未执行工具调用'), empty: phrase('无最终回复'), commentary: phrase('无最终回复') };

export interface Ended {
  readonly state?: string | undefined;
  readonly left?: TurnLeft | undefined;
}

export const endWord = ({ state, left }: Ended): string => (left === undefined ? t(ENDS[state ?? ''] ?? '') : t(LEFT[left]));
/** Whether it came to its own end, with nothing left undone that can be told by its form. */
export const endedWell = ({ state, left }: Ended): boolean => state === 'done' && left === undefined;
