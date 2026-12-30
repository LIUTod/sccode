/**
 * Going back, on the disk (the plan itself is `undo.ts`): what an undo would do to each file, worked
 * out without touching any, and the same done. Both come from one reading, so what is done is what was said.
 */

import { existsSync, lstatSync, readdirSync, readFileSync, renameSync, rmdirSync, rmSync, statSync, symlinkSync } from 'node:fs';
import { basename, dirname, join, sep } from 'node:path';
import { setImmediate } from 'node:timers/promises';

import type { Change, Line, UndoFact } from '@sccode/home/format';
import { onDisk, sameLetters } from '@sccode/home/store';
import { asCompared, holderOf, inside } from '@sccode/home/within';
import { hashOf, readRegular, writeReplacing, type Confinement, type Environment, type Lock } from '@sccode/hands';

import { byHandSince } from './byhand.ts';
import { changesByTurn, edgesOf } from './changes.ts';
import type { FarFiles } from './farground.ts';
import { farRestoring } from './farrestore.ts';
import { foundAt } from './fileside.ts';
import { everIn, stands } from './folders.ts';
import { puttingBack, type PutBack } from './putback.ts';
import { blobIn, exec, link, type Snapshots } from './snapshot.ts';
import { planUndo, recordedChanges, standsAt, turnsBetween, type Step } from './undo.ts';
import { namesOf, runsIn, whose, writtenIn, type Between, type Run, type Whose, type Worked } from './whose.ts';

/**
 * Why a file is left as it is: it was changed since, or it is gone; `others`: nothing of the session's that could have
 * written it ran then; `unclear`: that cannot be told; `asked`: the person said to leave it; the system would not have it written.
 */
export type KeptReason = NonNullable<UndoFact['kept']>[number]['why'];

export interface PlannedFile {
  readonly path: string;
  /** Its contents put back, the file taken away (the turns made it), or made again (they took it away). */
  readonly does: 'restore' | 'remove' | 'recreate';
  /** The turns whose changes go. */
  readonly turns: readonly number[];
  /** Not by the hands that write files: by a command, a member, or something else at work then. */
  readonly byCommand?: true;
  /** It will be left as it is, unless the person says otherwise, and why. */
  readonly kept?: 'changed' | 'gone' | 'others' | 'unclear';
  /**
   * It will be put back unless the person says otherwise, though whether the session changed it last cannot be told. A new
   * file of which that is so is left (`unclear`): taken away, all that is in it goes, and left it is one file too many.
   */
  readonly unsure?: true;
}

/** A command running in the background, by its session (a member's, when named) and its id there. */
export interface StillRunning {
  readonly session: string;
  readonly job: string;
  readonly command: string;
  readonly began: string;
  readonly member?: string;
}

/** An undo, worked out and not done. */
export interface UndoPlan {
  readonly to: number;
  /** Where the session stands: going back there afterwards undoes this undo. */
  readonly from: number;
  /** The turns it takes back; `returning`: turns taken back before that it brings again (another branch). */
  readonly turns: readonly number[];
  readonly returning: readonly number[];
  readonly files: readonly PlannedFile[];
  /** A turn runs: it would be stopped first, and what it does until then goes too. */
  readonly running?: true;
  /** Members at work: stopped first as well. */
  readonly members?: number;
  /** Commands left running, which may write again: they go on, unless the person says to stop them first. */
  readonly jobs?: readonly StillRunning[];
  /** Turns without snapshots: what commands changed in them stays as it is. `folders`: only what they changed in these, beside the project. */
  readonly partial?: NotWhole;
  /** Files the turns made that no snapshot keeps for their size (`snapshot.ts`): they stay. */
  readonly tooBig?: readonly { readonly path: string; readonly bytes: number }[];
}
export interface NotWhole {
  readonly turns: readonly number[];
  readonly why: string;
  readonly folders?: readonly string[];
}

/** What an undo did. */
export interface Undone {
  readonly restored: readonly string[];
  /** Files left as they are, each with why. */
  readonly kept: readonly { readonly path: string; readonly why: string; readonly reason: KeptReason }[];
  /** Turns it passed through that have no snapshots: only what the file hands recorded was put back for them. */
  readonly partial?: NotWhole;
}

