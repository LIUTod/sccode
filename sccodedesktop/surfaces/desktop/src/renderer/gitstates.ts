/** The git state of several projects, for the workbench: read one after another, again when something may have changed them, and less often where a repository is slow to say. */

import { useEffect } from 'react';

import { bridge } from './bridge.ts';
import { live } from './live.ts';
import { useMoves } from './repository.ts';
import { useStore } from './store.ts';

type Git = NonNullable<Awaited<ReturnType<typeof bridge.gitState>>>;

/** null: not a repository, or it does not say in time. */
const states = live<{ readonly of: Readonly<Record<string, Git | null>> }>({ of: {} });

/** One that takes longer than this is let alone for as many times what it took. */
const SLOW_MS = 400;
const RESTS = 40;
const next = new Map<string, number>();

let reading: Promise<void> = Promise.resolve();
const same = (a: Git | null | undefined, b: Git | null): boolean => a === b || (a != null && b !== null && a.branch === b.branch && a.changed === b.changed && a.ahead === b.ahead);

async function readAll(paths: readonly string[], wanted: () => boolean): Promise<void> {
  for (const path of paths) {
    if (!wanted()) return;
    const began = performance.now();
    if (began < (next.get(path) ?? 0)) continue;
    const git = (await bridge.gitState(path).catch(() => undefined)) ?? null;
    const took = performance.now() - began;
    if (took > SLOW_MS) next.set(path, performance.now() + took * RESTS);
    if (!same(states.get().of[path], git)) states.set(({ of }) => ({ of: { ...of, [path]: git } }));
  }
}

export function useGitStates(paths: readonly string[]): Readonly<Record<string, Git | null>> {
  const working = useStore((state) => state.summaries.filter((one) => one.running).length);
  const moves = useMoves();
  const asked = paths.join('\n');
  useEffect(() => {
    let live = true;
    const read = (): void => void (reading = reading.then(() => readAll(asked === '' ? [] : asked.split('\n'), () => live)));
    read();
    window.addEventListener('focus', read);
    return () => {
      live = false;
      window.removeEventListener('focus', read);
    };
  }, [asked, working, moves]);
  return states.use((now) => now.of);
}
