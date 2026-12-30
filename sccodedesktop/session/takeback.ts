/**
 * Less than an undo: one file put back as it was, or one stretch of it, the conversation left
 * where it stands. The same care as an undo takes: a file that is not as it was last left here is left alone and said,
 * for the person to decide. What was there before is kept, so this too can be taken back. It is the person's own act:
 * written in the record between turns (`restore`), and told to the model before its next question.
 */

import { execFile } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import { join, relative, resolve, sep } from 'node:path';

import type { Change, Line } from '@sccode/home/format';
import { holderOf } from '@sccode/home/within';
import { hashOf, inside, keep, readRegular, rewritten, type Environment, type Kept } from '@sccode/hands';

import { byHandSince } from './byhand.ts';
import { changesByTurn } from './changes.ts';
import { foundAt } from './fileside.ts';
import { stands } from './folders.ts';
import { gitProgram, linkText, LOOK, LOOK_ENV } from './gitlook.ts';
import { puttingBack } from './putback.ts';
import { keptAt, membersOf } from './farrestore.ts';
import { LINK_OVER, linkOver, OTHER_CASE, otherAt, putInPlace, relinked, removed, rootsOf, type KeptReason, type Restoring } from './restore.ts';
import { exec, link } from './snapshot.ts';
import { replaced, type Stretch } from './stretch.ts';
import { lastTold, restoresOn, standsAt, together, turnsBetween } from './undo.ts';

export type { Stretch } from './stretch.ts';

/** What to take back; a path is the file's own, or from the project. `force`: whatever was done to the file since goes too. */
export type TakeBack =
  | { readonly path: string; readonly part: Stretch }
  /**
   * The whole file. `before`: as it was before the session's turns first changed it, or before turn `turn` did; `head`:
   * as git has it. `from`: the name it had before, when it was renamed.
   */
  | { readonly path: string; readonly from?: string; readonly to: 'before' | 'head'; readonly turn?: number; readonly force?: boolean }
  /** Restores themselves, by the lines they are written on: as the files were before them. */
  | { readonly again: readonly number[]; readonly force?: boolean };

export interface TakenBack {
  /** The line of the record it is written on; none: the files are as they were. */
  readonly line?: number;
  /** Why the file is left as it is; neither this nor `line`: it already was as it would be. */
  readonly kept?: KeptReason;
  readonly why?: string;
  /** The turns after it that changed the file too: their changes would go as well. */
  readonly turns?: readonly number[];
  /** And it was changed outside the turns. */
  readonly byHand?: true;
}

type Done = Omit<TakenBack, 'line'> & { readonly changed: readonly Change[]; readonly part?: true };

/** A file as it is or should be: its bytes (a link's: where it leads), and what it is besides, marked as snapshots do. */
interface Whole {
  readonly bytes: Buffer;
  readonly mark: '' | '+x' | '+link';
}
type Found = Whole | undefined | { readonly why: string };
const isWhole = (found: Found): found is Whole => found !== undefined && 'bytes' in found;
/** Of a file asked about by itself. */
const ALONE: ReadonlySet<string> = new Set();
const markOf = (ref: string): Whole['mark'] => (link(ref) ? '+link' : exec(ref) ? '+x' : '');

function fileAt(path: string): Found {
  const stats = foundAt(path);
  // Where a folder stands there is no file.
  if (stats === undefined || stats.isDirectory()) return undefined;
  if (stats.isSymbolicLink()) return { bytes: Buffer.from(linkText(path)), mark: '+link' };
  const opened = readRegular(path, [], Number.MAX_SAFE_INTEGER);
  if (opened.kind === 'missing') return undefined;
  if (opened.kind === 'refused') return { why: opened.why };
  return { bytes: opened.bytes, mark: process.platform !== 'win32' && (opened.mode & 0o100) !== 0 ? '+x' : '' };
}