const WHY: Readonly<Record<Exclude<KeptReason, 'refused'>, string>> = {
  changed: 'it was changed after the agent last changed it',
  gone: 'it is gone',
  others: 'it was written while no command of this session ran',
  unclear: 'whether a command of this session made it cannot be told',
  asked: 'the person kept it',
};
/** How many files' contents are fetched at once. */
const AT_ONCE = 200;
/** Files are read and written here one after another: every so many, the other sessions get their turn. */
const PAUSE_EVERY = 16;
/** How long before its line the picture at a turn's start may have been taken. */
const PICTURE_MS = 1_000;
/** The name of a file that cannot be looked at, or be read: it is there or not, and as it was left or not. */
const UNSEEN = 'not to be looked at';

export interface Restoring {
  lines(): readonly Line[];
  readonly running: boolean;
  /** Members at work, and commands left running, members' too. */
  readonly working: { readonly members: number; readonly jobs: readonly StillRunning[] };
  /** Its record and those of its members, with the background commands of each. */
  worked(): readonly Worked[];
  readonly snapshots: Snapshots | undefined;
  readonly project: string;
  /** The folders beside it worked in now (`folders.ts`). */
  readonly folders: readonly string[];
  /** The session's folder: what the hands kept is in it. */
  readonly folder: string;
  readonly places: Lock['places'];
  /** Its project lies on a server: the files are asked for and put back there (`farrestore.ts`). */
  readonly far?: FarFiles;
  /** The person's environment: git is found where their own terminal finds it. */
  environment(): Promise<Environment>;
}

interface Looked extends Step {
  readonly planned: PlannedFile;
  /** Its folder is not the one it was: a link stands there now, say. Never written to, asked for or not. */
  readonly elsewhere?: true;
  /** Whether it is as it was left cannot be seen (`UNSEEN`). */
  readonly unseen?: true;
  /** What has its place on a disk that takes both names for one. */
  readonly other?: string;
}

/**
 * The file that has a path's place on a disk that takes names in another case for one, when it is another of `among`:
 * then there is none by the name asked for, though the disk gives one. Any other is the file itself, called otherwise since.
 */
export function otherAt(path: string, among: ReadonlySet<string>): string | undefined {
  const has = onDisk(path);
  return has !== path && among.has(has) ? has : undefined;
}
export const OTHER_CASE = 'a file whose name differs from it in case alone is in its place';

/**
 * The link that has the place of a folder on the way to a file, below the one of `roots` it is in. What the disk gives
 * through it is a file of another place: there is none by the name asked for, and none is put there, or taken away.
 */
export function linkOver(path: string, roots: readonly string[]): string | undefined {
  const root = holderOf(path, roots);
  let link: string | undefined;
  if (root !== undefined) for (let at = dirname(path); inside(at, root) && !inside(root, at); at = dirname(at)) if (isLink(at)) link = at;
  return link;
}
export const LINK_OVER = 'a link is in the place of its folder';

/** The files of a plan the person wants otherwise: put back though it would leave them, left though it would put them back. */
export interface Otherwise {
  readonly force?: readonly string[];
  readonly keep?: readonly string[];
}

/** The project, and every folder ever worked in beside it: what an undo may be about. */
export const rootsOf = (session: Pick<Restoring, 'lines' | 'project' | 'folders'>): readonly string[] => [session.project, ...new Set([...session.folders, ...everIn(session.lines())])];

