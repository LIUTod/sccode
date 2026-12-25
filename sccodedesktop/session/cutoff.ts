/**
 * A turn cut off without anyone stopping it: sccode stopped or was closed in the middle of it, the model service could
 * not answer for now, or the model ended it without a word. What cut it off, what a turn that goes on with it tells the model, and the time the person
 * set for it to go on by itself. Pure, from the record: the window reads it as well.
 */

import type { FailureKind, Line } from '@sccode/home/format';

import type { CallView, TurnView } from './transcript.ts';

/** `stopped`: sccode stopped with the turn unfinished (a crash, a power loss); `closed`: it was closed meanwhile; `silent`: it ended with no answer. */
export type CutOff = 'stopped' | 'closed' | 'service' | 'silent';

/** What passes, or is over once a limit is: anything else of a service needs something changed first. */
const PASSES: Readonly<Partial<Record<FailureKind, string>>> = {
  rate: 'a limit on how often it is asked',
  quota: 'its quota or balance is used up',
  overloaded: 'it is overloaded',
  service: 'an error of its own',
  unreachable: 'it could not be reached, or the connection broke',
};

/** What cut a turn off; undefined for one that ended as it should, was stopped by the person, or failed for a reason that stays. */
export function cutOff(turn: Pick<TurnView, 'state' | 'endedBy' | 'failure' | 'silent'>): CutOff | undefined {
  if (turn.silent === true) return 'silent';
  if (turn.state === 'lost') return 'stopped';
  if (turn.state === 'stopped') return turn.endedBy === 'app' ? 'closed' : undefined;
  return turn.state === 'failed' && turn.failure !== undefined && PASSES[turn.failure] !== undefined ? 'service' : undefined;
}

/** How far ahead a turn can be set to go on by itself: after a restart, records that have not moved for longer are not looked at. */
export const MOST_AHEAD_MS = 48 * 3600 * 1000;

/** When a turn cut off can go on by itself: when the service said it can be asked again, if that is near enough (or past, which is now). */
export const canWaitUntil = (turn: Pick<TurnView, 'state' | 'endedBy' | 'failure' | 'silent' | 'until'>): string | undefined =>
  cutOff(turn) === 'service' && turn.until !== undefined && Date.parse(turn.until) - Date.now() <= MOST_AHEAD_MS ? turn.until : undefined;

/** The turn the person set to go on by itself, and when (`set resume`): until another turn begins, an undo, or they take it back. */
export function goesOnAt(lines: readonly Line[]): { readonly turn: number; readonly at: string } | undefined {
  for (let i = lines.length - 1; i >= 0; i -= 1) {
    const line = lines[i]!;
    if (line.kind === 'turn-start' || line.kind === 'undo') return undefined;
    if (line.kind !== 'set' || line.what !== 'resume') continue;
    const to = line.to as { readonly turn?: unknown; readonly at?: unknown } | null;
    return typeof to?.turn === 'number' && typeof to.at === 'string' && !Number.isNaN(Date.parse(to.at)) ? { turn: to.turn, at: to.at } : undefined;
  }
  return undefined;
}

/** When a turn was last at work: the last line of its own, before what a reopening wrote to mend it. */
function lastSeen(lines: readonly Line[], n: number): string | undefined {
  let at: string | undefined;
  for (const line of lines) {
    if (line.kind === 'turn-start') {
      if (at !== undefined) break;
      if (line.n === n) at = line.at;
    } else if (at !== undefined && line.kind === 'turn-end') break;
    else if (at !== undefined && !((line.kind === 'result' || line.kind === 'command-end') && line.lost === true)) at = line.at;
  }
  return at;
}

const MOST_CALLS = 10;
const CHARACTERS = 160;
const cut = (text: string, most: number): string => (text.length > most ? `${text.slice(0, most - 1)}…` : text);
/** A call in a line: its id, its tool, and the first thing it was given. */
function callLine({ id, tool, args, argsText }: CallView): string {
  const given = Object.values((args ?? {}) as Record<string, unknown>).find((value) => typeof value === 'string');
  return `- ${id} ${tool}: ${cut((typeof given === 'string' ? given : (argsText ?? JSON.stringify(args ?? {}))).replace(/\s+/g, ' ').trim(), CHARACTERS)}`;
}
const callLines = (calls: readonly CallView[]): string => [...calls.slice(0, MOST_CALLS).map(callLine), ...(calls.length > MOST_CALLS ? [`- and ${String(calls.length - MOST_CALLS)} more`] : [])].join('\n');

/**
 * What the model is told when the person has a turn that was cut off go on: that it was, when and by what, which of its
 * calls have no result, and that the person chose it. `set`: the time they had set for it. The background commands that
 * ended meanwhile are told of as ever, beside it (`hands/jobs.ts`).
 */
export function goOnNews(turn: TurnView, lines: readonly Line[], now: Date, set?: string): string {
  const by = cutOff(turn);
  const at = (by === 'stopped' ? lastSeen(lines, turn.n) : turn.ended) ?? turn.started;
  const why = by === 'stopped' ? 'sccode stopped' : by === 'closed' ? 'sccode was closed' : by === 'silent' ? 'the answer that ended it had no words' : `the model service gave no answer (${PASSES[turn.failure!] ?? turn.failure!}): ${cut((turn.error ?? 'no reason given').replace(/\s+/g, ' '), 400)}`;
  const lost = turn.items.flatMap((item) => (item.kind === 'work' ? item.calls.filter((call) => call.result?.lost === true) : []));
  const [began, waited] = [lost.filter((call) => call.gate?.allow === true), lost.filter((call) => call.gate?.allow !== true)];
  return [
    `Turn ${String(turn.n)} was cut off at ${at}: ${why}${/[.!?]$/.test(why) ? '' : '.'}`,
    set === undefined ? `The person chose to go on with it; it is now ${now.toISOString()}.` : `The person had set it to go on at ${set}, when the service said it could be asked again; it is now ${now.toISOString()}.`,
    ...(began.length === 0 ? [] : [`These calls had begun and no result was recorded; they may have run, in part or whole:\n${callLines(began)}`]),
    ...(waited.length === 0 ? [] : [`These had not begun:\n${callLines(waited)}`]),
  ].join('\n');
}

/** The turn such words go on with, and whether at a time set for it; undefined for other words. */
export function goneOnWith(text: string): { readonly turn: number; readonly set: boolean } | undefined {
  const turn = /^Turn (\d+) was cut off at \S+: /.exec(text)?.[1];
  return turn === undefined ? undefined : { turn: Number(turn), set: /^The person had set it to go on at /m.test(text) };
}
