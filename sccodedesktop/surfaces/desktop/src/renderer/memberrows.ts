/**
 * A member's record as rows for its column (`membercolumns.tsx`): what it was told, what it said, its steps, how a turn
 * ended when it was not done, or what it left undone. A row stays the same object for as long as it says the same, so a
 * line that comes makes only its own. And which members have the columns. Pure.
 */

import { notWritten } from '@sccode/session/cutoff';
import type { CallView, Item, TurnView } from '@sccode/session/transcript';
import { leftLine } from '@sccode/session/words';

import { crowdedWords, failureWords } from './failures.ts';
import { t } from './i18n.ts';
import { getPrefs } from './prefs.ts';
import { causeOf, whyOf } from './problems.ts';
import { seenAs } from './stepview.ts';

export type Told =
  | { readonly key: string; readonly kind: 'told'; readonly who: 'person' | 'lead'; readonly text: string }
  | { readonly key: string; readonly kind: 'said'; readonly text: string }
  | { readonly key: string; readonly kind: 'note'; readonly text: string; readonly bad: boolean }
  | { readonly key: string; readonly kind: 'step'; readonly call: CallView; readonly live: boolean };

const wordsIn = (item: Extract<Item, { kind: 'words' }>): string => item.parts.map((part) => (part.type === 'text' ? part.text : '')).join('').trim();
/** Its answers are counted turn by turn: the words coming in have the key of the answer they become. */
const saidKey = (turn: number, n: number): string => `said:${String(turn)}.${String(n)}`;

/** Its record could not be written, and why. */
function missing(unsaved: string): string {
  const [{ title }, { why }] = [failureWords(undefined, unsaved), whyOf(unsaved)];
  return why === undefined ? t(title) : t('{what}：{why}', { what: t(title), why });
}
function endOf(turn: TurnView): string | undefined {
  if (turn.state === 'failed' && notWritten(turn.error)) return missing(turn.error!);
  if (turn.state === 'failed') return turn.failure === undefined ? t('未完成：{error}', { error: turn.error === undefined ? t('发生错误') : causeOf(turn.error) }) : t(failureWords(turn.failure, turn.error).title);
  if (turn.left !== undefined) return leftLine(turn.left, getPrefs().language);
  return turn.state === 'stopped' ? t('已停止') : turn.state === 'budget' ? t('预算已用完，已停止') : turn.state === 'cut' ? t('回复被截断，已停止') : turn.state === 'lost' ? t('已中断') : undefined;
}

const made = new WeakMap<TurnView, readonly Told[]>();
const steps = new WeakMap<CallView, Extract<Told, { kind: 'step' }>>();
const said = new WeakMap<Item, Told>();

function stepOf(call: CallView, live: boolean): Told {
  const had = steps.get(call);
  if (had?.live === live) return had;
  const row = { key: call.id, kind: 'step', call: had?.call ?? seenAs(call), live } as const;
  steps.set(call, row);
  return row;
}
function wordsOf(item: Extract<Item, { kind: 'words' }>, key: string, text: string): Told {
  const had = said.get(item);
  if (had?.key === key) return had;
  const row: Told = item.who === 'agent' ? { key, kind: 'said', text } : { key, kind: 'told', who: item.who === 'lead' ? 'lead' : 'person', text };
  said.set(item, row);
  return row;
}

function rowsIn(turn: TurnView): readonly Told[] {
  const had = made.get(turn);
  if (had !== undefined) return had;
  const rows: Told[] = [];
  let answers = 0;
  for (const item of turn.items) {
    if (item.kind === 'work') for (const call of item.calls) rows.push(stepOf(call, turn.state === 'running'));
    else if (item.kind === 'handoff') rows.push({ key: `handoff:${String(item.line)}`, kind: 'note', text: t('已压缩上下文，继续执行'), bad: false });
    else if (item.kind === 'crowded') rows.push({ key: `crowded:${String(item.line)}`, kind: 'note', text: crowdedWords(item), bad: false });
    else if (item.who !== 'app' && item.handoff !== true) {
      const text = wordsIn(item);
      if (text !== '') rows.push(wordsOf(item, item.who === 'agent' ? saidKey(turn.n, (answers += 1)) : `told:${String(item.line)}`, text));
    }
  }
  const end = endOf(turn);
  if (end !== undefined) rows.push({ key: `end:${String(turn.n)}`, kind: 'note', text: end, bad: turn.state === 'failed' });
  made.set(turn, rows);
  return rows;
}

/** `unsaved`: why something is missing in the record; it is said last, where no turn's end says it. */
export function rowsOf(turns: readonly TurnView[], unsaved?: string): readonly Told[] {
  const rows = turns.flatMap(rowsIn);
  return unsaved === undefined || turns.at(-1)?.error === unsaved ? rows : [...rows, { key: 'unsaved', kind: 'note', text: missing(unsaved), bad: true }];
}

/** The key of the answer that the words coming in now become. */
export function comingKey(turns: readonly TurnView[]): string {
  const last = turns.at(-1);
  return last === undefined ? saidKey(0, 1) : saidKey(last.n, rowsIn(last).filter((row) => row.kind === 'said').length + 1);
}

/**
 * Whose the columns are as others begin, each in the place it has. One that began takes the place of one that ended,
 * unless that one stays: it was chosen, or is being read. With none of those before at work, this is the next lot: what
 * ended and does not stay leaves all its columns.
 */
export function placesOf(places: readonly string[], working: readonly string[], stays: (one: string) => boolean): readonly string[] {
  const fresh = working.filter((one) => !places.includes(one));
  if (fresh.length === 0) return places;
  const over = (one: string): boolean => !working.includes(one) && !stays(one);
  const goesOn = places.some((one) => working.includes(one));
  const next = places.map((one) => (over(one) ? (fresh.shift() ?? (goesOn ? one : undefined)) : one));
  return [...next.filter((one) => one !== undefined), ...fresh];
}
