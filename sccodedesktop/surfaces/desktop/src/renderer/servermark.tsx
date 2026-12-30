/** A server's name before a command that runs on it, and a reading as a level. */

import type { CSSProperties } from 'react';

import { Icon } from './icons.tsx';
import { useTurned } from './rolled.tsx';

/** `row`: it stands among others of a row, which keep their own distance. */
export const ServerMark = ({ name, row = false }: { readonly name: string; readonly row?: boolean }) => (
  <span className="sv-at" data-row={row ? '' : undefined}>
    <Icon name="server" />
    {name}
  </span>
);

/**
 * How much there is of something now. It goes to where the next reading puts it, and a light goes along it once as that
 * comes; where nothing changes nothing moves. `line`: from where on something is done about it.
 */
export function Level({ of, line, over = false }: { readonly of: number; readonly line?: number | undefined; readonly over?: boolean }) {
  const { turn } = useTurned(Math.round(of * 100), () => false);
  return (
    <span className={over ? 'gg-level over' : 'gg-level'} style={{ '--of': Math.min(1, of) } as CSSProperties} aria-hidden="true">
      <i />
      {turn === 0 ? null : <em key={turn} />}
      {line === undefined ? null : <s style={{ '--line': line } as CSSProperties} />}
    </span>
  );
}
