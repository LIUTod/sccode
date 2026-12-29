/**
 * What the session's steps kept in its own folder: pictures they took, made or looked at, and outputs
 * too long for the conversation. Read from the record, the latest first; the same content is kept once, so it stands
 * once, under the step that made it last.
 */

import type { CallView, TurnView } from '@sccode/session/transcript';
import { meant } from '@sccode/session/words';

import { phrase } from './i18n.ts';

export interface KeptFile {
  /** `files/<hash>.<ending>`, within the session's folder. */
  readonly path: string;
  readonly picture: boolean;
  readonly turn: number;
  /** What it is, translated where it is shown. */
  readonly name: string;
  /** The entry it came from, or the command. */
  readonly from: string;
}

const PICTURES: Readonly<Record<string, string>> = { 'browser.screenshot': phrase('网页截图'), 'picture.make': phrase('生成的图片'), python: phrase('Python 生成'), read: phrase('读取的图片') };
const OUTPUTS: Readonly<Record<string, string>> = { shell: phrase('命令输出'), python: phrase('Python 输出'), read: phrase('读取的内容'), member: phrase('成员的结果') };

const wordOf = (call: CallView, picture: boolean): string => {
  if (!picture) return OUTPUTS[call.tool] ?? (call.tool.startsWith('browser.') || call.tool.startsWith('web.') ? phrase('网页内容') : phrase('步骤的输出'));
  if (call.tool === 'browser.screenshot' && (call.args as { full?: unknown } | null)?.full === true) return phrase('整页截图');
  return PICTURES[call.tool] ?? phrase('图片');
};
const fromOf = (call: CallView): string => {
  const command = (call.args as { command?: unknown } | null)?.command;
  return call.tool === 'shell' && typeof command === 'string' ? (command.trim().split('\n')[0] ?? '') : call.tool;
};

export function keptIn(turns: readonly TurnView[]): KeptFile[] {
  const found = new Map<string, KeptFile>();
  const add = (call: CallView, path: string, picture: boolean, turn: number): void => {
    // Said again later, it stands where it was said last.
    found.delete(path);
    found.set(path, { path, picture, turn, name: wordOf(call, picture), from: fromOf(call) });
  };
  const look = (call: CallView, turn: number): void => {
    // A script's own calls after the command they were made from: they say more exactly what it is.
    const own = meant(call);
    const its = own.length === 1 ? own[0]! : call;
    for (const part of call.result?.parts ?? []) if (part.type === 'image') add(its, part.path, true, turn);
    if (call.result?.file !== undefined) add(its, call.result.file, false, turn);
    for (const inner of call.nested) look(inner, turn);
  };
  for (const turn of turns) for (const item of turn.items) if (item.kind === 'work') for (const call of item.calls) look(call, turn.n);
  return [...found.values()].reverse();
}

/** `files/3f9a…c2e1.png`: enough of a name made of its content to tell it by. */
export const shortName = (path: string): string => path.replace(/([0-9a-f]{4})[0-9a-f]{56}([0-9a-f]{4})/, '$1…$2');
