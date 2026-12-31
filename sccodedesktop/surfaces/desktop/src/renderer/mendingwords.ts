/** What is said of something given to the agent (`mending.ts`): beside the key that gives it, while it goes on, and of what came of it. Pure. */

import type { SkillView } from '@sccode/session/protocol';
import type { TurnView } from '@sccode/session/transcript';

import { WAITING_DOTS } from './benchrows.ts';
import { behindWords, endedWell, endWord } from './endwords.ts';
import { failureWords } from './failures.ts';
import { phrase, t } from './i18n.ts';
import type { Mending, Shown } from './mending.ts';
import type { Question } from './store.ts';

/** Where it goes on, and what is asked about there before it is done: in 自动, as the lock has it (`hands/lock/lock.ts`). */
export const MAY = {
  server: phrase('在本页处理，权限为「自动」；修改服务设置前请求批准'),
  // Its file is one of the project's: written as those are, and nothing in it is started before the person's yes to it as it is then.
  project: phrase('在本页处理，权限为「自动」；项目的 .mcp.json 修改后，启动服务前请求批准'),
  // Neither read nor written by any hand.
  file: phrase('在本页查明原因，权限为「自动」；Agent 不能修改此文件'),
  skill: phrase('在本页处理，权限为「自动」；对此技能的修改直接保存'),
  shared: phrase('在本页处理，权限为「自动」；修改此技能前请求批准'),
  open: phrase('在本页处理，权限为「自动」'),
  'want-skills': phrase('在本页编写，权限为「自动」；新技能直接保存'),
  'want-services': phrase('在本页查找、安装并测试，权限为「自动」；接入服务前请求批准'),
} as const;
/** Those shared with others are outside the project. Where nothing shuts commands in, one can write there unasked. */
export const mayMend = ({ place }: Pick<SkillView, 'place'>, confined: boolean): string => t(place !== 'shared' ? MAY.skill : confined ? MAY.shared : MAY.open);

/** Why the last turn did not come to its own end; undefined: it did. */
function cutShort(last: TurnView | undefined): string | undefined {
  if (last === undefined || endedWell(last)) return undefined;
  if (last.state === 'failed') return t(failureWords(last.failure, last.error).title);
  // Stopped as sccode closed, not by the person: cut off.
  return endWord(last.state === 'stopped' && last.endedBy === 'app' ? { state: 'lost' } : last);
}
type Over = Pick<Mending, 'work' | 'found'>;
/** It came to its own end, and what it was given for is as it is to be. */
export const isDone = ({ work, found }: Over): boolean => found?.look === 'ok' && work.last !== undefined && endedWell(work.last);
/** What it said at the end, or that it did not come to one, and why. */
export function cameOf({ work: { last, said } }: Over): string {
  const why = cutShort(last);
  return why === undefined ? said : t('sccode 未完成处理：{why}', { why });
}
/** The same where the thing is as it was, beside what is wrong with it. */
export function inVain({ work, found }: Over): string {
  const { last, said } = work;
  if (cutShort(last) !== undefined) return cameOf({ work, found });
  if (found?.look === 'bad') return said === '' ? t('sccode 处理后仍不可用') : t('sccode 处理后仍不可用：{said}', { said });
  return said === '' ? t('sccode 处理后状态未变') : t('sccode 处理后状态未变：{said}', { said });
}

const ASKS: Readonly<Record<Question['kind'], string>> = { key: phrase('sccode 等待批准'), answer: phrase('sccode 等待回答'), page: phrase('sccode 等待人工验证'), server: phrase('sccode 等待登录服务器') };
const goesOnWords = (behind: Shown['behind']): string => (behind === undefined ? t('sccode 正在处理') : behindWords(behind));
/** How it goes on in a few words, and the dot before them. `asks`: what the person is asked for, while they are. */
export function headOf({ about, is, behind, work, found }: Shown, asks: Question['kind'] | undefined): { readonly dot: string; readonly title: string } {
  if (is === 'waits' && asks !== undefined) return { dot: WAITING_DOTS[asks], title: t(ASKS[asks]) };
  if (is === 'tries') return { dot: 'running', title: t('正在重新测试') };
  if (about.kind === 'machine' && is === 'ended') return found?.look === 'ok' ? { dot: 'ok', title: t('已恢复正常') } : { dot: 'unread', title: t('检查已结束') };
  if (about.kind === 'machine' && behind === undefined) return { dot: 'running', title: t('sccode 正在检查') };
  if (is !== 'ended') return { dot: 'running', title: goesOnWords(behind) };
  if (isDone({ work, found })) return { dot: 'ok', title: t('sccode 已处理') };
  // It works, though the agent was cut short.
  if (about.kind === 'server' && found?.look === 'ok') return { dot: 'ok', title: t('重新测试通过') };
  return { dot: 'unread', title: t('sccode 处理已结束') };
}
/** The same for its row in a list; undefined once it is over: the row says how the thing stands then. */
export function rowOf(one: Pick<Shown, 'is' | 'behind'> | undefined): { readonly look: 'live' | 'wait'; readonly words: string } | undefined {
  if (one === undefined || one.is === 'ended') return undefined;
  return one.is === 'waits' ? { look: 'wait', words: t('sccode 等待批准或回答') } : { look: 'live', words: one.is === 'tries' ? t('正在重新测试') : goesOnWords(one.behind) };
}
