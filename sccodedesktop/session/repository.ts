/**
 * The person's own acts on the project's repository, asked for by a press in a face: commit what they chose, take that
 * commit back while it is not pushed, push, go to a branch or make one. It is their git
 * as their terminal has it: their settings, hooks and signing hold, and what git or a hook said comes back as it was.
 *
 * Nothing is done that was not said first. A commit holds the files (or parts) chosen as they were when listed, put
 * together in an index of its own, so what the person staged by hand stays theirs and a commit that fails leaves the
 * repository as it was. A push names what goes where and is never forced. A branch is not gone to over files that
 * would be lost. A pull is two acts: hearing what the remote has, which changes no file, and taking in the commits that
 * were listed, by moving on where it can and by a merge where it cannot, never over files not committed.
 *
 * What only looks (`look`, `branches`, `about`) runs no program the repository names (`gitlook.ts`). The acts run them,
 * as git does: whoever calls them first makes sure they are the person's (`programs.ts`).
 */

import { spawn } from 'node:child_process';
import { copyFileSync, existsSync, readFileSync, rmSync, statSync, utimesSync } from 'node:fs';
import { isAbsolute, join, relative, resolve, sep } from 'node:path';
import { stripVTControlCharacters } from 'node:util';

import { killGroup, personsEnvironment, printedText, real, rewritten, type Environment } from '@sccode/hands';

import { foundAt, stampOf } from './fileside.ts';
import { gitProgram, LOOK, LOOK_ENV, NOT_FROM_HERE, oneAtATime, oneThread, passingOver, programAt, type Over } from './gitlook.ts';
import type { Unknown } from './programs.ts';
import { replaced, type Stretch } from './stretch.ts';

/** A changed file as the person chose it; paths are from the project, with `/`. */
export interface Chosen {
  readonly path: string;
  /** Renamed: where it was before. */
  readonly from?: string;
  /** Which state of the file was listed (`stampOf`): another one since, and nothing is committed. */
  readonly stamp?: string;
  /** Stretches of its change left out: they stay in the file, uncommitted. */
  readonly without?: readonly Stretch[];
  /** What the person staged of it by hand, not the file as it is. */
  readonly staged?: true;
}

export type Doing = 'merge' | 'rebase' | 'cherry-pick' | 'revert';

export interface CommitView {
  readonly commit: string;
  readonly subject: string;
  /** Who wrote it; said of commits that would come in. */
  readonly by?: string;
}

/** What the remote has for this branch, as it was last heard. */
export interface PullView {
  readonly remote: string;
  readonly branch: string;
  /** The last of its commits: a pull takes in what leads to this one and nothing after it. */
  readonly commit: string;
  /** The commits a pull would bring, the latest first (at most twenty of `count`). */
  readonly incoming: readonly CommitView[];
  readonly count: number;
  /** The branch has no commits of its own since: it only moves on. Otherwise the two are merged. */
  readonly forward: boolean;
}

export interface RepositoryView {
  /** None: on no branch. */
  readonly branch?: string;
  /** The last commit; `undo`: made from here, not pushed, and can be taken back. */
  readonly last?: CommitView & { readonly undo?: true };
  readonly remotes: readonly string[];
  /** Where a push of this branch goes; none without a remote or a branch. */
  readonly to?: { readonly remote: string; readonly branch: string };
  /** The branch follows that one already: a push needs no setting made. */
  readonly follows?: true;
  /** Commits a push would take along, the latest first (at most twenty of `ahead`); what the remote had when last heard from is ahead by `behind`. */
  readonly outgoing: readonly CommitView[];
  readonly ahead: number;
  readonly behind: number;
  /** None: the remote has no such branch, or it was never heard from. */
  readonly pull?: PullView;
  /** When the remotes last answered. */
  readonly heard?: string;
  /** Something the person began in it and did not end: a commit then ends it, or takes it a step on. */
  readonly doing?: Doing;
  /** The words git has ready for the commit that ends it. */
  readonly message?: string;
  /** The project's folder in the repository, where that is not the whole of it: `web/`. */
  readonly under?: string;
  /** Files with conflicts not settled, anywhere in the repository and named from its top. */
  readonly conflicts: readonly string[];
  /** Those of them with none of git's marks in the file, or no file at all: it only has to be said that they are settled. */
  readonly unmarked?: readonly string[];
  /** Files with something staged; those of them that changed on since. */
  readonly staged: readonly string[];
  readonly partly: readonly string[];
}

export interface BranchView {
  readonly name: string;
  /** When its last commit was made, and what that says. */
  readonly at: string;
  readonly subject: string;
  readonly current?: true;
  /** Only this remote has it. */
  readonly remote?: string;
  /** Another folder has it checked out: it cannot be gone to from here. */
  readonly elsewhere?: string;
}

/**
 * Why an act was not done. `git`: git or a hook refused, `said` is what it wrote. `changed`: files are not as they were
 * listed. `whole`: a merge under way is committed with everything in it. `behind`: the remote has commits this branch
 * does not. `moved`: the last commit is another by now. `in-the-way`: files not committed would be written over.
 * `running`: the agent is at work there. `doing`: a merge or the like is under way. `programs`: it would run what the
 * repository names and the person does not know of (`programs.ts`), named in `unknown`.
 */
export type NotDone = 'git' | 'busy' | 'stopped' | 'changed' | 'conflicts' | 'whole' | 'nothing' | 'behind' | 'moved' | 'pushed' | 'in-the-way' | 'name' | 'taken' | 'running' | 'doing' | 'programs';

export interface Did {
  readonly ok: boolean;
  /** What git and the hooks wrote, as it was. */
  readonly said: string;
  readonly why?: NotDone;
  /** The files it is about. */
  readonly paths?: readonly string[];
  /** The commit made. */
  readonly commit?: string;
  readonly subject?: string;
  /** The words of a commit taken back. */
  readonly message?: string;
  /** An address the remote wrote with a push: where it offers to go on. */
  readonly offered?: string;
  readonly unknown?: Unknown;
}

