/**
 * What the window knows of a session's changes: each turn's files, the session as a
 * whole, what git says is not committed, the two sides of a file, comments being written, an undo being looked at.
 * Asked of the host (or, for git, the main process) when something on screen shows it, and again when the record says
 * it may have changed; a turn that is over is asked once.
 */

import { useEffect, useMemo, useRef, useState } from 'react';

import type { Changed, FileChange, FileSide, TakeBack, TakenBack, TurnChanged, UndoPlan } from '@sccode/session/requests/changes';

import { bridge } from './bridge.ts';
import { turnsThatChanged, within } from './changed.ts';
import type { HeadFile } from './chosen.ts';
import type { Comment } from './comments.ts';
import { latest } from './latest.ts';
import { live } from './live.ts';
import { toggleSmallWindow } from './panels.tsx';
import { actions, getState, type Line, type SessionState, type Tool } from './store.ts';

/** Which session, and in which project: what the changes of a file are asked with. */
export type Of = Pick<SessionState, 'id' | 'project'>;

/** What git says is not committed (`session/projectfiles.ts`). */
export interface Head extends Changed {
  readonly files: readonly HeadFile[];
  readonly branch: string;
  /** Commits not pushed yet; undefined when the branch follows none elsewhere. */
  readonly ahead?: number;
  /** Files git does not have yet are not among them: looking for them takes too long there. */
  readonly unlisted?: true;
}
/** The changes looked at: the session's own, or what is not committed. */
export type Scope = 'session' | 'head';
export interface View {
  readonly scope: Scope;
  /** One turn's only. */
  readonly turn?: number | undefined;
  /** The file in front. */
  readonly path?: string | undefined;
  /** A line of it to go to. */
  readonly line?: { readonly side: 'old' | 'new'; readonly at: number } | undefined;
}
/** An undo being looked at before it is done; `text`: the person's words that go back in the input with it. */
export interface UndoAhead {
  readonly to: number;
  readonly plan?: UndoPlan | undefined;
  readonly problem?: string | undefined;
}
interface Looks {
  readonly layout: 'column' | 'sides';
  readonly wrap: boolean;
  readonly tree: boolean;
}
interface Review {
  /** By `<session>:<turn>`: turns that are over; null: it could not be read. */
  readonly turns: Readonly<Record<string, TurnChanged | null>>;
  readonly wholes: Readonly<Record<string, Changed>>;
  /** By project; null: it is no repository. */
  readonly heads: Readonly<Record<string, Head | null>>;
  readonly problems: Readonly<Record<string, string | undefined>>;
  readonly views: Readonly<Record<string, View>>;
  readonly undos: Readonly<Record<string, UndoAhead | undefined>>;
  readonly comments: Readonly<Record<string, readonly Comment[]>>;
  readonly looks: Looks;
}

const LOOKS = 'sccode.review';
const looks = ((): Looks => {
  const usual: Looks = { layout: 'sides', wrap: true, tree: false };
  try {
    return { ...usual, ...(JSON.parse(localStorage.getItem(LOOKS) ?? '{}') as Partial<Looks>) };
  } catch {
    return usual;
  }
})();

const area = live<Review>({ turns: {}, wholes: {}, heads: {}, problems: {}, views: {}, undos: {}, comments: {}, looks });

export const useLooks = (): Looks => area.use((now) => now.looks);
export function setLooks(change: Partial<Looks>): void {
  area.set((now) => ({ looks: { ...now.looks, ...change } }));
  try {
    localStorage.setItem(LOOKS, JSON.stringify(area.get().looks));
  } catch {
    // How it was last looked at is a convenience: nothing depends on it.
  }
}

export const saidOf = (error: unknown): string => (error instanceof Error ? error.message : String(error)).replace(/^Error invoking remote method '[^']*': (?:Error: )?/, '');

// ---------- one turn

