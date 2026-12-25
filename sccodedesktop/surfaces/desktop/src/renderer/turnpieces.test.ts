import { describe, expect, it } from 'vitest';

import { besideCut, piecesOf, weightOf } from './turnpieces.ts';

const turns = (count: number) => Array.from({ length: count }, (_, at) => ({ n: at + 1 }));
const none = new Set<number>();
/** As one line of words: turns by number, several together, the end of the line as `|`. */
const said = (pieces: ReturnType<typeof piecesOf>): string => pieces.map((piece) => (piece.kind === 'now' ? '|' : piece.kind === 'turn' ? String(piece.turn.n) : `${String(piece.turns[0]!.n)}–${String(piece.turns.at(-1)!.n)}`)).join(' ');

describe('the turns as one line', () => {
  it('those that changed no file are one piece, three or more of them; the last three stand by themselves', () => {
    expect(said(piecesOf(turns(12), new Set([1, 6]), none, 12))).toBe('1 2–5 6 7–9 10 11 12 |');
    expect(said(piecesOf(turns(6), new Set([1, 4]), none, 6))).toBe('1 2 3 4 5 6 |');
    expect(said(piecesOf(turns(3), none, none, 3))).toBe('1 2 3 |');
    expect(said(piecesOf([], none, none, 0))).toBe('|');
  });

  it('its end can stand anywhere, also within such a piece; one taken apart stays apart', () => {
    expect(said(piecesOf(turns(12), new Set([1, 9]), none, 5))).toBe('1 2–5 | 6–8 9 10 11 12');
    expect(said(piecesOf(turns(12), new Set([1, 9]), none, 7))).toBe('1 2–7 | 8 9 10 11 12');
    expect(said(piecesOf(turns(8), new Set([1]), new Set([2, 3, 4, 5]), 0))).toBe('| 1 2 3 4 5 6 7 8');
  });

  it('a step goes over a whole piece and stops at both ends', () => {
    const at = (cut: number) => piecesOf(turns(12), new Set([1, 6]), none, cut);
    expect([besideCut(at(12), -1), besideCut(at(5), -1), besideCut(at(1), 1), besideCut(at(0), -1), besideCut(at(12), 1), besideCut(at(0), 1)]).toEqual([11, 1, 5, 0, 12, 1]);
  });

  it('hundreds of turns are few pieces', () => {
    const some = new Set(turns(400).filter(({ n }) => n % 10 === 0).map(({ n }) => n));
    const pieces = piecesOf(turns(400), some, none, 400);
    expect(pieces.length).toBeLessThan(90);
    expect(pieces.flatMap((piece) => (piece.kind === 'turn' ? [piece.turn.n] : piece.kind === 'still' ? piece.turns.map(({ n }) => n) : []))).toEqual(turns(400).map(({ n }) => n));
  });

  it('is thicker the more lines changed', () => {
    expect([0, 1, 20, 21, 100, 400, 401, 90_000].map(weightOf)).toEqual([0, 1, 1, 2, 2, 3, 4, 4]);
  });
});
