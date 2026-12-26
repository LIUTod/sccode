/**
 * How the last turn of a session went, for the workbench once it is over: how long, what it reached for and used, what
 * its members did in it, the files it changed and what it said at the end. Read from the records alone, so it is there
 * for a session that is not open, too. While it runs: `doing.ts`.
 */

import type { FailureKind, Line, TurnBy, TurnLeft, TurnReason } from '@sccode/home/format';

import type { MemberView } from './crew.ts';
import { capped } from './allowance.ts';
import { cutOff } from './cutoff.ts';
import { reaching, usedWith, type Reaches, type Uses } from './doing.ts';
import { personIn, type PersonSaid } from './personsaid.ts';
import { plainLine } from './titles.ts';
import { tokensOf, transcript } from './transcript.ts';

/** The files a turn changed: how many, their lines, and the first of them. `known: 'hands'`: only what the file tools recorded, not what commands changed. */
export interface FilesWent {
  readonly count: number;
  readonly added: number;
  readonly removed: number;
  readonly first: readonly { readonly path: string; readonly added?: number; readonly removed?: number }[];
  readonly known?: 'hands';
}
export interface TurnWent {
  readonly turn: { readonly n: number; readonly by: TurnBy; readonly since: string };
  readonly over?: string;
  readonly state: TurnReason;
  readonly left?: TurnLeft;
  readonly error?: string;
  /** With `state: failed`, when it was the model that could not answer: why. */
  readonly failure?: FailureKind;
  /** It was cut off, and can go on from there (`continue-turn`). */
  readonly cut?: true;
  /** The day's limit for all scheduled tasks ended it. */
  readonly capped?: true;
  readonly did?: Reaches;
  readonly used?: Uses;
  /** Those that worked in it, and the tokens each used meanwhile. */
  readonly members?: readonly MemberView[];
  readonly spent?: Readonly<Record<string, number>>;
  readonly files?: FilesWent;
  /** What the person lets the session use in all, and what is used of that; not known of one that is not open. */
  readonly budget?: { readonly tokens: number; readonly spent: number };
  /** What it said at the end, as one plain line, cut short. */
  readonly said?: string;
  /** What the person said to it last, that turn or since. */
  readonly person?: PersonSaid;
}

const SAID = 600;

/** `members`: every one the session has, as they stand now, with their records. `files` and `budget` are not in it. */
export function went(lines: readonly Line[], members: readonly { readonly view: MemberView; readonly lines: readonly Line[] }[]): TurnWent | undefined {
  const { turns } = transcript(lines);
  const turn = turns.at(-1);
  if (turn === undefined || turn.state === 'running') return undefined;
  const from = lines.findLastIndex((line) => line.kind === 'turn-start' && line.n === turn.n);
  const to = lines.findIndex((line, at) => at > from && line.kind === 'turn-end' && line.n === turn.n);
  const did = reaching();
  let used: Uses | undefined;
  for (const line of lines.slice(from, to < 0 ? undefined : to + 1)) {
    did.line(line);
    if (line.kind === 'model') used = usedWith(used, line);
  }
  const inIt = (line: Line): boolean => line.at >= turn.started && (turn.ended === undefined || line.at <= turn.ended);
  const worked = members.flatMap(({ view, lines: its }) => {
    const during = its.filter(inIt);
    return during.some((line) => line.kind === 'turn-start' || line.kind === 'model') ? [{ view, tokens: during.reduce((sum, line) => (line.kind === 'model' ? sum + tokensOf(line) : sum), 0) }] : [];
  });
  const spent = Object.fromEntries(worked.flatMap(({ view, tokens }) => (tokens === 0 ? [] : [[view.session, tokens]])));
  const words = turn.items.flatMap((item) => (item.kind === 'words' && item.who === 'agent' && item.handoff !== true ? [item.parts.flatMap((part) => (part.type === 'text' ? [part.text] : [])).join('\n')] : [])).findLast((text) => text.trim() !== '');
  const said = words === undefined ? '' : plainLine(words, SAID);
  const reached = did.now();
  const person = personIn(lines, turns);
  return {
    turn: { n: turn.n, by: turn.by, since: turn.started },
    ...(turn.ended === undefined ? {} : { over: turn.ended }),
    state: turn.state,
    ...(turn.left === undefined ? {} : { left: turn.left }),
    ...(turn.error === undefined ? {} : { error: turn.error }),
    ...(turn.failure === undefined ? {} : { failure: turn.failure }),
    ...(cutOff(turn) === undefined ? {} : { cut: true as const }),
    ...(capped(turn) ? { capped: true as const } : {}),
    ...(Object.keys(reached).length === 0 ? {} : { did: reached }),
    ...(used === undefined ? {} : { used }),
    ...(worked.length === 0 ? {} : { members: worked.map(({ view }) => view) }),
    ...(Object.keys(spent).length === 0 ? {} : { spent }),
    ...(said === '' ? {} : { said }),
    ...(person === undefined ? {} : { person }),
  };
}