const asked = new Map<string, Set<number>>();
/** The turns drawn in one go are asked for in one request. */
function wantTurn(session: string, turn: number): void {
  const waiting = asked.get(session);
  if (waiting !== undefined) return void waiting.add(turn);
  const turns = new Set([turn]);
  asked.set(session, turns);
  queueMicrotask(() => {
    asked.delete(session);
    void actions.ask({ kind: 'changed', session, turns: [...turns] }).then((answer) => {
      const found = 'turns' in answer ? answer.turns : [];
      area.set((now) => ({ turns: { ...now.turns, ...Object.fromEntries([...turns].map((each) => [`${session}:${String(each)}`, found.find((one) => one.turn === each) ?? null])) } }));
    });
  });
}

/** What a turn that is over changed; undefined until it is known, null when it cannot be read. */
export function useTurnChanged(session: string, turn: number, over: boolean): TurnChanged | null | undefined {
  const found = area.use((now) => now.turns[`${session}:${String(turn)}`]);
  // One that could not be read is tried again when it is next shown.
  useEffect(() => {
    if (over && (found === undefined || found === null)) wantTurn(session, turn);
  }, [session, turn, over]);
  return found;
}

// ---------- the whole session, and git's view

type Follow = ReturnType<typeof latest>;
const follows = new Map<string, Follow>();
export const followed = (key: string, make: () => Follow): Follow => {
  const had = follows.get(key) ?? make();
  follows.set(key, had);
  return had;
};
const problem = (key: string, said: string | undefined): void => {
  if (area.get().problems[key] !== said) area.set((now) => ({ problems: { ...now.problems, [key]: said } }));
};

const wantWhole = (session: string, acted?: boolean): void =>
  followed(`session:${session}`, () =>
    latest(
      async () => {
        const answer = await actions.ask({ kind: 'changed', session });
        if (!('whole' in answer)) throw new Error('error' in answer ? answer.error : '');
        return answer.whole;
      },
      (whole) => {
        area.set((now) => ({ wholes: { ...now.wholes, [session]: whole } }));
        problem(`session:${session}`, undefined);
      },
      (error) => problem(`session:${session}`, saidOf(error)),
    ),
  ).want(acted);

export const wantHead = (project: string, acted?: boolean): void =>
  followed(`head:${project}`, () =>
    latest(
      () => bridge.call('changes.head', project) as Promise<Head | undefined>,
      (head) => {
        area.set((now) => ({ heads: { ...now.heads, [project]: head ?? null } }));
        problem(`head:${project}`, undefined);
      },
      (error) => problem(`head:${project}`, saidOf(error)),
    ),
  ).want(acted);

/** The last fact after which a file may be different: a change recorded, a turn's end and its picture, and what the person did: an undo, a file put back, one they changed. */
function lastChange(lines: readonly Line[]): { readonly line: number; readonly acted: boolean } {
  for (let at = lines.length - 1; at >= 0; at -= 1) {
    const line = lines[at]!;
    if (line.kind === 'snapshot' || line.kind === 'undo' || line.kind === 'restore' || line.kind === 'edit' || line.kind === 'turn-end' || (line.kind === 'result' && (line.changed ?? []).length > 0)) return { line: line.line, acted: line.kind === 'undo' || line.kind === 'restore' || line.kind === 'edit' };
  }
  return { line: -1, acted: false };
}
/** Asks again when the record says something changed, and when the person comes back to the window (from an editor, say). */
export function useAsking(on: boolean, want: (acted: boolean) => void, lines: readonly Line[], key: string): void {
  const last = useMemo(() => lastChange(lines), [lines]);
  useEffect(() => {
    if (!on) return;
    want(last.acted);
    const back = (): void => want(false);
    window.addEventListener('focus', back);
    return () => window.removeEventListener('focus', back);
  }, [on, key, last.line]);
}

export interface Known<T> {
  readonly value: T | undefined;
  readonly problem: string | undefined;
}
/** What a whole session is asked with. */
type Recorded = Pick<SessionState, 'id' | 'lines' | 'running'>;
const beginsWithTurn = (line: Line): boolean => line.kind === 'turn-start';

