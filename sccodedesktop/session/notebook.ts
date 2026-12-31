/**
 * The notes as the person reads and changes them, through a face. What they write is
 * theirs: marked so (`by the person`), needing no quote; what they change keeps what it rests on. Every change goes
 * into the history as one of its own. No hand of the agent's leads here.
 */

import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { basename, dirname, join } from 'node:path';

import { readNote, writeNote, type NoteKind } from '@sccode/home/format';
import { keepGrowth, type History, type Home } from '@sccode/home/store';
import { notesIn, repeatedCorrections } from '@sccode/ruler/memory';

import { fileState } from './known.ts';
import { holdsKey, lineMark, NOTE_CHARACTERS, RETIRED, setAside, squash, takeOffAside } from './notes.ts';
import { projectNotesFile } from './prompt.ts';
import { failingOf, keptSince, reviewsIn, type ReviewFailing } from './reflect.ts';
import { keepsByItself } from './reviews.ts';
import { lastTidy, type TidyEntry, type TidyOp } from './tidy.ts';

export type NoteAbout = 'person' | 'self' | 'project';

export interface NoteEntry {
  /** The line exactly as it stands: how it is named when it is changed or taken out. */
  readonly line: string;
  readonly text: string;
  /** Without these it is a line the person wrote into the file. */
  readonly date?: string;
  readonly kind?: string;
  readonly quote?: string;
  /** Where it was said; `title`, when that session is still there. */
  readonly session?: string;
  readonly turn?: number;
  readonly title?: string;
  /** Let go for a later note: the day, and what that one says. */
  readonly replaced?: { readonly date: string; readonly by: string };
  /** The files it rests on, and what became of one that no longer holds what it did. */
  readonly files?: readonly { readonly path: string; readonly state?: 'changed' | 'gone' }[];
  readonly by?: 'person' | 'review';
}

export interface NotesPage {
  readonly path: string;
  readonly entries: readonly NoteEntry[];
}

export interface NotesView {
  readonly person: NotesPage;
  readonly self: NotesPage;
  readonly project?: NotesPage & { readonly name: string };
  /** Let go when the notes were tidied: not given to the model any more. */
  readonly retired: NotesPage;
  /** Of all corrections, those that say again what an earlier one said (`ruler/memory.ts`). */
  readonly corrections: { readonly total: number; readonly repeated: number };
  /** The last tidying that was done, or why it was not; `takenBack`: every line of it is where it was before. */
  readonly tidy?: TidyEntry & { readonly takenBack: boolean };
  /** Kept by itself in the last seven days: sessions looked back over, notes, tokens; and whether it does. */
  readonly week: { readonly sessions: number; readonly kept: number; readonly tokens: number };
  readonly keep: boolean;
  /** It does, and nothing comes of it: since when, and why. */
  readonly failing?: ReviewFailing;
}

const linesIn = (path: string): string[] => (existsSync(path) ? readFileSync(path, 'utf8').split('\n') : []);
const fileOf = (home: Home, about: NoteAbout, project: string | undefined): string => {
  if (about !== 'project') return join(home.notes, about === 'person' ? 'person.md' : 'self.md');
  if (project === undefined) throw new Error('say which project the note is about');
  return projectNotesFile(home, project);
};

/** Whether what a tidying did is undone: every line it took from a file is in it again. */
function takenBack(home: Home, ops: readonly TidyOp[]): boolean {
  const there = (file: string, line: string): boolean => linesIn(join(home.notes, ...file.split('/'))).includes(line);
  return ops.length > 0 && ops.every((op) => (op.op === 'move' ? there(op.from, op.line) : op.op === 'merge' ? op.drop.every((line) => there(op.file, line)) : there(op.file, op.line)));
}

