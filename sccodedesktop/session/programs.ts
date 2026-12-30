/**
 * The programs a project's repository names: its hooks, and those of its settings that
 * git runs or that say where git writes. They are files of the project, so what the agent runs may change them, and
 * they are in no diff the person looks at before a commit. What only looks never runs them (`gitlook.ts`). What the
 * person presses (commit, push, pull, a branch, a copy) runs them as their terminal does, outside the lock: that is
 * the person's to say, so it goes on as long as all of them are known to the person, and otherwise nothing is done and
 * those that are not are named.
 *
 * Known are those that were there before the agent first worked in the project (`seen`), and those the person let
 * through (`allow`), by their exact content (`home/store/programs.ts`). Who installs hooks once and leaves them alone
 * is never asked.
 *
 * Not among them is what a hook runs in turn: the project's own tests or scripts, which are in the project's files and
 * its diff.
 */

import { createHash } from 'node:crypto';

import { FarError, real } from '@sccode/hands';
import { keepPrograms, knownPrograms, linksIn, nestedOf, STAGED, type Home } from '@sccode/home/store';

import { copyAt } from './copies.ts';
import { LOOK, LOOK_ENV, settingsIn, type Git, type Setting } from './gitlook.ts';
import type { RepositoryGround } from './repositoryground.ts';

export interface NamedProgram {
  /** Where the repository names it: a hook's file, a setting's key. */
  readonly name: string;
  /** What that is: a command, what a hook says (the beginning, where it is long), where a link leads. Empty: not words. */
  readonly is: string;
  /** Which exact content of it this is. */
  readonly mark: string;
}

/** Programs the person does not know of, and in which project: what an act that would run them comes back with. */
export interface Unknown {
  readonly project: string;
  readonly named: readonly NamedProgram[];
}

export interface Programs {
  /** Before the agent works in a project: what its repository names now is the person's. Kept once; after that it does nothing. */
  seen(project: string): Promise<void>;
  /** What an act there would run that the person does not know of; undefined, and it may go on. */
  unknown(project: string): Promise<Unknown | undefined>;
  /** The person looked at these, and lets them through. */
  allow(project: string, marks: readonly string[]): void;
}

/**
 * Settings that name a program git runs for what is pressed here, or for a hook's own git. Keys as git writes them: the
 * section and the variable in small letters.
 */
const PROGRAM = new RegExp(
  `^(?:${[
    'core\\.(?:hookspath|sshcommand|askpass|gitproxy|alternaterefscommand)',
    'credential\\.(?:.+\\.)?helper',
    'gpg\\.(?:.+\\.)?program',
    'gpg\\.ssh\\.defaultkeycommand',
    'filter\\..+\\.(?:clean|smudge|process)',
    'merge\\..+\\.driver',
    'diff\\.external',
    'diff\\..+\\.(?:command|textconv)',
    'remote\\..+\\.(?:uploadpack|receivepack|vcs)',
    // Another address in the place of the one shown: also one of this computer, whose hooks a push runs.
    'url\\..+\\.(?:insteadof|pushinsteadof)',
    'gc\\.recentobjectshook',
    'hook\\..+\\.command',
    'lfs\\.extension\\..+\\.(?:clean|smudge)',
    'lfs\\.customtransfer\\..+\\.path',
    'lfs\\.(?:.+\\.)?standalonetransferagent',
  ].join('|')})$`,
  's',
);
const names = ({ own, key, value }: Setting): boolean =>
  own &&
  value !== '' &&
  (PROGRAM.test(key) || (key === 'core.fsmonitor' && !/^(?:true|false|yes|no|on|off|\d+)$/i.test(value)) || (/^protocol\.(?:.+\.)?allow$/s.test(key) && value.toLowerCase() === 'always'));

/** The hooks git runs, by the names it looks for. */
const HOOKS: ReadonlySet<string> = new Set(['applypatch-msg', 'commit-msg', 'post-applypatch', 'post-checkout', 'post-commit', 'post-index-change', 'post-merge', 'post-receive', 'post-rewrite', 'post-update', 'pre-applypatch', 'pre-auto-gc', 'pre-commit', 'pre-merge-commit', 'pre-push', 'pre-rebase', 'pre-receive', 'prepare-commit-msg', 'proc-receive', 'push-to-checkout', 'reference-transaction', 'update']);
/** Folders in git's own where nothing is written by name, or that are looked at by themselves. */
const APART: ReadonlySet<string> = new Set(['objects', 'hooks', 'modules', 'worktrees', 'lfs']);

/** Characters of a hook the person is shown. */
const SHOWN = 4000;