export function useWhole(session: Recorded, on = true): Known<Changed> {
  // Before a turn there is nothing to compare with.
  useAsking(on && session.lines.some(beginsWithTurn), (acted) => wantWhole(session.id, acted), session.lines, session.id);
  return { value: area.use((now) => now.wholes[session.id]), problem: area.use((now) => now.problems[`session:${session.id}`]) };
}
export function useHead(session: SessionState, on = true): Known<Head | null> {
  useAsking(on, (acted) => wantHead(session.project, acted), session.lines, session.project);
  return { value: area.use((now) => now.heads[session.project]), problem: area.use((now) => now.problems[`head:${session.project}`]) };
}

const NO_LINES: readonly Line[] = [];
/**
 * How many files the session's turns changed, for the count on its tool: asked for while it rests, and while it works
 * the files the hands record on top.
 */
export function useChangedCount(id: string, lines: readonly Line[] = NO_LINES, running = false): number {
  const turns = turnsThatChanged(lines, running);
  const { value } = useWhole({ id, lines, running }, turns.size > 0 && !running);
  return useMemo(() => {
    const paths = new Set(value?.files.flatMap((file) => ((file.turns ?? []).length > 0 ? [file.path] : [])));
    for (const turn of value === undefined || running ? turns.values() : []) for (const path of turn.recorded) paths.add(path);
    return paths.size;
  }, [value, turns, running]);
}

// ---------- the two sides of a file

export interface Sides {
  readonly before?: FileSide;
  readonly after?: FileSide;
}
/** The files looked at last: going back to one shows it at once. */
const kept = new Map<string, Promise<Sides>>();
const SIDES_KEPT = 40;

const askSides = async (session: Of, file: FileChange, scope: Scope): Promise<Sides> => {
  if (scope === 'head') return (await bridge.call('changes.head-sides', session.project, file.path, file.from)) as Sides;
  const answer = await actions.ask({ kind: 'sides', session: session.id, path: file.path, ...(file.before === undefined ? {} : { before: file.before }), ...(file.after === undefined ? {} : { after: file.after }) });
  if (!answer.ok) throw new Error(answer.error);
  return answer as Sides;
};

/** A file before and after; while newer sides of the same file are fetched, the last ones stay. */
export function useSides(session: Of, file: FileChange, scope: Scope, on = true): { readonly sides: Sides | undefined; readonly problem: string | undefined } {
  // What a snapshot holds never changes, so it is known by its name; the file on disk is known by when git was asked.
  const head = area.use((now) => (scope === 'head' ? now.heads[session.project] : undefined));
  const key = scope === 'head' ? undefined : `${session.id}\n${file.path}\n${file.before ?? ''}\n${file.after ?? ''}`;
  const [shown, setShown] = useState<{ readonly of: string; readonly sides?: Sides; readonly problem?: string }>();
  const of = `${scope}\n${file.path}`;
  useEffect(() => {
    if (!on) return;
    let here = true;
    const had = key === undefined ? undefined : kept.get(key);
    const asking = had ?? askSides(session, file, scope);
    if (key !== undefined) {
      kept.delete(key);
      kept.set(key, asking);
      if (kept.size > SIDES_KEPT) kept.delete(kept.keys().next().value!);
      asking.catch(() => kept.delete(key));
    }
    asking.then(
      (sides) => here && setShown({ of, sides }),
      (error: unknown) => here && setShown({ of, problem: saidOf(error) }),
    );
    return () => {
      here = false;
    };
  }, [on, of, key, head]);
  return shown?.of === of ? { sides: shown.sides, problem: shown.problem } : { sides: undefined, problem: undefined };
}

// ---------- what the person looks at

const USUAL: View = { scope: 'session' };
export const useView = (session: string): View => area.use((now) => now.views[session] ?? USUAL);
export const setView = (session: string, view: View): void => area.set((now) => ({ views: { ...now.views, [session]: view } }));