/** The notes about the person, about working together and about a project; `title`: a session's name, if it is still there. */
export function notesView(home: Home, project: string | undefined, now: Date, title: (session: string) => string | undefined): NotesView {
  const page = (path: string, base?: string): NotesPage => ({
    path,
    entries: linesIn(path).filter((line) => line.trim() !== '').map((line): NoteEntry => {
      const note = readNote(line);
      if (note === undefined) return { line, text: line };
      const { files, ...rest } = note;
      const name = note.session === undefined ? undefined : title(note.session);
      return {
        line,
        ...rest,
        ...(name === undefined ? {} : { title: name }),
        ...(files === undefined ? {} : { files: files.map((file) => ({ path: file.path, ...((state) => (state === undefined ? {} : { state }))(fileState(file, base)) })) }),
      };
    }),
  });
  const { total, repeated } = repeatedCorrections(notesIn(home.notes));
  const tidy = lastTidy(home);
  const keep = keepsByItself(home);
  const failing = keep ? failingOf(home) : undefined;
  return {
    person: page(fileOf(home, 'person', undefined)),
    self: page(fileOf(home, 'self', undefined)),
    ...(project === undefined ? {} : { project: { ...page(projectNotesFile(home, project), project), name: basename(project) } }),
    retired: ((all) => ({ ...all, entries: all.entries.filter((entry) => readNote(entry.line)?.deleted === undefined) }))(page(join(home.notes, RETIRED))),
    corrections: { total, repeated: repeated.length },
    ...(tidy === undefined ? {} : { tidy: { ...tidy, takenBack: tidy.applied && takenBack(home, tidy.ops ?? []) } }),
    week: reviewsIn(home, now, 7),
    keep,
    ...(failing === undefined ? {} : { failing }),
  };
}

/** What one look back over a session kept by itself, as it still stands. */
export interface NotedReview {
  readonly at: string;
  readonly session: string;
  /** The session's name, when it is still there. */
  readonly title?: string;
  /** Each as it is named to be taken out (`forget`) and put back (`note-back`). */
  readonly notes: readonly { readonly about: NoteAbout; readonly project?: string; readonly line: string; readonly kind: string; readonly text: string }[];
}

/** What was kept by itself after `since`, in order; a note taken out, reworded or let go since is not among them. */
export function notedSince(home: Home, since: string, title: (session: string) => string | undefined): NotedReview[] {
  const files = new Map<string, readonly string[]>();
  const has = (about: NoteAbout, project: string, line: string): boolean => {
    const path = fileOf(home, about, project);
    if (!files.has(path)) files.set(path, linesIn(path));
    return files.get(path)!.includes(line);
  };
  return keptSince(home, since).flatMap(({ at, session, project, notes }) => {
    const standing = notes.flatMap(({ about, line }) => {
      // Tidying moves a line whole: it may stand in another file than the one it was kept in.
      const now = ([about, 'person', 'self', 'project'] as const).find((one) => has(one, project, line));
      const note = readNote(line);
      return now === undefined || note === undefined ? [] : [{ about: now, ...(now === 'project' ? { project } : {}), line, kind: note.kind, text: note.text }];
    });
    if (standing.length === 0) return [];
    const name = title(session);
    return [{ at, session, ...(name === undefined ? {} : { title: name }), notes: standing }];
  });
}

export interface Notebook {
  add(about: NoteAbout, project: string | undefined, kind: NoteKind, text: string, today: string): Promise<string>;
  /** Other words for a note; what it rests on, and since when, stays. */
  edit(about: NoteAbout, project: string | undefined, line: string, text: string): Promise<string>;
  /** A line taken out: kept among those let go when something was said or read for it, and in `growth.jsonl` as it stood. */
  takeOut(about: NoteAbout, project: string | undefined, line: string, today: string): Promise<void>;
  /** A line taken out, put back before the one it stood before; at the end when that one is gone. */
  putBack(about: NoteAbout, project: string | undefined, line: string, before: string | undefined): Promise<void>;
}

