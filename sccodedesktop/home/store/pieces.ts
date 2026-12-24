/**
 * A text as the pieces the index of what was said is made of (`search.ts`), and what a person types to find it as the
 * same pieces. Scripts written with spaces give their words; scripts written without them (Chinese, Japanese, Thai …)
 * give every two characters that stand together, and the last of a run alone, so each character begins a piece and one
 * character can be looked for. Nothing here needs a dictionary, and it is the same on every computer.
 */

export interface Piece {
  /** As it is compared: small letters, full-width forms as the plain ones. */
  readonly text: string;
  /** Where it stands in the text it came from. */
  readonly from: number;
  readonly to: number;
  /** The last character of a run in a script without spaces, on its own. */
  readonly last?: true;
}

/** Longer words (hashes, encoded data) are told apart by their beginning. */
const LONGEST = 64;
const UNSPACED = '\\p{scx=Han}\\p{scx=Hira}\\p{scx=Kana}\\p{scx=Hang}\\p{scx=Thai}\\p{scx=Laoo}\\p{scx=Khmr}\\p{scx=Mymr}';
/** A run of either kind: of a script without spaces (1), or a word. Signs and spaces are between them. */
const RUNS = new RegExp(`((?:(?=[\\p{L}\\p{N}\\p{M}])[${UNSPACED}])+)|(?:(?![${UNSPACED}])[\\p{L}\\p{N}\\p{M}_])+`, 'gu');

/** The text as it is compared, each character where it was: small letters, and full-width forms as the plain ones. */
export function fold(text: string): string {
  const lower = text.toLowerCase();
  // A few capitals become two characters when made small: those stay as they are, so places in the text hold.
  const same = lower.length === text.length ? lower : Array.from(text, (one) => (one.toLowerCase().length === one.length ? one.toLowerCase() : one)).join('');
  return same.replace(/[！-～]/g, (one) => String.fromCharCode(one.charCodeAt(0) - 0xfee0).toLowerCase());
}

/** The pieces of a text, in order. */
export function pieces(text: string): Piece[] {
  const folded = fold(text);
  const found: Piece[] = [];
  for (const run of folded.matchAll(RUNS)) {
    const from = run.index;
    if (run[1] === undefined) {
      // Underscores alone are a line drawn, not a word.
      if (/^_+$/.test(run[0])) continue;
      found.push({ text: run[0].slice(0, LONGEST), from, to: from + run[0].length });
      continue;
    }
    let before: { readonly text: string; readonly from: number } | undefined;
    let at = from;
    for (const one of run[0]) {
      if (before !== undefined) found.push({ text: before.text + one, from: before.from, to: at + one.length });
      before = { text: one, from: at };
      at += one.length;
    }
    if (before !== undefined) found.push({ text: before.text, from: before.from, to: at, last: true });
  }
  return found;
}

/** The parts of a name in code, each with its place in it: `refreshTimeoutMs`, `login_form2`; none for a plain word. */
export function parts(word: string): Piece[] {
  if (!/[a-z0-9][A-Z]|[A-Z]{2}[a-z]|_|\d[a-z]|[a-z]\d/.test(word)) return [];
  const found = [...word.matchAll(/[A-Z]+(?![a-z])|[A-Z]?[a-z]+|\d+/g)].map((one) => ({ text: one[0].toLowerCase(), from: one.index, to: one.index + one[0].length }));
  return found.length < 2 ? [] : found;
}

/** One thing looked for: pieces that stand together. */
export interface Wanted {
  readonly pieces: readonly string[];
  /** The last piece may be only the beginning of what stands there. */
  readonly begins: boolean;
  /** One character of a script without spaces: it is only ever the beginning of a piece, never looked for whole. */
  readonly one?: true;
  /** Typed as a name in code: its parts, which may stand inside a longer name. */
  readonly parts?: readonly string[];
}

/** The most things looked for at once: a sentence pasted whole is looked for by its first words. */
const MOST_WANTED = 16;
/** The shortest word found by its beginning alone, and the shortest for the last, which may still be being typed. */
const BEGINS = 3;
const TYPING = 2;

/**
 * What a person typed as what is looked for: each word (or words between quotes) is one thing whose pieces stand
 * together. Signs carry no meaning of their own.
 */
export function wanted(typed: string): Wanted[] {
  const units = [...typed.matchAll(/"([^"]*)"|(\S+)/g)].map((one) => one[1] ?? one[2]!);
  const found: Wanted[] = [];
  units.forEach((unit, index) => {
    const all = pieces(unit);
    const end = all.at(-1);
    if (end === undefined || found.length >= MOST_WANTED) return;
    // The end of a run of two characters or more: they are in the pieces before it.
    const before = all.at(-2);
    const held = end.last === true && before !== undefined && before.to === end.to;
    const kept = held ? all.slice(0, -1) : all;
    const last = kept.at(-1)!;
    const spaced = end.last !== true;
    const code = kept.length === 1 && spaced ? parts(unit.slice(last.from, last.to)) : [];
    found.push({
      pieces: kept.map((piece) => piece.text),
      begins: held ? false : !spaced || last.text.length >= (index === units.length - 1 ? TYPING : BEGINS),
      ...(!held && !spaced ? { one: true as const } : {}),
      ...(code.length === 0 ? {} : { parts: code.map((part) => part.text) }),
    });
  });
  return found;
}

/** Where each thing looked for stands in a text: which one, from where to where, in the order they come. */
export function matches(text: string, looked: readonly Wanted[]): { readonly of: number; readonly from: number; readonly to: number }[] {
  const all = pieces(text);
  const found: { of: number; from: number; to: number }[] = [];
  const stands = (have: readonly Piece[], at: number, want: readonly string[], begins: boolean): number | undefined => {
    for (let k = 0; k < want.length; k += 1) {
      const piece = have[at + k];
      if (piece === undefined) return undefined;
      const last = k === want.length - 1;
      if (piece.text === want[k]) {
        if (last) return piece.to;
      } else if (last && begins && piece.text.startsWith(want[k]!)) return piece.from + want[k]!.length;
      else return undefined;
    }
    return undefined;
  };
  for (let at = 0; at < all.length; at += 1) {
    const piece = all[at]!;
    let inside: Piece[] | undefined;
    looked.forEach((one, of) => {
      const to = stands(all, at, one.pieces, one.begins);
      if (to !== undefined) {
        found.push({ of, from: piece.from, to });
        return;
      }
      const want = one.parts ?? (one.pieces.length === 1 ? one.pieces : undefined);
      if (want === undefined || piece.last === true) return;
      inside ??= parts(text.slice(piece.from, piece.to));
      for (let k = 0; k < inside.length; k += 1) {
        const end = stands(inside, k, want, one.begins);
        if (end === undefined) continue;
        found.push({ of, from: piece.from + inside[k]!.from, to: piece.from + end });
        return;
      }
    });
  }
  return found.sort((a, b) => a.from - b.from || b.to - a.to);
}