const markOf = (...parts: readonly string[]): string => createHash('sha256').update(JSON.stringify(parts)).digest('hex').slice(0, 32);
/** The files of a repository, as they are looked at here. */
function reading(ground: RepositoryGround) {
  const { join } = ground.path;
  const filesIn = async (folder: string, deep = false, under = ''): Promise<string[]> => {
    const found = await ground.entries(folder);
    const deeper = deep ? found.filter(({ kind }) => kind === 'folder') : [];
    return [
      ...found.filter(({ kind }) => kind !== 'folder').map(({ name }) => `${under}${name}`),
      ...(await Promise.all(deeper.map(({ name }) => filesIn(join(folder, name), true, `${under}${name}/`)))).flat(),
    ].sort();
  };
  return {
    /** A file by its exact bytes and whether it can be run; what else is there, by its kind. */
    async contentOf(path: string): Promise<string> {
      const its = await ground.at(path);
      // A pipe would hang whoever reads it.
      if (its?.kind !== 'file') return its === undefined ? 'nothing' : 'not a file';
      return `${createHash('sha256').update(await ground.read(path)).digest('hex')}${ground.runs(its) ? '+x' : ''}`;
    },
    /** What the person is shown of a hook. */
    async wordsOf(path: string): Promise<string> {
      if ((await ground.at(path))?.kind !== 'file') return '';
      const text = (await ground.read(path)).toString('utf8');
      return text.includes('\0') ? '' : text.length > SHOWN ? `${text.slice(0, SHOWN)}…` : text.trimEnd();
    },
    /** The files of a folder, by their paths in it; `deep`: also those of the folders in it. */
    filesIn: (folder: string, deep = false): Promise<string[]> => filesIn(folder, deep),
  };
}

export interface ProgramsSetup {
  readonly home: Home;
  /** This computer, with the person's git. */
  readonly ground: RepositoryGround;
  /** A project that lies on another: which, and its folder there. */
  readonly elsewhere?: (project: string) => { readonly ground: RepositoryGround; readonly folder: string } | undefined;
  readonly now?: () => Date;
}

