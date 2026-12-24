/** What the property tests of the lock share: a source of chance that can be run again, and words written any way. */

/** A small seeded random source, so a failing case can be run again. */
export function random(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** A word written the way a person or a model may write it: bare, in quotes, escaped, or half of each. */
export function written(word: string, next: () => number): string {
  const single = (text: string): string => `'${text.replaceAll("'", "'\\''")}'`;
  const double = (text: string): string => `"${text.replace(/["\\$`]/g, '\\$&')}"`;
  const escaped = (text: string): string => text.replace(/[^A-Za-z0-9_./:=,@%+-]/g, (c) => (c === '\n' ? "'\n'" : `\\${c}`));
  if (word === '') return next() < 0.5 ? "''" : '""';
  const pick = next();
  if (pick < 0.3) return single(word);
  if (pick < 0.6) return double(word);
  if (pick < 0.8) return escaped(word);
  const cut = Math.floor(next() * word.length);
  return `${single(word.slice(0, cut))}${double(word.slice(cut))}`;
}
