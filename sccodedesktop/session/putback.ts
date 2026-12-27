/**
 * What the person put back between turns (`restore` in the record), for the two that ask whether a file still is as the
 * turns left it: an undo (`restore.ts`) and one file put back (`takeback.ts`). One they put back, whole or in part, is
 * not, yet nothing in it was written since. One they had written in before they did is another matter: that is theirs.
 */

import type { Line } from '@sccode/home/format';

import { sameContent } from './byhand.ts';
import { restoresOn } from './undo.ts';

export interface PutBack {
  /** As it was before the first of them, by the name the session's own store has for it. */
  readonly from: string | undefined;
  /** What each of them came to, one after another. */
  readonly states: readonly (string | undefined)[];
}

const plain = (ref: string | undefined): string | undefined => ref?.replace(/\+(x|link)$/, '');

/** `folder`: the session's. */
export function puttingBack(lines: readonly Line[], folder: string) {
  const all = restoresOn(lines).flatMap(({ changed }) => changed);
  /** One content, whether the hands' store names it or the snapshots do. */
  const same = (a: string | undefined, b: string | undefined): boolean => {
    const [x, y] = [plain(a), plain(b)];
    if (x === y) return true;
    if (x === undefined || y === undefined || x.startsWith('git:') === y.startsWith('git:')) return false;
    return x.startsWith('git:') ? sameContent(x, y, folder) : sameContent(y, x, folder);
  };
  /** What a file came to by putting back alone, from how a turn left it; none when they put nothing back from there. */
  const since = (path: string, left: string | undefined): PutBack | undefined => {
    const states: (string | undefined)[] = [];
    let from: string | undefined;
    for (const { path: its, before, after } of all) {
      if (its !== path) continue;
      const first = same(left, before);
      if (!first && !states.some((state) => plain(state) === plain(before))) continue;
      if (first) from = plain(before);
      states.push(after);
    }
    return states.length === 0 ? undefined : { from, states };
  };
  return {
    since,
    /** Whether the way from how one turn left a file to how the next found it is putting back alone. */
    between: (path: string, left: string | undefined, found: string | undefined): boolean => since(path, left)?.states.some((state) => same(state, found)) === true,
  };
}
