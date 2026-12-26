/** A path, a command or an address on one line: where it does not fit it gives way in its middle, and keeps its end, which tells it apart. */

import type { CSSProperties } from 'react';

const lastPart = (path: string): number => Math.max(0, path.replace(/[\\/]+$/, '').search(/[\\/][^\\/]*$/));

/** `title`: told on pointing at it, where what is shown is a part of it. */
export function MidPath({ path, title = path, className }: { readonly path: string; readonly title?: string; readonly className?: string }) {
  const at = lastPart(path);
  const end = path.slice(at);
  // The sign between the two by itself: where the folder is left out (`stage.css`), so is that.
  const parted = at > 0 && /^[\\/]/.test(end);
  return (
    // How many signs its end is: what comes before is cut at a whole one, so that nothing stands open between the two.
    <span className={className === undefined ? 'mid-path' : `mid-path ${className}`} title={title} style={{ '--end': `${String(path.length - at)}ch` } as CSSProperties}>
      {at === 0 ? null : <span>{path.slice(0, at)}</span>}
      <span>
        {parted ? <i>{end[0]}</i> : null}
        {parted ? end.slice(1) : end}
      </span>
    </span>
  );
}
