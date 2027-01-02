/**
 * What the program tells the model of something that ended in the background, a command or a member, read back from the
 * record by the same sentences as elsewhere (`session/endings.ts`) for the row it is shown by: what it was, how it ended, how long it took,
 * and the last of what it printed, or the member's answer. Pure.
 */

import { JOB, LATE, PRINTED } from '@sccode/session/endings';
import { plainly } from '@sccode/session/words';

import { t } from './i18n.ts';

export interface EndedNews {
  readonly key: string;
  readonly kind: 'job' | 'member';
  /** Of a command: its id, for the whole of what it printed. */
  readonly id: string;
  /** What it is known by in a row: the command without what it was run with, the member's name. */
  readonly name: string;
  /** `lost`: sccode stopped while it ran; `unknown`: and whether it still runs is not known. */
  readonly how: 'done' | 'failed' | 'stopped' | 'lost' | 'unknown';
  readonly code?: number;
  /** It was ended because it ran past the time it was given. */
  readonly late?: true;
  readonly ms?: number;
  readonly steps?: number;
  /** The command, or as much of it as was told. */
  readonly command?: string;
  /** The end of what it printed, or what the member answered with. */
  readonly words: string;
  /** What it printed is all of it in `words`. */
  readonly whole: boolean;
}

/** What a command that had exited left running, when that ended; and a command of which it is not known how it did (`broke`). */
const LEFT = /^Background job (\S+) \(left running by a command that had exited\) (?:ended|was ended by \w+|ended with exit code \d+|was stopped \((?<why>[^()\n]*)\))(?: after (?<seconds>\d+) s)?: (?<command>.*)/;
const BROKE = /^Background job (\S+) ended after (?<seconds>\d+) s: (?<broke>.*?): (?<command>.*)/;
const MEMBER = /^Member ([^:\n]+): (\w+)(?: \(|, )[^\n]*?([\d,]+) steps?\.[^\n]*(?:\n\n([\s\S]*))?$/;

/** What these words of the program's say ended; undefined when they say something else. `quiet`: the model ended it itself, in a step that says so. */
export function endedIn(text: string, line: number): EndedNews | 'quiet' | undefined {
  const key = `ended${String(line)}`;
  const member = MEMBER.exec(text);
  if (member !== null) {
    const [, name, state, steps, words = ''] = member;
    return { key, kind: 'member', id: '', name: name!, how: state === 'done' ? 'done' : state === 'stopped' ? 'stopped' : 'failed', steps: Number(steps!.replaceAll(',', '')), words: words.trim(), whole: true };
  }
  const known = JOB.exec(text);
  const job = known ?? LEFT.exec(text) ?? BROKE.exec(text);
  if (job === null) return undefined;
  const { code, signal, error, why, lost, unknown, seconds, broke, command = text.slice(job[0].length).split('\n')[0]! } = job.groups!;
  if (why === 'by you') return 'quiet';
  const late = why === LATE;
  const how = lost !== undefined ? 'lost' : unknown !== undefined ? 'unknown' : why !== undefined && !late ? 'stopped' : signal !== undefined || error !== undefined || late || broke !== undefined || (code !== undefined && code !== '0') ? 'failed' : 'done';
  const [, bytes = '0', printed = ''] = PRINTED.exec(text) ?? [];
  const words = [printed, error ?? broke ?? ''].filter((one) => one !== '').join('\n');
  return {
    key,
    kind: 'job',
    id: job[1]!,
    name: plainly(command).whole || command,
    how,
    ...(how === 'failed' && code !== undefined ? { code: Number(code) } : {}),
    ...(late ? { late: true as const } : {}),
    ...(seconds === undefined ? {} : { ms: Number(seconds) * 1000 }),
    command,
    words,
    // The blank ones at its end are left out of what is told.
    whole: known === null || Number(bytes) <= new TextEncoder().encode(printed).length + 2,
  };
}

/** Of those told together, the ones that are one row: of a kind, one after another. */
export function togetherIn(news: readonly EndedNews[]): readonly (readonly EndedNews[])[] {
  const rows: EndedNews[][] = [];
  for (const one of news) {
    const last = rows.at(-1);
    if (last?.[0]!.kind === one.kind) last.push(one);
    else rows.push([one]);
  }
  return rows;
}
/** What is said of one, before what it is known by. */
export const sayingOf = ({ kind, how }: EndedNews): string =>
  kind === 'member'
    ? how === 'done' ? t('成员已完成') : how === 'stopped' ? t('成员已停止') : t('成员未完成')
    : how === 'done' ? t('后台命令已结束') : how === 'failed' ? t('后台命令失败') : how === 'stopped' ? t('后台命令已停止') : t('后台命令已中断');
/** How many of them did not do what they were to. */
export const failedOf = (news: readonly EndedNews[]): number => news.filter(({ how }) => how === 'failed').length;