/** Opens a tool's window if it is not open; one that is stays as it is. */
export function openTool(tool: Tool): void {
  const { active, panels, docks } = getState();
  if (panels[active]?.tool === tool || docks[active]?.open === tool) return;
  toggleSmallWindow(tool);
}

/** The changes window, at one turn's changes and one file, or the whole session's. */
export function openChange(session: string, turn?: number, path?: string, line?: View['line']): void {
  setView(session, { scope: 'session', turn, path, line });
  openTool('changes');
}

// ---------- comments on lines

const NONE: readonly Comment[] = [];
export const useComments = (session: string): readonly Comment[] => area.use((now) => now.comments[session] ?? NONE);
export const commentsOf = (session: string): readonly Comment[] => area.get().comments[session] ?? NONE;
export const setComments = (session: string, comments: readonly Comment[]): void => area.set((now) => ({ comments: { ...now.comments, [session]: comments } }));

// ---------- undoing

export const useUndoAhead = (session: string): UndoAhead | undefined => area.use((now) => now.undos[session]);

/** What an undo to this turn would do to each file: worked out, not done. */
export async function planOf(session: string, to: number): Promise<UndoPlan | string> {
  const answer = await actions.ask({ kind: 'undo-plan', session, to });
  return 'plan' in answer ? answer.plan : answer.ok ? '' : answer.error;
}

/** Shows, in the window of the turns, what going back to the end of turn `to` would do. */
export function lookAtUndo(session: string, to: number): void {
  area.set((now) => ({ undos: { ...now.undos, [session]: { to } } }));
  openTool('turns');
  void workOutUndo(session, to);
}
export async function workOutUndo(session: string, to: number): Promise<void> {
  const plan = await planOf(session, to);
  // Closed, or another chosen, meanwhile.
  if (area.get().undos[session]?.to !== to) return;
  area.set((now) => ({ undos: { ...now.undos, [session]: typeof plan === 'string' ? { to, problem: plan } : { to, plan } } }));
}
export const leaveUndo = (session: string): void => area.set((now) => ({ undos: { ...now.undos, [session]: undefined } }));

/** What the person chose otherwise than the plan: files put back all the same, files kept, background commands stopped first. */
export interface UndoChoices {
  readonly force?: ReadonlySet<string>;
  readonly keep?: ReadonlySet<string>;
  readonly stop?: readonly { readonly session: string; readonly job: string }[];
}

/** Goes back; why not, when it could not. */
export async function undo(session: string, to: number, { force, keep, stop }: UndoChoices = {}): Promise<string | undefined> {
  const answer = await actions.ask({ kind: 'undo', session, to, ...(force === undefined || force.size === 0 ? {} : { force: [...force] }), ...(keep === undefined || keep.size === 0 ? {} : { keep: [...keep] }), ...(stop === undefined || stop.length === 0 ? {} : { stop }) });
  if (!answer.ok) return answer.error;
  leaveUndo(session);
  // A turn looked at that is no more.
  setView(session, USUAL);
  return undefined;
}

/** One file put back as it was, or a stretch of it (`takingback.tsx`); why not, when it could not be asked. */
export async function takeBack(session: string, what: TakeBack): Promise<TakenBack | string> {
  const answer = await actions.ask({ kind: 'take-back', session, what });
  return 'taken' in answer ? answer.taken : answer.ok ? '' : answer.error;
}

/** The names of the files as the window writes them. */
export const nameIn = (session: Of): ((path: string) => string) => (path) => within(path, session.project);

/** An element's width, followed; 0 until it is drawn. */
export function useWidth(): readonly [(element: HTMLElement | null) => void, number] {
  const [width, setWidth] = useState(0);
  const watcher = useRef<ResizeObserver | undefined>(undefined);
  const ref = useMemo(
    () =>
      (element: HTMLElement | null): void => {
        watcher.current?.disconnect();
        if (element === null) return;
        setWidth(element.clientWidth);
        watcher.current = new ResizeObserver(() => setWidth(element.clientWidth));
        watcher.current.observe(element);
      },
    [],
  );
  return [ref, width];
}