/** The person's changes. What cannot be done throws, saying why. */
export function openNotebook(home: Home, history: History, now: () => Date = () => new Date()): Notebook {
  /** One line of words, as a note holds them. */
  const worded = (text: string): string => {
    const words = squash(text);
    if (words === '') throw new Error('a note needs words');
    if (words.length > NOTE_CHARACTERS) throw new Error(`a note is at most ${String(NOTE_CHARACTERS)} characters`);
    if (holdsKey(words)) throw new Error('it holds what looks like a key or a password, and notes go to the model with every session');
    return words;
  };
  /** One change of a file's lines, a change of its own in the history; what was changed by hand before it is another. */
  const change = async (path: string, message: string, to: (lines: string[]) => string[]): Promise<void> => {
    const make = (): void => {
      const lines = linesIn(path);
      while (lines.at(-1) === '') lines.pop();
      const next = to(lines);
      mkdirSync(dirname(path), { recursive: true });
      writeFileSync(path, next.length === 0 ? '' : `${next.join('\n')}\n`);
    };
    await history.own('changes found before the person changed a note', make, message);
  };
  return {
    async add(about, project, kind, text, today) {
      const path = fileOf(home, about, project);
      const words = worded(text).replaceAll(' · ', ' - ');
      if (linesIn(path).some((line) => (readNote(line)?.text ?? line) === words)) throw new Error('it is noted already');
      const line = writeNote({ date: today, kind, text: words, by: 'person' });
      await change(path, `the person noted (${kind}): ${words}`, (lines) => [...lines, line]);
      return line;
    },
    async edit(about, project, line, text) {
      const path = fileOf(home, about, project);
      const note = readNote(line);
      const words = worded(text);
      const next = note === undefined ? words : writeNote({ ...note, text: words.replaceAll(' · ', ' - '), by: 'person' });
      const find = (lines: readonly string[]): number => {
        const at = lines.indexOf(line);
        if (at < 0) throw new Error('that note is not there any more');
        return at;
      };
      find(linesIn(path));
      await change(path, `the person changed a note: ${words}`, (lines) => lines.with(find(lines), next));
      if (next !== line) keepGrowth(home, { kind: 'reworded', at: now().toISOString(), of: 'note', was: lineMark(line), now: lineMark(next) });
      return next;
    },
    async takeOut(about, project, line, today) {
      const path = fileOf(home, about, project);
      let before: string | undefined;
      const take = (): void => {
        const lines = linesIn(path);
        const at = lines.findIndex((one) => one.trim() === line.trim() && one.trim() !== '');
        if (at < 0) throw new Error('that note is not there any more');
        before = lines[at + 1];
        writeFileSync(path, lines.toSpliced(at, 1).join('\n'));
        setAside(home, line, today);
      };
      await history.own('changes found before a note was taken out', take, `the person forgot (${about}): ${readNote(line)?.text ?? line}`);
      // Words that hold a key are not kept a second time: the history alone has them.
      if (!holdsKey(line)) keepGrowth(home, { kind: 'cut', at: now().toISOString(), of: 'note', by: 'person', line: line.trim(), about, ...(about === 'project' && project !== undefined ? { project } : {}), ...(before === undefined || before.trim() === '' || holdsKey(before) ? {} : { before }) });
    },
    async putBack(about, project, line, before) {
      const path = fileOf(home, about, project);
      if (line.trim() === '' || line.includes('\n') || linesIn(path).includes(line)) return;
      await change(path, `the person put a note back: ${readNote(line)?.text ?? line}`, (lines) => {
        takeOffAside(home, line);
        const at = before === undefined ? -1 : lines.indexOf(before);
        return at < 0 ? [...lines, line] : lines.toSpliced(at, 0, line);
      });
      if (!holdsKey(line)) keepGrowth(home, { kind: 'cut-back', at: now().toISOString(), of: 'note', line: line.trim() });
    },
  };
}