export interface Repositories {
  /** Undefined where there is no repository. */
  look(project: string): Promise<RepositoryView | undefined>;
  branches(project: string): Promise<{ readonly branches: readonly BranchView[] } | undefined>;
  /** What a message is written from: these changes as text, or those of a branch since it left `base` with its commits' own words; and the latest messages there are. */
  about(project: string, what: readonly Chosen[] | { readonly remote: string; readonly base: string }): Promise<{ readonly changes: string; readonly earlier: readonly string[] }>;
  commit(project: string, files: readonly Chosen[], message: string): Promise<Did>;
  uncommit(project: string, commit: string): Promise<Did>;
  /** `commit`: what was said to be pushed. `follow`: the branch follows that one from now on. */
  push(project: string, what: { readonly commit: string; readonly remote: string; readonly branch: string; readonly follow?: boolean }): Promise<Did>;
  /** Asks the remote this branch follows what it has. `quiet`: not asked for by a press, so nothing asks for a password, and not again within a minute. */
  fetch(project: string, how?: { readonly quiet?: boolean }): Promise<Did>;
  /** Takes in the commits up to `commit`, the one `PullView` named. With conflicts, the merge stays under way. */
  pull(project: string, commit: string): Promise<Did>;
  /** A file with a conflict is settled as it stands, gone or there. With a mark of git's left in it, it is not. */
  resolve(project: string, path: string): Promise<Did>;
  /** Out of a merge under way, to how it was before it. */
  unmerge(project: string): Promise<Did>;
  move(project: string, to: { readonly branch: string; readonly remote?: string; readonly create?: boolean }): Promise<Did>;
  /** Ends what one of these acts is running in the project; false: nothing is. */
  stop(project: string): boolean;
  /** Runs one of the person's programs in the project as these acts run git; for what goes on from a push. */
  readonly run: Run;
}

export interface Ran {
  readonly code: number | null;
  readonly out: Buffer;
  /** Everything it wrote, in order, without colours. */
  readonly said: string;
}
/** Stands in for a program of the person's: gives what it would write, and runs nothing. */
export type StandInFor = (args: readonly string[], input: string) => Promise<{ readonly code: number; readonly out?: string; readonly said?: string }>;
export type Run = (cwd: string, program: string, args: readonly string[], more?: Running) => Promise<Ran>;
interface Running {
  readonly input?: string | Buffer;
  readonly env?: Readonly<Record<string, string>>;
  /** The act it is part of, so the person can stop it. */
  readonly act?: Act;
  readonly timeout?: number;
  /** Goes before git's command: settings for this run. */
  readonly settings?: readonly string[];
}
interface Act {
  /** The project it is done in. */
  readonly root: string;
  child?: ReturnType<typeof spawn>;
  stopped?: true;
}

/** Git's name for a tree with nothing in it, the same everywhere. */
const EMPTY_TREE = '4b825dc642cb6eb9a060e54bf8d69288fbee4904';
const LOOK_MS = 20_000;
/** How long what git printed last may take to arrive once it was ended. */
const LINGER_MS = 300;
/** What git wrote is shown, not searched: its end is what says why. */
const SAID = 20_000;
const MOST_OUTGOING = 20;
/** Heard this recently, or tried, the remote is not asked again unless the person presses. */
const FRESH_MS = 60_000;
const QUIET_MS = 45_000;
/** No window and no prompt of git's, of ssh's or of a store of passwords. */
const QUIET = { GIT_ASKPASS: '', SSH_ASKPASS_REQUIRE: 'never', GCM_INTERACTIVE: 'never' };
const MOST_BRANCHES = 1000;
/** Of the files with conflicts, this many are read for marks. */
const MOST_READ = 200;
const LONGEST = 32 * 1024 * 1024;
/** Of a file's change, and of all of them, this much goes into the question for a message. */
const FILE_CHANGE = 6000;
const ALL_CHANGES = 40_000;

/** What a program wrote for a terminal, as it would stand there: a line written over counts as it was left. */
const plain = (written: string): string => {
  const text = stripVTControlCharacters(written)
    .replace(/\r\n/g, '\n')
    .split('\n')
    .map((line) => line.replace(/\r+$/, '').split('\r').at(-1)!.trimEnd())
    .join('\n')
    .trim();
  return text.length <= SAID ? text : `…${text.slice(-SAID)}`;
};
const words = (ran: Ran): string => ran.out.toString('utf8').trim();
const isFile = (path: string): boolean => foundAt(path)?.isFile() === true;
/** Whether git's marks of a conflict are in the file. One too long to read is taken to have them. */
const isMarked = (path: string): boolean => {
  if (!isFile(path)) return false;
  return statSync(path).size > LONGEST || /^<{7} [^\n]*\n(?:[\s\S]*?\n)?={7}\r?\n(?:[\s\S]*?\n)?>{7} /m.test(readFileSync(path, 'latin1'));
};
const listed = (out: Buffer): string[] => out.toString('utf8').split('\0').filter((one) => one !== '');

/** Under way in the repository, by what git leaves in its folder meanwhile. */
const DOING: readonly (readonly [string, Doing])[] = [['rebase-merge', 'rebase'], ['rebase-apply', 'rebase'], ['MERGE_HEAD', 'merge'], ['CHERRY_PICK_HEAD', 'cherry-pick'], ['REVERT_HEAD', 'revert']];

export interface RepositoriesSetup {
  /** The person's environment, as their terminal has it. */
  readonly env?: () => Promise<Environment>;
  /** For trying the app: these answer in the place of the programs of their names. */
  readonly tools?: Readonly<Record<string, StandInFor>>;
}

