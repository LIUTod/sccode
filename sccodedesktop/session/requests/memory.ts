/** The host's part of one area: what it knows: notes, finding earlier sessions, keeping by itself. */

import type { NoteKind } from '@sccode/home/format';
import { changeSettings, localZone, readSettings, type SearchHit } from '@sccode/home/store';

import type { Edited } from '../byhand.ts';
import { dayIn } from '../digest.ts';
import { formerly } from '../foldersknown.ts';
import { notedSince, notesView, openNotebook, type NoteAbout, type NotedReview, type NotesView } from '../notebook.ts';
import { personalOf, savePersonal, type Personal } from '../personal.ts';
import { openReviews } from '../reviews.ts';
import type { HostArea, HostParts } from './kit.ts';

export type Requests =
  /**
   * Every turn of every session where something was said (`home/store/search.ts`): each word of `query` by its
   * beginning, words between quotes together; the person's own words and the latest first.
   */
  | { readonly kind: 'search'; readonly query: string; readonly project?: string; readonly limit?: number }
  /** Whether notes are kept by itself (`session/reviews.ts`); `keep` changes it. */
  | { readonly kind: 'memory-settings'; readonly keep?: boolean; readonly look?: boolean }
  /** Every note, as a face shows them (`session/notebook.ts`), with those of a project when one is named. */
  | { readonly kind: 'notes'; readonly project?: string }
  /** What was kept by itself after a moment, as it still stands: for a face to tell once, and to be taken out by its lines. */
  | { readonly kind: 'notes-kept'; readonly since: string }
  /** A note of the person's own: no quote needed, and marked as theirs. */
  | { readonly kind: 'note-add'; readonly about: NoteAbout; readonly project?: string; readonly noteKind: Exclude<NoteKind, 'environment'>; readonly text: string }
  /** Other words for a note, named by its line as it stands; what it rests on stays. */
  | { readonly kind: 'note-edit'; readonly about: NoteAbout; readonly project?: string; readonly line: string; readonly text: string }
  /** A note taken out (`forget`) put back, before the line it stood before. */
  | { readonly kind: 'note-back'; readonly about: NoteAbout; readonly project?: string; readonly line: string; readonly before?: string }
  /** The person's own instructions for every agent (`session/personal.ts`); `save` writes them first, over what they were changed from (`Edit`). */
  | { readonly kind: 'own-instructions'; readonly save?: { readonly text: string; readonly was?: string } };
export type Answers =
  /**
   * `close`: no turn holds every word, these hold most of them. `reading`: records are still being read for the index
   * (a first start, after an update), so many of so many; ask again for what it adds. `problem`: why there is none.
   */
  | { readonly hits: readonly SearchHit[]; readonly close?: true; readonly reading?: { readonly read: number; readonly of: number }; readonly problem?: string }
  /** `problem`: the settings cannot be read, and nothing is kept by itself until they can. */
  | { readonly memorySettings: { readonly keep: boolean; readonly look: boolean; readonly problem?: string } }
  | { readonly notes: NotesView }
  | { readonly noted: readonly NotedReview[] }
  /** The line as it is written now. */
  | { readonly line: string }
  /** As the file is now; `edited`: how saving went. Neither where this host was given no folder of the person's. */
  | { readonly personal: Personal; readonly edited?: Edited }
  | object;
export type Notices =
  /** The notes changed: kept, tidied, or changed by the person. */
  { readonly notice: 'notes' };

export type { SearchHit } from '@sccode/home/store';
export type { NoteAbout, NotedReview, NoteEntry, NotesPage, NotesView } from '../notebook.ts';

/** How long after the host starts the records are looked over: not in the way of the window opening. */
const LOOK_AFTER_MS = 1500;
/** How long the first search waits for that look, so that it finds all there is in a home of ordinary size. */
const FIRST_LOOK_MS = 400;

