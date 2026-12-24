/**
 * A page told again. Something done on a page changes a line of it, and the next page of a site has the same menus
 * around it: told whole each time, most of what is read is what was read before. Here a page's text is held against
 * the one told last, and what both have is left out where it is long.
 *
 * Pure: texts in, a text out.
 */

/** What stands as it did is left out from so many characters on; the last of it, when it is short, stays for what follows it. */
const FOLD = 300;
const NEAR = 160;
/** A line longer than this is taken in pieces: a menu of eighty links is one line, and one of them may be what is new. */
const LONG = 200;
/** What is gone is said line by line up to so many, each so long at most. */
const GONE = 8;
const GONE_LONG = 120;

interface Piece {
  readonly at: number;
  readonly end: number;
  /** What it is held against another by. */
  readonly same: string;
}

export interface Again {
  readonly text: string;
  /** Up to which character of the whole it goes: the rest was too long. */
  readonly to: number;
  /** Characters left out, as they were told before. */
  readonly left: number;
  /** Whether anything is new or gone. */
  readonly changed: boolean;
}

/** `anew`: the numbers of the things on it are given anew, so they are not what makes a line another one. */
function piecesOf(text: string, anew: boolean): Piece[] {
  const pieces: Piece[] = [];
  let at = 0;
  for (const line of text.split('\n')) {
    const parts = line.length <= LONG ? [line] : line.split(/(?<= )(?=\[e\d+ )/);
    for (const part of parts) {
      pieces.push({ at, end: at + part.length, same: (anew ? part.replace(/\[e\d+ /g, '[') : part).trim() });
      at += part.length;
    }
    at += 1;
  }
  return pieces;
}

/** Which of `now` were in `before`, each of those counted once; and those of `before` that are no more. */
function held(before: readonly Piece[], now: readonly Piece[]): { readonly known: boolean[]; readonly gone: Piece[] } {
  let head = 0;
  while (head < before.length && head < now.length && before[head]!.same === now[head]!.same) head += 1;
  let tail = 0;
  while (tail < before.length - head && tail < now.length - head && before[before.length - 1 - tail]!.same === now[now.length - 1 - tail]!.same) tail += 1;
  const left = new Map<string, Piece[]>();
  for (const piece of before.slice(head, before.length - tail)) left.set(piece.same, [...(left.get(piece.same) ?? []), piece]);
  const known = now.map((piece, at) => at < head || at >= now.length - tail || piece.same === '' || left.get(piece.same)?.shift() !== undefined);
  return { known, gone: [...left.values()].flat().filter((piece) => piece.same !== '').sort((a, b) => a.at - b.at) };
}

/** `now` with what `before` had left out where it is long; `most` characters of it. */
export function again(before: string, now: string, { anew, most }: { readonly anew: boolean; readonly most: number }): Again {
  const old = piecesOf(before, anew);
  const pieces = piecesOf(now, anew);
  const { known, gone } = held(old, pieces);
  const fresh = known.includes(false);
  const said: string[] = [];
  let size = 0;
  let left = 0;
  let to = now.length;
  const say = (text: string): void => {
    if (text.trim() === '') return;
    said.push(text);
    size += text.length;
  };
  for (let at = 0; at < pieces.length; ) {
    let next = at;
    while (next < pieces.length && known[next] === known[at]) next += 1;
    const [from, end] = [pieces[at]!.at, pieces[next - 1]!.end];
    if (known[at] === true && end - from >= FOLD) {
      const last = pieces[next - 1]!;
      const near = next < pieces.length && last.same !== '' && last.end - last.at <= NEAR ? last.at : end;
      left += near - from;
      say(`[… ${(near - from).toLocaleString('en-US')} characters as before]`);
      say(now.slice(near, end));
    } else {
      const room = most - size;
      if (end - from > room) {
        // The last whole piece there is room for ends it.
        const fits = pieces.slice(at, next).findLast((piece) => piece.end - from <= room);
        to = fits?.end ?? from;
        say(now.slice(from, to));
        break;
      }
      say(now.slice(from, end));
    }
    at = next;
  }
  // A thing whose number is still there is not gone: it says something else now.
  const numbers = new Set(now.match(/\[e\d+/g));
  const lost = anew ? [] : gone.filter(({ same }) => (same.match(/\[e\d+/g) ?? ['']).some((one) => !numbers.has(one)));
  if (lost.length > 0) {
    const lines = lost.slice(0, GONE).map(({ same }) => `- ${same.length > GONE_LONG ? `${same.slice(0, GONE_LONG)}…` : same}`);
    say(['[gone from it:]', ...lines, ...(lost.length > GONE ? [`- … and ${String(lost.length - GONE)} more`] : [])].join('\n'));
  }
  return { text: said.join('\n'), to, left, changed: fresh || gone.length > 0 };
}
