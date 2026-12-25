/**
 * What the person changed in a project's files and did not save (`editing.ts` has the rules). A draft belongs to the
 * file, not to the window or the session it was typed in: it stays when the window closes, and is kept on the disk
 * (the page's own database, since a file may be larger than its other store holds) for when the application starts again.
 */

import type { Edited, FileSide } from '@sccode/session/requests/changes';

import { toEdit } from '@sccode/session/textfile';

import { drafted, ended, wholeOf, type FileDraft } from './editing.ts';
import { live } from './live.ts';
import { wantFile, wroteFile, type FileView } from './projectfiles.ts';
import { actions } from './store.ts';

interface Kept extends FileDraft {
  readonly project: string;
  readonly path: string;
}
/**
 * `begun`: files whose last line had no end and were saved with a line begun after it. The break that was typed is that
 * end now, which no field shows (`toEdit`); this field goes on with the line begun, while it is open. By file, which
 * contents it was saved as.
 */
const area = live<{ readonly all: Readonly<Record<string, Kept>>; readonly begun: Readonly<Record<string, string | undefined>> }>({ all: {}, begun: {} });
const keyOf = (project: string, path: string): string => `${project}\n${path}`;

export const useFileDraft = (project: string, path: string): FileDraft | undefined => area.use((now) => now.all[keyOf(project, path)]);
export const fileDraft = (project: string, path: string): FileDraft | undefined => area.get().all[keyOf(project, path)];
const begin = (key: string, hash: string | undefined): void => area.set(({ begun }) => (begun[key] === hash ? {} : { begun: { ...begun, [key]: hash } }));
/** The field is left: what it says of the file from now on is the file. */
export const endWords = (project: string, path: string): void => begin(keyOf(project, path), undefined);
/** What is in a file, as the field says it. */
const inFile = ({ text = '', hash }: FileView, begun: string | undefined): string => (begun !== undefined && begun === hash ? `${toEdit(text)}\n` : toEdit(text));
const saidOf = (view: FileView | undefined, draft: FileDraft | undefined, begun: string | undefined): string | undefined => draft?.text ?? (view?.text === undefined ? undefined : inFile(view, begun));
/** What the field says of a file: what was typed, else what is in it. */
export const wordsOf = (project: string, path: string, view: FileView | undefined): string | undefined => saidOf(view, fileDraft(project, path), area.get().begun[keyOf(project, path)]);
export function useWords(project: string, path: string, view: FileView | undefined): string | undefined {
  const draft = useFileDraft(project, path);
  return saidOf(view, draft, area.use((now) => now.begun[keyOf(project, path)]));
}
/** The project's files with something not saved, one name a line: text, so that typing draws nothing that only asks which. */
export const useUnsaved = (project: string): string => area.use((now) => Object.values(now.all).flatMap((one) => (one.project === project ? [one.path] : [])).sort().join('\n'));

export function putFileDraft(project: string, path: string, draft: FileDraft | undefined): void {
  const key = keyOf(project, path);
  area.set((now) => {
    const { [key]: had, ...others } = now.all;
    return draft === undefined ? (had === undefined ? {} : { all: others }) : { all: { ...others, [key]: { project, path, ...draft } } };
  });
  later(key);
}
/** The person typed: the file's words are now these. */
export function typed(project: string, path: string, view: FileView, text: string): void {
  const key = keyOf(project, path);
  const begun = area.get().begun[key];
  // The line begun is taken away again: the file is what it says without it.
  if (begun !== undefined && view.text !== undefined && text === toEdit(view.text)) begin(key, undefined);
  putFileDraft(project, path, begun !== undefined && text === inFile(view, begun) ? undefined : drafted(fileDraft(project, path), view, text));
}

/**
 * Saves the draft over the contents it was begun from, or over `over` (what the person was shown and chose to write
 * over; null: there is no file any more, and one is made). What was typed while it was being written stays a draft.
 */
