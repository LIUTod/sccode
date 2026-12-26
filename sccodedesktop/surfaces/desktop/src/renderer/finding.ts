/**
 * What was said in the sessions, asked of the host as words are typed (`askSaid`, the one place that asks it); and
 * handing a function chosen among what was found to where it is done.
 */

import { useEffect, useRef, useState } from 'react';

import type { SearchHit } from './found.ts';
import type { Fn } from './slash.ts';
import { actions } from './store.ts';

// ---------- a function chosen there is done where it is done from the menu: the input

const listening = new Set<(item: Fn, words: string) => void>();
export const runFunction = (item: Fn, words = ''): void => listening.forEach((listener) => listener(item, words));
export const onFunction = (listener: (item: Fn, words: string) => void): (() => void) => {
  listening.add(listener);
  return () => void listening.delete(listener);
};

// ---------- what was said, asked of the host

export interface Said {
  readonly hits: readonly SearchHit[];
  /** None holds every word: these hold most of them. */
  readonly close?: true;
  /** Its index is still being made: so many sessions of so many are in it. */
  readonly reading?: { readonly read: number; readonly of: number };
  /** Why there is no index. */
  readonly problem?: string;
}
export async function askSaid(query: string, project: string | undefined, limit: number): Promise<Said> {
  const answer = await actions.ask({ kind: 'search', query, limit, ...(project === undefined ? {} : { project }) });
  return 'hits' in answer ? answer : { hits: [], problem: 'error' in answer ? answer.error : '' };
}

/** Asked again after this while its index is still being made: for what that adds. */
const AGAIN_MS = 1500;
/** As the words are typed: never two askings at once, the last words always asked, and never an answer to words that are gone. Undefined until the first answer, and while nothing is typed. */
export function useSaid(query: string, project: string | undefined, limit: number): { readonly said: Said; readonly query: string } | undefined {
  const [answer, setAnswer] = useState<{ readonly said: Said; readonly query: string } | undefined>();
  const wanted = useRef<{ query: string; project: string | undefined } | undefined>(undefined);
  const busy = useRef(false);
  const alive = useRef(true);
  const again = useRef<number | undefined>(undefined);
  const next = async (): Promise<void> => {
    if (busy.current) return;
    busy.current = true;
    while (alive.current && wanted.current !== undefined) {
      const { query: asked, project: within } = wanted.current;
      wanted.current = undefined;
      const said = await askSaid(asked, within, limit);
      if (!alive.current) return;
      if (wanted.current === undefined) setAnswer({ said, query: asked });
      window.clearTimeout(again.current);
      if (said.reading !== undefined && wanted.current === undefined) again.current = window.setTimeout(() => ((wanted.current ??= { query: asked, project: within }), void next()), AGAIN_MS);
    }
    busy.current = false;
  };
  const blank = query.trim() === '';
  useEffect(() => {
    // Nothing typed: nothing to ask, and what was found for the words before is let go.
    if (blank) {
      wanted.current = undefined;
      window.clearTimeout(again.current);
      setAnswer(undefined);
      return;
    }
    wanted.current = { query, project };
    void next();
  }, [blank ? '' : query, project]);
  useEffect(() => {
    alive.current = true;
    return () => {
      alive.current = false;
      window.clearTimeout(again.current);
    };
  }, []);
  return answer;
}
