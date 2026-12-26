/**
 * A copy of the project for a session to work in: a checkout of its own from the same
 * repository (`git worktree`), so two sessions in one project do not stand in each other's way. It lives in sccode's
 * home (`copies/<id>/`), not in the project, and is made only when the person asks.
 *
 * What is done in it stays in it until the person brings it to the project: as changes not committed, file by file, all
 * of them or none; or as a branch. A copy is taken away when the person says so, never with work in it that was not
 * brought over unless they said that too; one nothing was ever done in is taken away by itself.
 */

import { randomBytes } from 'node:crypto';
import { chmodSync, copyFileSync, existsSync, lstatSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, readlinkSync, renameSync, rmdirSync, rmSync, statSync, symlinkSync, utimesSync, writeFileSync, type Stats } from 'node:fs';
import { tmpdir } from 'node:os';
import { basename, dirname, join, relative, resolve, sep } from 'node:path';

import type { Line, SessionFact } from '@sccode/home/format';
import { linksIn, linkText, nestedOf, passingBy, renameOver, STAGED, type Home } from '@sccode/home/store';
import { inside, real } from '@sccode/hands';

import { standingTurns } from './byhand.ts';
import { foundAt } from './fileside.ts';
import { LOOK, LOOK_ENV, oneAtATime, oneThread, passingOver } from './gitlook.ts';
import { onlyHere, REMADE, unlinked, type OnlyHere } from './onlyhere.ts';
import type { Unknown } from './programs.ts';
import type { Ran, Run } from './repository.ts';

export interface Copy {
  readonly id: string;
  /** Where its sessions work: the project's folder in the checkout. */
  readonly project: string;
  /** The checkout; the same folder, unless the project is a folder inside its repository. */
  readonly folder: string;
  /** The project it is a copy of, and the folder of that repository. */
  readonly of: string;
  readonly top: string;
  readonly branch: string;
  /** The commit it began from. */
  readonly base: string;
  readonly made: string;
  /** Git's own folders for it: this checkout's, and the one the project shares with it. */
  readonly git: { readonly dir: string; readonly common: string };
  /** What the project has and a checkout has not, as git ignores it (the first of them; `more`: how many besides), and how many files were changed and not committed. */
  readonly left: readonly string[];
  readonly more?: number;
  readonly waiting?: number;
  /** As it was when its changes were last brought to the project, and when it was last kept as a branch the person named. `seen`: how a look sees that, where the repository names filters, which a look does not run. */
  readonly brought?: { readonly tree: string; readonly seen?: string; readonly at: string };
  readonly kept?: { readonly tree: string; readonly at: string };
}

export interface CopyFile {
  readonly path: string;
  /** `merged`: the project's own changes of it stay beside these. */
  readonly how: 'new' | 'changed' | 'deleted' | 'merged';
}
/** A copy as it stands. */
export interface CopyView {
  readonly project: string;
  readonly of: string;
  readonly branch: string;
  readonly made: string;
  readonly left: readonly string[];
  readonly more?: number;
  readonly waiting?: number;
  /** False: its folder is gone. */
  readonly there: boolean;
  /** The files changed in it (the first two hundred of `count`), and the commits only it has. */
  readonly files: readonly CopyFile[];
  readonly count: number;
  readonly commits: number;
  /** Some of it is in no commit. */
  readonly uncommitted?: true;
  /** All of it is in the project's files already; on the branch the person named. */
  readonly brought?: true;
  readonly kept?: true;
}

/** `work`: it holds what was not brought over. `conflicts`: the project's own changes meet these. `held`: another program has something of it open. `programs`: as for the acts on a repository (`NotDone`). */
export type CopyWhy = 'repository' | 'commit' | 'git' | 'gone' | 'nothing' | 'conflicts' | 'name' | 'taken' | 'work' | 'running' | 'busy' | 'held' | 'programs';
export interface CopyDone {
  readonly ok: boolean;
  readonly why?: CopyWhy;
  /** What git or a hook wrote. */
  readonly said?: string;
  /** Made: where to work. */
  readonly project?: string;
  readonly files?: readonly CopyFile[];
  /** What git ignores and only the copy has: not brought over, and gone once it is taken away. */
  readonly only?: OnlyHere;
  /** The files in the way. */
  readonly paths?: readonly string[];
  /** The branch it is on now, or one left standing for the commits only it has. */
  readonly branch?: string;
  readonly unknown?: Unknown;
}