export function restoring(session: Restoring): { plan(to: number): Promise<UndoPlan>; apply(to: number, otherwise: Otherwise): Promise<Undone> } {
  const { snapshots, far } = session;
  if (far !== undefined) return farRestoring(session, far);
  /** A file as it is now, named the way `like` is: a kept content's hash, or the snapshot store's name for it. */
  const nameNow = async (path: string, like: string | undefined): Promise<string | undefined> => {
    try {
      const there = foundAt(path);
      // Where a folder stands there is no file.
      if (there === undefined || there.isDirectory()) return undefined;
      if (like?.startsWith('git:') === true && snapshots !== undefined) return await snapshots.refOf(path);
      const opened = readRegular(path, [], Number.MAX_SAFE_INTEGER);
      return opened.kind === 'missing' ? undefined : opened.kind === 'file' ? `files/${hashOf(opened.bytes)}` : 'not a regular file';
    } catch {
      return UNSEEN;
    }
  };

  const look = async (to: number): Promise<{ readonly plan: UndoPlan; readonly files: readonly Looked[] }> => {
    const lines = session.lines();
    if (to !== 0 && !lines.some((line) => line.kind === 'turn-start' && line.n === to)) throw new Error(`there is no turn ${String(to)}`);
    const from = standsAt(lines);
    const between = turnsBetween(lines, from, to);
    const forward = new Set(turnsBetween(lines, to, 0));
    const back = between.filter((turn) => !forward.has(turn)).sort((a, b) => a - b);
    const now = session.running && edgesOf(lines).get(from)?.end === undefined ? await snapshots?.glance() : undefined;
    const changed = await changesByTurn(lines, snapshots, between, { folder: session.folder, lines: false, renames: false }, now);
    const all = between.toSorted((a, b) => a - b).flatMap((turn) => (changed.get(turn)?.files ?? []).map((change) => ({ turn, change })));
    const among = new Set(all.map(({ change }) => change.path));
    const hands = new Set(recordedChanges(lines).filter(({ turn }) => between.includes(turn)).map(({ change }) => change.path));

    const putBack = puttingBack(lines, session.folder);
    // Changed by the person in these turns, or between them: a later turn's change of the same file does not take that away.
    const byHand = byHandSince(lines, back);

    // What the hands left in each file in these turns, a member's too; and what else of the session's ran, and when.
    const worked = session.worked();
    const windows = windowsOf(lines);
    const during = (turns: readonly number[]): Between => ({ from: Math.min(...turns.map((turn) => windows.get(turn)?.from ?? 0)), to: Math.max(...turns.map((turn) => windows.get(turn)?.to ?? Infinity)) });
    const wrote = leftByHands(lines, between, worked);
    const roots = rootsOf(session);
    const rootOf = (path: string): string => holderOf(path, roots) ?? session.project;
    /** Folders beside the project that are not there now: nothing is put back into the place of one. */
    const away = new Set(roots.filter((root) => root !== session.project && !stands(root)));
    // Put there by the undo that is now undone itself.
    const before = lines.findLast((line) => line.kind === 'turn-start' || line.kind === 'undo');
    const undone = new Set(before?.kind === 'undo' ? before.restored : []);
    // Changed only in turns that are brought again, and as it was before them: whoever put it so, nothing of anyone's is in it that is not kept.
    const asBefore = (turns: readonly number[]): boolean => turns.every((turn) => forward.has(turn));
    let ran: readonly Run[] | undefined;
    const nameOf = async (path: string, like: string | undefined): Promise<string | undefined> => (otherAt(path, among) === undefined && linkOver(path, roots) === undefined ? nameNow(path, like) : undefined);
    const lastBy = async (step: Step, called: readonly string[], turns: readonly number[], put: PutBack | undefined): Promise<Whose> => {
      const content = await nameOf(step.path, 'files/');
      const left = put === undefined ? content : put.from;
      if (asBefore(turns) || called.some((name) => undone.has(name) || wrote.get(name)?.has(left) === true)) return 'ours';
      const window = during(turns);
      // Put back in part by the person since: its time is that of the putting back.
      const written = step.now === undefined || put !== undefined ? undefined : writtenIn(step.path, window, step.to !== undefined && blobIn(step.now) === blobIn(step.to));
      return whose({ ...(written === undefined ? {} : { written }), names: namesOf(step.path, rootOf(step.path), window), window }, (ran ??= runsIn(worked, Date.now())));
    };

    /**
     * Whose a change was that came between two of the turns taken back: how the one left the file is not how the next found
     * it. Or before the first of them, on a branch begun after the one that is gone to: that branch had begun without it.
     */
    const betweenTurns = (path: string): Whose => {
      const its = all.filter(({ change }) => change.path === path);
      const mine = its.filter(({ turn }) => back.includes(turn));
      const there = its.find(({ turn }) => forward.has(turn));
      const start = there === undefined || mine.length === 0 || mine[0]!.turn < there.turn ? [] : [{ turn: back[0]! - 1, left: there.change.before }];
      const ends = [...start, ...mine.map(({ turn, change }) => ({ turn, left: change.after }))];
      const gaps = mine.slice(1 - start.length).flatMap(({ turn, change }, n): Between[] => {
        const had = ends[n]!;
        // Named by the hands' store the one, by the snapshots' the other: whether they are the same is not known.
        if (had.left === change.before || putBack.between(path, had.left, change.before) || (had.left !== undefined && change.before !== undefined && had.left.startsWith('git:') !== change.before.startsWith('git:'))) return [];
        const passed = [had.turn, ...back.filter((one) => one > had.turn && one <= turn)];
        return passed.slice(1).map((next, at) => ({ from: windows.get(passed[at]!)?.to ?? 0, to: windows.get(next)?.from ?? Infinity }));
      });
      const by = gaps.map((window) => whose({ names: [basename(path)], window }, (ran ??= runsIn(worked, Date.now()))));
      return gaps.length === 0 ? 'ours' : by.every((one) => one === 'others') ? 'others' : 'unclear';
    };

    const files: Looked[] = [];
    for (const [n, step] of planUndo(lines, from, to, all).entries()) {
      if (n % PAUSE_EVERY === PAUSE_EVERY - 1) await setImmediate();
      const other = otherAt(step.path, among);
      // By the name the disk has too, where someone gave it one in another case: the hands may have recorded that.
      const called = other === undefined ? [...new Set([step.path, onDisk(step.path)])] : [step.path];
      const name = await nameOf(step.path, step.now ?? step.to);
      let asLeft = name === step.now;
      // Already as it should be, whoever made it so: nothing to do, and nothing to say.
      if (!asLeft && (await nameOf(step.path, step.to ?? step.now)) === step.to) continue;
      const turns = all.filter(({ change }) => change.path === step.path).map(({ turn }) => turn);
      // Put back by the person since, whole or in part: as it was left here too. But they did that after turns that are brought again.
      const put = asLeft || asBefore(turns) ? undefined : putBack.since(step.path, step.now);
      const restored = put !== undefined && put.states.map((state) => state?.replace(/\+(x|link)$/, '')).includes(await nameOf(step.path, 'files/'));
      if (restored) asLeft = true;
      if (asLeft && called.some((one) => byHand.has(one))) asLeft = false;
      const does = step.to === undefined ? 'remove' : step.now === undefined ? 'recreate' : 'restore';
      const last = asLeft ? await lastBy(step, called, turns, restored ? put : undefined) : undefined;
      const inBetween = last === undefined || last === 'others' ? undefined : betweenTurns(step.path);
      const by = inBetween === undefined || inBetween === 'ours' ? last : inBetween;
      // Of a file the session wrote, something else wrote it after that. One made again takes nothing away: not in doubt.
      const byHands = called.some((one) => hands.has(one));
      const ours = byHands || inBetween === 'others';
      const kept = away.has(rootOf(step.path)) ? ('gone' as const) : !asLeft ? (name === undefined ? ('gone' as const) : ('changed' as const)) : by === 'others' ? (ours ? ('changed' as const) : by) : by === 'unclear' && does === 'remove' && !ours ? by : undefined;
      files.push({
        ...step,
        ...(away.has(rootOf(step.path)) && existsSync(rootOf(step.path)) ? { elsewhere: true as const } : {}),
        ...(name === UNSEEN ? { unseen: true as const } : {}),
        ...(other === undefined ? {} : { other }),
        planned: {
          path: step.path,
          does,
          turns,
          ...(byHands ? {} : { byCommand: true as const }),
          ...(kept === undefined ? {} : { kept }),
          ...(by === 'unclear' && kept === undefined && does !== 'recreate' ? { unsure: true as const } : {}),
        },
      });
    }
    // What is in the place of a file that comes back: one whose name differs in case alone goes when it goes with the rest, and
    // so does a link in the place of its folder; a folder when all that is in it does; one that holds anything else stays.
    const goes = new Set(files.flatMap(({ path, to: ref, planned }) => (ref === undefined && planned.kept === undefined ? [path] : [])));
    for (const [n, file] of files.entries()) {
      if (file.to === undefined || file.planned.kept !== undefined) continue;
      const over = linkOver(file.path, roots);
      const goesToo = over !== undefined ? goes.has(onDisk(over)) : file.other === undefined ? !isFolder(file.path) || !holdsOther(file.path, goes) : goes.has(file.other);
      if (goesToo) continue;
      const { unsure: _, ...planned } = file.planned;
      files[n] = { ...file, planned: { ...planned, kept: 'changed' } };
    }
    files.sort((a, b) => (a.path < b.path ? -1 : 1));
    // Turns without both snapshots: what commands changed in them cannot be put back, and that is said.
    const { members, jobs } = session.working;
    const unseen = between.filter((turn) => changed.get(turn)?.seen !== true).sort((a, b) => a - b);
    const some = between.filter((turn) => (changed.get(turn)?.unseen.length ?? 0) > 0);
    const beside = [...new Set(some.flatMap((turn) => changed.get(turn)!.unseen))];
    const partial: NotWhole | undefined =
      unseen.length > 0
        ? { turns: [...new Set([...unseen, ...some])].sort((a, b) => a - b), why: snapshots === undefined ? 'snapshots are off for this session' : (snapshots.why() ?? 'no snapshots were taken for them') }
        : some.length > 0
          ? { turns: some.sort((a, b) => a - b), why: beside.flatMap((folder) => snapshots?.why(folder) ?? [])[0] ?? 'no snapshots were taken for them', folders: beside }
          : undefined;
    const edges = edgesOf(lines);
    const unkept = new Set<string>();
    for (const turn of snapshots === undefined ? [] : back) {
      const { start, end = turn === from ? now : undefined } = edges.get(turn) ?? {};
      if (start !== undefined && end !== undefined) for (const path of await snapshots!.tooBig(start, end)) unkept.add(path);
    }
    for (const file of files) unkept.delete(file.path);
    const tooBig = [...unkept].sort().flatMap((path) => {
      const bytes = lstatSync(path, { throwIfNoEntry: false })?.size;
      return bytes === undefined ? [] : [{ path, bytes }];
    });
    return {
      plan: { to, from, turns: back, returning: between.filter((turn) => forward.has(turn)).sort((a, b) => a - b), files: files.map((file) => file.planned), ...(session.running ? { running: true as const } : {}), ...(members === 0 ? {} : { members }), ...(jobs.length === 0 ? {} : { jobs }), ...(partial === undefined ? {} : { partial }), ...(tooBig.length === 0 ? {} : { tooBig }) },
      files,
    };
  };

  return {
    plan: async (to) => (await look(to)).plan,
    async apply(to, { force = [], keep = [] }) {
      const { plan, files } = await look(to);
      const roots = rootsOf(session);
      const restored: string[] = [];
      const kept: Undone['kept'][number][] = [];
      const [forced, left] = [new Set(force), new Set(keep)];
      const going: Looked[] = [];
      for (const file of files) {
        const reason = left.has(file.path) ? (file.planned.kept ?? 'asked') : forced.has(file.path) ? undefined : file.planned.kept;
        if (file.elsewhere === true) kept.push({ path: file.path, why: 'something else is in the place of its folder', reason: 'refused' });
        else if (reason === undefined) going.push(file);
        else if (file.unseen === true) kept.push({ path: file.path, why: 'it cannot be looked at', reason: 'refused' });
        else kept.push({ path: file.path, why: WHY[reason], reason });
      }
      // Folders the turns gave a name in another case, by what they are called now: they get their own back, but where a file in them stays.
      const recased = new Set<string>();
      for (const { path, other } of going) for (let [was, is] = [path, other ?? path]; was !== is; [was, is] = [dirname(was), dirname(is)]) if (was !== path) recased.add(asCompared(is));
      for (const { path } of kept) for (let at = dirname(path); at !== dirname(at); at = dirname(at)) recased.delete(asCompared(at));
      // What goes, first: a folder may stand where a file was.
      going.sort((a, b) => Number(a.to !== undefined) - Number(b.to !== undefined));
      for (let at = 0; at < going.length; at += AT_ONCE) {
        const some = going.slice(at, at + AT_ONCE);
        const contents = (await snapshots?.contents(some.flatMap((file) => (file.to?.startsWith('git:') === true ? [file.to] : [])))) ?? new Map<string, Buffer>();
        for (const [n, { path, to: ref, other }] of some.entries()) {
          if (n % PAUSE_EVERY === PAUSE_EVERY - 1) await setImmediate();
          let refused: string | undefined;
          try {
            const content = ref === undefined ? undefined : (contents.get(ref) ?? (existsSync(join(session.folder, ref)) ? readFileSync(join(session.folder, ref)) : undefined));
            const seat = (): string => seatOf(path, (folder) => recased.has(asCompared(folder)));
            refused =
              linkOver(path, roots) !== undefined
                ? LINK_OVER
                : ref === undefined
                  ? removed(path)
                  : content === undefined
                    ? 'its earlier contents are not kept any more'
                    : other !== undefined && foundAt(path)?.isDirectory() === false
                      ? OTHER_CASE
                      : link(ref)
                        ? relinked(seat(), content.toString('utf8'))
                        : await putInPlace(seat(), content, session.places, ref.startsWith('git:') ? exec(ref) : undefined);
          } catch (error) {
            // One that fails is said; the others go back all the same.
            refused = (error as Error).message;
          }
          if (refused === undefined) restored.push(path);
          else kept.push({ path, why: refused, reason: 'refused' });
        }
      }
      restored.sort();
      kept.sort((a, b) => (a.path < b.path ? -1 : 1));
      return { restored, kept, ...(plan.partial === undefined ? {} : { partial: plan.partial }) };
    },
  };
}

