/**
 * What goes on, by its names in one string, and with it what has ended so lately that the light from it is still on its
 * way back (`stagelines.ts`): for so long it stays where it stands, also where it was the last of them.
 */

import { useEffect, useState } from 'react';

/** By then the light of the last of several that end at once is back, and what it lights has faded. */
export const BACK_MS = 1400;
/** Between two names. */
export const AND = '\0';
const namesIn = (names: string): readonly string[] => (names === '' ? [] : names.split(AND));

/** `gone`: called before what has ended is left out. */
export function useGoingOn(now: string, gone?: () => void): string {
  const [had, setHad] = useState(now);
  const at = namesIn(now);
  const left = namesIn(had).filter((one) => !at.includes(one));
  const all = left.length === 0 ? now : [...at, ...left].join(AND);
  if (all !== had) setHad(all);
  const over = left.join(AND);
  useEffect(() => {
    if (over === '') return;
    const timer = setTimeout(() => {
      gone?.();
      setHad(now);
    }, BACK_MS);
    return () => clearTimeout(timer);
  }, [over]);
  return all;
}
