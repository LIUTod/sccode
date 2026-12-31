/**
 * The history of what grows: every change to the seed, the notes and the
 * skills, as commits in a git repository of the home's own. Who changed it (the person by hand, the agent through a
 * hand) and why is in each commit's message, so what it learned and what it changed can always be seen and taken
 * back. Only `seed.md`, `notes/`, `skills/` and what the person set about skills (`skill-settings/`) are kept; the
 * record, the keys and the rest never enter it.
 *
 * No git on this computer: nothing is kept, and that is said.
 */

import { spawn } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { lstat, readdir } from 'node:fs/promises';
import { join } from 'node:path';

import type { Home } from './home.ts';
import { behind, endNow, restsFor, tookTooLong } from './lane.ts';
import { linksIn, nestedOf, passingBy, STAGED } from './nested.ts';
import { clearLocks, EMPTY_TO_GIT, gitAlone, LONG_PATHS, madeWhole } from './tools.ts';

/** `History.own`, also where there is no history: the change is made all the same. */
export async function ownChange<T>(history: Pick<History, 'own'> | undefined, found: string, make: () => T | Promise<T>, message: string | ((made: T) => string | undefined)): Promise<{ readonly made: T; readonly change?: string }> {
  return history === undefined ? { made: await make() } : history.own(found, make, message);
}

export interface History {
  /**
   * Commits whatever changed among the seed, notes and skills; the id, or undefined when nothing changed or it could
   * not. `goesOn`: right after a change with the same message it is one with it (what a turn writes call by call).
   */
  keep(message: string, goesOn?: boolean): Promise<string | undefined>;
  /**
   * Makes a change and keeps it as one of its own: what was found before it is kept first, in its own words, and
   * nothing else is kept until it is done (a turn that ends meanwhile would take it for its own). `make` keeps nothing
   * itself; `message` may be said of what it made, and nothing is kept when there is none. `change`: as `keep` gives it.
   */
  own<T>(found: string, make: () => T | Promise<T>, message: string | ((made: T) => string | undefined)): Promise<{ readonly made: T; readonly change?: string }>;
  /** The last commits, newest first. */
  log(limit?: number): Promise<{ readonly id: string; readonly at: string; readonly message: string; readonly files: readonly string[] }[]>;
  /** The last commits with what each did, newest first; `under`: only what they did in this folder of the home. */
  changes(limit: number, under?: string): Promise<Change[]>;
  /**
   * Takes one change back, as a change of its own (`by` says who); what changed since is kept. When a later change
   * touched the same lines it cannot be taken back alone, and nothing is touched.
   */
  revert(id: string, by: string): Promise<{ readonly id: string } | { readonly error: string }>;
  /**
   * The versions of each skill there is or was, newest first, by its folder as the home writes it (`skills/<folder>`):
   * the changes to what it says and what it runs. Who made one is in its words. `all`: those to nothing but what its
   * scripts keep beside themselves are among them, and each says which of those files it changed.
   */
  versions(all?: boolean): Promise<ReadonlyMap<string, readonly Version[]>>;
  /**
   * Puts a skill back as a version left it, as a change of its own. Files its scripts keep beside themselves stay as
   * they are now; those of a folder that is gone come back too. `data`: these of them are put back all the same, and
   * `id` may be any change; the version it was then is the one said to be brought back.
   */
  bring(folder: string, id: string, message: string, data?: readonly string[]): Promise<{ readonly id: string } | { readonly error: string }>;
  why(): string | undefined;
}

export interface Version {
  /** The change that left it. */
  readonly id: string;
  readonly at: string;
  readonly message: string;
  /** The change it took back, or the version it put back. */
  readonly takesBack?: string;
  readonly brings?: string;
  /** The skill was removed by it. */
  readonly gone?: true;
  /** Of what its scripts keep beside themselves, the files it changed, from the home; only where all changes are asked for. */
  readonly data?: readonly string[];
  /** It changed nothing else: no version, only one of all changes. */
  readonly beside?: true;
}