export async function saveFile(session: string, project: string, path: string, view: FileView | undefined, over?: string | null): Promise<Edited> {
  const draft = fileDraft(project, path);
  if (draft === undefined) return {};
  const was = over === undefined ? draft.was : (over ?? undefined);
  const answer = await actions.ask({ kind: 'save-file', session, path, text: over === null ? wholeOf(draft) : draft.text, ...(was === undefined ? {} : { was }) });
  if (!('edited' in answer)) return { why: 'refused', said: 'error' in answer ? answer.error : '' };
  const { edited } = answer;
  if (edited.why !== undefined || edited.hash === undefined) {
    // The file is another one now: it is shown as it is.
    if (edited.why === 'changed' && edited.now !== undefined && edited.hash !== undefined) wroteFile(project, path, { ...sideOnly(edited.now), changed: Date.now(), hash: edited.hash });
    else void wantFile(project, path);
    return edited;
  }
  // Until it is read again it is shown as it was written: its last line ends as the file's did, or as the break that was typed.
  const closed = over === null ? draft.closed : /[\r\n]$/.test(view?.text ?? '');
  begin(keyOf(project, path), !closed && draft.text.endsWith('\n') ? edited.hash : undefined);
  wroteFile(project, path, { ...(view ?? { bytes: draft.text.length }), changed: view?.changed ?? 0, text: closed ? ended(draft.text) : draft.text, hash: edited.hash });
  const now = fileDraft(project, path);
  if (now !== undefined) putFileDraft(project, path, now.text === draft.text ? undefined : { ...draft, was: edited.hash, base: draft.text, text: now.text });
  void wantFile(project, path);
  return edited;
}
const sideOnly = ({ bytes, text, encoding, base64, big }: FileSide): FileSide => ({ bytes, ...(text === undefined ? {} : { text }), ...(encoding === undefined ? {} : { encoding }), ...(base64 === undefined ? {} : { base64 }), ...(big === undefined ? {} : { big }) });

// ---------- on the disk

const STORE = 'drafts';
/** A pause in typing this long, and the draft is written down; typing on, it is at least this often. */
const WRITE_MS = 250;

let opened: Promise<IDBDatabase | undefined> | undefined;
function database(): Promise<IDBDatabase | undefined> {
  if (typeof indexedDB === 'undefined') return Promise.resolve(undefined);
  opened ??= new Promise((done) => {
    const asked = indexedDB.open('sccode-files', 1);
    asked.onupgradeneeded = () => void asked.result.createObjectStore(STORE);
    asked.onsuccess = () => done(asked.result);
    // Drafts live as long as the window then.
    asked.onerror = () => done(undefined);
  });
  return opened;
}

const changed = new Set<string>();
let timer: ReturnType<typeof setTimeout> | undefined;
function later(key: string): void {
  changed.add(key);
  timer ??= setTimeout(() => void write(), WRITE_MS);
}
async function write(): Promise<void> {
  clearTimeout(timer);
  timer = undefined;
  const keys = [...changed];
  changed.clear();
  const base = keys.length === 0 ? undefined : await database();
  if (base === undefined) return;
  const store = base.transaction(STORE, 'readwrite').objectStore(STORE);
  for (const key of keys) {
    const draft = area.get().all[key];
    if (draft === undefined) store.delete(key);
    else store.put(draft, key);
  }
}
/** Those of the last time, unless the same file was typed in already. */
export async function readFileDrafts(): Promise<void> {
  const store = (await database())?.transaction(STORE).objectStore(STORE);
  if (store === undefined) return;
  const asked = store.getAll() as IDBRequest<Kept[]>;
  await new Promise<void>((done) => {
    asked.onsuccess = () => done();
    asked.onerror = () => done();
  });
  if (asked.readyState === 'done' && asked.error === null && asked.result.length > 0) area.set((now) => ({ all: { ...Object.fromEntries(asked.result.map((one) => [keyOf(one.project, one.path), one])), ...now.all } }));
}
if (typeof window !== 'undefined') {
  void readFileDrafts();
  // Closed in the middle of a word: what is not written yet is, now.
  window.addEventListener('pagehide', () => void write());
}