export interface Copies {
  make(project: string): Promise<CopyDone>;
  look(copy: Copy): Promise<CopyView>;
  /** Its changes into the project's files, not committed: all, or none and why. */
  bring(copy: Copy): Promise<CopyDone>;
  /** Its work as a branch of this name; what is not committed is committed first, with these words. */
  branchOff(copy: Copy, name: string, message: string): Promise<CopyDone>;
  /** What git ignores and the project has not, or not so; undefined: nothing. `ms`: how long it may take. */
  only(copy: Copy, ms?: number): Promise<OnlyHere | undefined>;
  remove(copy: Copy, force?: boolean): Promise<CopyDone>;
  /** Nothing was ever done in it: it is as it was made. */
  untouched(copy: Copy): Promise<boolean>;
}

const ID = /^\d{4}-[0-9a-f]{4}$/;
const NOTE = 'copy.json';
/** Where its folder stands while it is deleted. */
const ASIDE = '.removed';
/** Every folder in this one can be read and written by the person from here on; links are not followed. */
function opened(folder: string): void {
  chmodSync(folder, 0o700);
  for (const one of readdirSync(folder, { withFileTypes: true })) if (one.isDirectory()) opened(join(folder, one.name));
}
const MOST_LEFT = 12;
const MOST_FILES = 200;
/** How long what git ignores is looked through before a copy goes. */
const ONLY_MS = 8000;
/** How long one look at a copy may take, when nobody pressed anything. */
const LOOK_MS = 60_000;

const placeOf = (home: Home): string => join(real(home.root), 'copies');
/** The copy a folder is, or is in; also when the folder itself is gone. */
export function copyAt(home: Home, project: string): Copy | undefined {
  const [id = ''] = relative(placeOf(home), real(project)).split(sep);
  return ID.test(id) ? noted(home, id) : undefined;
}
function noted(home: Home, id: string): Copy | undefined {
  try {
    // What the agent runs cannot write this: the home is a wall, and only the checkout beside it is the project.
    return { ...(JSON.parse(readFileSync(join(placeOf(home), id, NOTE), 'utf8')) as Copy), id };
  } catch {
    return undefined;
  }
}
export function copiesIn(home: Home): Copy[] {
  const folder = placeOf(home);
  if (!existsSync(folder)) return [];
  return readdirSync(folder).filter((name) => ID.test(name)).sort().flatMap((id) => noted(home, id) ?? []);
}
function note(home: Home, copy: Copy): void {
  const file = join(placeOf(home), copy.id, NOTE);
  writeFileSync(`${file}.partial`, `${JSON.stringify(copy, null, 2)}\n`, { flush: true });
  renameOver(`${file}.partial`, file);
}

/** What a session's first line keeps of the copy it works in: what the model is told of it, and what it belongs to once the copy is gone. */
export const copyFact = ({ of, branch, base, left, more, waiting }: Copy): NonNullable<SessionFact['copy']> => ({ of, branch, base, ...(left.length === 0 ? {} : { left }), ...(more === undefined ? {} : { more }), ...(waiting === undefined ? {} : { waiting }) });

/**
 * Of the project's repository, what git writes when something is committed in the copy: it is outside the copy, so the
 * lock is told. Not its settings nor its hooks.
 */
export const gitsPlaces = ({ git: { dir, common } }: Copy): string[] => [dir, ...['objects', 'refs', 'logs'].map((name) => join(common, name))];