/** Documents and what may run; a file with any other ending is taken for data a script keeps beside itself. */
const SAYS_OR_RUNS = /(?:^|\/)(?:[^/.]+|[^/]+\.(?:md|mdx|markdown|sh|bash|zsh|fish|py|rb|pl|php|lua|js|mjs|cjs|ts|mts|tsx|jsx|ps1|psm1|bat|cmd|command|exe|jar|applescript|scpt|vbs|awk|sed|jq|sql|r|swift|go|rs|java))$/i;
/** Whether a file of a skill, by its path, makes another version of it: here, and where what came of trying it is looked up (`session/redo.ts`). */
export const saysOrRuns = (path: string): boolean => SAYS_OR_RUNS.test(path);

/** One change: what it put in and took out of each file, line by line. */
export interface Change {
  readonly id: string;
  readonly at: string;
  readonly message: string;
  /** The change this one took back. */
  readonly takesBack?: string;
  /** The version of a skill this one put back. */
  readonly brings?: string;
  readonly files: readonly ChangedFile[];
}

export interface ChangedFile {
  /** From the home, with `/` between parts. */
  readonly path: string;
  readonly lines: readonly { readonly kind: 'add' | 'del'; readonly text: string }[];
  /** Lines left out: the file's change is longer than is shown. */
  readonly more: number;
  /** Not text (or too big to be read as text): only that it changed is said. */
  readonly binary?: boolean;
  /** The file was removed. */
  readonly gone?: true;
}

/** The most lines of one file's change that are given. */
const LINES_SHOWN = 200;

/** The files of a patch without context (`git log -p --unified=0`), each with its lines. */
function filesOf(patch: string): ChangedFile[] {
  const found: ChangedFile[] = [];
  for (const part of patch.split(/^diff --git /m).slice(1)) {
    const rows = part.split('\n');
    const named = (mark: string): string | undefined => rows.find((row) => row.startsWith(`${mark} `) && !row.endsWith('/dev/null'))?.slice(6).replace(/\t$/, '');
    // A header without the names (an empty file, one that is not text) has them only on its first line: `a/x b/x`.
    const first = rows[0] ?? '';
    const start = rows.findIndex((row) => row.startsWith('@@ '));
    const head = start < 0 ? rows : rows.slice(0, start);
    const path = (start < 0 ? undefined : (named('+++') ?? named('---'))) ?? first.slice(2, 2 + (first.length - 5) / 2);
    const gone = head.some((row) => row.startsWith('deleted file mode ')) ? { gone: true as const } : {};
    if (head.some((row) => row.startsWith('Binary files '))) {
      found.push({ path, lines: [], more: 0, binary: true, ...gone });
      continue;
    }
    const lines: { kind: 'add' | 'del'; text: string }[] = [];
    let more = 0;
    // Each hunk says how many lines it takes out and puts in: a line's own words are never taken for a header.
    for (let at = start; at >= 0 && at < rows.length; ) {
      const counts = /^@@ -\d+(?:,(\d+))? \+\d+(?:,(\d+))? @@/.exec(rows[at] ?? '');
      if (counts === null) break;
      let left = Number(counts[1] ?? 1) + Number(counts[2] ?? 1);
      at += 1;
      while (at < rows.length && (left > 0 || rows[at]!.startsWith('\\'))) {
        const row = rows[at]!;
        at += 1;
        if (row.startsWith('\\')) continue;
        left -= 1;
        if (lines.length < LINES_SHOWN) lines.push({ kind: row.startsWith('-') ? 'del' : 'add', text: row.slice(1) });
        else more += 1;
      }
    }
    found.push({ path, lines, more, ...gone });
  }
  return found;
}

/**
 * A patch that made a file, or took one away, as one that changes its lines, where that file is there now. Taken back
 * as it is, it would take away the whole file (or make it), and could not once anything else was written in it: the
 * first note of a file could never go alone.
 */