export function takingBack(session: Restoring): (what: TakeBack) => Promise<Done> {
  const { snapshots, project, far } = session;
  const files = join(session.folder, 'files');
  const nothing: Done = { changed: [] };
  const left = (kept: KeptReason, why: string): Done => ({ changed: [], kept, why });

  /** Whether what the disk gives for a name is another file: one of `among` (`otherAt`), or one of the place a link leads to (`linkOver`). */
  const another = (path: string, among: ReadonlySet<string>): boolean => otherAt(path, among) !== undefined || linkOver(path, rootsOf(session)) !== undefined;
  /** The file as it is. */
  const foundNow = async (path: string, among: ReadonlySet<string>): Promise<Found> => (far !== undefined ? far.at(path) : another(path, among) ? undefined : fileAt(path));
  /** Whether the file is what `ref` names; undefined: that there is none. */
  const isAs = async (path: string, ref: string | undefined, among: ReadonlySet<string>): Promise<boolean> => {
    if (ref?.startsWith('git:') === true) return !another(path, among) && (await snapshots?.refOf(path)) === ref;
    const now = await foundNow(path, among);
    if (ref === undefined || !isWhole(now)) return ref === undefined && now === undefined;
    return ref.replace(/^files\//, '').slice(0, 64) === hashOf(now.bytes) && (now.mark === '+link') === link(ref);
  };
  const contentOf = async (ref: string | undefined): Promise<Found> => {
    if (ref === undefined) return undefined;
    const kept = far === undefined ? join(session.folder, ref.replace(/\+(x|link)$/, '')) : (keptAt(session, ref) ?? '');
    const bytes = ref.startsWith('git:') ? (await snapshots?.contents([ref]))?.get(ref) : existsSync(kept) ? readFileSync(kept) : undefined;
    return bytes === undefined ? { why: 'its earlier contents are not kept any more' } : { bytes, mark: markOf(ref) };
  };
  const keeping = (now: Whole): string => `${(keep(files, now.bytes) satisfies Kept).path}${now.mark}`;
  const same = (a: Found, b: Found): boolean => (a === undefined && b === undefined) || (isWhole(a) && isWhole(b) && a.mark === b.mark && a.bytes.equals(b.bytes));

  /** Puts these files as given, each kept first as it is; what changed, for the record. */
  const put = async (all: readonly { readonly path: string; readonly to: Found }[], among: ReadonlySet<string>): Promise<Done> => {
    // What goes, first: another may be in its place under its name in another case.
    const now = (await Promise.all(all.map(async ({ path, to }) => ({ path, to, now: await foundNow(path, among) })))).sort((a, b) => Number(a.to !== undefined) - Number(b.to !== undefined));
    // All of them can be read, and what they should be is known, before the first is touched.
    for (const each of now) for (const one of [each.now, each.to]) if (one !== undefined && 'why' in one) return left('refused', one.why);
    const changed: Change[] = [];
    for (const each of now) {
      if (same(each.now, each.to)) continue;
      const before = isWhole(each.now) ? keeping(each.now) : undefined;
      const after = isWhole(each.to) ? keeping(each.to) : undefined;
      const refused = far !== undefined ? await (isWhole(each.to) ? far.put(each.path, each.to.bytes) : far.remove(each.path)) : linkOver(each.path, rootsOf(session)) !== undefined ? LINK_OVER : !isWhole(each.to) ? removed(each.path) : otherAt(each.path, among) !== undefined ? OTHER_CASE : each.to.mark === '+link' ? relinked(each.path, each.to.bytes.toString('utf8')) : await putInPlace(each.path, each.to.bytes, session.places, each.to.mark === '+x');
      if (refused !== undefined) return { ...left('refused', refused), changed };
      changed.push({ path: each.path, ...(before === undefined ? {} : { before }), ...(after === undefined ? {} : { after }) });
    }
    return { changed };
  };

  /** The project, or the folder beside it, a file is in: only files of theirs, by their own names; what is asked for here is named by the window. */
  const rootOf = (path: string): string | undefined => {
    if (far !== undefined) return inside(path, project) && path !== project && !inside(path, join(project, '.git')) ? project : undefined;
    const root = holderOf(path, rootsOf(session));
    return root !== undefined && (root === project || stands(root)) && !inside(path, join(root, '.git')) && linkOver(path, [root]) === undefined ? root : undefined;
  };

  async function part({ path, part: stretch }: Extract<TakeBack, { part: Stretch }>): Promise<Done> {
    if (rootOf(path) === undefined) return left('refused', 'it is not a file of the project');
    const now = await foundNow(path, ALONE);
    if (now === undefined) return left('gone', 'it is gone');
    if (!isWhole(now)) return left('refused', now.why);
    if (now.mark === '+link') return left('refused', 'it is a link');
    const next = rewritten(now.bytes, (text) => replaced(text, stretch));
    if (next === 'changed') return left('changed', 'these lines were changed since');
    if (next === 'not-text') return left('refused', 'it is not text');
    if (next === 'not-kept') return left('refused', 'it cannot be written again in its encoding as it is');
    return { ...(await put([{ path, to: { bytes: next, mark: now.mark } }], ALONE)), part: true };
  }

  async function file({ path, from, to, turn, force }: Extract<TakeBack, { to: string }>): Promise<Done> {
    const lines = session.lines();
    const names = from === undefined ? [path] : [path, from];
    const branch = turnsBetween(lines, standsAt(lines), 0).sort((a, b) => a - b);
    const looked = turn === undefined ? branch : branch.filter((n) => n >= turn);
    const changed = await changesByTurn(lines, snapshots, looked, { folder: session.folder, lines: false, renames: false, ...(far === undefined ? {} : { members: membersOf(session) }) });
    const byHand = byHandSince(lines, looked);
    const putBack = puttingBack(lines, session.folder);
    const among = new Set([...changed.values()].flatMap((turn) => turn.files.map((change) => change.path)));
    const goals: { path: string; to: Found }[] = [];
    const later = new Set<number>();
    let since: 'changed' | 'gone' | undefined;
    for (const name of names) {
      const steps = looked.flatMap((n) => (changed.get(n)?.files ?? []).flatMap((change) => (change.path === name ? [{ turn: n, change }] : [])));
      const mine = turn === undefined ? steps[0] : steps.find((step) => step.turn === turn);
      if (mine !== undefined && turn !== undefined) for (const step of steps) if (step.turn > turn) later.add(step.turn);
      if (to === 'head') {
        const root = rootOf(name);
        if (root === undefined) return left('refused', 'it is not a file of the project');
        const kept = await inHead(relative(root, name).split(sep).join('/'), await foundNow(name, among), far?.git ?? gitIn(root, await session.environment()));
        // Changes from before the session, or from beside it, are in it too: nobody but the person knows what they are worth.
        const first = mine === undefined ? undefined : await contentOf(mine.change.before);
        if (mine === undefined || !same(first, kept)) since ??= 'changed';
        goals.push({ path: name, to: kept });
      } else {
        if (mine === undefined) continue;
        goals.push({ path: name, to: await contentOf(mine.change.before) });
      }
      if (mine === undefined) continue;
      // As the last turn that changed it left it, or as the person put it back from there.
      const wasLeft = steps.at(-1)!.change.after;
      let as = await isAs(name, wasLeft, among);
      if (!as) for (const state of putBack.since(name, wasLeft)?.states ?? []) as ||= await isAs(name, state, among);
      if (!as) since = (await foundNow(name, among)) === undefined ? 'gone' : 'changed';
      // Changed by hand between two of the turns: that would go unsaid.
      else if (byHand.has(name) || steps.some((step, i) => i > 0 && apart(steps[i - 1]!.change.after, step.change.before) && !putBack.between(name, steps[i - 1]!.change.after, step.change.before))) since ??= 'changed';
    }
    if (goals.length === 0) return left('refused', turn === undefined ? 'no turn of this session changed it' : `turn ${String(turn)} did not change it`);
    if ((await Promise.all(goals.map(async (goal) => same(await foundNow(goal.path, among), goal.to)))).every((one) => one)) return nothing;
    if (force !== true && (since !== undefined || later.size > 0)) return { ...left(since ?? 'changed', since === 'gone' ? 'it is gone' : 'it holds changes made since, or not by this session'), ...(later.size === 0 ? {} : { turns: [...later] }), ...(since === 'changed' ? { byHand: true as const } : {}) };
    return put(goals, among);
  }

  async function again({ again: numbers, force }: Extract<TakeBack, { again: readonly number[] }>): Promise<Done> {
    const wanted = new Set(numbers);
    const restores = restoresOn(session.lines()).filter((restore) => wanted.has(restore.line));
    if (restores.length !== wanted.size) throw new Error('there is no such restore in the record');
    const changes = together(restores);
    const among = new Set(changes.map((change) => change.path));
    if (force !== true) for (const { path, after } of changes) if (!(await isAs(path, after, among))) return left((await foundNow(path, among)) === undefined ? 'gone' : 'changed', 'it was changed since');
    const goals = await Promise.all(changes.map(async ({ path, before }) => ({ path, to: await contentOf(before) })));
    return { ...(await put(goals, among)), ...(changes.some((change) => change.part) ? { part: true as const } : {}) };
  }

  return (what) => {
    if ('again' in what) return again(what);
    const path = resolve(project, what.path);
    return 'part' in what ? part({ ...what, path }) : file({ ...what, path, ...(what.from === undefined ? {} : { from: resolve(project, what.from) }) });
  };
}

/** Two names of contents that are surely not one content; a snapshot's and the hands' own cannot be told apart. */
const apart = (a: string | undefined, b: string | undefined): boolean => a !== b && (a === undefined || b === undefined || a.startsWith('git:') === b.startsWith('git:'));

/** Git asked in a folder of this computer. */
const gitIn = (folder: string, env: Environment) => (args: readonly string[]): Promise<Buffer | undefined> =>
  new Promise((done) => {
    execFile(gitProgram(env), ['--literal-pathspecs', ...LOOK, ...args], { cwd: folder, encoding: 'buffer', maxBuffer: 512 * 1024 * 1024, timeout: 15_000, windowsHide: true, env: { ...env, ...LOOK_ENV } }, (error, out) => done(error === null ? out : undefined));
  });

/**
 * A file as the last commit of the project, or of the folder beside it, has it. Git is asked, never told: nothing of the repository is changed, and no
 * program it names is run, so a file kept through a filter (large files kept elsewhere) is not known here.
 */
async function inHead(name: string, now: Found, git: (args: readonly string[]) => Promise<Buffer | undefined>): Promise<Found> {
  const [entry, filter] = await Promise.all([git(['ls-tree', '-z', 'HEAD', '--', name]), git(['check-attr', '-z', 'filter', '--', name])]);
  if (entry === undefined || filter === undefined) return { why: 'git could not be asked for it' };
  const said = /^(\d+) blob ([0-9a-f]+)\t/.exec(entry.toString('utf8'));
  if (said === null) return undefined;
  if (!['unspecified', 'unset'].includes(filter.toString('utf8').split('\0')[2] ?? '')) return { why: 'git keeps it through a filter' };
  const bytes = await git(['cat-file', 'blob', said[2]!]);
  if (bytes === undefined) return { why: 'git could not be asked for it' };
  // Kept with line feeds, and with the system's line ends here: as git itself would put it.
  const ends = isWhole(now) && now.bytes.includes('\r\n') && !bytes.includes('\r\n') && !bytes.includes(0);
  return { bytes: ends ? Buffer.from(bytes.toString('latin1').replaceAll('\n', '\r\n'), 'latin1') : bytes, mark: said[1] === '120000' ? '+link' : said[1] === '100755' && process.platform !== 'win32' ? '+x' : '' };
}

const NEWS = 'Since your last turn the person put files back to an earlier state: ';
const MOST_TOLD = 20;

/** What the model is told before its next question, once: the files put back since it was last told. */
export function putBackNews(lines: readonly Line[]): string | undefined {
  const restores = restoresOn(lines);
  if (restores.length === 0) return undefined;
  const told = lastTold(lines, NEWS) ?? 0;
  const files = together(restores.filter((restore) => restore.line > told));
  if (files.length === 0) return undefined;
  const said = files.slice(0, MOST_TOLD).map((file) => `${file.path}${file.after === undefined ? ' (removed)' : file.part ? ' (part of it)' : ''}`);
  return `${NEWS}${said.join(', ')}${files.length > MOST_TOLD ? `, and ${String(files.length - MOST_TOLD)} more` : ''}.`;
}