/** When each turn ran: from the picture its changes are told from to the one they are told by. */
function windowsOf(lines: readonly Line[]): ReadonlyMap<number, Between> {
  const windows = new Map<number, { from: number; to: number }>();
  for (const line of lines) {
    const time = Date.parse(line.at);
    // The line of a picture is written once it is taken, the first within the turn or after it: what changed since the turn began may be in it or not.
    if (line.kind === 'snapshot' && line.edge === 'start') windows.set(line.turn, { from: Math.min(time - PICTURE_MS, windows.get(line.turn)?.from ?? Infinity), to: windows.get(line.turn)?.to ?? Infinity });
    else if (line.kind === 'turn-start' && !windows.has(line.n)) windows.set(line.n, { from: time, to: Infinity });
    else if (line.kind === 'turn-end' || line.kind === 'snapshot') {
      const window = windows.get(line.kind === 'snapshot' ? line.turn : line.n);
      if (window !== undefined) window.to = time;
    }
  }
  return windows;
}

/** Every content the hands of the session and of its members left a file with, in these turns or while they ran; undefined among them: they took it away. */
function leftByHands(lines: readonly Line[], turns: readonly number[], worked: readonly Worked[]): ReadonlyMap<string, ReadonlySet<string | undefined>> {
  const left = new Map<string, Set<string | undefined>>();
  const add = ({ path, after }: Change): void => void (left.get(path) ?? left.set(path, new Set()).get(path)!).add(after);
  for (const { turn, change } of recordedChanges(lines)) if (turns.includes(turn)) add(change);
  for (const { lines: its, session: member } of worked) if (member !== undefined) for (const { change } of recordedChanges(its)) add(change);
  return left;
}

