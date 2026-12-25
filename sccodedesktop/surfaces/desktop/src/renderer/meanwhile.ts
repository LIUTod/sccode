/**
 * What the model of a session is at while none of its steps runs (`turnline.tsx` draws it): it is asked and has not
 * answered yet, it thinks, it writes its next step, or its words come. Read from the record and from what comes as it is
 * made. Pure.
 */

import { t } from './i18n.ts';
import { writingWords } from './stepview.ts';
import type { Line } from './store.ts';
import type { Writing } from './work.ts';

/** Nothing for this long: the service is slow, and that is said. */
export const SLOW_MS = 8000;
/** Shorter waits say no time: every step begins with one. */
export const TIMED_MS = 2000;

export interface Meanwhile {
  readonly as: 'thinking' | 'writing' | 'waiting' | 'answering';
  readonly verb: string;
  /** What it thinks of, or writes. */
  readonly object?: string;
  /** Said more quietly after it: how many lines, what it was given, or that the service is slow. */
  readonly more?: string;
  /** Since when, on `Date.now()`'s clock; `timed`: for how long before the time is worth saying. */
  readonly since?: number;
  readonly timed?: number;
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
  /** Its words stream; since when, where their beginning was heard. */
  readonly worded: boolean;
  readonly answering?: number;
  /** Its answer is in the record, what comes of it not yet (`answeredIn`). */
  readonly answered: boolean;
  readonly writing?: Writing;
  /** It has written that long enough for it to be said. */
  readonly written: boolean;
  /** Since when it thinks, and the last thing it thought. */
  readonly thinking?: number;
  readonly thought: string;
  /** When the question went out, and whether that is as long ago as is worth saying, and as is slow. */
  readonly went: number | undefined;
  readonly waited: boolean;
  readonly slow: boolean;
  /** Nothing has come for `SLOW_MS`. */
  readonly silent: boolean;
  /** So many steps' results went out with the question. */
  readonly handed: number;
  readonly project: string;
}

/** `was`: what was said last. Undefined until it was waited for long enough. */
export function meanwhileOf(known: Known, was: Meanwhile | undefined): Meanwhile | undefined {
  const { worded, answering, answered, writing, written, thinking, thought, went, waited, slow, silent, handed, project } = known;
  const quiet = silent ? { more: t('模型服务暂无输出') } : {};
  // A step just begun to be written, or about to be in the record, changes nothing yet: the step before it is not gone back to.
  if (answered || (writing !== undefined && !written)) return was;
  if (writing !== undefined) {
    const { verb, object } = writingWords(writing, project);
    return { as: 'writing', verb, object, ...(writing.lines > 1 ? { more: t('{n} 行', { n: writing.lines }) } : {}), ...quiet, since: writing.began, timed: 1000 };
  }
  if (thinking !== undefined) return { as: 'thinking', verb: t('思考中'), object: thought, ...quiet, since: thinking, timed: 1000 };
  if (worded) return { as: 'answering', verb: t('正在回答'), ...quiet, ...(answering === undefined ? {} : { since: answering, timed: 1000 }) };
  if (!waited || went === undefined) return undefined;
  return { as: 'waiting', verb: t('正在等待模型'), ...(slow ? { more: t('模型服务响应较慢') } : handed > 0 ? { more: t('已提交 {n} 步的结果', { n: handed }) } : {}), since: went, timed: TIMED_MS };
}

/** The calls the model made in its last answer, by id, the to-do list left out: no step of the conversation is made of it. */
export function lastCallsIn(lines: readonly Line[] | undefined): ReadonlySet<string> {
  const ids = new Set<string>();
  for (let at = (lines?.length ?? 0) - 1; at >= 0; at -= 1) {
    const line = lines![at]!;
    if (line.kind === 'model' || line.kind === 'turn-start') break;
    if (line.kind === 'call' && line.parent === undefined && line.tool !== 'todo') ids.add(line.id);
  }
  return ids;
}
