/** The turns of a session as pieces of one line, and where on it the person stands. Pure. */

import type { TurnView } from '@sccode/session/transcript';

/** This many turns together that changed no file are one piece; the last ones stand by themselves, being gone back over most. */
const TOGETHER = 3;
const APART = 3;

type Turn = Pick<TurnView, 'n'>;
export type Piece<T extends Turn = TurnView> =
  /** `at`: how many turns stand before it. */
  | { readonly key: string; readonly kind: 'turn'; readonly at: number; readonly turn: T }
  | { readonly key: string; readonly kind: 'still'; readonly at: number; readonly turns: readonly T[] }
  | { readonly key: 'now'; readonly kind: 'now'; readonly at: number };

/** `cut`: how many turns stay; what stands after it goes. `opened`: turns whose piece was taken apart. */
export function piecesOf<T extends Turn>(turns: readonly T[], changed: { has(n: number): boolean }, opened: ReadonlySet<number>, cut: number): readonly Piece<T>[] {
  const pieces: Piece<T>[] = [];
  let run: T[] = [];
  const end = (at: number): void => {
    if (run.length >= TOGETHER) pieces.push({ key: `still-${String(run[0]!.n)}`, kind: 'still', at: at - run.length, turns: run });
    else for (const [index, turn] of run.entries()) pieces.push({ key: String(turn.n), kind: 'turn', at: at - run.length + index, turn });
    run = [];
  };
  for (const [at, turn] of turns.entries()) {
    if (at === cut) {
      end(at);
      pieces.push({ key: 'now', kind: 'now', at });
    }
    if (!changed.has(turn.n) && !opened.has(turn.n) && at < turns.length - APART) {
      run.push(turn);
      continue;
    }
    end(at);
    pieces.push({ key: String(turn.n), kind: 'turn', at, turn });
  }
  end(turns.length);
  if (cut >= turns.length) pieces.push({ key: 'now', kind: 'now', at: turns.length });
  return pieces;
}

/** Where the end of the line comes to stand, one piece up or down. */
export function besideCut(pieces: readonly Piece<Turn>[], by: 1 | -1): number {
  const now = pieces.findIndex((piece) => piece.kind === 'now');
  const next = pieces[now + by];
  if (next === undefined) return pieces[now]?.at ?? 0;
  return by === -1 ? next.at : next.at + (next.kind === 'still' ? next.turns.length : 1);
}

/** How thick a turn is drawn, 0–4, by the lines it added and removed. */
export const weightOf = (lines: number): number => (lines === 0 ? 0 : lines <= 20 ? 1 : lines <= 100 ? 2 : lines <= 400 ? 3 : 4);
