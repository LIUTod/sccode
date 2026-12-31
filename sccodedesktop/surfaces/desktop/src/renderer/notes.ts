/**
 * The notes as the window knows them (`session/notebook.ts`): fetched while a view of them is shown, and again when the
 * host says they changed; the person's changes to them, each asked of the host, and what was just taken out.
 */

import { useEffect, useRef, useState } from 'react';

import type { NoteAbout, NoteEntry, NotesView } from '@sccode/session/protocol';

import { failure } from './client.ts';
import { refusal } from './grown.ts';
import { t } from './i18n.ts';
import { live } from './live.ts';
import { NOT_THERE, noteRefusal, tidyWhy, type Gone, type Kind, type Section } from './notesrows.ts';
import { actions, onNotice } from './store.ts';

interface NotesState {
  /** Undefined until it was asked for; null when the host could not say. */
  readonly view: NotesView | null | undefined;
  /** Taken out in this window, each still in its place. */
  readonly gone: readonly Gone[];
  /** What is being done now; its buttons wait. */
  readonly busy?: 'tidy' | 'tidy-back' | undefined;
}
export const notes = live<NotesState>({ view: undefined, gone: [] });

/** The parts of the memory window; `keep`: how notes are kept and tidied by themselves. */
export type MemoryPart = 'notes' | 'ways' | 'grown' | 'keep';
/** Where the person was in the memory window, while the app runs: it opens there again. */
export const place = live<{
  readonly part: MemoryPart;
  /** Of the notes, those in front: where they apply, or the ones no longer in use. */
  readonly section: Section;
  readonly query: string;
  readonly kind: Kind;
  /** What the last tidying did is shown, instead of how it is done. */
  readonly tidied: boolean;
  /** One of what the part in front holds is being written: a note, or a line of the working style. */
  readonly adding: boolean;
  /** A note asked for from elsewhere, by its words: the place it is in comes to the front once the notes are here. */
  readonly wanted?: string | undefined;
  /** Its line once it is found: it is drawn, however many come before it. */
  readonly to?: string | undefined;
  /** Another project than the one in front (`beside`) is looked at. */
  readonly project?: { readonly path: string; readonly beside: string | undefined } | undefined;
}>({ part: 'notes', section: 'project', query: '', kind: 'all', tidied: false, adding: false });

/** The project whose notes are shown with those about the person. */
let project: string | undefined;
let looking = 0;
/** Asked for in this order: an answer that a later one overtook is not taken. */
let asked = 0;
const named = (): { readonly project?: string } => (project === undefined ? {} : { project });

/** Fetches them; `also` is set at the same moment, so nothing is seen between the two. */
async function fetchNotes(also: Partial<NotesState> = {}): Promise<void> {
  const mine = (asked += 1);
  const answer = await actions.ask({ kind: 'notes', ...named() });
  notes.set({ ...(mine === asked ? { view: 'notes' in answer ? answer.notes : null } : {}), ...also });
}

let soon: number | undefined;
onNotice((notice) => {
  if (notice.notice !== 'notes' || looking === 0) return;
  // Several come together (a tidying, several kept at once): asked for once.
  window.clearTimeout(soon);
  soon = window.setTimeout(() => void fetchNotes(), 120);
});

/** Keeps the notes up to date while the view that uses them is on screen; what was taken out is let go with it. */
export function useNotes(where: string | undefined, connected: boolean): void {
  useEffect(() => {
    if (!connected) return;
    looking += 1;
    if (project !== where) notes.set({ view: undefined, gone: [] });
    project = where;
    void fetchNotes();
    return () => {
      looking -= 1;
      notes.set({ gone: [] });
    };
  }, [where, connected]);
}

/** Up to when the person has seen the notes in their window. */
const LOOKED = 'notesLooked';
const NONE: ReadonlySet<string> = new Set();

/** The lines kept by themselves since the notes were last on screen; the first time ever nothing is new. `seen`: they are on screen now. */
export function useFresh(view: NotesView | null | undefined, seen: boolean): ReadonlySet<string> {
  const [since] = useState(() => localStorage.getItem(LOOKED));
  const [fresh, setFresh] = useState(NONE);
  const looked = useRef(false);
  if (seen) looked.current = true;
  useEffect(() => {
    if (since === null || view === null || view === undefined) return;
    let live = true;
    void actions.ask({ kind: 'notes-kept', since }).then((answer) => live && 'noted' in answer && setFresh(new Set(answer.noted.flatMap((one) => one.notes.map((note) => note.line)))));
    return () => {
      live = false;
    };
  }, [since, view]);
  useEffect(
    () => () => {
      if (!looked.current) return;
      try {
        localStorage.setItem(LOOKED, new Date().toISOString());
      } catch {
        // No room to keep it: the same ones are marked the next time.
      }
    },
    [],
  );
  return fresh;
}

