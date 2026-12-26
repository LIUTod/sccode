/**
 * The commands the person ran themselves (`ownrun.ts`), read from the record: which are on the branch the conversation
 * stands on and where, and what the model is told of them before its next question. Told once when it has ended, and
 * once while it still runs; one told of only in turns undone since is told again. Pure.
 */

import { along, type CommandEndFact, type Line } from '@sccode/home/format';

import { chainOf, standingTurns } from './undo.ts';

export interface OwnCommand {
  readonly id: string;
  readonly command: string;
  /** The turn it was begun in, or after; 0: before any. */
  readonly turn: number;
  /** Begun while that turn ran. */
  readonly during: boolean;
  readonly at: string;
  readonly line: number;
  /** How it ended; none while it runs. */
  readonly end?: Omit<CommandEndFact, 'kind' | 'id'> & { readonly line: number };
}

/** The commands of a record, taken line by line: what shows them reads on from the last line it read. */
export interface Commands {
  /** By id, in the order begun, on any branch. */
  readonly found: Map<string, OwnCommand>;
  turn: number;
  during: boolean;
}
export const noCommands = (): Commands => ({ found: new Map(), turn: 0, during: false });
export function takeCommand(seen: Commands, line: Line): void {
  if (line.kind === 'turn-start') [seen.turn, seen.during] = [line.n, true];
  else if (line.kind === 'turn-end') seen.during = false;
  else if (line.kind === 'undo') seen.turn = line.to;
  else if (line.kind === 'command') seen.found.set(line.id, { id: line.id, command: line.command, turn: seen.turn, during: seen.during, at: line.at, line: line.line });
  else if (line.kind === 'command-end') {
    const one = seen.found.get(line.id);
    const { kind: _kind, id: _id, ...end } = line;
    if (one !== undefined) seen.found.set(line.id, { ...one, end });
  }
}

/** The commands of a record, and the lines the model was told of some on, each with the turn it stands in. */
const commandsIn = along<{ readonly seen: Commands; readonly told: { readonly turn: number; readonly line: number; readonly ids: readonly string[] }[] }>(
  () => ({ seen: noCommands(), told: [] }),
  ({ seen, told }, line) => {
    takeCommand(seen, line);
    if (line.kind === 'said' && line.commands !== undefined) told.push({ turn: seen.turn, line: line.line, ids: line.commands });
  },
);

/** The person's commands on the branch the record stands on, in the order begun. */
export function commandsOn(lines: readonly Line[], stands?: number): OwnCommand[] {
  const { found } = commandsIn(lines).seen;
  if (found.size === 0) return [];
  const here = stands === undefined ? standingTurns(lines) : new Set([0, ...chainOf(lines, stands)]);
  return [...found.values()].filter((one) => here.has(one.turn));
}

/** The most that is told of them before one question, in characters: about what one long output of the model's own command brings. */
export const MOST_TOLD = 20_000;
/** What is told of one the rest left no room for. */
const LEAST = 400;

const secondsOf = (ms: number): string => `${(ms / 1000).toFixed(ms < 9950 ? 1 : 0)} s`;

/**
 * What the model has not been told of them, as words for it, and which they are; undefined: nothing. `printed`: what
 * one that still runs has printed so far. `now`: for how long it has.
 */
export function commandNews(lines: readonly Line[], printed: (id: string) => string = () => '', now: number = Date.now()): { readonly text: string; readonly commands: readonly string[] } | undefined {
  const own = commandsOn(lines);
  if (own.length === 0) return undefined;
  const here = standingTurns(lines);
  /** The last line each was told of on, in a turn of this branch. */
  const told = new Map<string, number>();
  for (const { turn, line, ids } of commandsIn(lines).told) if (here.has(turn)) for (const id of ids) told.set(id, line);
  const news = own.filter((one) => (told.get(one.id) ?? -1) < (one.end?.line ?? one.line));
  if (news.length === 0) return undefined;
  let room = MOST_TOLD;
  // The latest first: when there is not room for all, it is the earlier ones that are cut.
  const parts = [...news].reverse().map((one) => {
    const text = (one.end === undefined ? printed(one.id).trimEnd() : (one.end.text ?? '')) || '(nothing printed so far)';
    const most = Math.max(LEAST, room);
    const shown = text.length <= most ? text : `[… ${String(text.length - most)} characters before this left out …]\n${text.slice(-most)}`;
    room -= shown.length;
    const how =
      one.end === undefined
        ? `The person is running this command in the project themselves; not ended after ${secondsOf(Math.max(0, now - Date.parse(one.at)))}, so far:`
        : `The person ran this command in the project themselves${one.end.ms === undefined ? '' : ` (${secondsOf(one.end.ms)})`}:`;
    return `${how}\n$ ${one.command}\n${shown}`;
  });
  return { text: parts.reverse().join('\n\n'), commands: news.map((one) => one.id) };
}
