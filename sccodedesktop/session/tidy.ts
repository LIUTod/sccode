/**
 * Tidying the notes. The model
 * is given every note and no tools, and answers with a draft of operations only: a line moved to another notes file,
 * lines that say one thing merged into one of them, a line retired to `retired.md` — every line named word for word.
 * Nothing is reworded and nothing added: rewording with nothing to check it against pulls what was said back towards
 * what the model would have said anyway. The program checks each operation, and leaves out the ones that do not hold.
 *
 * Whether two lines say the same is the model's to judge: by their words the program could not tell "works in billing"
 * from "is on the billing team", nor one language from another. It holds the model to what words do show, another number
 * or name; and nothing merged away is lost, for it goes where retired lines go.
 */

import { createHash } from 'node:crypto';
import { appendFileSync, existsSync, mkdirSync, readdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { join, relative, sep } from 'node:path';

import { readNote, writeNote } from '@sccode/home/format';
import { ownChange, type History, type Home } from '@sccode/home/store';
import type { Cost, Model } from '@sccode/kernel';

import { askForDraft } from './draft.ts';
import { asItStood, RETIRED, sameValues, squash } from './notes.ts';
import { roughTokens } from './tokens.ts';

/** At most this many operations in one tidying. */
export const MOST_OPS = 20;
const NOTE = /^- \d{4}-\d{2}-\d{2} · (\w+) · ([^·]+?) ·/;

export type TidyOutcome =
  | { readonly applied: true; readonly moved: number; readonly merged: number; readonly retired: number; readonly tokens: number }
  | { readonly applied: false; readonly refused: string; readonly tokens: number };

/** One operation of a draft; the lines as they stand, the files by their path in the notes folder. */
export type TidyOp =
  | { readonly op: 'move'; readonly from: string; readonly line: string; readonly to: string }
  | { readonly op: 'merge'; readonly file: string; readonly keep: string; readonly drop: readonly string[] }
  /** `later`: for a correction, the later note in the person's own words that takes its place. */
  | { readonly op: 'retire'; readonly file: string; readonly line: string; readonly why?: string; readonly later?: string };

/** The notes' files, by their path in the notes folder with `/` between parts; `retired.md` is where retired lines go, not one of them. */
function noteFiles(home: Home): Map<string, string> {
  const found = new Map<string, string>();
  const walk = (folder: string): void => {
    if (!existsSync(folder)) return;
    for (const name of readdirSync(folder).sort()) {
      const path = join(folder, name);
      if (statSync(path).isDirectory()) walk(path);
      else if (name.endsWith('.md')) {
        const key = relative(home.notes, path).split(sep).join('/');
        if (key !== RETIRED) found.set(key, readFileSync(path, 'utf8'));
      }
    }
  };
  walk(home.notes);
  return found;
}

/** What the notes are now, as one hash: a change in any of them changes it. */
export function notesHash(home: Home): string {
  const hash = createHash('sha256');
  for (const [path, text] of noteFiles(home)) hash.update(`${path}\0${text}\0`);
  return hash.digest('hex').slice(0, 16);
}

const linesOf = (text: string): string[] => text.split(/\r?\n/).filter((line) => line !== '');

/** Tokens of notes one tidying is given, near enough; less for a model with a small window. */
const ROOM = 40_000;
const SHARE_OF_WINDOW = 0.5;

/**
 * The notes as the model is given them, as many as fit: about the person first, then the projects whose notes changed
 * last; of a file that does not fit whole, its newest lines. What is left out is said, and stays as it is.
 */
function material(home: Home, files: ReadonlyMap<string, string>, room: number): string {
  const changed = (path: string): number => (path.includes('/') ? statSync(join(home.notes, ...path.split('/'))).mtimeMs : Infinity);
  const order = [...files].map(([path, text]) => ({ path, lines: linesOf(text), at: changed(path) })).sort((a, b) => (a.at === b.at ? 0 : b.at - a.at));
  let left = room;
  return order
    .map(({ path, lines }) => {
      let first = lines.length;
      for (; first > 0; first -= 1) {
        const size = roughTokens(lines[first - 1]!) + 1;
        if (size > left) break;
        left -= size;
      }
      // Once something did not fit, nothing older takes its place.
      if (first > 0) left = 0;
      return [`## ${path}`, ...(first === 0 ? [] : [`(${String(first)} more lines, not shown)`]), ...lines.slice(first)].join('\n');
    })
    .join('\n\n');
}

const ASK = [
  'You tidy the notes an agent keeps about a person and their projects. Each note is one line, in files named below.',
  'What a file holds: person.md, what is about the person; self.md, how the agent works with them in any project; a file under projects/, what is about that one project alone.',
  'You may only: move a line to another of these files, as it is (it is in the wrong file); merge lines that say the same thing, keeping one of them as it is and dropping the others (with another number, name or choice in it, a line says another thing); retire a line (it no longer holds: its time is past, or a later one says otherwise of the same thing; where both can hold, each in its own case, keep both), which moves it, as it is, out of what is shown to the agent.',
  'You may not change a word of any line, nor add a line. A correction is never dropped; it is retired only where a later note in the person\'s own words (one with said "…") says otherwise of the same thing: name that one, as it is, as "later". Notes that end in "by the person", and lines that are not notes (not "- <date> · <kind> · …"), are the person\'s own: never drop or retire them.',
  `Answer with the draft only, as JSON: {"ops":[{"op":"move","from":"<file>","line":"<the line>","to":"<file>"},{"op":"merge","file":"<file>","keep":"<the line>","drop":["<the line>"]},{"op":"retire","file":"<file>","line":"<the line>","why":"<why>","later":"<for a correction: the later line>"}]}. At most ${String(MOST_OPS)} operations; {"ops":[]} when nothing needs doing.`,
].join('\n');

/** The draft in an answer. */
const opsIn = (json: unknown): readonly TidyOp[] | undefined => {
  const ops = (json as { readonly ops?: unknown } | null | undefined)?.ops;
  return Array.isArray(ops) ? (ops as TidyOp[]) : undefined;
};

/** The operations of a draft that hold for these files, and why each of the others was left out. */
function sound(ops: readonly TidyOp[], files: ReadonlyMap<string, string>): { readonly ops: readonly TidyOp[]; readonly left: readonly string[] } {
  const named = new Set<string>();
  const show = (line: string): string => `"${line.length > 60 ? `${line.slice(0, 60)}…` : line}"`;
  const notThere = (file: unknown, line: unknown): string | undefined => {
    if (typeof file !== 'string' || !files.has(file)) return `${String(file)} is not one of the notes' files`;
    if (typeof line !== 'string' || !linesOf(files.get(file)!).includes(line)) return `${show(String(line))} is not in ${file} word for word`;
    if (!NOTE.test(line)) return `${show(line)} is not a note (the person's own lines are left alone)`;
    return named.has(`${file}\0${line}`) ? `${show(line)} is named twice` : undefined;
  };
  const words = (line: string): string => NOTE.exec(line)?.[2] ?? '';
  /** What takes the place of a correction let go, and what was let go: the first stays, so neither is ever both. */
  const [stays, gone] = [new Set<string>(), new Set<string>()];
  const replacedBy = (line: string, later: string): string | undefined => {
    if (![...files.values()].some((text) => linesOf(text).includes(later))) return `${show(later)} is in none of the files word for word`;
    const [was, now] = [readNote(line)!, readNote(later)];
    // Notes have the day they were said, not the hour: within one day only the turns of one session tell.
    if (now === undefined || !(now.date > was.date || (now.date === was.date && now.session === was.session && (now.turn ?? 0) > (was.turn ?? 0)))) return `${show(later)} is not later than ${show(line)}`;
    if (now.quote === undefined) return `${show(later)} does not rest on the person's own words`;
    return gone.has(later) ? `${show(later)} is let go too` : undefined;
  };
  /** Why a line may not be let go; undefined when it may. */
  const kept = (line: string, later?: unknown): string | undefined => {
    if (readNote(line)?.by === 'person') return `${show(line)} was written by the person: it is theirs to let go`;
    if (stays.has(line)) return `${show(line)} takes the place of another`;
    if (NOTE.exec(line)?.[1] !== 'correction') return undefined;
    return typeof later === 'string' ? replacedBy(line, later) : 'a correction is never let go unless a later note takes its place';
  };
  const fault = (op: TidyOp): string | undefined => {
    switch (op?.op) {
      case 'move':
        return notThere(op.from, op.line) ?? (!files.has(op.to) || op.to === op.from ? `${String(op.to)} is not one of the notes' files` : NOTE.exec(op.line)?.[1] === 'environment' && !op.to.includes('/') ? `${show(op.line)} rests on the files of a project` : undefined);
      case 'merge':
        if (!Array.isArray(op.drop) || op.drop.length === 0) return 'a merge drops at least one line';
        if (new Set([op.keep, ...op.drop]).size <= op.drop.length) return `${show(String(op.keep))} is named twice`;
        return (
          notThere(op.file, op.keep) ??
          op.drop.map((drop) => notThere(op.file, drop) ?? kept(drop) ?? (sameValues(words(op.keep), words(drop)) ? undefined : `${show(op.keep)} and ${show(drop)} do not say the same thing`)).find((why) => why !== undefined)
        );
      case 'retire':
        return notThere(op.file, op.line) ?? kept(op.line, op.later);
      default:
        return `"${String((op as { op?: unknown } | null)?.op)}" is not move, merge or retire`;
    }
  };
  const good: TidyOp[] = [];
  const left: string[] = [];
  for (const op of ops) {
    const why = good.length === MOST_OPS ? `more than ${String(MOST_OPS)} operations` : fault(op);
    if (why !== undefined) {
      left.push(why);
      continue;
    }
    good.push(op);
    for (const line of op.op === 'merge' ? op.drop : op.op === 'retire' ? [op.line] : []) gone.add(line);
    if (op.op === 'retire' && op.later !== undefined) stays.add(op.later);
    for (const line of op.op === 'merge' ? [op.keep, ...op.drop] : [op.line]) named.add(`${op.op === 'move' ? op.from : op.file}\0${line}`);
  }
  return { ops: good, left };
}

/** Why a draft is not to be trusted as a whole: it lets go of too many of the notes. */
function tooMuch(ops: readonly TidyOp[], files: ReadonlyMap<string, string>): string | undefined {
  const letGo = ops.reduce((sum, op) => sum + (op.op === 'merge' ? op.drop.length : op.op === 'retire' ? 1 : 0), 0);
  const total = [...files.values()].reduce((sum, text) => sum + linesOf(text).filter((line) => NOTE.test(line)).length, 0);
  return letGo > Math.max(2, Math.ceil(total / 4)) ? `it would let go of ${String(letGo)} lines, more than a quarter of the ${String(total)} notes` : undefined;
}

/** The files as the draft leaves them, and the lines let go. */
function applied(ops: readonly TidyOp[], files: ReadonlyMap<string, string>): { files: Map<string, string[]>; retired: string[] } {
  // Blank lines and headings are the person's: they stay where they are.
  const next = new Map([...files].map(([path, text]) => [path, text === '' ? [] : text.replace(/\r?\n$/, '').split(/\r?\n/)]));
  const take = (file: string, line: string): void => {
    const lines = next.get(file)!;
    lines.splice(lines.indexOf(line), 1);
  };
  const retired: string[] = [];
  for (const op of ops) {
    if (op.op === 'move') {
      take(op.from, op.line);
      next.get(op.to)!.push(op.line);
    } else {
      for (const line of op.op === 'merge' ? op.drop : [op.line]) {
        take(op.file, line);
        const [note, later] = [readNote(line), op.op === 'retire' && op.later !== undefined ? readNote(op.later) : undefined];
        retired.push(note?.kind !== 'correction' || later === undefined ? line : writeNote({ ...note, replaced: { date: later.date, by: later.text } }));
      }
    }
  }
  return { files: next, retired };
}

export interface TidySetup {
  readonly home: Home;
  readonly model: Model;
  /** The model's context window in tokens, when known. */
  readonly window?: number;
  readonly history?: History;
  readonly now?: () => Date;
  readonly signal?: AbortSignal;
  /** Told what the question cost: it is in no session's record. */
  readonly spent?: (cost: Cost) => void;
}

/** A tidying as it is logged (`derived/tidy.jsonl`). */
export type TidyEntry = TidyOutcome & {
  readonly at: string;
  /** What the notes were after it. */
  readonly hash: string;
  /** Nothing came of it that the notes themselves were the cause of: tried again another night, changed or not. */
  readonly again?: true;
  /** What was done, and the change in the history that holds it: taken back by it. */
  readonly ops?: readonly TidyOp[];
  /** Why each operation of the draft that was not done was left out. */
  readonly left?: readonly string[];
  readonly change?: string;
};

/** The last time it was done, or tried; undefined when never. */
export const lastTidy = (home: Home): TidyEntry | undefined => tidyings(home).at(-1);

/** What tidying did to the notes from a moment on, each line as it was. */
export const tidiedSince = (home: Home, at: string): TidyOp[] => tidyings(home).flatMap((one) => (one.applied && one.at >= at ? (one.ops ?? []) : []));

/** What tidying let go, each line as it stood: the file it was in, by its path in the notes folder, when it last went, and why. */
export const letGoByTidying = (home: Home): ReadonlyMap<string, { readonly file: string; readonly at: string; readonly why?: string }> =>
  new Map(
    tidyings(home).flatMap((one) =>
      (one.applied ? (one.ops ?? []) : []).flatMap((op) =>
        op.op === 'move'
          ? []
          : op.op === 'merge'
            ? op.drop.map((line) => [asItStood(line), { file: op.file, at: one.at }] as const)
            : [[asItStood(op.line), { file: op.file, at: one.at, ...(typeof op.why === 'string' && op.why.trim() !== '' ? { why: squash(op.why) } : {}) }] as const],
      ),
    ),
  );

function tidyings(home: Home): TidyEntry[] {
  const file = join(home.derived, 'tidy.jsonl');
  if (!existsSync(file)) return [];
  return readFileSync(file, 'utf8').split('\n').flatMap((line) => {
    try {
      const entry = JSON.parse(line) as TidyEntry | null;
      return typeof entry?.at === 'string' && typeof entry.hash === 'string' ? [entry] : [];
    } catch {
      return [];
    }
  });
}

/** Due each night after three (local time), once, when the notes changed since they were last tidied, or the last try came to nothing by no fault of theirs. */
export function tidyDue(last: { readonly at: string; readonly hash: string; readonly again?: true } | undefined, hash: string, now: Date): boolean {
  const three = new Date(now);
  three.setHours(3, 0, 0, 0);
  if (now < three) return false;
  if (last === undefined) return true;
  if (last.hash === hash && last.again !== true) return false;
  return Date.parse(last.at) < three.getTime();
}

/** Asks for a draft, checks it, applies what holds of it; keeps it in the history, and what it cost. */
export async function tidyNotes(setup: TidySetup): Promise<TidyOutcome> {
  const { home } = setup;
  const files = noteFiles(home);
  const hash = notesHash(home);
  const log = (outcome: TidyOutcome, done: Pick<TidyEntry, 'ops' | 'left' | 'change' | 'again'> = {}): TidyOutcome => {
    mkdirSync(home.derived, { recursive: true });
    appendFileSync(join(home.derived, 'tidy.jsonl'), `${JSON.stringify({ at: (setup.now?.() ?? new Date()).toISOString(), ...outcome, hash: notesHash(home), ...done } satisfies TidyEntry)}\n`);
    return outcome;
  };
  if (![...files.values()].some((text) => linesOf(text).some((line) => NOTE.test(line)))) return { applied: false, refused: 'there are no notes to tidy', tokens: 0 };
  const text = material(home, files, Math.min(ROOM, (setup.window ?? Infinity) * SHARE_OF_WINDOW));
  const { draft, failed, cost, tokens } = await askForDraft(setup.model, { system: ASK, text, source: 'tidy' }, setup.signal ?? new AbortController().signal, opsIn);
  setup.spent?.(cost);
  if (failed !== undefined) return log({ applied: false, refused: `the model did not answer: ${failed}`, tokens }, { again: true });
  if (draft === undefined) return log({ applied: false, refused: 'no draft could be read from the answer', tokens });
  if (notesHash(home) !== hash) return log({ applied: false, refused: 'the notes changed while the draft was made', tokens }, { again: true });
  const { ops, left } = sound(draft, files);
  const bad = tooMuch(ops, files) ?? (ops.length === 0 ? (left[0] ?? 'nothing needed doing') : undefined);
  if (bad !== undefined) return log({ applied: false, refused: bad, tokens });
  const done = applied(ops, files);
  const place = (path: string): string => join(home.notes, ...path.split('/'));
  const make = (): string | undefined => {
    if (notesHash(home) !== hash) return 'the notes changed while the draft was made';
    // Where a line goes first, and only then where it was: cut off in between, it is there twice, and never lost.
    if (done.retired.length > 0) appendFileSync(place(RETIRED), `${done.retired.join('\n')}\n`);
    for (const [path, text] of files) {
      const came = ops.flatMap((op) => (op.op === 'move' && op.to === path ? [op.line] : []));
      if (came.length > 0) appendFileSync(place(path), `${text === '' || text.endsWith('\n') ? '' : '\n'}${came.join('\n')}\n`);
    }
    for (const [path, lines] of done.files) if (ops.some((op) => (op.op === 'move' ? op.from === path || op.to === path : op.file === path))) writeFileSync(place(path), lines.length === 0 ? '' : `${lines.join('\n')}\n`);
    return undefined;
  };
  const outcome = {
    applied: true as const,
    moved: ops.filter((op) => op.op === 'move').length,
    merged: ops.filter((op) => op.op === 'merge').length,
    retired: ops.filter((op) => op.op === 'retire').length,
    tokens,
  };
  const words = `notes tidied: ${String(outcome.moved)} moved, ${String(outcome.merged)} merged, ${String(outcome.retired)} retired`;
  // What changed by hand and was not kept yet is a change of its own: taking the tidying back leaves it.
  const { made: no, change } = await ownChange(setup.history, 'changes found before the notes were tidied', make, (refused) => (refused === undefined ? words : undefined)).catch((error: unknown) => ({ made: `the notes could not be written: ${error instanceof Error ? error.message : String(error)}`, change: undefined }));
  if (no !== undefined) return log({ applied: false, refused: no, tokens }, { again: true });
  return log(outcome, { ops, ...(left.length === 0 ? {} : { left }), ...(change === undefined ? {} : { change }) });
}
