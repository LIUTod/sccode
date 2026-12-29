/**
 * The meters of a session, read from its record line by line: how full the model's context is, how soon its last answer
 * began, how fast it writes, and how much of what it read came from the service's cache. A number the services did not
 * report is left out, but for the size of the context: counted by length then, and marked so. For the session's own
 * window and for the workbench (`doing.ts`): the same record says the same in both.
 */

import type { Line } from '@sccode/home/format';

type ModelLine = Extract<Line, { kind: 'model' }>;

export interface Meters {
  /**
   * Tokens the last question and its answer took, of the window, in the conversation as it stands: after an undo, what
   * they were where it went back to. `setAside`: working memory was set aside after that
   * question, so how much the next one takes is not known until it is asked (`used` is 0 then). `estimated`: counted
   * by length, the service having said nothing. `missed`: a handoff was asked for since, and none came of it.
   */
  readonly context: { readonly used: number; readonly window: number; readonly setAside?: true; readonly missed?: true; readonly estimated?: true };
  /** From the last question to the first thing streamed back, in ms. */
  readonly firstMs?: number;
  /** Tokens written per second over the last few answers, the wait before each left out. */
  readonly speed?: number;
  /** Share of everything read that came from the cache, over the whole session (0–1). */
  readonly hit?: number;
}

/** Answers the speed is taken over: enough to be steady, few enough to follow a change of model. */
const RECENT = 5;

export interface Standing {
  readonly last: ModelLine | undefined;
  readonly setAside: boolean;
  readonly missed?: true;
}
export interface Answers {
  /** By turn, how it stood last in it: the last question that said what it read, whether the working memory was set aside since, and whether it was to be and was not. */
  readonly turns: Map<number, Standing>;
  /** The turns in which it was set aside. */
  readonly handed: Set<number>;
  turn: number;
  firstMs: number | undefined;
  /** The last few that wrote something. */
  readonly recent: ModelLine[];
  /** The service says what its cache gave: one that never reports it has no share. */
  reported: boolean;
  total: number;
  cached: number;
}
export const read = (call: ModelLine): number => (call.in ?? 0) + (call.cacheRead ?? 0) + (call.cacheWrite ?? 0);
export const standsAt = (seen: Answers, turn: number): Standing => seen.turns.get(turn) ?? { last: undefined, setAside: false };
export const noAnswers = (): Answers => ({ turns: new Map(), handed: new Set(), turn: 0, firstMs: undefined, recent: [], reported: false, total: 0, cached: 0 });
/** Takes the next line of the record. */
export function answered(seen: Answers, line: Line): void {
  if (line.kind === 'turn-start') seen.turns.set((seen.turn = line.n), standsAt(seen, line.after));
  if (line.kind === 'undo') seen.turn = line.to;
  if (line.kind === 'forgot') {
    seen.turns.set(seen.turn, { last: undefined, setAside: true });
    seen.handed.add(seen.turn);
  }
  if (line.kind !== 'model') return;
  // Of the conversation as it is, not told in short for a handoff.
  // What the service counted is not displaced by an estimate (an answer stopped half way).
  const stood = standsAt(seen, seen.turn);
  // Until what was set aside is written after it.
  if (line.handoff === true) seen.turns.set(seen.turn, { ...stood, missed: true });
  const before = stood.last;
  if (read(line) > 0 && line.handoff !== true && (line.estimated !== true || before === undefined || before.estimated === true)) seen.turns.set(seen.turn, { last: line, setAside: false, ...(stood.missed === undefined ? {} : { missed: true }) });
  seen.firstMs = line.firstMs ?? seen.firstMs;
  if (line.estimated === true) return;
  if ((line.out ?? 0) > 0 && line.ms !== undefined && seen.recent.push(line) > RECENT) seen.recent.shift();
  seen.reported ||= line.cacheRead !== undefined;
  seen.total += read(line);
  seen.cached += line.cacheRead ?? 0;
}

/** The meters as those lines leave them, for a window of so many tokens. */
export function metersFrom(answers: Answers, window: number): Meters {
  const { firstMs, recent, reported, total, cached } = answers;
  const { last, setAside, missed } = standsAt(answers, answers.turn);
  const used = last === undefined || setAside ? 0 : read(last) + (last.out ?? 0);
  let written = 0;
  let writing = 0;
  for (const call of recent) {
    written += call.out ?? 0;
    writing += call.ms! - (call.firstMs ?? 0);
  }
  const speed = writing >= 50 ? (written / writing) * 1000 : undefined;
  const hit = reported && total > 0 ? cached / total : undefined;
  return {
    context: { used, window, ...(missed === undefined ? {} : { missed }), ...(setAside ? { setAside: true as const } : last?.estimated === true ? { estimated: true as const } : {}) },
    ...(firstMs === undefined ? {} : { firstMs }),
    ...(speed === undefined ? {} : { speed }),
    ...(hit === undefined ? {} : { hit }),
  };
}
