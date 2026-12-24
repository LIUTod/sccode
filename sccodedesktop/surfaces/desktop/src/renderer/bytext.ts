/**
 * What was worked out of a text lately, kept while it is likely to be asked for again: rows of the conversation leave
 * the page as the view moves on, and come back with every change of tab, with the same words.
 */

/** The same as `make`, which is asked once for each text while those kept come to at most `characters`; what was asked for longest ago goes first. */
export function lately<T>(characters: number, make: (text: string) => T): (text: string) => T {
  const kept = new Map<string, T>();
  let held = 0;
  return (text) => {
    const had = kept.get(text);
    if (had !== undefined) {
      kept.delete(text);
      kept.set(text, had);
      return had;
    }
    const made = make(text);
    if (text.length > characters) return made;
    kept.set(text, made);
    held += text.length;
    for (const old of kept.keys()) {
      if (held <= characters) break;
      kept.delete(old);
      held -= old.length;
    }
    return made;
  };
}