/** Whether a folder stands there, or a link; of what cannot be looked at, not. */
function isFolder(path: string): boolean {
  try {
    return lstatSync(path).isDirectory();
  } catch {
    return false;
  }
}
function isLink(path: string): boolean {
  try {
    return lstatSync(path).isSymbolicLink();
  } catch {
    return false;
  }
}
/** What the system puts in a folder somebody looked at. */
const BY_THE_SYSTEM: ReadonlySet<string> = new Set(['.DS_Store', 'Thumbs.db']);
/** Whether there is a file in a folder besides these; one that cannot be read is taken to have one. */
function holdsOther(folder: string, these: ReadonlySet<string>): boolean {
  try {
    return readdirSync(folder, { withFileTypes: true }).some((entry) => {
      const path = join(folder, entry.name);
      return entry.isDirectory() ? holdsOther(path, these) : !these.has(path) && !BY_THE_SYSTEM.has(entry.name);
    });
  } catch {
    return true;
  }
}
/** Makes room for a file: a folder without files in it goes from its place. Why there is none, when there is not. */
function room(path: string): string | undefined {
  const away = (folder: string): void => {
    for (const entry of readdirSync(folder, { withFileTypes: true })) {
      if (entry.isDirectory()) away(join(folder, entry.name));
      else if (BY_THE_SYSTEM.has(entry.name)) rmSync(join(folder, entry.name), { force: true });
    }
    // Only an empty one goes this way: a file that came in the meantime stays.
    rmdirSync(folder);
  };
  try {
    for (let at = dirname(path); at !== dirname(at); at = dirname(at)) {
      const there = statSync(at, { throwIfNoEntry: false });
      if (there?.isDirectory() === true) break;
      if (there !== undefined) return 'a file is in the place of its folder';
    }
    if (!isFolder(path)) return undefined;
    if (holdsOther(path, new Set())) return 'a folder with other files in it is in its place';
    away(path);
    return undefined;
  } catch (error) {
    return (error as Error).message;
  }
}

