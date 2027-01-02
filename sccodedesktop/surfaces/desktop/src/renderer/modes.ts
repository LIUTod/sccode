/** The permission tiers in the window's words (the lock's modes, `hands/lock/lock.ts`): `note` all of what a tier does, `short` what is asked and what is not in one line. */

import type { IconName } from './icons.tsx';

import { phrase } from './i18n.ts';
import type { Mode } from './store.ts';

export const MODES: Readonly<Record<Mode, { readonly name: string; readonly short: string; readonly note: string; readonly icon: IconName }>> = {
  careful: { name: phrase('默认'), short: phrase('读取直接执行；修改、命令、操作网页前请求批准'), note: phrase('读取和只读命令直接执行；修改文件、运行其他命令、操作网页、读取密钥文件前请求批准'), icon: 'shield' },
  ask: { name: phrase('自动'), short: phrase('项目内直接执行；写入项目外、推送、发布或无法撤销时请求批准'), note: phrase('项目内直接执行。以下操作前请求批准：写入项目外、离开沙箱、推送或发布、更改远程内容、无法撤销、读写密钥文件、设置定时任务'), icon: 'trusted' },
  trust: { name: phrase('完全放行'), short: phrase('全部直接执行，不请求批准；「禁止」规则仍然生效'), note: phrase('不再请求批准；「禁止」规则仍然生效'), icon: 'freed' },
  'read-only': { name: phrase('只读'), short: phrase('只读取，不做修改'), note: phrase('只读取文件、运行不写入的命令，不做修改'), icon: 'eye' },
};
/** The tiers offered; read-only is not one of them. */
export const TIERS: readonly Mode[] = ['careful', 'ask', 'trust'];
