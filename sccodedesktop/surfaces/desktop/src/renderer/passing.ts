/**
 * Whether the conversation is being dragged past, more than a view at a time: the rows that come are then drawn
 * without what is not seen of them, such as the buttons that show under the pointer, and with it once the view rests.
 */

import { createContext, useContext, useRef } from 'react';

export const Passing = createContext(false);
/** The view rests once it has not been moved so far for this long. */
export const RESTS_MS = 120;

/** For a row that came in passing, until the view rests; one that was there before keeps all it has. */
export function usePassing(): boolean {
  const passing = useContext(Passing);
  const whole = useRef(!passing);
  if (!passing) whole.current = true;
  return !whole.current;
}