/** The project whose notes these are. */
export const projectOfNotes = (): string | undefined => project;
const where = (about: NoteAbout): { readonly about: NoteAbout; readonly project?: string } => ({ about, ...(about === 'project' ? named() : {}) });

/** Notes something of the person's own; answers why not, when it was not. */
export async function add(about: NoteAbout, noteKind: 'fact' | 'decision' | 'correction', text: string): Promise<string | undefined> {
  const answer = await actions.ask({ kind: 'note-add', ...where(about), noteKind, text });
  const problem = failure(answer);
  if (problem !== undefined) return noteRefusal(problem);
  await fetchNotes();
  return undefined;
}

/** What a note of the person's own can be: an environment note rests on a file, not on them. */
export const OWN = ['decision', 'fact', 'correction'] as const;

/**
 * Other words for a note: the line it is now, or why it is as it was. One that was let go of or put in other words
 * meanwhile is not there to be changed: what the person wrote is kept as a note of its own, and that is said.
 */
export async function edit(about: NoteAbout, { line, kind }: { readonly line: string; readonly kind?: string }, text: string): Promise<{ readonly line: string } | { readonly problem: string }> {
  let answer = await actions.ask({ kind: 'note-edit', ...where(about), line, text });
  const gone = failure(answer) === NOT_THERE;
  if (gone) answer = await actions.ask({ kind: 'note-add', ...where(about), noteKind: OWN.find((one) => one === kind) ?? 'fact', text });
  if (!('line' in answer)) return { problem: noteRefusal(failure(answer) ?? '') };
  await fetchNotes();
  if (gone) actions.say(t('原笔记已修改或裁剪，本次修改另存为新笔记'));
  return { line: answer.line as string };
}

/** Taken out of the file; it stays in the list, to be put back. `next`: the line under it in the file. */
export async function takeOut(about: NoteAbout, entry: NoteEntry, next: string | undefined): Promise<boolean> {
  const problem = failure(await actions.ask({ kind: 'forget', ...where(about), line: entry.line }));
  actions.fail(t('未能删除 Agent 笔记'), problem === undefined ? undefined : noteRefusal(problem));
  await fetchNotes(problem === undefined ? { gone: [...notes.get().gone, { section: about, entry, ...(next === undefined ? {} : { next }) }] } : {});
  return problem === undefined;
}

/** Put back before `before`, or last. */
export async function putBack(about: NoteAbout, entry: NoteEntry, before: string | undefined): Promise<boolean> {
  const problem = failure(await actions.ask({ kind: 'note-back', ...where(about), line: entry.line, ...(before === undefined ? {} : { before }) }));
  if (problem !== undefined) {
    actions.fail(t('未能恢复 Agent 笔记'), noteRefusal(problem));
    return false;
  }
  await fetchNotes({ gone: notes.get().gone.filter((one) => one.section !== about || one.entry.line !== entry.line) });
  return true;
}

async function doing(what: NonNullable<NotesState['busy']>, act: () => Promise<string | undefined>): Promise<void> {
  if (notes.get().busy !== undefined) return;
  notes.set({ busy: what });
  const problem = await act();
  actions.fail(what === 'tidy' ? t('未能整理 Agent 笔记') : t('未能撤销整理'), problem);
  await fetchNotes({ busy: undefined });
}
export const tidyNow = (): Promise<void> =>
  doing('tidy', async () => {
    const answer = await actions.ask({ kind: 'tidy' });
    // Why nothing was asked of a model is in no log: said here. Everything else is read with the notes.
    if ('tidied' in answer) return !answer.tidied.applied && answer.tidied.tokens === 0 ? tidyWhy(answer.tidied.refused) : undefined;
    return failure(answer);
  });
export const takeTidyBack = (change: string): Promise<void> =>
  doing('tidy-back', async () => {
    const problem = failure(await actions.ask({ kind: 'revert', change }));
    return problem === undefined ? undefined : refusal(problem);
  });