export function repositories(setup: RepositoriesSetup = {}): Repositories {
  const environment = setup.env ?? (() => personsEnvironment());
  /** Commits made from here, by the repository's folder: the last of each may be taken back. */
  const madeHere = new Map<string, string>();
  const acts = new Map<string, Act>();
  /** Asking a remote changes no file and no branch, so other acts go on beside it. */
  const fetching = new Map<string, Promise<Did>>();
  /** Those who wait for one of them, with the project it was pressed in: a stop ends the wait. */
  const waits = new Set<{ readonly root: string; readonly end: () => void }>();
  const tried = new Map<string, number>();
  let named = 0;

  const run: Run = async (cwd, program, args, more = {}) => {
    const standIn = setup.tools?.[program];
    if (standIn !== undefined) {
      const { code, out = '', said = '' } = await standIn(args, String(more.input ?? ''));
      return { code, out: Buffer.from(out), said: plain(`${out}\n${said}`) };
    }
    // Where git is called from (a hook, another git) is not where these begin.
    const { GIT_DIR: _dir, GIT_WORK_TREE: _tree, GIT_INDEX_FILE: _index, GIT_PREFIX: _prefix, ...env } = await environment();
    // Stopped before it began.
    if (more.act?.stopped === true) return { code: null, out: Buffer.alloc(0), said: '' };
    return new Promise((done) => {
      // No terminal to ask on: what would ask for a password says it cannot instead of waiting for ever.
      const child = spawn(program === 'git' ? gitProgram(env) : programAt(program, env), args, { cwd, env: { ...env, ...NOT_FROM_HERE, GIT_TERMINAL_PROMPT: '0', ...more.env }, stdio: ['pipe', 'pipe', 'pipe'], windowsHide: true, detached: process.platform !== 'win32' });
      if (more.act !== undefined) more.act.child = child;
      const out: Buffer[] = [];
      const all: Buffer[] = [];
      let late = false;
      const timer = more.timeout === undefined ? undefined : setTimeout(() => ((late = true), killGroup(child, 'SIGKILL')), more.timeout);
      child.stdout.on('data', (chunk: Buffer) => (out.push(chunk), all.push(chunk)));
      child.stderr.on('data', (chunk: Buffer) => all.push(chunk));
      child.stdin.on('error', () => {});
      let over = false;
      const end = (code: number | null, said?: string): void => {
        if (over) return;
        over = true;
        clearTimeout(timer);
        if (more.act?.child === child) delete more.act.child;
        done({ code, out: Buffer.concat(out), said: said ?? plain(printedText(Buffer.concat(all))) });
      };
      child.on('error', (error) => end(null, error.message));
      child.on('close', (code) => end(code));
      // Ended from here, it is over when it is gone: what a hook of it had started may live on, away from it, and hold
      // the output open (on Windows, any program a hook's shell runs).
      child.on('exit', (code) => {
        if (!late && more.act?.stopped !== true) return;
        setTimeout(() => {
          for (const stream of [child.stdout, child.stderr]) stream.destroy();
          end(code);
        }, LINGER_MS).unref();
      });
      child.stdin.end(more.input);
    });
  };
  const git = (cwd: string, args: readonly string[], more?: Running): Promise<Ran> => run(cwd, 'git', [...(more?.settings ?? []), ...args], more);
  /** Asked, not told: nothing changes, and not for longer than one waits for an answer. */
  const ask = (cwd: string, args: readonly string[], env?: Readonly<Record<string, string>>): Promise<Ran> => git(cwd, args, { settings: [...LOOK, ...oneThread(cwd)], env: { ...LOOK_ENV, ...env }, timeout: LOOK_MS });
  /** For a question that reads the project's files, when nobody pressed anything. */
  const over = (cwd: string): Promise<Over> => passingOver((args) => ask(cwd, args));

  interface Place {
    readonly root: string;
    /** The repository's own folder (of this checkout). */
    readonly folder: string;
    /** The project's folder in the repository: '' or `sub/`. */
    readonly prefix: string;
    /** The last commit; none before the first. */
    readonly head: string | undefined;
  }
  const placeOf = async (project: string): Promise<Place | undefined> => {
    const root = isAbsolute(project) ? real(project) : project;
    if (!isAbsolute(root) || !existsSync(root) || !statSync(root).isDirectory()) throw new Error(`${project} is not a project folder`);
    const found = await ask(root, ['rev-parse', '--is-inside-work-tree', '--absolute-git-dir', '--show-prefix']);
    const [inside, folder, prefix = ''] = found.out.toString('utf8').split('\n');
    if (found.code !== 0 || inside !== 'true' || folder === undefined) return undefined;
    const head = await ask(root, ['rev-parse', '--verify', '--quiet', 'HEAD']);
    return { root, folder, prefix, head: head.code === 0 ? words(head) : undefined };
  };
  const repositoryOf = async (project: string): Promise<Place> => {
    const place = await placeOf(project);
    if (place === undefined) throw new Error(`${project} is not a git repository`);
    return place;
  };
  const isMerge = async (place: Place, commit: string): Promise<boolean> => (await ask(place.root, ['rev-parse', '--verify', '--quiet', `${commit}^2`])).code === 0;
  const isPushed = async (place: Place, commit: string): Promise<boolean> => words(await ask(place.root, ['for-each-ref', '--count=1', '--format=x', '--contains', commit, 'refs/remotes'])) !== '';
  const doingIn = (place: Place): Doing | undefined => DOING.find(([name]) => existsSync(join(place.folder, name)))?.[1];
  /** The top of the repository the project is in. */
  const topOf = (place: Place): string => resolve(place.root, ...place.prefix.split('/').filter((part) => part !== '').map(() => '..'));
  /** Where in the whole repository a path is; the project's own names stay inside it. */
  const inRepository = (place: Place, path: string): string => {
    const between = relative(place.root, join(place.root, path));
    if (path === '' || path.includes('\0') || isAbsolute(path) || between === '' || between === '..' || between.startsWith(`..${sep}`)) throw new Error(`${path} is not in the project`);
    return `${place.prefix}${path}`;
  };

  interface Status {
    readonly branch: string | undefined;
    readonly conflicts: readonly string[];
    readonly staged: readonly string[];
    readonly partly: readonly string[];
  }
  /** Where a branch stands (`HEAD`: the one checked out), moved from `from` (to `to`; undefined: before its first commit): in one step, and only while it still stands there. */
  const stepTo = (place: Place, to: string | undefined, from: string, act: Act, branch = 'HEAD'): Promise<Ran> =>
    git(place.root, to === undefined ? ['update-ref', '-d', branch, from] : ['update-ref', '-m', `reset: moving to ${to}`, branch, to, from], { act });
  const headOf = async (place: Place, branch = 'HEAD'): Promise<string | undefined> => {
    const head = await ask(place.root, ['rev-parse', '--verify', '--quiet', branch]);
    return head.code === 0 ? words(head) : undefined;
  };
  interface Made {
    readonly commit: string;
    /** What it is made on; none under the first. */
    readonly on: string | undefined;
    /** It holds what the act put together, with what hooks changed in that, and nothing else: made from here beyond doubt. */
    readonly sure: boolean;
  }
  /**
   * The commit an act from here made, begun on `branch` (`HEAD`: on none). Git names the one it made. A terminal may have
   * made others meanwhile, or gone to another branch, before it or after: what stands there says nothing of this one.
   * Where git said that it made none (it was ended after it, say), it is one on that branch with this content and these words.
   */
  const madeFrom = async (place: Place, branch: string, index: Readonly<Record<string, string>>, message: string, ran: Ran): Promise<Made | undefined> => {
    const squeezed = (text: string): string => text.replace(/\s+/g, ' ').trim();
    const logged = async (...which: readonly string[]) =>
      listed((await ask(place.root, ['log', '-z', '--format=%H %T %P%n%B', ...which, '--'])).out).map((one) => {
        const end = one.indexOf('\n');
        const [commit = '', tree = '', on] = one.slice(0, end).split(' ');
        return { commit, tree, on: on === '' ? undefined : on, said: squeezed(one.slice(end)) };
      });
    const named = ran.code === 0 ? /^\[.+? ([0-9a-f]{4,64})\]/m.exec(ran.out.toString('utf8'))?.[1] : undefined;
    const [tree, there, [made]] = await Promise.all([ask(place.root, ['write-tree'], index), logged(place.head === undefined ? branch : `${place.head}..${branch}`), named === undefined ? [] : logged('-1', named)]);
    // On no branch when it began, and on one now: what that has is not from here.
    const since = branch === 'HEAD' && (await ask(place.root, ['symbolic-ref', '--quiet', 'HEAD'])).code === 0 ? [] : there;
    const own =
      made === undefined
        ? since.find((one) => one.tree === words(tree) && (ran.code === 0 || one.said === squeezed(message)))
        : // Another program may write a commit anew that was just made (a hook after it): then it is the one on the same.
          (since.find((one) => one.commit === made.commit) ?? since.find((one) => one.on === made.on) ?? made);
    return own === undefined ? undefined : { commit: own.commit, on: own.on, sure: own.tree === words(tree) };
  };
  /** What git says of the index: the files of the project with something staged, and the conflicts anywhere. */
  const statusOf = async (place: Place): Promise<Status> => {
    const [conflicts, staged, partly]: [string[], string[], string[]] = [[], [], []];
    let branch: string | undefined;
    const pieces = listed((await ask(place.root, [...(await over(place.root)).args, 'status', '--porcelain=v2', '--branch', '-z', '--untracked-files=no', '--ignore-submodules=all'])).out);
    for (let at = 0; at < pieces.length; at += 1) {
      const piece = pieces[at]!;
      if (piece.startsWith('# branch.head ')) branch = piece === '# branch.head (detached)' ? undefined : piece.slice(14);
      const kind = piece[0];
      if (kind !== '1' && kind !== '2' && kind !== 'u') continue;
      // `1 XY sub mH mI mW hH hI path`, `2 … X<score> path` with the old name after it, `u XY sub m1 m2 m3 mW h1 h2 h3 path`.
      const path = piece.split(' ').slice(kind === '1' ? 8 : kind === '2' ? 9 : 10).join(' ');
      if (kind === '2') at += 1;
      if (kind === 'u') conflicts.push(path);
      else if (piece[2] !== '.' && path.startsWith(place.prefix)) {
        staged.push(path.slice(place.prefix.length));
        if (piece[3] !== '.') partly.push(path.slice(place.prefix.length));
      }
    }
    return { branch, conflicts, staged, partly };
  };

  const remotesOf = async (place: Place): Promise<string[]> => words(await ask(place.root, ['remote'])).split('\n').filter((name) => name !== '');
  interface Way {
    readonly remote: string;
    readonly branch: string;
    /** What is known here of it. */
    readonly ref: string;
  }
  /** Where a push of this branch goes and where a pull comes from; mostly the same. `its`: the branch it follows. */
  const waysOf = async (place: Place, branch: string, remotes: readonly string[]): Promise<{ readonly out: Way; readonly from: Way; readonly its: string } | undefined> => {
    if (remotes.length === 0) return undefined;
    const fields = (await ask(place.root, ['for-each-ref', '--format=%(upstream:remotename)%00%(upstream:remoteref)%00%(upstream)%00%(push:remotename)%00%(push:remoteref)%00%(push)', `refs/heads/${branch}`])).out.toString('utf8').replace(/\n$/, '').split('\0');
    const [itsRemote = '', itsRef = '', its = '', pushRemote = '', pushRef = '', pushed = ''] = fields;
    // Where the person's settings send it; else the branch it follows; else one of its own name.
    const remote = [pushRemote, itsRemote, 'origin'].find((name) => remotes.includes(name)) ?? remotes[0]!;
    const ref = pushRef !== '' && remote === pushRemote ? pushRef : remote === itsRemote && itsRef !== '' ? itsRef : `refs/heads/${branch}`;
    const there = ref.replace(/^refs\/heads\//, '');
    const out = { remote, branch: there, ref: remote === pushRemote && pushed !== '' ? pushed : remote === itsRemote && its !== '' ? its : `refs/remotes/${remote}/${there}` };
    const from = remotes.includes(itsRemote) && itsRef !== '' && its !== '' ? { remote: itsRemote, branch: itsRef.replace(/^refs\/heads\//, ''), ref: its } : out;
    return { out, from, its };
  };
  /** The branch follows that one of the remote's from now on, as the person's settings have it done; where git keeps nothing of that one here, by its name alone. */
  const following = async (place: Place, own: string, remote: string, branch: string): Promise<void> => {
    if ((await git(place.root, ['branch', `--set-upstream-to=${remote}/${branch}`, own])).code === 0) return;
    for (const [name, value] of [['remote', remote], ['merge', `refs/heads/${branch}`]] as const) await git(place.root, ['config', `branch.${own}.${name}`, value]);
  };
  const heardAt = (place: Place): number | undefined => {
    // Written by every fetch; one that failed leaves it empty.
    const found = statSync(join(place.folder, 'FETCH_HEAD'), { throwIfNoEntry: false });
    return found === undefined || found.size === 0 ? undefined : found.mtimeMs;
  };

  /** Runs `act` as the one act going on in this repository. */
  const alone = async (place: Place, act: (its: Act) => Promise<Did>): Promise<Did> => {
    if (acts.has(place.folder)) return { ok: false, said: '', why: 'busy' };
    const its: Act = { root: place.root };
    acts.set(place.folder, its);
    try {
      const did = await act(its);
      return its.stopped === true && !did.ok ? { ...did, why: 'stopped' } : did;
    } finally {
      acts.delete(place.folder);
    }
  };

  /**
   * Files not committed that taking in `commit` would write over, by their names in the repository. Git refuses for most
   * of them too, but writes over a file it ignores without a word; and a merge begins from nothing staged.
   */
  const inTheWay = async (place: Place, commit: string, forward: boolean): Promise<string[]> => {
    const names = async (...args: readonly string[]): Promise<string[]> => listed((await ask(place.root, ['diff', '--name-only', '-z', '--no-renames', '--no-ext-diff', '--no-relative', ...args, '--'])).out);
    const [changed, staged, touched, fresh] = await Promise.all([
      names('--ignore-submodules=all', 'HEAD'),
      names('--ignore-submodules=all', '--cached', 'HEAD'),
      names(forward ? 'HEAD' : `HEAD...${commit}`, ...(forward ? [commit] : [])),
      names('--diff-filter=A', forward ? 'HEAD' : `HEAD...${commit}`, ...(forward ? [commit] : [])),
    ]);
    const theirs = new Set(touched);
    const top = topOf(place);
    const there = fresh.filter((path) => foundAt(join(top, path))?.isDirectory() === false);
    const known = there.length === 0 ? new Set<string>() : new Set(listed((await ask(top, ['ls-files', '-z'])).out));
    return [...new Set([...[...changed, ...staged].filter((path) => theirs.has(path)), ...(forward ? [] : staged), ...there.filter((path) => !known.has(path))])].sort();
  };

  /** Of files on the disk, those the person took out of the repository to keep for themselves: gone from their own index, and ignored now. */
  const takenOut = async (place: Place, paths: readonly string[]): Promise<string[]> => {
    if (place.head === undefined || paths.length === 0) return [];
    const staged = new Set(listed((await ask(place.root, ['diff', '--cached', '--name-only', '-z', '--diff-filter=D', '--no-renames', '--ignore-submodules=all', '--no-ext-diff', '--relative', place.head, '--'])).out));
    const input = paths.filter((path) => staged.has(path)).join('\0');
    return input === '' ? [] : listed((await git(place.root, ['check-ignore', '-z', '--stdin'], { settings: LOOK, env: LOOK_ENV, input, timeout: LOOK_MS })).out);
  };

  const refused = (said: string): Error => Object.assign(new Error(said), { said });
  /** One step of an act that must go well for the next. */
  const must = async (place: Place, args: readonly string[], more: Running): Promise<Ran> => {
    const ran = await git(place.root, args, more);
    if (ran.code !== 0) throw refused(ran.said);
    return ran;
  };
  /**
   * An index beside the repository's own that holds the last commit and these files on top; `use` is given how to name
   * it to git. In the middle of a merge it begins with what is staged, which is the merge.
   */
  const withIndex = async <T>(place: Place, files: readonly Chosen[], base: 'head' | 'staged', by: { readonly act: Act } | { readonly over: Over }, use: (index: Readonly<Record<string, string>>) => Promise<T>): Promise<T> => {
    named += 1;
    const file = join(place.folder, `sccode-index-${String(process.pid)}-${String(named)}`);
    const index = { GIT_INDEX_FILE: file };
    const how: Running = { env: { ...index, GIT_LITERAL_PATHSPECS: '1' }, ...('act' in by ? by : { settings: [...LOOK, ...by.over.args] }) };
    try {
      const own = join(place.folder, 'index');
      // Begun from the person's, so what it knows of files that did not change need not be looked up again. A link in its place may lead anywhere.
      if (isFile(own)) {
        copyFileSync(own, file);
        // As old as it is: git looks into a file written in the same moment as the index, and at no other of the same size and time.
        const { atime, mtime } = statSync(own);
        utimesSync(file, atime, mtime);
      }
      if (base === 'head') await must(place, place.head === undefined ? ['read-tree', '--empty'] : ['read-tree', '--reset', place.head], how);
      const whole = files.filter((one) => one.staged !== true).flatMap((one) => [one.path, ...(one.from === undefined ? [] : [one.from])]);
      // What is neither on the disk nor in the index any more, as a file the other side of a merge took away, is a name `add` refuses.
      const at = new Map(whole.map((path) => [path, foundAt(join(place.root, path))]));
      for (const path of await takenOut(place, whole.filter((one) => at.get(one) !== undefined))) at.delete(path);
      const gone = whole.filter((path) => at.get(path) === undefined);
      if (gone.length > 0) await must(place, ['update-index', '-z', '--force-remove', '--stdin'], { ...how, input: gone.join('\0') });
      // A file goes in by its name also where the repository ignores it; of a folder that took a file's place, nothing ignored does.
      for (const folder of [true, false]) {
        const there = whole.filter((path) => at.get(path)?.isDirectory() === folder);
        if (there.length > 0) await must(place, ['add', '-A', ...(folder ? [] : ['-f']), '--pathspec-from-file=-', '--pathspec-file-nul'], { ...how, input: there.join('\0') });
      }
      const entries: string[] = [];
      const entryOf = async (path: string, env: Readonly<Record<string, string>>): Promise<string | undefined> => listed((await ask(place.root, ['ls-files', '-s', '-z', '--full-name', '--', path], { ...env, GIT_LITERAL_PATHSPECS: '1' })).out)[0];
      for (const one of files) {
        const name = inRepository(place, one.path);
        if (one.staged === true) entries.push((await entryOf(one.path, {})) ?? `0 ${'0'.repeat(40)}\t${name}`);
        else if (one.without !== undefined && one.without.length > 0) {
          const mode = (await entryOf(one.path, index))?.split(' ')[0] ?? '100644';
          const blob = await must(place, ['hash-object', '-w', '--stdin', `--path=${one.path}`], { ...how, input: left(readFileSync(join(place.root, one.path)), one) });
          entries.push(`${mode} ${words(blob)}\t${name}`);
        }
      }
      if (entries.length > 0) await must(place, ['update-index', '-z', '--index-info'], { ...how, input: entries.map((entry) => `${entry}\0`).join('') });
      return await use(index);
    } finally {
      for (const name of [file, `${file}.lock`]) rmSync(name, { force: true });
    }
  };
  /** A file without the stretches left out, its encoding, byte-order mark and line ends as they are. */
  const left = (bytes: Buffer, one: Chosen): Buffer => {
    // From the last to the first: what stands before a stretch keeps its place.
    const parts = [...one.without!].sort((a, b) => b.at - a.at);
    const next = rewritten(bytes, (text) => parts.reduce<string | undefined>((now, part) => (now === undefined ? undefined : replaced(now, part)), text));
    if (next === 'changed') throw Object.assign(new Error('changed'), { path: one.path });
    if (!Buffer.isBuffer(next)) throw new Error(`${one.path} cannot be written in part in the encoding it is in`);
    return next;
  };
  const failed = (error: unknown): Did => {
    const { said, path } = error as { readonly said?: string; readonly path?: string };
    if (said !== undefined) return { ok: false, said, why: 'git' };
    if (path !== undefined) return { ok: false, said: '', why: 'changed', paths: [path] };
    throw error;
  };

  const lookNow = async (project: string): Promise<RepositoryView | undefined> => {
    const place = await placeOf(project);
    if (place === undefined) return undefined;
    const doing = doingIn(place);
    const [{ branch, conflicts, staged, partly }, remotes] = await Promise.all([statusOf(place), remotesOf(place)]);
    const lastOf = async (): Promise<RepositoryView['last']> => {
      if (place.head === undefined) return undefined;
      const undo = doing === undefined && madeHere.get(place.folder) === place.head && !(await isPushed(place, place.head)) && !(await isMerge(place, place.head));
      return { commit: place.head, subject: words(await ask(place.root, ['log', '-1', '--format=%s', 'HEAD'])), ...(undo ? { undo: true as const } : {}) };
    };
    const between = async (): Promise<Pick<RepositoryView, 'to' | 'follows' | 'outgoing' | 'ahead' | 'behind' | 'pull'>> => {
      const none = { outgoing: [], ahead: 0, behind: 0 };
      const ways = branch === undefined ? undefined : await waysOf(place, branch, remotes);
      if (ways === undefined) return none;
      const { out, from, its } = ways;
      const listing = async (range: readonly string[]): Promise<CommitView[]> =>
        listed((await ask(place.root, ['log', '-z', `-${String(MOST_OUTGOING)}`, '--format=%H%x09%an%x09%s', ...range, '--'])).out).map((line) => {
          const [commit = '', by = '', ...subject] = line.split('\t');
          return { commit, subject: subject.join('\t'), by };
        });
      const count = async (range: readonly string[]): Promise<number> => Number(words(await ask(place.root, ['rev-list', '--count', ...range, '--'])));
      const at = async (ref: string): Promise<string | undefined> => {
        const found = await ask(place.root, ['rev-parse', '--verify', '--quiet', ref]);
        return found.code === 0 ? words(found) : undefined;
      };
      const [there, tip] = await Promise.all([at(out.ref), at(from.ref)]);
      const to = { remote: out.remote, branch: out.branch };
      const follows = its !== '' && there !== undefined && its === out.ref ? { follows: true as const } : {};
      if (place.head === undefined) return { to, ...follows, ...none };
      const range = there !== undefined ? [`${out.ref}..HEAD`] : ['HEAD', '--not', `--remotes=${out.remote}`];
      const [outgoing, ahead, behind, incoming, coming, own] = await Promise.all([
        listing(range),
        count(range),
        there === undefined ? 0 : count([`HEAD..${out.ref}`]),
        tip === undefined ? [] : listing([`HEAD..${tip}`]),
        tip === undefined ? 0 : count([`HEAD..${tip}`]),
        tip === undefined ? 0 : count([`${tip}..HEAD`]),
      ]);
      return {
        to,
        ...follows,
        outgoing: outgoing.map(({ commit, subject }) => ({ commit, subject })),
        ahead,
        behind,
        ...(tip === undefined ? {} : { pull: { remote: from.remote, branch: from.branch, commit: tip, incoming, count: coming, forward: own === 0 } }),
      };
    };
    const wordsReady = (): string => {
      const file = join(place.folder, 'MERGE_MSG');
      return doing === undefined || !isFile(file) ? '' : readFileSync(file, 'utf8').split('\n').filter((line) => !line.startsWith('#')).join('\n').trim();
    };
    const [message, heard] = [wordsReady(), heardAt(place)];
    const unmarked = conflicts.slice(0, MOST_READ).filter((path) => !isMarked(join(topOf(place), path)));
    const [last, out] = await Promise.all([lastOf(), between()]);
    return { ...(branch === undefined ? {} : { branch }), ...(last === undefined ? {} : { last }), remotes, ...out, ...(heard === undefined ? {} : { heard: new Date(heard).toISOString() }), ...(doing === undefined ? {} : { doing }), ...(message === '' ? {} : { message }), ...(unmarked.length === 0 ? {} : { unmarked }), ...(place.prefix === '' ? {} : { under: place.prefix }), conflicts, staged, partly };
  };

  return {
    run,
    look: (project) => oneAtATime(`repository:${project}`, () => lookNow(project)),

    async branches(project) {
      const place = await placeOf(project);
      if (place === undefined) return undefined;
      const ran = await ask(place.root, ['for-each-ref', '--sort=-committerdate', `--count=${String(MOST_BRANCHES)}`, '--format=%(refname)%00%(committerdate:iso-strict)%00%(worktreepath)%00%(HEAD)%00%(symref)%00%(subject)', 'refs/heads', 'refs/remotes']);
      const rows = ran.out.toString('utf8').split('\n').filter((line) => line !== '').map((line) => line.split('\0') as [string, string, string, string, string, string]);
      const own = new Set(rows.flatMap(([ref]) => (ref.startsWith('refs/heads/') ? [ref.slice(11)] : [])));
      const here: BranchView[] = [];
      const there: BranchView[] = [];
      for (const [ref, at, folder, head, link, subject] of rows) {
        if (link !== '') continue;
        if (ref.startsWith('refs/heads/')) {
          const elsewhere = head !== '*' && folder !== '' ? { elsewhere: resolve(folder) } : {};
          here.push({ name: ref.slice(11), at, subject, ...(head === '*' ? { current: true as const } : {}), ...elsewhere });
          continue;
        }
        const [remote, ...rest] = ref.slice('refs/remotes/'.length).split('/');
        const name = rest.join('/');
        // Under two remotes: the one with the later commit.
        if (own.has(name) || there.some((one) => one.name === name)) continue;
        there.push({ name, at, subject, remote: remote! });
      }
      return { branches: [...here, ...there] };
    },

    async about(project, what) {
      const place = await repositoryOf(project);
      /** What `git diff` prints, asked twice: the files with their lines, then as much of the changes as fits. */
      const printed = async (args: readonly string[], env: Readonly<Record<string, string>> = {}, past: readonly string[] = []): Promise<string> => {
        const asked = [...past, 'diff', '--no-color', '--no-ext-diff', '--no-textconv', '-M', '--ignore-submodules=all'];
        const [stat, patch] = await Promise.all([ask(place.root, [...asked, '--stat=160', ...args], env), ask(place.root, [...asked, ...args], env)]);
        const each = patch.out.toString('utf8').split(/^(?=diff --git )/m).map((one) => (one.length <= FILE_CHANGE ? one : `${one.slice(0, FILE_CHANGE)}\n… (cut here)\n`));
        return `${stat.out.toString('utf8').trimEnd()}\n\n${each.join('')}`.slice(0, ALL_CHANGES);
      };
      const ofBranch = async ({ remote, base }: { readonly remote: string; readonly base: string }): Promise<string> => {
        const from = `refs/remotes/${remote}/${base}`;
        return `${words(await ask(place.root, ['log', '--reverse', '-50', '--no-merges', '--format=%B', `${from}..HEAD`, '--']))}\n\n${await printed([`${from}...HEAD`, '--'])}`;
      };
      /** A file the repository keeps through a filter of its own may be one it keeps closed: as it is on disk, it is not shown to a model. */
      const ofFiles = async (files: readonly Chosen[]): Promise<string> => {
        const past = await over(place.root);
        const kept = past.filters.size === 0 ? [] : listed((await git(place.root, ['check-attr', '-z', '--stdin', 'filter'], { settings: LOOK, env: LOOK_ENV, input: files.map(({ path }) => path).join('\0') })).out);
        const closed = new Set(kept.flatMap((path, at) => (at % 3 === 0 && past.filters.has(kept[at + 2] ?? '') ? [path] : [])));
        const shown = await withIndex(place, files.filter(({ path }) => !closed.has(path)), doingIn(place) === undefined ? 'head' : 'staged', { over: past }, (index) => printed(['--cached', place.head ?? EMPTY_TREE], index, past.args));
        return [shown, ...[...closed].map((path) => `${path}: changed; kept through a filter, so not shown here`)].filter((one) => one.trim() !== '').join('\n');
      };
      const changes = await ('base' in what ? ofBranch(what) : ofFiles(what)).catch((error: unknown) => {
        const { why, said } = failed(error);
        throw new Error(why === 'changed' ? 'the files changed since they were listed' : said);
      });
      const earlier = place.head === undefined ? [] : listed((await ask(place.root, ['log', '-z', '-12', '--no-merges', '--format=%B'])).out).map((message) => message.trim().slice(0, 600)).filter((message) => message !== '');
      return { changes, earlier };
    },

    async commit(project, files, message) {
      const place = await repositoryOf(project);
      return alone(place, async (act) => {
        for (const one of files) for (const path of [one.path, ...(one.from === undefined ? [] : [one.from])]) inRepository(place, path);
        const doing = doingIn(place);
        // What is stopped may have no file left that changed, or only ones outside the project.
        if ((files.length === 0 && doing === undefined) || message.trim() === '') return { ok: false, said: '', why: 'nothing' };
        const changed = files.filter((one) => one.stamp !== undefined && one.stamp !== stampOf(join(place.root, one.path))).map((one) => one.path);
        if (changed.length > 0) return { ok: false, said: '', why: 'changed', paths: changed };
        const { conflicts, branch } = await statusOf(place);
        if (conflicts.length > 0) return { ok: false, said: '', why: 'conflicts', paths: conflicts };
        const began = branch === undefined ? 'HEAD' : `refs/heads/${branch}`;
        const merging = doing !== undefined;
        try {
          return await withIndex(place, files, merging ? 'staged' : 'head', { act }, async (index) => {
            // What is not in it would be lost from the merge, not left for later.
            if (merging && (files.some((one) => (one.without ?? []).length > 0) || (await ask(place.root, ['diff', '--quiet', '--ignore-submodules=all', '--no-ext-diff'], index)).code !== 0)) return { ok: false, said: '', why: 'whole' };
            // A merge says that the other side is in it, whatever it changed; of anything else nothing is left.
            if (merging && doing !== 'merge' && (await ask(place.root, ['diff', '--cached', '--quiet', '--ignore-submodules=all', '--no-ext-diff'], index)).code === 0) return { ok: false, said: '', why: 'nothing' };
            const ran = await git(place.root, ['commit', '-F', '-'], { env: index, act, input: message });
            const own = await madeFrom(place, began, index, message, ran);
            if (own === undefined) return { ok: false, said: ran.said, why: (await headOf(place, began)) === place.head ? 'git' : 'moved' };
            const { commit } = own;
            // On one made meanwhile, or on another branch gone to, of which it has nothing: it would take the changes there back without a word.
            if (own.on !== place.head && own.sure) for (const at of new Set([began, 'HEAD'])) if ((await stepTo(place, own.on, commit, act, at)).code === 0) return { ok: false, said: '', why: 'moved' };
            madeHere.set(place.folder, commit);
            // These files are as committed now, in the person's own index too; what else they staged stays.
            const paths = files.flatMap((one) => [one.path, ...(one.from === undefined ? [] : [one.from])]).join('\0');
            for (let tried = 0; tried < 5 && paths !== ''; tried += 1) {
              const reset = await git(place.root, ['reset', '-q', '--pathspec-from-file=-', '--pathspec-file-nul'], { env: { GIT_LITERAL_PATHSPECS: '1' }, input: paths });
              if (reset.code === 0 || !existsSync(join(place.folder, 'index.lock'))) break;
              await new Promise((next) => setTimeout(next, 200));
            }
            return { ok: true, said: ran.said, commit, subject: words(await ask(place.root, ['log', '-1', '--format=%s', commit])) };
          });
        } catch (error) {
          return failed(error);
        }
      });
    },

    async uncommit(project, commit) {
      const place = await repositoryOf(project);
      return alone(place, async (act) => {
        if (place.head !== commit || madeHere.get(place.folder) !== commit || (await isMerge(place, commit))) return { ok: false, said: '', why: 'moved' };
        if (await isPushed(place, commit)) return { ok: false, said: '', why: 'pushed' };
        const message = words(await ask(place.root, ['log', '-1', '--format=%B', commit]));
        const on = await ask(place.root, ['rev-parse', '--verify', '--quiet', `${commit}^`]);
        // Out of a merge git goes back to where the branch stands, and what the commit held would be gone from the files.
        if (doingIn(place) !== undefined) return { ok: false, said: '', why: 'doing' };
        const ran = await stepTo(place, on.code === 0 ? words(on) : undefined, commit, act);
        if (ran.code !== 0) return { ok: false, said: ran.said, why: (await headOf(place)) === commit ? 'git' : 'moved' };
        madeHere.delete(place.folder);
        return { ok: true, said: ran.said, message };
      });
    },

    async push(project, { commit, remote, branch, follow }) {
      const place = await repositoryOf(project);
      if (!(await remotesOf(place)).includes(remote)) throw new Error(`there is no remote ${remote}`);
      if ((await ask(place.root, ['check-ref-format', '--branch', branch])).code !== 0) throw new Error(`${branch} is not a name for a branch`);
      return alone(place, async (act) => {
        const { branch: own } = await statusOf(place);
        if (own === undefined || place.head !== commit) return { ok: false, said: '', why: 'moved' };
        // The commit by its own name: the branch may have another by now.
        const ran = await git(place.root, ['push', remote, `${commit}:refs/heads/${branch}`], { act });
        if (ran.code === 0 && follow === true) await following(place, own, remote, branch);
        const offered = /https?:\/\/\S+/.exec(ran.said.split('\n').filter((line) => line.startsWith('remote:')).join('\n'))?.[0];
        if (ran.code === 0) return { ok: true, said: ran.said, ...(offered === undefined ? {} : { offered }) };
        return { ok: false, said: ran.said, why: /\[rejected\]|non-fast-forward|fetch first/.test(ran.said) ? 'behind' : 'git' };
      });
    },

    async fetch(project, { quiet = false } = {}) {
      const place = await repositoryOf(project);
      const going = fetching.get(place.folder);
      if (going !== undefined) {
        if (quiet) return going;
        const did = await new Promise<Did>((done, failed) => {
          const wait = { root: place.root, end: () => done({ ok: false, said: '', why: 'stopped' }) };
          waits.add(wait);
          going.then(done, failed).finally(() => waits.delete(wait));
        });
        // One that asked for nothing may have failed for want of a password.
        if (did.ok || did.why === 'stopped') return did;
      }
      if (quiet && Date.now() - Math.max(tried.get(place.folder) ?? 0, heardAt(place) ?? 0) < FRESH_MS) return { ok: true, said: '' };
      const [{ branch }, remotes] = await Promise.all([statusOf(place), remotesOf(place)]);
      const remote = (branch === undefined ? undefined : await waysOf(place, branch, remotes))?.from.remote ?? remotes[0];
      if (remote === undefined) return { ok: true, said: '' };
      const hear = async (act?: Act): Promise<Did> => {
        const ran = await git(place.root, ['fetch', remote], act === undefined ? { env: QUIET, timeout: QUIET_MS } : { act });
        tried.set(place.folder, Date.now());
        return ran.code === 0 ? { ok: true, said: ran.said } : { ok: false, said: ran.said, why: 'git' };
      };
      const asked = quiet ? hear() : alone(place, hear);
      fetching.set(place.folder, asked);
      try {
        return await asked;
      } finally {
        if (fetching.get(place.folder) === asked) fetching.delete(place.folder);
      }
    },

    async pull(project, commit) {
      const place = await repositoryOf(project);
      return alone(place, async () => {
        const [{ branch, conflicts }, remotes] = await Promise.all([statusOf(place), remotesOf(place)]);
        const from = (branch === undefined ? undefined : await waysOf(place, branch, remotes))?.from;
        // The commit that was listed, also when more was heard of since; not one the remote has taken back.
        if (from === undefined || place.head === undefined || !/^[0-9a-f]{40,64}$/.test(commit) || (await ask(place.root, ['merge-base', '--is-ancestor', commit, from.ref])).code !== 0) return { ok: false, said: '', why: 'moved' };
        if (doingIn(place) !== undefined || conflicts.length > 0) return { ok: false, said: '', why: 'doing' };
        const forward = (await ask(place.root, ['merge-base', '--is-ancestor', 'HEAD', commit])).code === 0;
        const waiting = await inTheWay(place, commit, forward);
        if (waiting.length > 0) return { ok: false, said: '', why: 'in-the-way', paths: waiting };
        // The person's settings may say otherwise of each of these; what was said is what is done. Not stopped half way: files half of one commit and half of another are no state to be in.
        const title = `Merge remote-tracking branch '${from.remote}/${from.branch}'${from.branch === branch ? '' : ` into ${branch!}`}`;
        // By its name where that is this commit: git writes it beside the conflicts.
        const short = from.ref.replace(/^refs\/remotes\//, '');
        const named = !fetching.has(place.folder) && words(await ask(place.root, ['rev-parse', '--verify', '--quiet', short])) === commit;
        const ran = await git(place.root, ['-c', 'merge.autoStash=false', 'merge', ...(forward ? ['--ff-only'] : ['--no-ff', '--commit', '--no-squash', '-m', title]), named ? short : commit]);
        const now = await ask(place.root, ['rev-parse', '--verify', '--quiet', 'HEAD']);
        if (ran.code === 0) return { ok: true, said: ran.said, commit: words(now) };
        const left = (await statusOf(place)).conflicts;
        return left.length > 0 ? { ok: false, said: ran.said, why: 'conflicts', paths: left } : { ok: false, said: ran.said, why: 'git' };
      });
    },

    async unmerge(project) {
      const place = await repositoryOf(project);
      return alone(place, async () => {
        if (doingIn(place) !== 'merge') return { ok: false, said: '', why: 'moved' };
        const ran = await git(place.root, ['merge', '--abort']);
        return ran.code === 0 ? { ok: true, said: ran.said } : { ok: false, said: ran.said, why: 'git' };
      });
    },

    async resolve(project, path) {
      const place = await repositoryOf(project);
      return alone(place, async () => {
        // One git itself named: none other is touched.
        if (!(await statusOf(place)).conflicts.includes(path)) return { ok: false, said: '', why: 'moved' };
        if (isMarked(join(topOf(place), path))) return { ok: false, said: '', why: 'conflicts', paths: [path] };
        const ran = await git(topOf(place), ['add', '-A', '--', path], { env: { GIT_LITERAL_PATHSPECS: '1' } });
        return ran.code === 0 ? { ok: true, said: ran.said } : { ok: false, said: ran.said, why: 'git' };
      });
    },

    async move(project, { branch, remote, create }) {
      const place = await repositoryOf(project);
      // `--branch` would also take `@{-1}`, the one before: a name is meant here.
      if (branch.startsWith('@') || (await ask(place.root, ['check-ref-format', '--branch', branch])).code !== 0) return { ok: false, said: '', why: 'name' };
      return alone(place, async (act) => {
        if (create === true && (await ask(place.root, ['show-ref', '--verify', '--quiet', `refs/heads/${branch}`])).code === 0) return { ok: false, said: '', why: 'taken' };
        const ran = await git(place.root, create === true ? ['switch', '-c', branch] : remote === undefined ? ['switch', '--no-guess', branch] : ['switch', '-c', branch, '--track', `refs/remotes/${remote}/${branch}`], { act });
        if (ran.code === 0) return { ok: true, said: ran.said };
        // Git names the files it would write over, each on a line of its own after a tab, in whatever language it speaks.
        const paths = ran.said.split('\n').flatMap((line) => (line.startsWith('\t') ? [line.trim()] : []));
        return { ok: false, said: ran.said, ...(paths.length > 0 ? { why: 'in-the-way' as const, paths } : { why: 'git' as const }) };
      });
    },

    stop(project) {
      const root = real(project);
      const waiting = [...waits].filter((wait) => wait.root === root);
      for (const wait of waiting) wait.end();
      for (const act of acts.values()) {
        if (act.stopped === true || act.root !== root) continue;
        act.stopped = true;
        const { child } = act;
        if (child !== undefined) {
          killGroup(child, 'SIGTERM');
          setTimeout(() => child.exitCode === null && child.signalCode === null && killGroup(child, 'SIGKILL'), 2000).unref();
        }
        return true;
      }
      return waiting.length > 0;
    },
  };
}