export function memory(parts: HostParts): HostArea<Requests, Answers> {
  const { search } = parts;
  let looked: Promise<void> | undefined;
  const look = (): Promise<void> => (looked ??= search.refresh());
  /** The first search has waited for that look, whoever began it. */
  let waited = false;
  const soon = setTimeout(() => void look(), LOOK_AFTER_MS);
  soon.unref();
  const timeZone = parts.setup.timeZone ?? localZone();
  const reviews = openReviews({
    home: parts.home,
    history: parts.history,
    now: parts.now,
    timeZone,
    model: (session) => parts.background(session),
    running: (id) => parts.sessions().some((session) => session.id === id && session.running),
    isMember: (id) => parts.leadOf(id) !== undefined,
    kept: () => parts.tell({ notice: 'notes' }),
  });
  const notebook = openNotebook(parts.home, parts.history, parts.now);
  const today = (): string => dayIn(timeZone, parts.now());
  /** A session's name; undefined when it is gone. */
  const nameOf = (id: string): string | undefined => {
    try {
      return parts.summary(id).title;
    } catch {
      return undefined;
    }
  };
  /** Calls of `remember` under way, by session and call. */
  const remembering = new Set<string>();
  return {
    kinds: ['search', 'memory-settings', 'notes', 'notes-kept', 'note-add', 'note-edit', 'note-back', 'own-instructions'],
    async handle(request) {
      switch (request.kind) {
        case 'notes': {
          const names = new Map<string, string | undefined>();
          return { notes: notesView(parts.home, request.project, parts.now(), (id) => (names.has(id) ? names.get(id) : (names.set(id, nameOf(id)), names.get(id)))) };
        }
        case 'notes-kept':
          return { noted: notedSince(parts.home, request.since, nameOf) };
        case 'note-add': {
          if (!['fact', 'decision', 'correction'].includes(request.noteKind)) throw new Error(`a note of yours is a fact, a decision or a correction, not ${String(request.noteKind)}`);
          const line = await notebook.add(request.about, request.project, request.noteKind, request.text, today());
          parts.tell({ notice: 'notes' });
          return { line };
        }
        case 'note-edit': {
          const line = await notebook.edit(request.about, request.project, request.line, request.text);
          parts.tell({ notice: 'notes' });
          return { line };
        }
        case 'note-back':
          await notebook.putBack(request.about, request.project, request.line, request.before);
          parts.tell({ notice: 'notes' });
          return {};
        case 'own-instructions': {
          const { user } = parts.setup;
          if (user === undefined) return {};
          const edited = request.save === undefined ? undefined : await savePersonal(parts.home.root, user, request.save);
          return { personal: personalOf(parts.home.root, user), ...(edited === undefined ? {} : { edited }) };
        }
        default:
      }
      if (request.kind === 'memory-settings') {
        try {
          const { keep, look } = request;
          const change = { ...(keep === undefined ? {} : { keep }), ...(look === undefined ? {} : { look }) };
          const { memory } = Object.keys(change).length === 0 ? readSettings(parts.home) : changeSettings(parts.home, { memory: change });
          if (keep === false) reviews.off();
          return { memorySettings: { keep: memory?.keep !== false, look: memory?.look !== false } };
        } catch (error) {
          return { memorySettings: { keep: false, look: false, problem: error instanceof Error ? error.message : String(error) } };
        }
      }
      if (!waited) {
        waited = true;
        await Promise.race([look(), new Promise((done) => setTimeout(done, FIRST_LOOK_MS).unref())]);
      }
      const found = search.find(request.query, { limit: Math.min(200, Math.max(1, Math.trunc(request.limit ?? 50))), ...(request.project === undefined ? {} : { project: [request.project, ...formerly(parts.home, request.project)] }) });
      const state = search.state();
      return {
        hits: found.hits,
        ...(found.close === undefined ? {} : { close: found.close }),
        ...(state.reading ? { reading: { read: state.read, of: state.of } } : {}),
        ...(state.problem === undefined ? {} : { problem: state.problem }),
      };
    },
    beat: (now) => reviews.beat(now),
    heard(session, event) {
      reviews.heard(session, event);
      if (event.kind === 'fact') {
        const { line } = event;
        if (line.kind === 'call' && (line.tool === 'remember' || line.tool === 'note.drop')) remembering.add(`${session.id} ${line.id}`);
        else if (line.kind === 'result' && remembering.delete(`${session.id} ${line.call}`) && line.ok) parts.tell({ notice: 'notes' });
      }
      // A turn ended, the session's or one of its members': what was said in it can be found from now on.
      if (event.kind === 'turn' && !event.running) void search.grown(session.id);
      else if (event.kind === 'member' && event.event.kind === 'turn' && !event.event.running) void search.grown(event.member);
    },
    async close() {
      clearTimeout(soon);
      await reviews.close();
    },
  };
}
