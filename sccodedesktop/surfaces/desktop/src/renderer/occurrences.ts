/** Where words are in a text: the one rule for finding, marking and counting them. */

/** Where each of `words` is in `text`, whatever its case: `[from, to)`, in order, none over another. */
export function occurrences(text: string, words: readonly string[]): [number, number][] {
  const lower = text.toLowerCase();
  // A character whose lower case is longer would move every place after it: matched as written then.
  const inside = lower.length === text.length ? lower : text;
  const found: [number, number][] = [];
  for (const word of new Set(words.map((one) => (inside === text ? one : one.toLowerCase())))) {
    if (word === '') continue;
    for (let at = inside.indexOf(word); at >= 0; at = inside.indexOf(word, at + word.length)) found.push([at, at + word.length]);
  }
  found.sort((a, b) => a[0] - b[0] || b[1] - a[1]);
  let end = 0;
  return found.filter(([from, to]) => {
    if (from < end) return false;
    end = to;
    return true;
  });
}