/**
 * Where a file of this name goes: into the folders there are, and over the file there is, by the names the disk has for
 * them. A folder called so but for the case is given the name asked for when it is `free` to be: when nothing else is in it.
 */
function seatOf(path: string, free: (folder: string) => boolean = (folder) => !holdsOther(folder, new Set())): string {
  for (;;) {
    const has = onDisk(path);
    const [now, asked] = [dirname(has).split(sep), dirname(path).split(sep)];
    const at = now.findIndex((name, n) => !sameLetters(name, asked[n] ?? name));
    if (at < 0) return has;
    const [folder, wanted] = [now.slice(0, at + 1).join(sep), [...now.slice(0, at), asked[at]].join(sep)];
    if (!free(folder)) return has;
    try {
      renameSync(folder, wanted);
    } catch {
      return has;
    }
    if (onDisk(wanted) !== wanted) return onDisk(path);
  }
}

/** A file put as it was; why not, when it cannot be. `runs`: whether it can be run, when that is known; else as it is now. */
export async function putInPlace(asked: string, content: Buffer, places: Lock['places'], runs?: boolean): Promise<string | undefined> {
  const path = seatOf(asked);
  const none = room(path);
  if (none !== undefined) return none;
  const opened = readRegular(path, [], Number.MAX_SAFE_INTEGER);
  // A link in its place goes: the file is put back beside it and renamed over it, never written through it.
  const was = opened.kind === 'file' ? opened.mode : undefined;
  const mode = runs === undefined ? was : runs ? (was ?? 0o644) | 0o111 : was === undefined ? undefined : was & ~0o111;
  const asIs: Confinement = { kind: 'none', working: false, wrap: (argv) => [...argv] };
  return writeReplacing(path, content, { confinement: asIs, within: places, ...(mode === undefined ? {} : { mode }) });
}

/** A file taken away; why not, when it cannot be: Windows takes away none that a program has open, and in a folder of another account nothing goes. */
export function removed(path: string): string | undefined {
  try {
    rmSync(path, { force: true });
    return undefined;
  } catch (error) {
    return (error as Error).message;
  }
}

/** A link put back where it was; why not, when it cannot be. */
export function relinked(asked: string, target: string): string | undefined {
  const path = seatOf(asked);
  const none = room(path);
  if (none !== undefined) return none;
  try {
    rmSync(path, { force: true });
    symlinkSync(target, path);
    return undefined;
  } catch (error) {
    return (error as Error).message;
  }
}