function linesOnly(patch: string, there: (path: string) => boolean): string {
  return patch
    .split(/^(?=diff --git )/m)
    .map((part) => {
      const at = part.search(/^@@ /m);
      if (at < 0) return part;
      const head = part.slice(0, at);
      const made = /^--- \/dev\/null\n\+\+\+ b\/(.*?)\t?$/m.exec(head);
      const gone = /^--- a\/(.*?)\t?\n\+\+\+ \/dev\/null$/m.exec(head);
      const path = made?.[1] ?? gone?.[1];
      if (path === undefined || !there(path)) return part;
      return `${head
        .replace(/^(?:new|deleted) file mode .*\n/m, '')
        .replace('--- /dev/null\n', `--- a/${path}\n`)
        .replace('+++ /dev/null\n', `+++ b/${path}\n`)}${part.slice(at)}`;
    })
    .join('');
}

/** How long a lock stands before it is taken for one left behind. */
const LEFT_MS = 10 * 60_000;
/** Longer than this git is not waited for: a turn's first change waits for what was there before it. */
const LONGEST_MS = 30_000;

/** What the history keeps: everything else in the home is left out. */
const KEPT = ['/*', '!/seed.md', '!/notes/', '!/skills/', '!/skill-settings/'];
const GROWN = ['seed.md', 'notes', 'skills', 'skill-settings'];
/** Inside what grows, what tools make by themselves: never kept, whatever a .gitignore says. */
const LEFT_OUT = ['**/node_modules/**', '**/.venv/**', '**/__pycache__/**', '**/.DS_Store'];
const PASSED = new Set(['node_modules', '.venv', '__pycache__', '.DS_Store']);
export const madeByTools = (name: string): boolean => PASSED.has(name);

/** In the message of a change that takes one back, or puts a version back, the line that names it. */
const TAKES_BACK = 'Takes-back: ';
const BRINGS = 'Brings-back: ';
/** A message as it was given, and the change it names. */
const said = (message: string): Pick<Change, 'message' | 'takesBack' | 'brings'> => {
  const named = /\n+(Takes-back: |Brings-back: )([0-9a-f]{40})\s*$/.exec(message);
  return named === null ? { message: message.trim() } : { message: message.slice(0, named.index).trim(), [named[1] === BRINGS ? 'brings' : 'takesBack']: named[2]! };
};

/** What `bring` says when the folder is that version already. */
export const AS_IT_IS = 'that is how it is now';