/** Everything the repository of one computer at a folder names, and the repositories an act on it reaches. */
function namedOn(ground: RepositoryGround): (cwd: string) => Promise<NamedProgram[]> {
  const { run, real, inside } = ground;
  const { basename, dirname, join, relative, resolve, sep } = ground.path;
  const { contentOf, wordsOf, filesIn } = reading(ground);
  const asked = (cwd: string): Git => (args) => run(cwd, 'git', [...LOOK, ...args], { env: LOOK_ENV, timeout: 20_000 });

  /** `label`: which of these it is, in a name; `of`: the git folder of the one it is inside. */
  const namedIn = async (cwd: string, label = '', of?: string, been = new Set<string>()): Promise<NamedProgram[]> => {
    const line = (ran: { readonly code: number | null; readonly out: Buffer }): string | undefined => (ran.code === 0 ? ran.out.toString('utf8').replace(/\r?\n$/, '') : undefined);
    // As this system writes paths: git on Windows writes them with `/`, and one folder would be two.
    const [dir, common, top] = (await Promise.all(['--absolute-git-dir', '--git-common-dir', '--show-toplevel'].map((what) => asked(cwd)(['rev-parse', what])))).map(line).map((path) => (path === undefined ? undefined : resolve(cwd, path)));
    if (dir === undefined || common === undefined) return [];
    const [itsDir, itsCommon] = await Promise.all([real(dir), real(common)]);
    if (been.has(itsDir)) return [];
    been.add(itsDir);
    const work = top ?? dir;
    // `LOOK` turns hooks off, so where they are is asked without it.
    const [settings, hooks = ''] = await Promise.all([settingsIn(asked(work)), run(work, 'git', ['rev-parse', '--git-path', 'hooks'], { env: LOOK_ENV, timeout: 20_000 }).then(line)]);
    const found: NamedProgram[] = [];
    const add = (name: string, is: string, ...content: readonly string[]): void => void found.push({ name: `${label}${name}`, is, mark: markOf(label, name, ...content) });
    // The same in each checkout of the repository, wherever that is.
    const shown = (path: string): string => {
      const from = inside(path, common) ? (basename(common) === '.git' ? dirname(common) : common) : inside(path, work) ? work : undefined;
      return from === undefined ? path : relative(from, path).split(sep).join('/');
    };

    // Which repository this is at all. Where it is a folder beside the files, that says it.
    const holder = await (async (): Promise<string | undefined> => {
      for (let at = await real(cwd); ; at = dirname(at)) {
        if ((await ground.at(join(at, '.git'), true)) !== undefined) return at;
        if (dirname(at) === at) return undefined;
      }
    })();
    if (holder !== undefined && (itsDir !== join(holder, '.git') || itsCommon !== itsDir) && !(of !== undefined && inside(itsDir, of))) add('.git', itsDir, itsDir, itsCommon);
    // Files of a branch are written there.
    const itsTop = top === undefined ? undefined : await real(top);
    if (itsTop !== undefined && holder !== undefined && itsTop !== holder) add('core.worktree', itsTop, itsTop);

    for (const setting of settings.filter(names)) {
      // A script of the project it names is a part of it.
      const within = [...new Set(setting.value.match(/[^\s'"`;|&()<>=]+/g) ?? [])].map((word) => resolve(work, word)).filter((path) => inside(path, work) || inside(path, common));
      const kinds = await Promise.all(within.map((path) => ground.at(path)));
      const scripts = within.filter((_, at) => kinds[at]?.kind === 'file');
      add(setting.key, setting.value, setting.value, ...(await Promise.all(scripts.map(contentOf))));
    }

    const folder = hooks === '' ? undefined : resolve(work, hooks);
    const itsFolder = folder === undefined ? '' : await real(folder);
    const itsWork = await real(work);
    // The person's own folder of hooks, for all their repositories, is theirs to change.
    if (folder !== undefined && (settings.some(({ own, key }) => own && key === 'core.hookspath') || [itsWork, itsCommon, itsDir].some((one) => inside(itsFolder, one)) || [work, common, dir].some((one) => inside(folder, one)))) {
      const hook = async (path: string): Promise<void> => add(shown(path), await wordsOf(path), await contentOf(path));
      if (basename(folder) === '_') {
        // Made by a hook manager, which keeps the hooks themselves in the folder above: one thing, however many files.
        const files = (await filesIn(folder)).filter((name) => name !== '.gitignore');
        if (files.length > 0) add(shown(folder), files.slice(0, 6).join(', '), ...(await Promise.all(files.map(async (name) => `${name} ${await contentOf(join(folder, name))}`))));
        for (const name of await filesIn(dirname(folder))) if (HOOKS.has(name)) await hook(join(dirname(folder), name));
      }
      const its = inside(folder, common) || inside(folder, dir);
      for (const name of basename(folder) === '_' ? [] : await filesIn(folder, its)) if (its ? !name.endsWith('.sample') : HOOKS.has(name.replace(/\.exe$/i, ''))) await hook(join(folder, name));
    }

    // What git writes by name in its own folder goes where a link in its place leads (`logs/HEAD`, each branch).
    for (const one of new Set([dir, common])) for (const { path, to } of await ground.links(one, APART)) if (!inside(to, itsCommon)) add(shown(path), to, to);

    // A remote on this computer runs its own hooks when it is pushed to; an inner repository is looked into by git itself.
    const reached = [
      ...(await Promise.all(
        settings.filter(({ own, key }) => own && /^remote\..+\.(?:url|pushurl)$/s.test(key)).map(async ({ key, value }) => {
          const path = await ground.local(value, work);
          return path === undefined ? [] : [{ path, label: `${label}${key.replace(/^remote\.|\.(?:url|pushurl)$/g, '')}: ` }];
        }),
      )).flat(),
      ...(top === undefined ? [] : nestedOf(top, linksIn((await asked(top)(STAGED)).out.toString('utf8'))).map((path) => ({ path: join(top, path), label: `${label}${path}: ` }))),
    ];
    for (const one of reached) found.push(...(await namedIn(one.path, one.label, itsCommon, been)));
    return found;
  };

  return (cwd) => namedIn(cwd);
}

export function programsOf({ home, ground: own, elsewhere, now = () => new Date() }: ProgramsSetup): Programs {
  const namedIn = (project: string): Promise<NamedProgram[]> => {
    const { ground, folder } = elsewhere?.(project) ?? { ground: own, folder: project };
    return namedOn(ground)(folder);
  };
  const seeing = new Map<string, Promise<{ readonly named: readonly NamedProgram[]; readonly error?: unknown }>>();
  /** `pressed`: the person waits for it, and is told when the server is not reached. */
  const see = async (project: string, pressed: boolean): Promise<void> => {
    if (knownPrograms(home, project) !== undefined) return;
    const looking = seeing.get(project) ?? namedIn(project).then((named) => ({ named }), (error: unknown) => ({ named: [], error })).finally(() => seeing.delete(project));
    seeing.set(project, looking);
    const { named, ...failed } = await looking;
    if (pressed && 'error' in failed && failed.error instanceof FarError && failed.error.why === 'gone') throw failed.error;
    // Not readable: nothing in it is known, and each is asked about.
    if (knownPrograms(home, project) === undefined) keepPrograms(home, project, named.map(({ mark }) => mark), now());
  };
  return {
    seen: (folder) => see(real(folder), false),
    async unknown(folder) {
      const project = real(folder);
      await see(project, true);
      // A copy has the hooks and settings of the project it is a copy of: what was let through there holds here.
      const of = copyAt(home, project)?.of;
      const known = [knownPrograms(home, project), of === undefined ? undefined : knownPrograms(home, of)];
      const named = (await namedIn(project)).filter(({ mark }) => !known.some((marks) => marks?.has(mark) === true));
      return named.length === 0 ? undefined : { project, named };
    },
    allow: (project, marks) => keepPrograms(home, real(project), marks, now()),
  };
}
