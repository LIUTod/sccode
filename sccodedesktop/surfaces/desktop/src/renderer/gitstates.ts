/** The git state of the projects shown: read when they come to be, and again when something may have changed them (`gitreads.ts`). */

import { useEffect } from 'react';

import { bridge } from './bridge.ts';
import { reads } from './gitreads.ts';
import { live } from './live.ts';
import { movesOf, useMoves } from './repository.ts';
import { useStore } from './store.ts';

type Git = NonNullable<Awaited<ReturnType<typeof bridge.gitState>>>;

/** null: not a repository, or it does not say in time. */
const states = live<{ readonly of: Readonly<Record<string, Git | null>> }>({ of: {} });

const same = (a: Git | null | undefined, b: Git | null): boolean => a === b || (a != null && b !== null && a.branch === b.branch && a.changed === b.changed && a.ahead === b.ahead);

// `movesOf` is looked up when it is asked for: the modules here know each other.
const { one, each } = reads(async (path) => {
  const git = (await bridge.gitState(path).catch(() => undefined)) ?? null;
  if (!same(states.get().of[path], git)) states.set(({ of }) => ({ of: { ...of, [path]: git } }));
}, (path) => movesOf(path));

/** Reads now, when a turn ends anywhere or an act of the window did (they may have changed files), and when the window comes back to the front. */
function useReading(key: string, read: (wanted: () => boolean) => void): void {
  const working = useStore((state) => state.summaries.filter((one) => one.running).length);
  const moves = useMoves();
  useEffect(() => {
    let live = true;
    const wanted = (): boolean => live;
    const again = (): void => read(wanted);
    again();
    window.addEventListener('focus', again);
    return () => {
      live = false;
      window.removeEventListener('focus', again);
    };
  }, [key, working, moves]);
}

/** Those of a list, one after another. */
export function useGitStates(paths: readonly string[]): Readonly<Record<string, Git | null>> {
  useReading(paths.join('\n'), (wanted) => void each(paths, wanted));
  return states.use((now) => now.of);
}
/** The one looked at: it waits for none of the others. */
export function useGitState(path: string): Git | null | undefined {
  useReading(path, () => void one(path));
  return states.use((now) => now.of[path]);
}
