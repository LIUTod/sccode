/**
 * Whether commands are shut in on this computer (`computer`, `sandbox`): on what they cannot do there, the words on
 * permissions and on keys rest. Asked once; until it is known, the words are those of a computer that does it.
 */

import { useEffect } from 'react';

import { t } from './i18n.ts';
import { live } from './live.ts';
import { MODES } from './modes.ts';
import { actions, useStore, type Mode } from './store.ts';

const known = live<{ readonly on: boolean | undefined }>({ on: undefined });
let asked = false;

export function useShutIn(): boolean {
  const on = known.use((state) => state.on);
  const connected = useStore((state) => state.connected);
  useEffect(() => {
    if (!connected || asked) return;
    asked = true;
    void actions.ask({ kind: 'computer' }).then((answer) => {
      if ('computer' in answer) known.set({ on: answer.computer.sandbox.working });
      else asked = false;
    });
  }, [connected]);
  return on ?? true;
}

/** What a tier does, as it is on this computer. */
export function modeNote(mode: Mode, shutIn: boolean): string {
  if (!shutIn && mode === 'ask') return t('项目内直接执行。以下操作前请求批准：推送或发布、更改远程内容、无法撤销、读写密钥文件、设置定时任务、运行写明 sccode 数据目录的命令。本机的命令可写入项目外');
  if (!shutIn && mode === 'careful') return t('读取直接执行；修改文件、运行命令、操作网页、读取密钥文件前请求批准。本机没有沙箱：只读命令也需批准');
  if (!shutIn && mode === 'read-only') return t('只读取文件，不做修改。本机没有沙箱：运行命令需要批准');
  return t(MODES[mode].note);
}

/** The same in one line: what is asked and what is not. */
export const modeShort = (mode: Mode, shutIn: boolean): string => (!shutIn && mode === 'ask' ? t('项目内直接执行；推送、发布或无法撤销时请求批准') : t(MODES[mode].short));

/** What is said where a key is given. */
export const keyNote = (shutIn: boolean): string => (shutIn ? t('密钥只保存在本机，保存后只显示最后 4 位，Agent 无法读取。') : t('密钥只保存在本机，保存后只显示最后 4 位。本机没有沙箱：命令可读取 sccode 的密钥文件。'));
