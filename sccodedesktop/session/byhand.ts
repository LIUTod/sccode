/**
 * A file of the project, or of a folder beside it, the person changes in the window. It is their own act in their
 * own project, so nothing is asked; but it is written only over what they had in front of them, it goes in the record
 * (`edit`), and the model is told before its next question. The two mechanisms that would take it for the agent's doing
 * know it from there: what a turn changed (`changes.ts`) and what an undo puts back (`restore.ts`).
 */

import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';

import { along, type Change, type Line } from '@sccode/home/format';
import { holderOf } from '@sccode/home/within';
import { hashOf, identities, inside, keep, oneAtATime, readable, readRegular, real, writeVerdict } from '@sccode/hands';

import type { FarFiles } from './farground.ts';
import { SIDE_BYTES, sideOf, type FileSide } from './fileside.ts';
import { compare } from './linediff.ts';
import { putInPlace, type Restoring } from './restore.ts';
import { textIn } from '@sccode/hands/encoding';
import { editable, written } from './textbytes.ts';
import { toEdit } from './textfile.ts';
import { lastTold } from './undo.ts';

export interface Edit {
  /** The file's own path, or from the project. */
  readonly path: string;
  /** All of it, as `toEdit` (`textfile.ts`) gave it and the person changed it. */
  readonly text: string;
  /** Which contents they had in front of them (`hashOf`); none: there was no file, and one is made. */
  readonly was?: string;
}

/**
 * How it went. Written when there is no `why`; then `hash` is the file as it stands. `changed`: it is not what the
 * person had in front of them: `now` and `hash` are what it is. `gone`: there is no such file. `letters`: `said` are
 * letters its encoding does not have. `refused`: `said` is why.
 */
export interface Edited {
  readonly hash?: string;
  readonly why?: 'changed' | 'gone' | 'letters' | 'refused';
  readonly said?: string;
  readonly now?: FileSide;
}

/** What a face is given, and what is written in the record; no `change`: the file was that already. */
export interface EditDone {
  readonly edited: Edited;
  readonly change?: { readonly path: string; readonly before?: Buffer; readonly after: Buffer };
}

export async function editing({ project, folders, places, far }: Pick<Restoring, 'project' | 'folders' | 'places' | 'far'>, what: Edit): Promise<EditDone> {
  const refused = (said: string): EditDone => ({ edited: { why: 'refused', said } });
  if (far !== undefined) return editingThere(project, far, what);
  // Where it really is: a link is followed, and may not lead out of the project and the folders beside it, nor to what is kept shut.
  const path = real(resolve(project, what.path));
  const root = path.includes('\0') ? undefined : holderOf(path, [project, ...folders]);
  if (root === undefined || path === root) return refused('it is not a file of the project');
  if (inside(path, join(root, '.git'))) return refused("it is git's own");
  // A rule of theirs that forbids writing is about the agent.
  if (writeVerdict(path, { ...places, forbidden: [] }) !== 'writable' || !readable(path, places)) return refused('it is kept out of reach');

  // The agent may be changing it just now: what is there is looked at once that is done.
  return oneAtATime(path, async () => {
    const opened = readRegular(path, identities(places.unreadable), SIDE_BYTES);
    if (opened.kind === 'refused') return refused(opened.why);
    if (opened.kind === 'missing' && what.was !== undefined) return { edited: { why: 'gone' } };
    return into(path, opened.kind === 'file' ? opened.bytes : undefined, what, (bytes, isNew) => {
      if (isNew) mkdirSync(dirname(path), { recursive: true });
      return putInPlace(path, bytes, places);
    });
  });
}

/** The same in a project on a server: whether it leads elsewhere is not known here, and what keeps it shut there is the account's rights. */
async function editingThere(project: string, far: FarFiles, what: Edit): Promise<EditDone> {
  const refused = (said: string): EditDone => ({ edited: { why: 'refused', said } });
  const path = resolve(project, what.path);
  if (path.includes('\0') || path === project || !inside(path, project)) return refused('it is not a file of the project');
  if (inside(path, join(project, '.git'))) return refused("it is git's own");
  return oneAtATime(path, async () => {
    const found = await far.at(path);
    if (found !== undefined && 'why' in found) return refused(found.why);
    if (found === undefined && what.was !== undefined) return { edited: { why: 'gone' } };
    return into(path, found?.bytes, what, (bytes) => far.put(path, bytes));
  });
}

/** Puts it in the place of what is there, when that is what the person had in front of them. */
async function into(path: string, before: Buffer | undefined, what: Edit, put: (bytes: Buffer, isNew: boolean) => Promise<string | undefined>): Promise<EditDone> {
  const refused = (said: string): EditDone => ({ edited: { why: 'refused', said } });
  if (before !== undefined && hashOf(before) !== what.was) {
    // What it would become is what it is: someone else did the same.
    const read = textIn(before);
    if (read !== undefined && toEdit(read.text) === what.text) return { edited: { hash: hashOf(before) } };
    return { edited: { why: 'changed', hash: hashOf(before), now: sideOf(before, path) } };
  }
  if (before !== undefined && !editable(before)) return refused('its bytes would not all come back as they are');
  const after = written(before ?? Buffer.alloc(0), what.text);
  if (typeof after === 'string') return { edited: { why: 'letters', said: after } };
  const bytes = Buffer.from(after);
  if (before?.equals(bytes) === true) return { edited: { hash: hashOf(before) } };
  if (bytes.length > SIDE_BYTES) return refused(`it would be ${String(bytes.length)} bytes, more than is edited here (${String(SIDE_BYTES)})`);
  const failed = await put(bytes, before === undefined);
  if (failed !== undefined) return refused(failed);
  return { edited: { hash: hashOf(bytes) }, change: { path, ...(before === undefined ? {} : { before }), after: bytes } };
}

