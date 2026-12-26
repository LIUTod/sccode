/**
 * A folder's name in a list, where another may be called the same (`folderPieces`): with little room for it, the
 * beginning its place shares with the other's gives way first, then the name; what tells them apart is there to the last.
 */

import type { CSSProperties } from 'react';

import type { Pieces } from './historyrows.ts';

/** So few signs that they are drawn whole are not given more room than they take. */
const signs = (words: string): CSSProperties => ({ '--signs': [...words].length }) as CSSProperties;
/** A name so short that nothing of it would be left beside the mark of the cut (src, docs): it stands whole. */
const SHORT = 4;

/** `before` and `after`: the words around it, which are never cut. */
export function Named({ of: [name, alike = '', own], className, title, before = '', after = '' }: { readonly of: Pieces; readonly className?: string; readonly title?: string; readonly before?: string; readonly after?: string }) {
  return (
    <span className={className === undefined ? 'named' : `named ${className}`} title={title}>
      {before === '' ? null : <i>{before}</i>}
      <b className={[...name].length > SHORT ? undefined : 'whole'} style={signs(name)}>{name}</b>
      {own === undefined ? null : <i> — </i>}
      {/* Cut at its beginning, so that its end stands at what follows it. */}
      {alike === '' ? null : (
        <span className="alike" dir="rtl" style={signs(alike)}>
          <bdi>{alike}</bdi>
        </span>
      )}
      {own === undefined ? null : <span style={signs(own)}>{own}</span>}
      {after === '' ? null : <i>{after}</i>}
    </span>
  );
}
