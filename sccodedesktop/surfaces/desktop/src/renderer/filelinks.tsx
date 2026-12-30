/**
 * Files named in an answer: one the project has opens in the files window, at the line named. The disk
 * is asked first, many names at once; until it answers, and for a name it does not know, the words stay as they are.
 * From there it is as near to the person's own editor: with the command key at once, by the menu any other way.
 */

import { createContext, useContext, useEffect, useMemo, type ReactNode } from 'react';

import { within } from './changed.ts';
import { placeOf, type FilePlace } from './fileplace.ts';
import { t } from './i18n.ts';
import { Icon } from './icons.tsx';
import { live } from './live.ts';
import { OpenIn, useOpenMenu } from './openin.tsx';
import { openFile } from './projectfiles.ts';
import { isFar, whichAre } from './reading.ts';
import { getState } from './store.ts';

/** The session whose words these are; without one, names stay words. */
export const WordsOf = createContext<{ readonly session: string; readonly project: string } | undefined>(undefined);

/** Whether each is there, and when that was asked. A file may be made after it was named: asked again when named later. */
const known = live<{ readonly all: Readonly<Record<string, boolean>> }>({ all: {} });
const askedAt = new Map<string, number>();
const AGAIN_MS = 5000;
const waiting = new Map<string, Set<string>>();

function ask(project: string, path: string): void {
  const key = `${project}\n${path}`;
  if (performance.now() - (askedAt.get(key) ?? -Infinity) < AGAIN_MS) return;
  askedAt.set(key, performance.now());
  if (waiting.size === 0) setTimeout(askAll, 30);
  waiting.set(project, (waiting.get(project) ?? new Set()).add(path));
}
function askAll(): void {
  const all = [...waiting];
  waiting.clear();
  for (const [project, names] of all) {
    const paths = [...names];
    for (let from = 0; from < paths.length; from += 500) {
      const some = paths.slice(from, from + 500);
      void whichAre(project, some).then(
        (found) => Array.isArray(found) && known.set((now) => ({ all: { ...now.all, ...Object.fromEntries(some.map((path, at) => [`${project}\n${path}`, found[at] === true])) } })),
        () => undefined,
      );
    }
  }
}

export interface Named {
  readonly session: string;
  readonly project: string;
  readonly place: FilePlace;
}
function useThere(of: Omit<Named, 'place'> | undefined, place: FilePlace | undefined): Named | undefined {
  const there = known.use(({ all }) => place !== undefined && all[`${of!.project}\n${place.path}`] === true);
  useEffect(() => {
    if (place !== undefined) ask(of!.project, place.path);
  }, [of, place]);
  return place !== undefined && there ? { ...of!, place } : undefined;
}
/** The place in the project the words name, once the disk says it is there. */
export function usePlace(words: string | undefined): Named | undefined {
  const of = useContext(WordsOf);
  const place = useMemo(() => (of === undefined || of.project === '' || words === undefined ? undefined : placeOf(words, of.project)), [of, words]);
  return useThere(of, place);
}
/** The file a step was given, which needs no guessing: a path, and the line it began at. */
function useStepFile(path: unknown, line: unknown): Named | undefined {
  const of = useContext(WordsOf);
  const place = useMemo(() => {
    if (of === undefined || of.project === '' || typeof path !== 'string' || path === '') return undefined;
    const inside = within(path, of.project).replaceAll('\\', '/').replace(/^\.\//, '');
    return /^(?:\/|~|[A-Za-z]:|\.\.(?:\/|$))/.test(inside) ? undefined : { path: inside, ...(typeof line === 'number' && line > 0 ? { line: Math.floor(line) } : {}) };
  }, [of, path, line]);
  return useThere(of, place);
}

export function openPlace({ session, place }: Pick<Named, 'session' | 'place'>): void {
  const its = getState().sessions[session];
  if (its !== undefined) openFile(its, place.path, place.line === undefined ? undefined : { from: place.line, to: place.to ?? place.line });
}

export const placeTitle = (place: FilePlace): string => (place.line === undefined ? t('在「文件」中打开') : t('在「文件」中打开 · 第 {n} 行', { n: place.line }));

/** Words that may name a file; `children`: how they are drawn when they do not. */
export function FileLink({ words, said, children }: { readonly words: string | undefined; readonly said?: ReactNode; readonly children: ReactNode }) {
  const found = usePlace(words);
  return found === undefined ? children : <Link found={found}>{said ?? words}</Link>;
}
const fileOf = ({ project, place }: Named): { readonly project: string; readonly path: string; readonly line?: number | undefined } => ({ project, path: place.path, line: place.line });

function Link({ found, children }: { readonly found: Named; readonly children: ReactNode }) {
  const { hint, pressed, onContextMenu, menu } = useOpenMenu(() => fileOf(found), { id: 'open-here', icon: 'files', name: t('在「文件」中打开'), run: () => openPlace(found) }, isFar(found.project));
  return (
    <>
      <button type="button" className="flink" title={`${placeTitle(found.place)}\n${hint}`.trimEnd()} onClick={(event) => pressed(event) || openPlace(found)} onContextMenu={onContextMenu}>
        <Icon name="doc" />
        {children}
      </button>
      {menu}
    </>
  );
}

/** The name of the file in a step's row: the row opens as before; with the command key, or the menu, the file does. */
export function StepName({ path, line, children }: { readonly path: unknown; readonly line?: unknown; readonly children: string }) {
  const found = useStepFile(path, line);
  return found === undefined ? <span className="object" title={children}>{children}</span> : <StepLink found={found}>{children}</StepLink>;
}
function StepLink({ found, children }: { readonly found: Named; readonly children: string }) {
  const { hint, pressed, onContextMenu, menu } = useOpenMenu(() => fileOf(found), { id: 'open-here', icon: 'files', name: t('在「文件」中打开'), run: () => openPlace(found) }, isFar(found.project));
  return (
    <>
      <span className="object" title={`${children}\n${hint}`.trimEnd()} onClick={pressed} onContextMenu={onContextMenu}>
        {children}
      </span>
      {menu}
    </>
  );
}
/** Under an open step, the file it was about, to go on with outside. */
export function StepFile({ path, line }: { readonly path: unknown; readonly line?: unknown }) {
  const found = useStepFile(path, line);
  return found === undefined ? null : (
    <div className="step-open">
      <OpenIn {...fileOf(found)} />
    </div>
  );
}