/** The change as the record names it, its contents kept in the session's folder. */
export function keptChange(folder: string, { path, before, after }: NonNullable<EditDone['change']>): Change {
  const files = join(folder, 'files');
  return { path, ...(before === undefined ? {} : { before: keep(files, before).path }), after: keep(files, after).path };
}

/** An edit of the person's, and where the record stood: `inside` a turn that ran, or after turn `turn`. */
interface ByHand {
  readonly line: number;
  readonly turn: number;
  readonly inside: boolean;
  readonly change: Change;
}
const editsIn = along<{ turn: number; open: boolean; readonly found: ByHand[]; readonly undone: { readonly line: number; readonly restored: readonly string[] }[] }>(
  () => ({ turn: 0, open: false, found: [], undone: [] }),
  (seen, line) => {
    if (line.kind === 'turn-start') [seen.turn, seen.open] = [line.n, true];
    else if (line.kind === 'turn-end') seen.open = false;
    else if (line.kind === 'undo') {
      seen.turn = line.to;
      if (line.restored !== undefined) seen.undone.push({ line: line.line, restored: line.restored });
    } else if (line.kind === 'edit') for (const change of line.changed) seen.found.push({ line: line.line, turn: seen.turn, inside: seen.open, change });
  },
);
const editsOf = (lines: readonly Line[]): readonly ByHand[] => editsIn(lines).found;
/** Each file once: as it was before the person first changed it, and as they last left it; one that came back to what it was is not among them. */
function joined(edits: readonly ByHand[]): Change[] {
  const files = new Map<string, Change>();
  for (const { change } of edits) {
    const had = files.get(change.path);
    files.set(change.path, had === undefined ? change : { path: change.path, ...(had.before === undefined ? {} : { before: had.before }), ...(change.after === undefined ? {} : { after: change.after }) });
  }
  return [...files.values()].filter((change) => change.before !== change.after);
}

/** What the person changed while turn `turn` ran. */
export const byHandIn = (lines: readonly Line[], turn: number): readonly Change[] => joined(editsOf(lines).filter((edit) => edit.inside && edit.turn === turn));
/** Files that hold changes of the person's made in these turns or after them: putting a file back to before them takes those too. */
export const byHandSince = (lines: readonly Line[], turns: readonly number[]): ReadonlySet<string> => new Set(joined(editsOf(lines).filter((edit) => turns.includes(edit.turn))).map((change) => change.path));

/** Whether a content a snapshot names (`git:<blob>`) is the one kept under this name (`files/<hash>`). */
export function sameContent(git: string | undefined, kept: string | undefined, folder: string): boolean {
  if (git === undefined || kept === undefined) return git === kept;
  const place = join(folder, kept);
  if (!existsSync(place)) return false;
  const bytes = readFileSync(place);
  const blob = git.replace(/^git:/, '').replace(/\+(x|link)$/, '');
  return createHash(blob.length === 64 ? 'sha256' : 'sha1').update(`blob ${String(bytes.length)}\0`).update(bytes).digest('hex') === blob;
}

const NEWS = 'The person edited files by hand: ';
const MOST_TOLD = 20;
const MOST_PLACES = 6;

/** What the model is told before its next question, once: the files the person changed since it was last told, and at which lines. */
export function byHandNews(lines: readonly Line[], folder: string): string | undefined {
  const { found, undone } = editsIn(lines);
  if (found.length === 0) return undefined;
  // Told on this branch: what was said in turns undone since, the model does not have.
  const told = lastTold(lines, NEWS) ?? -1;
  // An undo put it back since: it does not hold what they wrote.
  const fresh = found.filter((edit) => edit.line > told && !undone.some((undo) => undo.line > edit.line && undo.restored.includes(edit.change.path)));
  const files = joined(fresh);
  if (files.length === 0) return undefined;
  const said = files.slice(0, MOST_TOLD).map((change) => `${change.path}${placesOf(change, folder)}`);
  return `${NEWS}${said.join(', ')}${files.length > MOST_TOLD ? `, and ${String(files.length - MOST_TOLD)} more` : ''}.`;
}

function placesOf({ before, after }: Change, folder: string): string {
  if (before === undefined) return ' (new)';
  const [was, now] = [before, after].map((ref) => {
    const place = join(folder, ref ?? '');
    return ref === undefined || !existsSync(place) ? undefined : textIn(readFileSync(place))?.text;
  });
  if (was === undefined || now === undefined) return '';
  const blocks = compare({ lines: toEdit(was).split('\n'), noEnd: false }, { lines: toEdit(now).split('\n'), noEnd: false });
  const at = blocks.slice(0, MOST_PLACES).map((block) => (block.add === 0 ? `after ${String(block.b)}` : block.add === 1 ? String(block.b + 1) : `${String(block.b + 1)}-${String(block.b + block.add)}`));
  return at.length === 0 ? '' : ` (line${at.length === 1 && !at[0]!.includes('-') ? '' : 's'} ${at.join(', ')}${blocks.length > MOST_PLACES ? ' and more' : ''})`;
}
