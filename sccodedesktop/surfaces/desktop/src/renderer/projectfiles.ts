/**
 * The project's files as the window knows them: the folders the person opened, each asked for when it
 * is; and one file, read again when it changes. The rows are laid out in `projecttree.ts`.
 */

import { useCallback, useEffect, useMemo, useReducer, useRef } from 'react';

import type { FileSide } from '@sccode/session/fileside';

import { bridge } from './bridge.ts';
import { draftOf, keepDraft } from './inputs.ts';
import { keep, keptAt } from './kept.ts';
import { live } from './live.ts';
import { named } from './mention.ts';
import { above, entriesIn, sameEntries, type Entry } from './projecttree.ts';
import { openTool, useAsking } from './review.ts';
import { actions, type SessionState } from './store.ts';

export interface FileView extends FileSide {
  readonly changed: number;
  /** Which contents these are, for text whose bytes would all come back when it is written again. */
  readonly hash?: string;
}

type Of = Pick<SessionState, 'project' | 'lines'>;
const folders = new Map<string, readonly Entry[] | null>();

/** The folders of a project as they are now: read when opened, and again when something changed. */
export function useFolders({ project, lines }: Of, open: ReadonlySet<string>): (folder: string) => readonly Entry[] | null | undefined {
  const [drawn, draw] = useReducer((n: number) => n + 1, 0);
  const now = useRef(open);
  now.current = open;
  const read = useCallback(
    async (some: readonly string[]): Promise<void> => {
      let changed = false;
      await Promise.all(
        some.map(async (folder) => {
          const found = await bridge.call('changes.list', project, folder).then((names) => (typeof names === 'string' ? entriesIn(names) : null), () => null);
          const key = `${project}\n${folder}`;
          if (sameEntries(folders.get(key), found)) return;
          folders.set(key, found);
          changed = true;
        }),
      );
      if (changed) draw();
    },
    [project],
  );
  useAsking(project !== '', () => void read(['', ...now.current]), lines, project);
  useEffect(() => {
    const missing = [...open].filter((folder) => !folders.has(`${project}\n${folder}`));
    if (project !== '' && missing.length > 0) void read(missing);
  }, [project, open]);
  return useMemo(() => (folder) => folders.get(`${project}\n${folder}`), [project, drawn]);
}

interface Found {
  readonly view?: FileView;
  /** Why it could not be read. */
  readonly problem?: string;
}
/** The files read last: one come back to is there at once, and read again. */
const files = live<Readonly<Record<string, Found>>>({});
const FILES_KEPT = 8;
/** How often a file was written here: what was read before that is not what it says now. */
const writes = new Map<string, number>();
const NOTHING: Found = {};
const keyOf = (project: string, path: string): string => `${project}\n${path}`;

function found(key: string, one: Found): void {
  const had = files.get()[key];
  if (one.view !== undefined && had?.view !== undefined && had.view.changed === one.view.changed && had.view.bytes === one.view.bytes && had.view.hash === one.view.hash) return;
  files.set({ [key]: one });
  // The store only grows by a key; the oldest let go is one nothing shows any more.
  order.splice(0, order.length, ...order.filter((other) => other !== key), key);
  const over = order.length > FILES_KEPT ? order.shift() : undefined;
  if (over !== undefined) files.set({ [over]: NOTHING });
}
const order: string[] = [];

export const wantFile = async (project: string, path: string): Promise<void> => {
  const key = keyOf(project, path);
  const wrote = writes.get(key);
  const one = await bridge.call('changes.read', project, path).then(
    (view): Found => ({ view: view as FileView }),
    (error: unknown): Found => ({ problem: error instanceof Error ? error.message : String(error) }),
  );
  if (writes.get(key) === wrote) found(key, one);
};
/** The file was written from here: what it says now, before it is read again. */
export function wroteFile(project: string, path: string, view: FileView): void {
  const key = keyOf(project, path);
  writes.set(key, (writes.get(key) ?? 0) + 1);
  found(key, { view });
}

/** One file, as it is now; the words stay while it is read again. */
export function useFile({ project, lines }: Of, path: string): Found {
  const key = keyOf(project, path);
  useAsking(true, () => void wantFile(project, path), lines, key);
  return files.use((now) => now[key]) ?? NOTHING;
}

export const partKey = (session: string): string => `files:part:${session}`;
export const fileKey = (session: string): string => `files:at:${session}`;
export const openKey = (project: string): string => `files:open:${project}`;

export const linesKey = (session: string): string => `files:lines:${session}`;
/** Lines asked for, once each time: a new object for the same lines goes to them again. */
export interface Lines {
  readonly path: string;
  readonly from: number;
  readonly to: number;
}

/** The files window at one file of the project, the folders it is in opened; at some lines of it, when they are given. */
export function openFile(session: SessionState, path: string, lines?: { readonly from: number; readonly to: number }): void {
  keep(linesKey(session.id), lines === undefined ? undefined : ({ path, ...lines } satisfies Lines));
  keep(openKey(session.project), new Set([...(keptAt<ReadonlySet<string>>(openKey(session.project)) ?? []), ...above(path)]));
  keep(fileKey(session.id), path);
  keep(partKey(session.id), 'project');
  openTool('files');
}

/** Names a file in the input, as `@` does there. */
export function cite(session: string, path: string): void {
  const text = named(path);
  keepDraft(session, { mentions: [...(draftOf(session).mentions ?? []).filter((one) => one.text !== text), { text, kind: 'file' }] });
  actions.putDraft(`${text} `);
}
