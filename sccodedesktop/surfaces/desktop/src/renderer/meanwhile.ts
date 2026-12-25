/**
 * What the model of a session is at while none of its steps runs (`waiting.tsx` draws it): it is asked and has not
 * answered yet, it thinks, or it writes its next step. Read from the record and from what comes as it is made. Pure.
 */

import { duration } from '@sccode/session/words';

import { t } from './i18n.ts';
import { writingWords } from './stepview.ts';
import type { Line } from './store.ts';
import type { Writing } from './work.ts';

/** Nothing for this long: the service is slow, and that is said. */
export const SLOW_MS = 8000;
/** Shorter waits say no time: every step begins with one. */
export const TIMED_MS = 2000;

export const time = (ms: number): string => (ms < 60_000 ? t('{n} 秒', { n: Math.max(0, Math.floor(ms / 1000)) }) : duration(ms));

export interface Meanwhile {
  readonly as: 'thinking' | 'writing' | 'waiting';
  readonly verb: string;
  /** What it thinks of, or writes. */
  readonly object?: string;
  /** Said more quietly after it: how many lines, or that the service is slow. */
  readonly more?: string;
  readonly time?: string;
}

/** Lines that say nothing of what the model is at: the person's own commands, and what is written beside a turn and after it. */
const BESIDE: ReadonlySet<Line['kind']> = new Set(['command', 'command-end', 'set', 'snapshot', 'made']);
const lastOf = (lines: readonly Line[] | undefined): Line | undefined => lines?.findLast((line) => !BESIDE.has(line.kind));

/** Its answer is in the record, and nothing after it: the step it asks for, or the turn's end, is the next line. */
export function answeredIn(lines: readonly Line[] | undefined): boolean {
  const last = lastOf(lines);
  return last?.kind === 'said' && last.who === 'agent';
}

/** When the question that is waited on went out, on the record's clock: with the last line that is not the person's own command, nor the snapshot from before the turn, which is written once it is taken. None is out once it is answered or the turn is over, though the turn's last snapshot is still being taken. */
export const askedAt = (lines: readonly Line[] | undefined): string | undefined => (answeredIn(lines) || lastOf(lines)?.kind === 'turn-end' ? undefined : lines?.findLast((line) => line.kind !== 'command' && line.kind !== 'command-end' && !(line.kind === 'snapshot' && line.edge === 'start'))?.at);

/** What is known of it at a moment. */
export interface Known {
  /** Its words stream. */
  readonly worded: boolean;
  /** Its answer is in the record, what comes of it not yet (`answeredIn`). */
  readonly answered: boolean;
  readonly writing?: Writing;
  /** It has written that long enough for it to be said. */
  readonly written: boolean;
  /** Since when it thinks, and the last thing it thought. */
  readonly thinking?: number;
  readonly thought: string;
  /** When the question went out, and whether that is as long ago as is worth saying. */
  readonly went: number | undefined;
  readonly waited: boolean;
  /** Nothing has come for `SLOW_MS`. */
  readonly silent: boolean;
  readonly project: string;
}

/** `was`: what was said last. Undefined while its words stream (they show it), and until it was waited for long enough. */
export function meanwhileOf(known: Known, was: Meanwhile | undefined, now: number): Meanwhile | undefined {
  const { worded, answered, writing, written, thinking, thought, went, waited, silent, project } = known;
  if (worded) return undefined;
  // A step just begun to be written, or about to be in the record, changes nothing yet: the step before it is not gone back to.
  if (answered || (writing !== undefined && !written)) return was;
  const quiet = silent ? { more: t('模型服务暂无输出') } : {};
  /** For how long, once that is a second. */
  const lasted = (since: number): { readonly time?: string } => (now - since < 1000 ? {} : { time: time(now - since) });
  if (writing !== undefined) {
    const { verb, object } = writingWords(writing, project);
    return { as: 'writing', verb, object, ...(writing.lines > 1 ? { more: t('{n} 行', { n: writing.lines }) } : {}), ...quiet, ...lasted(writing.began) };
  }
  if (thinking !== undefined) return { as: 'thinking', verb: t('思考中'), object: thought, ...quiet, ...lasted(thinking) };
  if (!waited || went === undefined) return undefined;
  const ms = now - went;
  return { as: 'waiting', verb: t('正在等待模型'), ...(ms >= SLOW_MS ? { more: t('模型服务响应较慢') } : {}), ...(ms >= TIMED_MS ? { time: time(ms) } : {}) };
}
