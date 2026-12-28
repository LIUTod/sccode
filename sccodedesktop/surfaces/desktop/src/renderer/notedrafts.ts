/**
 * The words of a note that are written and not yet saved: kept until they are saved or thrown away, whatever is looked
 * at meanwhile, and when the window or the program is closed. One for each note that is changed, and one for a new one
 * (under ''). A note may be let go of or put in other words while the person writes: what they wrote stays theirs.
 */

import type { NoteAbout, NoteEntry, NotesView } from '@sccode/session/protocol';

import { writeDrafts } from './keeping.ts';
import { live } from './live.ts';

export interface NoteDraft {
  readonly about: NoteAbout;
  /** Whose notes they are, of a note about a project. */
  readonly project?: string;
  readonly kind: string;
  readonly text: string;
  /** The note as it was when it was begun on: its line in the file, and its words. None: a new one. */
  readonly line?: string;
  readonly was?: string;
}
export type NoteDrafts = Readonly<Record<string, NoteDraft>>;
export interface KeptNote {
  readonly key: string;
  readonly draft: NoteDraft;
}

const KEPT = 'sccode.note-drafts';
const ABOUTS: readonly unknown[] = ['person', 'self', 'project'] satisfies readonly NoteAbout[];
/** What was written down before; what cannot be read as that is passed over. */
export function noteDraftsIn(text: string | null): NoteDrafts {
  try {
    const kept = JSON.parse(text ?? '{}') as Readonly<Record<string, Partial<NoteDraft> | null>>;
    return Object.fromEntries(Object.entries(kept).flatMap(([key, one]) => (typeof one?.text === 'string' && typeof one.kind === 'string' && ABOUTS.includes(one.about) && (key === '' || (typeof one.line === 'string' && typeof one.was === 'string')) ? [[key, one as NoteDraft]] : [])));
  } catch {
    return {};
  }
}
const read = (): NoteDrafts => {
  try {
    return noteDraftsIn(localStorage.getItem(KEPT));
  } catch {
    return {};
  }
};

/** `front`: the one that is to have the keys once it is drawn. */
export const noteDrafts = live<{ readonly of: NoteDrafts; readonly front?: string | undefined }>({ of: read() });

export const keyOfNote = (about: NoteAbout, project: string | undefined, line: string): string => [about, about === 'project' ? (project ?? '') : '', line].join('\n');

/** Keeps what is written of a note, or lets go of it. */
export function keepNoteDraft(key: string, draft: NoteDraft | undefined): void {
  const { [key]: had, ...others } = noteDrafts.get().of;
  if (had === undefined && draft === undefined) return;
  const of = draft === undefined ? others : { ...others, [key]: draft };
  noteDrafts.set({ of });
  writeDrafts(KEPT, of);
}

/** Where what is written belongs now: to a note there is, in the place it stands in by now; or to none any more (`entry` undefined), in the place it was. */
export interface Stood extends KeptNote {
  readonly about: NoteAbout;
  readonly entry?: NoteEntry;
}

/** Of all that is written, what these notes have to do with; what is about another project, and a new one, is not here. */
export function stoodIn(of: NoteDrafts, view: NotesView, project: string | undefined): readonly Stood[] {
  const places: readonly NoteAbout[] = ['project', 'self', 'person'];
  return Object.entries(of).flatMap(([key, draft]): Stood[] => {
    if (draft.line === undefined || (draft.about === 'project' && draft.project !== project)) return [];
    const find = (about: NoteAbout, is: (entry: NoteEntry) => boolean): Stood | undefined => {
      const entry = view[about]?.entries.find(is);
      return entry === undefined ? undefined : { key, draft, about, entry };
    };
    // A tidying moves a line whole; said again, a note keeps its words and its line is another.
    const same = [draft.about, ...places.filter((one) => one !== draft.about)].map((about) => find(about, (entry) => entry.line === draft.line)).find((one) => one !== undefined);
    return [same ?? find(draft.about, (entry) => entry.text === draft.was) ?? { key, draft, about: draft.about }];
  });
}