/** `environment`: the person's, for git to be found where their own terminal finds it. */
export function openHistory(home: Home, environment: () => Promise<Readonly<Record<string, string | undefined>>> = async () => process.env, longestMs = LONGEST_MS): History {
  const dir = home.history;
  let why: string | undefined;
  let ready: Promise<boolean> | undefined;
  let queue: Promise<unknown> = Promise.resolve();

  const git = async (args: readonly string[], input?: string): Promise<{ code: number | null; out: string; err: string; late?: true }> => {
    const env = await environment();
    return new Promise((done) => {
      const child = spawn(gitAlone(env), [...LONG_PATHS, ...args], {
        cwd: home.root,
        env: { ...env, GIT_DIR: dir, GIT_WORK_TREE: home.root, GIT_CONFIG_GLOBAL: EMPTY_TO_GIT, GIT_CONFIG_NOSYSTEM: '1', GIT_TERMINAL_PROMPT: '0' },
        stdio: [input === undefined ? 'ignore' : 'pipe', 'pipe', 'pipe'],
        windowsHide: true,
      });
      let out = '';
      let err = '';
      // Whole characters, however the bytes are cut between chunks.
      child.stdout?.setEncoding('utf8').on('data', (chunk: string) => (out += chunk));
      child.stderr?.setEncoding('utf8').on('data', (chunk: string) => (err += chunk));
      if (input !== undefined) child.stdin?.on('error', () => undefined).end(input);
      behind(child);
      let late = false;
      const timer = setTimeout(() => {
        late = true;
        endNow(child);
      }, longestMs);
      child.on('error', (error) => (clearTimeout(timer), done({ code: null, out, err: error.message })));
      child.on('close', (code) => {
        clearTimeout(timer);
        if (!late) return done({ code, out, err });
        // It had the lock all this time: who finds it taken gives up at once.
        if (args.includes('add') || args.includes('commit')) rmSync(join(dir, 'index.lock'), { force: true });
        done({ code: null, out, err: `it takes longer than ${String(longestMs / 1000)} s`, late });
      });
    });
  };

  const prepare = (): Promise<boolean> =>
    (ready ??= (async () => {
      if (!madeWhole(dir)) {
        mkdirSync(dir, { recursive: true });
        // A new one may be another keeper's of this home, making it now; no git is let run longer.
        clearLocks(dir, LONGEST_MS);
        const made = await git(['init', '--quiet', '--template=']);
        if (made.code !== 0) {
          why = made.code === null && made.late === undefined ? 'git is not installed on this computer' : `git could not make the history: ${made.err.trim()}`;
          // What git has against it now it may not have the next time.
          if (made.code !== null) ready = undefined;
          return false;
        }
      }
      mkdirSync(join(dir, 'info'), { recursive: true });
      writeFileSync(join(dir, 'info', 'exclude'), `${KEPT.join('\n')}\n`);
      writeFileSync(join(dir, 'info', 'attributes'), '* -text -filter -ident -eol\n');
      // What kept it from being made before.
      why = undefined;
      return true;
    })());

  /**
   * How what is kept looks on the disk: every file's name, size and times. Every turn begins and ends with a keep, and
   * the three times git is started for one cost a tenth of a second, on Windows more; when nothing looks different, git
   * is not started.
   */
  const look = async (): Promise<string> => {
    const seen: string[] = [];
    const walk = async (path: string): Promise<void> => {
      const at = await lstat(join(home.root, path), { bigint: true }).catch(() => undefined);
      if (at === undefined) return;
      if (!at.isDirectory()) return void seen.push(`${path}\0${String(at.size)} ${String(at.mode)} ${String(at.ino)} ${String(at.mtimeNs)} ${String(at.ctimeNs)}`);
      const names = await readdir(join(home.root, path)).catch(() => []);
      await Promise.all(names.filter((name) => !PASSED.has(name)).map((name) => walk(`${path}/${name}`)));
    };
    await Promise.all(GROWN.map(walk));
    return createHash('sha256').update(seen.sort().join('\n')).digest('hex');
  };
  let looked: string | undefined;

  const as = ['-c', 'user.name=sccode', '-c', 'user.email=sccode@localhost', '-c', 'commit.gpgsign=false'];
  const firstLine = (said: string): string => said.trim().split('\n')[0] ?? '';

  /** The change the history stands at, read where git writes it down; asked of git when it is not there. Undefined: there is none. */
  const standsAt = async (): Promise<string | undefined> => {
    try {
      const at = /^ref: (.+)$/m.exec(readFileSync(join(dir, 'HEAD'), 'utf8'))?.[1];
      const id = at === undefined ? '' : readFileSync(join(dir, at), 'utf8').trim();
      if (/^[0-9a-f]{40}$/.test(id)) return id;
    } catch {
      // No change yet, or git has put its names together in one file.
    }
    const ran = await git(['rev-parse', '--quiet', '--verify', 'HEAD']);
    return ran.code === 0 ? ran.out.trim() : undefined;
  };

  /** The last change made here, and its words. */
  let last: { readonly id: string | undefined; readonly message: string } | undefined;
  /**
   * What is staged, as a change: its id; neither, when nothing is; or what git has against it. `goesOn`: put into the
   * change before it when that one was made here, in the same words, and nothing has come after it.
   */
  const commit = async (message: string, goesOn = false): Promise<{ readonly id?: string | undefined; readonly error?: string }> => {
    const command = [...as, 'commit', '--quiet', '--no-verify', '--untracked-files=no', '-m', message];
    let ran: Awaited<ReturnType<typeof git>> | undefined;
    if (goesOn && last?.message === message && last.id !== undefined && last.id === (await standsAt())) {
      // With nothing staged git would write that one again.
      if ((await git(['diff', '--cached', '--quiet'])).code === 0) return {};
      ran = await git([...command, '--amend']);
    }
    // Back as it was before that one: git keeps no change of nothing, so this is one of its own.
    if (ran === undefined || ran.code === 1) ran = await git(command);
    // So it ends with nothing staged; when something is wrong, with another number.
    if (ran.code === 1) return {};
    if (ran.code !== 0) return { error: firstLine(ran.err) };
    last = { id: await standsAt(), message };
    return { id: last.id };
  };

  /** Before the first change, the seed as it came, as a change of its own: the first one taken back does not take it along. */
  const begin = async (): Promise<void> => {
    if (!existsSync(home.seed) || (await standsAt()) !== undefined) return;
    if ((await git(['add', '--force', '--', 'seed.md'])).code === 0) await commit('the home as it began');
  };
  let begun = false;

  /**
   * A git cut off in the middle (a crash, the power gone) leaves its lock, and every later one fails on it. One that has
   * stood for minutes is nobody's: another keeper of this home holds it for a moment.
   */
  const unlock = async (): Promise<void> => {
    const lock = join(dir, 'index.lock');
    const at = await lstat(lock).catch(() => undefined);
    if (at !== undefined && Date.now() - at.mtimeMs > LEFT_MS) rmSync(lock, { force: true });
  };

  const keepNow = async (message: string, goesOn = false): Promise<string | undefined> => {
    // Taken before git looks: what changes while it does is different the next time.
    const now = await look();
    if (now === looked || restsFor(dir) !== undefined) return undefined;
    if (!(await prepare())) return undefined;
    await unlock();
    if (!begun) {
      await begin();
      begun = true;
    }
    // A skill that is a repository of its own is not looked into: what the agent wrote there says how git would.
    const staged = (await git(STAGED)).out;
    const nested = passingBy(nestedOf(home.root, linksIn(staged)));
    // What grows is kept even where a .gitignore inside it (one the agent can write, in skills/) says otherwise;
    // only the folders tools fill by themselves are left out. What is gone from the disk is named too, as long as git
    // has it: git refuses a name that is in neither.
    const names = staged.split('\0').map((entry) => entry.slice(entry.indexOf('\t') + 1)).filter((name) => !name.split('/').some((part) => PASSED.has(part)));
    const grown = GROWN.filter((path) => existsSync(join(home.root, path)) || names.some((name) => name === path || name.startsWith(`${path}/`)));
    const added = grown.length === 0 ? undefined : await git(['add', '--all', '--force', '--', ...grown, ...LEFT_OUT.map((path) => `:(exclude,glob)${path}`), ...nested]);
    const { id, error } = added === undefined || added.code === 0 ? await commit(message, goesOn) : { error: firstLine(added.err) };
    if (error !== undefined) {
      why = `the history could not be kept: ${error}`;
      if (added?.code === null) tookTooLong(dir, why);
      return undefined;
    }
    looked = now;
    why = undefined;
    return id;
  };

  const revertNow = async (id: string, by: string): Promise<{ readonly id: string } | { readonly error: string }> => {
    if (!(await prepare())) return { error: why ?? 'there is no history' };
    await unlock();
    const named = /^[0-9a-f]{7,40}$/.test(id) ? await git(['log', '-1', '--format=%H%x1f%s', id, '--']) : undefined;
    if (named === undefined || named.code !== 0) return { error: `there is no change ${id}` };
    const [whole = id, subject = ''] = named.out.trim().split('\x1f');
    // What changed by hand and was not kept yet is kept first, so taking back starts from what is on disk.
    await keepNow('changes found before taking one back');
    const ran = await git([...as, 'revert', '--no-commit', id]);
    if (ran.code !== 0) {
      await git(['revert', '--abort']);
      // Lines beside it changed since (notes are added one under another): its own lines alone, wherever they are now.
      // One of them changed too, and nothing is applied.
      const patch = await git(['-c', 'core.quotePath=false', 'show', '--format=', '--no-color', '--no-ext-diff', '--no-textconv', '--no-renames', '--binary', '--unified=0', whole]);
      const alone = patch.code === 0 && patch.out.trim() !== '' ? await git(['apply', '--reverse', '--unidiff-zero', '--index', '--whitespace=nowarn', '-'], linesOnly(patch.out, (path) => existsSync(join(home.root, ...path.split('/'))))) : undefined;
      if (alone?.code !== 0) return { error: 'a later change touched the same lines; take that one back first' };
    }
    const { id: made, error } = await commit(`${by} took back: ${subject}\n\n${TAKES_BACK}${whole}`);
    if (made !== undefined) return { id: made };
    if (error === undefined) return { error: 'that change is already undone' };
    await git(['revert', '--abort']);
    return { error: `it could not be taken back: ${error}` };
  };

  /** The changes under a folder up to one, the newest first, each with the files it touched: a letter and a name, NULs between them, so that a name stands as it is whatever is in it. */
  const changesTo = async (folder: string, id = 'HEAD'): Promise<{ readonly change: Version; readonly files: readonly { readonly gone: boolean; readonly path: string }[] }[]> => {
    const ran = await git(['--literal-pathspecs', 'log', '-z', '--no-renames', '--name-status', '--format=%x1e%H%x1f%cI%x1f%B%x1f', id, '--', folder]);
    if (ran.code !== 0) return [];
    return ran.out
      .split(/(?:^|\0)\x1e/)
      .slice(1)
      .map((entry) => {
        const [id = '', at = '', message = '', ...files] = entry.split('\x1f');
        return { change: { id, at: new Date(at).toISOString(), ...said(message) }, files: [...files.join('\x1f').matchAll(/([A-Z])\0([^\0]+)/g)].map(([, how, path]) => ({ gone: how === 'D', path: path! })) };
      });
  };

  const bringNow = async (folder: string, id: string, message: string, data?: readonly string[]): Promise<{ readonly id: string } | { readonly error: string }> => {
    if (!(await prepare())) return { error: why ?? 'there is no history' };
    await unlock();
    if (!/^skills\/[^/]/.test(folder) || folder.split('/').includes('..') || !/^[0-9a-f]{40}$/.test(id)) return { error: `there is no version ${id} of ${folder}` };
    // What is there now and was not kept yet is a version of its own.
    await keepNow('changes found before a skill was put back');
    const names = async (args: readonly string[]): Promise<string[]> => (await git(['--literal-pathspecs', ...args, `${folder}/`])).out.split('\0').filter((path) => path !== '');
    const then = await names(['ls-tree', '-r', '-z', '--name-only', id]);
    if (!then.includes(`${folder}/SKILL.md`)) return { error: `there is no version ${id} of ${folder}` };
    const now = await names(['ls-files', '-z', '--']);
    const paths = [...new Set([...then, ...now])].filter((path) => saysOrRuns(path) || !now.includes(path) || data?.includes(path) === true);
    const ran = await git(['--literal-pathspecs', 'restore', `--source=${id}`, '--staged', '--worktree', '--pathspec-from-file=-', '--pathspec-file-nul'], paths.join('\0'));
    if (ran.code !== 0) return { error: `it could not be put back: ${firstLine(ran.err)}` };
    const version = data === undefined ? undefined : (await changesTo(`${folder}/`, id)).find(({ files }) => files.some(({ path }) => saysOrRuns(path)));
    const { id: made, error } = await commit(`${message}\n\n${BRINGS}${version?.change.id ?? id}`);
    if (made !== undefined) return { id: made };
    return { error: error === undefined ? AS_IT_IS : `it could not be put back: ${error}` };
  };

  return {
    keep(message, goesOn) {
      const kept = queue.then(() => keepNow(message, goesOn));
      queue = kept.catch(() => undefined);
      return kept;
    },
    own(found, make, message) {
      const done = queue.then(async () => {
        await keepNow(found);
        const made = await make();
        const words = typeof message === 'string' ? message : message(made);
        const change = words === undefined ? undefined : await keepNow(words);
        return { made, ...(change === undefined ? {} : { change }) };
      });
      queue = done.catch(() => undefined);
      return done;
    },
    revert(id, by) {
      const done = queue.then(() => revertNow(id, by));
      queue = done.catch(() => undefined);
      return done;
    },
    async log(limit = 50) {
      if (!(await prepare())) return [];
      const ran = await git(['-c', 'core.quotepath=false', 'log', `-${String(limit)}`, '--name-only', '--format=%x1e%H%x1f%cI%x1f%B%x1f']);
      if (ran.code !== 0) return [];
      return ran.out
        .split('\x1e')
        .filter((entry) => entry.trim() !== '')
        .map((entry) => {
          const [id = '', at = '', message = '', files = ''] = entry.split('\x1f');
          return { id, at, message: said(message).message, files: files.split('\n').filter((file) => file.trim() !== '') };
        });
    },
    async changes(limit, under) {
      if (!(await prepare())) return [];
      // A file over a quarter of a megabyte is not read as lines.
      const ran = await git(['-c', 'core.quotePath=false', '-c', 'core.bigFileThreshold=256k', 'log', `-${String(limit)}`, '--no-color', '--no-ext-diff', '--no-textconv', '--no-renames', '-p', '--unified=0', '--format=%x1e%H%x1f%cI%x1f%B%x1f', ...(under === undefined ? [] : ['--', under])]);
      if (ran.code !== 0) return [];
      return ran.out
        .split(/\x1e(?=[0-9a-f]{40}\x1f)/)
        .filter((entry) => entry.trim() !== '')
        .map((entry) => {
          const [id = '', at = '', message = '', ...patch] = entry.split('\x1f');
          return { id, at, ...said(message), files: filesOf(patch.join('\x1f')) };
        });
    },
    async versions(all = false) {
      const found = new Map<string, Version[]>();
      if (!(await prepare())) return found;
      const changes = await changesTo('skills/');
      // A SKILL.md inside another skill's folder is a file of that one.
      const every = new Set(changes.flatMap(({ files }) => files.flatMap(({ path }) => (path.endsWith('/SKILL.md') ? [path.slice(0, -'/SKILL.md'.length)] : []))));
      const folders = [...every].filter((folder) => !folder.split('/').some((_, end, parts) => end > 0 && end < parts.length && every.has(parts.slice(0, end).join('/'))));
      for (const { change, files } of changes) {
        for (const folder of folders) {
          const its = files.filter(({ path }) => path.startsWith(`${folder}/`));
          const own = its.filter(({ path }) => saysOrRuns(path));
          const data = all ? its.filter((file) => !own.includes(file)).map(({ path }) => path) : [];
          if (own.length === 0 && data.length === 0) continue;
          const gone = own.some((file) => file.gone && file.path === `${folder}/SKILL.md`);
          found.set(folder, [...(found.get(folder) ?? []), { ...change, ...(gone ? { gone: true as const } : {}), ...(data.length === 0 ? {} : { data }), ...(own.length === 0 ? { beside: true as const } : {}) }]);
        }
      }
      return found;
    },
    bring(folder, id, message, data) {
      const done = queue.then(() => bringNow(folder, id, message, data));
      queue = done.catch(() => undefined);
      return done;
    },
    why: () => why,
  };
}
