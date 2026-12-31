/** A session as a line in a list: what its record comes to (`digest.ts`), and what the person set about it (`shelf.json`). */

import { readShelf, type Home, type KeptSession, type Shelf } from '@sccode/home/store';

import type { Digest } from './digest.ts';
import type { SessionSummary } from './protocol.ts';
import { unmarked } from './titles.ts';

const TITLE = 80;
const cut = (text: string): string => (text.length > TITLE ? `${text.slice(0, TITLE - 1)}…` : text);

/** What the person set, or nothing of it when the file cannot be read: the sessions are listed all the same. */
export function shelfOf(home: Home): Shelf {
  try {
    return readShelf(home);
  } catch {
    return { sessions: {}, projects: {} };
  }
}

/** One nothing was ever said or run in, and that came from nowhere: opened and left. It has no place in a list. */
export const empty = (digest: Digest): boolean => digest.turns === 0 && digest.commands === undefined && digest.from === undefined;

/** `titled`: what another session is called, for a fork nothing was said in yet. One set to work on a goal before anything was said is called by the goal. */
export function summaryOf(digest: Digest, kept: KeptSession | undefined, running: boolean, titled?: (id: string) => string): SessionSummary {
  const { last, goal, from } = digest;
  const own = kept?.title ?? (digest.words !== '' ? unmarked(digest.words) : from !== undefined && 'imported' in from ? (from.title ?? '') : '');
  const source = own === '' && from !== undefined && 'session' in from ? (titled?.(from.session) ?? '') : '';
  const title = own || source || (goal?.text ?? '');
  return {
    id: digest.id,
    project: digest.project,
    ...(digest.belongs === undefined ? {} : { belongs: digest.belongs }),
    title: cut(title),
    updated: digest.updated,
    running,
    turn: digest.stands,
    ...(digest.said === undefined ? {} : { said: digest.said }),
    ...(from === undefined ? {} : { from: 'imported' in from ? { imported: from.imported, ...(from.title === undefined ? {} : { title: from.title }), ...(from.at === undefined ? {} : { at: from.at }) } : from }),
    ...(source !== '' ? { titleBy: 'fork' as const } : kept?.title === undefined || kept.titleBy === undefined ? {} : { titleBy: kept.titleBy }),
    ...(kept?.learning === true || kept?.titleBy === 'learning' ? { learning: true as const } : {}),
    ...(kept?.pinned === undefined ? {} : { pinned: kept.pinned }),
    ...(kept?.archived === undefined ? {} : { archived: kept.archived }),
    ...(last === undefined
      ? {}
      : // Open in the record and at work nowhere: the program stopped in it.
        { last: { n: last.n, by: last.by, state: last.state === 'running' && !running ? 'lost' : last.state, ...(last.left === undefined ? {} : { left: last.left }), at: last.ended ?? last.started, ...(last.error === undefined ? {} : { error: last.error }) } }),
    ...(goal === undefined || goal.state === 'ended' ? {} : { goal }),
  };
}

/** What each session is called, by its own digest and those of the ones it came from. */
export function titles(of: (id: string) => Digest | undefined, kept: Shelf['sessions']): (id: string) => string {
  return function titled(id) {
    const digest = of(id);
    return digest === undefined ? '' : summaryOf(digest, kept[id], false, titled).title;
  };
}