/** What happened to a copy, in the record of a session in it (`set`, `what: "copy"`), or of one that goes on from there in the project. */
export interface CopyNote {
  readonly state: 'brought' | 'removed';
  /** What was done in it is in the project's files, this many of them; on this branch; or something of it is in neither. */
  readonly files?: number;
  readonly branch?: string;
  readonly lost?: true;
  /** Where the copy was, for a session that never worked in it. */
  readonly folder?: string;
}
export const lastNote = (lines: readonly Line[]): CopyNote | undefined => {
  const last = lines.findLast((line) => line.kind === 'set' && line.what === 'copy');
  return last?.kind === 'set' ? (last.to as CopyNote) : undefined;
};
const NEWS = 'The project\'s copy: ';
/** What the model is told of it before its next question, once. */
export function copyNews(lines: readonly Line[], project: string): string | undefined {
  const at = lines.findLastIndex((line) => line.kind === 'set' && line.what === 'copy');
  if (at < 0) return undefined;
  const branch = standingTurns(lines);
  let turn = 0;
  for (const line of lines) {
    if (line.kind === 'turn-start') turn = line.n;
    else if (line.kind === 'undo') turn = line.to;
    else if (line.kind === 'said' && line.who === 'app' && line.line > lines[at]!.line && branch.has(turn) && line.text?.includes(NEWS) === true) return undefined;
  }
  const { state, branch: name, files, lost, folder } = lastNote(lines)!;
  const over = [
    ...(files === undefined ? [] : [`the person brought its changes to the project, not committed (${String(files)} ${files === 1 ? 'file' : 'files'})`]),
    ...(name === undefined ? [] : [`the person made its work the branch ${name} of the project`]),
    ...(lost === true ? ['not all that was done in it is in the project'] : []),
  ].join('; ');
  return state === 'brought' ? `${NEWS}${over}. Work here goes on in the copy.` : `${NEWS}until now this conversation worked in ${folder ?? 'a copy of the project'}, which has been taken away${over === '' ? '' : `; ${over}`}. It goes on in ${project}.`;
}

interface Entry {
  readonly mode: string;
  readonly blob: string;
}
interface Changed {
  readonly path: string;
  readonly was?: Entry;
  readonly now?: Entry;
}
const LINK = '120000';
const isFile = (entry: Entry | undefined): entry is Entry => entry !== undefined && entry.mode.startsWith('100');
/** On Windows a file does not say whether it can be run. */
const modeOf = ({ mode }: Entry): string => (process.platform === 'win32' && mode !== LINK ? '' : mode);
const same = (one: Entry | undefined, two: Entry | undefined): boolean => (one === undefined || two === undefined ? one === two : one.blob === two.blob && modeOf(one) === modeOf(two));
const listed = (out: Buffer): string[] => out.toString('utf8').split('\0').filter((one) => one !== '');
const words = (ran: Ran): string => ran.out.toString('utf8').trim();

/** What is being done to the list of copies of a repository, by its folder. */
const turns = new Map<string, Promise<unknown>>();

/**
 * One at a time for a repository: git reads the notes of its other copies as it makes one, and fails on one whose notes
 * are half written ("failed to read .git/worktrees/shop1/commondir"; 1 of 320 made four at a time).
 */
function inTurn<T>(top: string, work: () => Promise<T>): Promise<T> {
  const mine = (turns.get(top) ?? Promise.resolve()).then(work, work);
  const over = mine.then(() => undefined, () => undefined).then(() => {
    if (turns.get(top) === over) turns.delete(top);
  });
  turns.set(top, over);
  return mine;
}

