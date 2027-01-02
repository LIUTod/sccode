/**
 * Words that a light passes over: what is under way, and nothing else. The same words stand once more over them, brighter
 * and seen through a gap that moves (`work.css`), so only the two are moved and nothing is painted for it. All the
 * lights on a page go together, whenever each began.
 */

import { useLayoutEffect, useRef, type ReactNode } from 'react';

const TOGETHER = new Set(['light-over', 'light-under']);

export function Lit({ still = false, as = '', children }: { readonly still?: boolean; /** The class of what holds the words, there twice. */ readonly as?: string; readonly children: (lit: boolean) => ReactNode }) {
  const ref = useRef<HTMLSpanElement>(null);
  useLayoutEffect(() => {
    for (const one of ref.current?.getAnimations?.({ subtree: true }) ?? []) if (one instanceof CSSAnimation && TOGETHER.has(one.animationName)) one.startTime = 0;
  }, [still]);
  return (
    <span className="turn-fit">
      {as === '' ? children(false) : <span className={as}>{children(false)}</span>}
      {still ? null : (
        <span ref={ref} className="turn-light" aria-hidden="true" inert>
          <span className={`turn-lit ${as}`.trim()}>{children(true)}</span>
        </span>
      )}
    </span>
  );
}