export function copies({ home, run, now = () => new Date(), platform = process.platform }: { readonly home: Home; /** The person's git, as `repository.ts` runs it. */ readonly run: Run; readonly now?: () => Date; readonly platform?: NodeJS.Platform }): Copies {
  interface More {
    readonly timeout?: number;
    readonly input?: string | Buffer;
    readonly env?: Readonly<Record<string, string>>;
  }
  type Runs = (cwd: string, args: readonly string[], more?: More) => Promise<Ran>;
  /** As the person's terminal runs it, for what they pressed (`programs.ts`). */
  const git: Runs = (cwd, args, more = {}) => run(cwd, 'git', ['-c', 'core.quotePath=false', ...args], more);
  /** Asked, not told, and no program of the repository is run (`gitlook.ts`). */
  const ask: Runs = (cwd, args, more = {}) => run(cwd, 'git', [...LOOK, ...oneThread(cwd), ...args], { ...more, env: { ...LOOK_ENV, ...more.env } });
  /** The same for what reads the files of a folder: their filters are the person's own or none. `others`: the repository names some, so a file may not be what git keeps of it. */
  const reading = async (cwd: string, timeout?: number): Promise<{ readonly reads: Runs; readonly others: boolean }> => {
    const { args: over } = await passingOver((args) => ask(cwd, args));
    return { reads: (at, args, more) => ask(at, [...over, ...args], { ...(timeout === undefined ? {} : { timeout }), ...more }), others: over.length > 0 };
  };
  const failed = (ran: Ran): CopyDone => ({ ok: false, why: 'git', said: ran.said });
  const must = async (cwd: string, args: readonly string[], more?: More, by = git): Promise<Ran> => {
    const ran = await by(cwd, args, more);
    if (ran.code !== 0) throw new Error(ran.said === '' ? `git ${args[0] ?? ''} failed` : ran.said);
    return ran;
  };
  const headOf = async (cwd: string): Promise<string | undefined> => {
    const ran = await ask(cwd, ['rev-parse', '--verify', '--quiet', 'HEAD^{commit}']);
    return ran.code === 0 ? words(ran) : undefined;
  };

  /** The files as they are in the copy now, as one of git's trees; its own index is not touched. `reads`: how git is asked what is in them. */
  const treeOf = async (copy: Copy, reads: Runs): Promise<string> => {
    const file = join(copy.git.dir, `sccode-tree-${String(process.pid)}-${randomBytes(4).toString('hex')}`);
    const env = { GIT_INDEX_FILE: file };
    try {
      const own = join(copy.git.dir, 'index');
      // A link in its place may lead anywhere.
      if (lstatSync(own, { throwIfNoEntry: false })?.isFile() === true) {
        copyFileSync(own, file);
        const { atime, mtime } = statSync(own);
        utimesSync(file, atime, mtime);
      }
      const nested = nestedOf(copy.folder, linksIn((await must(copy.folder, STAGED, { env }, ask)).out.toString('utf8')));
      await must(copy.folder, ['-c', 'core.fsmonitor=false', 'add', '-A', '--', '.', ...passingBy(nested)], { env }, reads);
      // Which commit each inner repository is at: written without looking into it.
      if (nested.length > 0) await must(copy.folder, ['update-index', '-z', '--stdin'], { env, input: nested.join('\0') }, reads);
      return words(await must(copy.folder, ['write-tree'], { env }, reads));
    } finally {
      for (const name of [file, `${file}.lock`]) rmSync(name, { force: true });
    }
  };
  const between = async (cwd: string, from: string, to: string): Promise<Changed[]> => {
    const fields = listed((await must(cwd, ['diff-tree', '-r', '-z', '--no-renames', '--no-commit-id', from, to], {}, ask)).out);
    const found: Changed[] = [];
    for (let at = 0; at + 1 < fields.length; at += 2) {
      const [wasMode = '', nowMode = '', wasBlob = '', nowBlob = ''] = fields[at]!.slice(1).split(' ');
      found.push({ path: fields[at + 1]!, ...(/^0+$/.test(wasMode) ? {} : { was: { mode: wasMode, blob: wasBlob } }), ...(/^0+$/.test(nowMode) ? {} : { now: { mode: nowMode, blob: nowBlob } }) });
    }
    return found;
  };
  /**
   * What was done in it: since the commit it began from, or since a later one that it and the project both have (it took
   * in what the project committed, or the project its branch). Another branch checked out in the project changes nothing.
   */
  const doneIn = async (copy: Copy, reads: Runs): Promise<{ readonly tree: string; readonly files: Changed[]; readonly commits: number }> => {
    const [tree, own, theirs] = await Promise.all([treeOf(copy, reads), headOf(copy.folder), headOf(copy.top)]);
    const shared = own === undefined || theirs === undefined ? '' : words(await ask(copy.folder, ['merge-base', own, theirs]));
    const since = shared !== '' && (await ask(copy.folder, ['merge-base', '--is-ancestor', copy.base, shared])).code === 0 ? shared : copy.base;
    const [files, commits] = await Promise.all([between(copy.folder, since, tree), ask(copy.folder, ['rev-list', '--count', 'HEAD', `^${copy.base}`, ...(theirs === undefined ? [] : [`^${theirs}`]), '--'])]);
    return { tree, files, commits: Number(words(commits)) || 0 };
  };
  const said = (files: readonly Changed[]): CopyFile[] => files.map(({ path, was, now: is }) => ({ path, how: was === undefined ? 'new' : is === undefined ? 'deleted' : 'changed' }));

  /** Files of a folder as git names their contents; `folder` where one of them is a folder. */
  const standing = async (top: string, paths: readonly string[]): Promise<Map<string, Entry | 'folder'>> => {
    const found = new Map<string, Entry | 'folder'>();
    const files: { readonly path: string; readonly mode: string }[] = [];
    for (const path of paths) {
      const its = foundAt(join(top, path));
      if (its === undefined) continue;
      if (its.isSymbolicLink()) found.set(path, { mode: LINK, blob: words(await must(top, ['hash-object', '--stdin'], { input: linkText(join(top, path)) })) });
      else if (its.isFile()) files.push({ path, mode: runs(its) ? '100755' : '100644' });
      else found.set(path, 'folder');
    }
    const odd = files.filter(({ path }) => /[\n"]/.test(path));
    const plain = files.filter((one) => !odd.includes(one));
    if (plain.length > 0) {
      const blobs = words(await must(top, ['hash-object', '--stdin-paths'], { input: `${plain.map(({ path }) => path).join('\n')}\n` })).split('\n');
      plain.forEach(({ path, mode }, at) => found.set(path, { mode, blob: blobs[at]! }));
    }
    for (const { path, mode } of odd) found.set(path, { mode, blob: words(await must(top, ['hash-object', '--', path])) });
    return found;
  };
  const runs = (its: Stats): boolean => process.platform !== 'win32' && (its.mode & 0o111) !== 0;

  /** One file changed on both sides since `base`: both changes in it, or undefined where they meet. */
  const together = async (copy: Copy, path: string, base: Entry): Promise<Buffer | undefined> => {
    const dir = mkdtempSync(join(tmpdir(), 'sccode-merge-'));
    try {
      // As this file's text stands in the project, line ends and all.
      const from = await must(copy.top, ['cat-file', '--filters', `--path=${path}`, base.blob]);
      writeFileSync(join(dir, 'base'), from.out);
      copyFileSync(join(copy.top, path), join(dir, 'ours'));
      copyFileSync(join(copy.folder, path), join(dir, 'theirs'));
      const ran = await git(dir, ['merge-file', '-p', 'ours', 'base', 'theirs']);
      return ran.code === 0 ? ran.out : undefined;
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  };

  /** Puts files of the copy into the project; when one cannot be, all are as they were. */
  const put = (copy: Copy, work: readonly { readonly change: Changed; readonly text?: Buffer }[]): void => {
    const back: (() => void)[] = [];
    const top = real(copy.top);
    try {
      // What goes, first: a folder may stand where a file was.
      for (const { change: { path, was, now: is }, text } of [...work].sort((a, b) => Number(a.change.now !== undefined) - Number(b.change.now !== undefined))) {
        const [to, from] = [join(top, path), join(copy.folder, path)];
        if (!inside(real(dirname(to)), top)) throw new Error(`${path} would be written outside the project`);
        const had = lstatSync(to, { throwIfNoEntry: false });
        const before = had === undefined ? undefined : had.isSymbolicLink() ? { link: readlinkSync(to) } : { bytes: readFileSync(to), mode: had.mode };
        /** The first of the folders made for it. */
        let made: string | undefined;
        back.push(() => {
          rmSync(to, { force: true });
          if (before === undefined) {
            // A file may have stood where they are.
            if (made !== undefined) for (let folder = dirname(to); inside(folder, made); folder = dirname(folder)) rmdirSync(folder);
            return;
          }
          mkdirSync(dirname(to), { recursive: true });
          if ('link' in before) symlinkSync(before.link!, to);
          else {
            writeFileSync(to, before.bytes);
            chmodSync(to, before.mode);
          }
        });
        if (is === undefined) {
          rmSync(to, { force: true });
          for (let folder = dirname(to); folder !== top; folder = dirname(folder)) {
            try {
              rmdirSync(folder);
            } catch {
              break;
            }
          }
          continue;
        }
        made = mkdirSync(dirname(to), { recursive: true });
        if (is.mode === LINK) {
          rmSync(to, { force: true });
          symlinkSync(readlinkSync(from), to);
          continue;
        }
        if (had?.isSymbolicLink() === true) rmSync(to);
        writeFileSync(to, text ?? readFileSync(from));
        if (process.platform !== 'win32' && is.mode !== was?.mode) chmodSync(to, is.mode === '100755' ? (lstatSync(to).mode | 0o111) & 0o777 : lstatSync(to).mode & 0o666);
      }
    } catch (error) {
      for (const one of back.reverse()) {
        try {
          one();
        } catch {
          // What stopped it stops this too (open in a program on Windows, a folder of another account): that file was not touched. The others go back.
        }
      }
      throw error;
    }
  };

  const lookNow = async (copy: Copy): Promise<CopyView> => {
    const { project, of, branch, made, left, more, waiting } = copy;
    const plain = { project, of, branch, made, left, ...(more === undefined ? {} : { more }), ...(waiting === undefined ? {} : { waiting }) };
    if (!existsSync(copy.folder)) return { ...plain, there: false, files: [], count: 0, commits: 0 };
    if (!existsSync(copy.git.dir)) throw new Error(`the repository of this copy is not at ${copy.top} any more`);
    const { reads } = await reading(copy.folder, LOOK_MS);
    const [{ tree, files, commits }, status, head] = await Promise.all([
      doneIn(copy, reads),
      reads(copy.folder, ['status', '--porcelain', '-z', '--ignore-submodules=dirty']),
      ask(copy.folder, ['symbolic-ref', '--quiet', '--short', 'HEAD']),
    ]);
    return {
      ...plain,
      ...(head.code === 0 ? { branch: words(head) } : {}),
      there: true,
      files: said(files).slice(0, MOST_FILES),
      count: files.length,
      commits,
      ...(status.out.length === 0 ? {} : { uncommitted: true as const }),
      ...(copy.brought !== undefined && (copy.brought.seen ?? copy.brought.tree) === tree ? { brought: true as const } : {}),
      ...(copy.kept?.tree === tree ? { kept: true as const } : {}),
    };
  };

  const its: Copies = {
    async make(asked) {
      // Of a copy: another of the same project.
      const project = real(copyAt(home, asked)?.of ?? asked);
      const found = await ask(project, ['rev-parse', '--show-toplevel', '--show-prefix']);
      if (found.code !== 0) return { ok: false, why: 'repository' };
      const [shown = '', prefix = ''] = found.out.toString('utf8').split('\n');
      const top = real(shown);
      const base = await headOf(top);
      if (base === undefined) return { ok: false, why: 'commit' };
      const day = now().toISOString().slice(5, 10).replace('-', '');
      let id = '';
      do id = `${day}-${randomBytes(2).toString('hex')}`;
      while (existsSync(join(placeOf(home), id)) || (await ask(top, ['show-ref', '--verify', '--quiet', `refs/heads/sccode/${id}`])).code === 0);
      const [folder, branch] = [join(placeOf(home), id, basename(top)), `sccode/${id}`];
      const clear = (): void => rmSync(join(placeOf(home), id), { recursive: true, force: true });
      mkdirSync(dirname(folder), { recursive: true });
      const made = await inTurn(top, () => git(top, ['worktree', 'add', '--quiet', '-b', branch, folder, base]));
      if (made.code !== 0) {
        clear();
        return failed(made);
      }
      try {
        const [dir = '', common = ''] = words(await must(folder, ['rev-parse', '--absolute-git-dir', '--git-common-dir'], {}, ask)).split('\n');
        const { reads, others } = await reading(top);
        // Git reads a file as young as the index again to be sure of it, and without the filter it was written by it would look changed. Nobody has worked here yet: the index is a second younger.
        if (others) utimesSync(join(real(dir), 'index'), new Date(), new Date((Math.floor(Date.now() / 1000) + 1) * 1000));
        const [ignored, waiting, inner] = await Promise.all([
          must(top, ['ls-files', '-z', '--others', '--ignored', '--exclude-standard', '--directory'], {}, ask),
          must(top, ['status', '--porcelain', '-z', '--no-renames', '--ignore-submodules=dirty'], {}, reads),
          // Repositories in it are not checked out with it either.
          existsSync(join(top, '.gitmodules')) ? ask(top, ['config', '-z', '--file', '.gitmodules', '--get-regexp', '\\.path$']) : undefined,
        ]);
        const left = [...(inner === undefined ? [] : listed(inner.out).map((line) => `${line.slice(line.indexOf('\n') + 1)}/`)), ...listed(ignored.out).filter((path) => !['.DS_Store', 'Thumbs.db'].includes(basename(path)))];
        const count = listed(waiting.out).length;
        const inside = join(folder, prefix);
        // A folder of the repository in which nothing is committed yet is not in a checkout.
        mkdirSync(inside, { recursive: true });
        const copy: Copy = {
          id,
          project: real(inside),
          folder: real(folder),
          of: project,
          top,
          branch,
          base,
          made: now().toISOString(),
          git: { dir: real(dir), common: real(resolve(folder, common)) },
          left: left.slice(0, MOST_LEFT),
          ...(left.length > MOST_LEFT ? { more: left.length - MOST_LEFT } : {}),
          ...(count === 0 ? {} : { waiting: count }),
        };
        note(home, copy);
        return { ok: true, project: copy.project, branch };
      } catch (error) {
        await inTurn(top, () => ask(top, ['worktree', 'remove', '--force', folder]));
        await ask(top, ['branch', '-D', branch]);
        clear();
        throw error;
      }
    },

    look: (copy) => oneAtATime(`copy:${copy.folder}`, () => lookNow(copy)),

    async bring(copy) {
      if (!existsSync(copy.folder) || !existsSync(copy.top)) return { ok: false, why: 'gone' };
      const { tree, files } = await doneIn(copy, git);
      if (files.length === 0) return { ok: false, why: 'nothing' };
      const before = copy.brought !== undefined ? new Map((await between(copy.folder, copy.brought.tree, tree)).map((one) => [one.path, one.was] as const)) : undefined;
      /** The file as it was brought last time: what is in the project if nobody touched it since. */
      const last = ({ path, now: is }: Changed): Entry | undefined | null => (before === undefined ? null : before.has(path) ? before.get(path) : is);
      /** A file of the project as it was looked at: saved since, it is another. */
      const mark = (path: string): string => {
        const own = foundAt(join(copy.top, path));
        return own === undefined ? '' : [own.ino, own.size, own.mtimeMs].join(':');
      };
      const looked = new Map(files.map(({ path }) => [path, mark(path)] as const));
      const ours = await standing(copy.top, files.map(({ path }) => path));
      const work: { readonly change: Changed; readonly text?: Buffer }[] = [];
      const met: string[] = [];
      for (const change of files) {
        const { path, was, now: is } = change;
        const own = ours.get(path);
        // Gone in the copy, and a folder in its place in the project: no file is there either.
        if (own === 'folder' && is === undefined && was?.mode !== '160000') continue;
        if (own === 'folder' || is?.mode === '160000' || was?.mode === '160000') {
          met.push(path);
          continue;
        }
        const earlier = last(change);
        // There already; or the same as was brought last time, and the person has gone on from it since.
        if (same(own, is) || (earlier !== null && same(earlier, is) && !same(own, was))) continue;
        if (same(own, was) || (earlier !== null && same(own, earlier))) work.push({ change });
        else {
          const base = earlier ?? was;
          const text = isFile(own) && isFile(is) && isFile(base) ? await together(copy, path, base) : undefined;
          if (text === undefined) met.push(path);
          else work.push({ change, text });
        }
      }
      // Written while this was worked out: what is there now is in none of it.
      if (met.length === 0) met.push(...work.map(({ change }) => change.path).filter((path) => mark(path) !== looked.get(path)));
      if (met.length > 0) return { ok: false, why: 'conflicts', paths: met };
      try {
        put(copy, work);
      } catch (error) {
        return { ok: false, why: 'git', said: error instanceof Error ? error.message : String(error) };
      }
      const { reads, others } = await reading(copy.folder);
      note(home, { ...copy, brought: { tree, ...(others ? { seen: await treeOf(copy, reads) } : {}), at: now().toISOString() } });
      return { ok: true, files: said(work.map(({ change }) => change)).map((file, at) => (work[at]!.text === undefined ? file : { ...file, how: 'merged' })) };
    },

    async branchOff(copy, name, message) {
      if (!existsSync(copy.folder) || !existsSync(copy.git.dir)) return { ok: false, why: 'gone' };
      if (name.startsWith('@') || (await ask(copy.folder, ['check-ref-format', '--branch', name])).code !== 0) return { ok: false, why: 'name' };
      const on = words(await ask(copy.folder, ['symbolic-ref', '--quiet', '--short', 'HEAD']));
      if (name !== on && (await ask(copy.folder, ['show-ref', '--verify', '--quiet', `refs/heads/${name}`])).code === 0) return { ok: false, why: 'taken' };
      if ((await git(copy.folder, ['status', '--porcelain', '-z'])).out.length > 0) {
        await must(copy.folder, ['add', '-A']);
        const ran = await git(copy.folder, ['commit', '-F', '-'], { input: message });
        if (ran.code !== 0) return failed(ran);
      } else if ((await headOf(copy.folder)) === copy.base) return { ok: false, why: 'nothing' };
      // Its own branch gets the name; on another, which is somebody's, a new one is made beside it.
      const ran = name === on ? undefined : await git(copy.folder, on === copy.branch ? ['branch', '-m', name] : ['branch', name]);
      if (ran !== undefined && ran.code !== 0) return failed(ran);
      note(home, { ...copy, branch: name, kept: { tree: words(await must(copy.folder, ['rev-parse', 'HEAD^{tree}'], {}, ask)), at: now().toISOString() } });
      return { ok: true, branch: name };
    },

    async only(copy, ms = ONLY_MS) {
      if (!existsSync(copy.folder)) return undefined;
      const until = Date.now() + ms;
      const ran = await ask(copy.folder, ['ls-files', '-z', '--others', '--ignored', '--exclude-standard', '--directory'], { timeout: Math.max(1, ms) }).catch(() => undefined);
      return ran?.code === 0 ? onlyHere(copy.folder, copy.top, listed(ran.out), until, MOST_LEFT) : { paths: [], unsure: true };
    },

    /** Also done by itself, to one never used: no hook of the repository is run for it. */
    async remove(copy, force = false) {
      const [there, repository] = [existsSync(copy.folder), existsSync(copy.git.common)];
      let kept: string | undefined;
      let brought = false;
      if (there && !force) {
        // Its repository is gone: what it holds cannot be told from what it began with.
        if (!repository || !existsSync(copy.git.dir)) return { ok: false, why: 'work' };
        const view = await its.look(copy);
        brought = view.brought === true;
        if (!brought && view.kept !== true && (view.count > 0 || view.commits > 0)) return { ok: false, why: 'work', files: view.files };
      }
      // Moved aside first, which goes as a whole or not at all: where another program has a file of it open (Windows), it
      // stays a copy. git would take out what it can, and forget the rest.
      const aside = join(placeOf(home), copy.id, ASIDE);
      if (there) {
        try {
          renameSync(copy.folder, aside);
        } catch {
          return { ok: false, why: 'held' };
        }
        if (platform === 'win32') await unlinked(aside);
      }
      if (repository && existsSync(copy.top)) {
        if (inside(copy.git.dir, join(copy.git.common, 'worktrees'))) rmSync(copy.git.dir, { recursive: true, force: true });
        // The branch it was made with goes too, unless it holds commits nothing else does, or the person named it.
        if (copy.kept === undefined) {
          const only = await ask(copy.top, ['rev-list', '--count', copy.branch, '--not', 'HEAD', `--exclude=${copy.branch}`, '--branches', '--remotes', '--tags', '--']);
          if (only.code === 0) {
            if (words(only) === '0' || brought) await ask(copy.top, ['branch', '-D', copy.branch]);
            else kept = copy.branch;
          }
        }
      }
      const whole = join(placeOf(home), copy.id);
      const clear = (): void => rmSync(whole, { recursive: true, force: true, maxRetries: 3, retryDelay: 200 });
      try {
        clear();
      } catch (error) {
        // A folder in it that nothing may be taken out of, as some package stores write theirs.
        if (platform === 'win32') throw error;
        opened(whole);
        clear();
      }
      return { ok: true, ...(kept === undefined ? {} : { branch: kept }) };
    },

    async untouched(copy) {
      if (!existsSync(copy.folder)) return true;
      if (!existsSync(copy.git.dir) || !existsSync(copy.top)) return false;
      const { reads } = await reading(copy.folder, LOOK_MS);
      const [head, status, ignored] = await Promise.all([headOf(copy.folder), reads(copy.folder, ['status', '--porcelain', '-z', '--ignore-submodules=dirty']), ask(copy.folder, ['ls-files', '-z', '--others', '--ignored', '--exclude-standard', '--directory'], { timeout: LOOK_MS })]);
      return head === copy.base && status.code === 0 && status.out.length === 0 && ignored.code === 0 && listed(ignored.out).every((path) => REMADE.has(basename(path)));
    },
  };
  return its;
}
