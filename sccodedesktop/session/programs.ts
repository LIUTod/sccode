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
import { existsSync, lstatSync, readlinkSync, statSync } from 'node:fs';
import { readdir, readFile } from 'node:fs/promises';
import { basename, dirname, isAbsolute, join, relative, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';

import { inside, real } from '@sccode/hands';
import { keepPrograms, knownPrograms, linksIn, nestedOf, STAGED, type Home } from '@sccode/home/store';

import { copyAt } from './copies.ts';
import { LOOK, LOOK_ENV, settingsIn, type Git, type Setting } from './gitlook.ts';
import type { Run } from './repository.ts';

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
/** A file by its exact bytes and whether it can be run; what else is there, by its kind. */
async function contentOf(path: string): Promise<string> {
  const its = statSync(path, { throwIfNoEntry: false });
  // A pipe would hang whoever reads it.
  if (its?.isFile() !== true) return its === undefined ? 'nothing' : 'not a file';
  return `${createHash('sha256').update(await readFile(path)).digest('hex')}${process.platform !== 'win32' && (its.mode & 0o111) !== 0 ? '+x' : ''}`;
}
/** What the person is shown of a hook. */
async function wordsOf(path: string): Promise<string> {
  if (statSync(path, { throwIfNoEntry: false })?.isFile() !== true) return '';
  const text = (await readFile(path)).toString('utf8');
  return text.includes('\0') ? '' : text.length > SHOWN ? `${text.slice(0, SHOWN)}…` : text.trimEnd();
}
/** The files of a folder, by their paths in it; `deep`: also those of the folders in it. */
const filesIn = async (folder: string, deep = false): Promise<string[]> => (await readdir(folder, { withFileTypes: true, recursive: deep }).catch(() => [])).filter((one) => !one.isDirectory()).map((one) => relative(folder, join(one.parentPath, one.name))).sort();

export function programsOf({ home, run, now = () => new Date() }: { readonly home: Home; /** The person's git, as `repository.ts` runs it. */ readonly run: Run; readonly now?: () => Date }): Programs {
  const asked = (cwd: string): Git => (args) => run(cwd, 'git', [...LOOK, ...args], { env: LOOK_ENV, timeout: 20_000 });

  /** Everything the repository at `cwd` names, and the repositories an act on it reaches. `label`: which of these it is, in a name; `of`: the git folder of the one it is inside. */
  const namedIn = async (cwd: string, label = '', of?: string, been = new Set<string>()): Promise<NamedProgram[]> => {
    const line = (ran: { readonly code: number | null; readonly out: Buffer }): string | undefined => (ran.code === 0 ? ran.out.toString('utf8').replace(/\r?\n$/, '') : undefined);
    // As this system writes paths: git on Windows writes them with `/`, and one folder would be two.
    const [dir, common, top] = (await Promise.all(['--absolute-git-dir', '--git-common-dir', '--show-toplevel'].map((what) => asked(cwd)(['rev-parse', what])))).map(line).map((path) => (path === undefined ? undefined : resolve(cwd, path)));
    if (dir === undefined || common === undefined || been.has(real(dir))) return [];
    been.add(real(dir));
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
    const holder = ((): string | undefined => {
      for (let at = real(cwd); ; at = dirname(at)) {
        if (lstatSync(join(at, '.git'), { throwIfNoEntry: false }) !== undefined) return at;
        if (dirname(at) === at) return undefined;
      }
    })();
    if (holder !== undefined && (real(dir) !== join(holder, '.git') || real(common) !== real(dir)) && !(of !== undefined && inside(real(dir), of))) add('.git', real(dir), real(dir), real(common));
    // Files of a branch are written there.
    if (top !== undefined && holder !== undefined && real(top) !== holder) add('core.worktree', real(top), real(top));

    for (const setting of settings.filter(names)) {
      // A script of the project it names is a part of it.
      const scripts = [...new Set(setting.value.match(/[^\s'"`;|&()<>=]+/g) ?? [])].map((word) => resolve(work, word)).filter((path) => (inside(path, work) || inside(path, common)) && statSync(path, { throwIfNoEntry: false })?.isFile() === true);
      add(setting.key, setting.value, setting.value, ...(await Promise.all(scripts.map(contentOf))));
    }

    const folder = hooks === '' ? undefined : resolve(work, hooks);
    // The person's own folder of hooks, for all their repositories, is theirs to change.
    if (folder !== undefined && (settings.some(({ own, key }) => own && key === 'core.hookspath') || [work, common, dir].some((one) => inside(real(folder), real(one)) || inside(folder, one)))) {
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
    const walk = async (at: string, first: boolean): Promise<void> => {
      for (const entry of await readdir(at, { withFileTypes: true }).catch(() => [])) {
        const path = join(at, entry.name);
        if (entry.isSymbolicLink()) {
          const to = leadsTo(path);
          if (!inside(to, real(common))) add(shown(path), to, to);
        } else if (entry.isDirectory() && !(first && APART.has(entry.name))) await walk(path, false);
      }
    };
    for (const one of new Set([dir, common])) await walk(one, true);

    // A remote on this computer runs its own hooks when it is pushed to; an inner repository is looked into by git itself.
    const reached = [
      ...settings.filter(({ own, key }) => own && /^remote\..+\.(?:url|pushurl)$/s.test(key)).flatMap(({ key, value }) => {
        const path = localPath(value, work);
        return path === undefined ? [] : [{ path, label: `${label}${key.replace(/^remote\.|\.(?:url|pushurl)$/g, '')}: ` }];
      }),
      ...(top === undefined ? [] : nestedOf(top, linksIn((await asked(top)(STAGED)).out.toString('utf8'))).map((path) => ({ path: join(top, path), label: `${label}${path}: ` }))),
    ];
    for (const one of reached) found.push(...(await namedIn(one.path, one.label, real(common), been)));
    return found;
  };

  const seeing = new Map<string, Promise<void>>();
  const its: Programs = {
    async seen(folder) {
      const project = real(folder);
      if (knownPrograms(home, project) !== undefined) return;
      const going =
        seeing.get(project) ??
        namedIn(project)
          // Not readable: nothing in it is known, and each is asked about.
          .catch(() => [])
          .then((named) => (knownPrograms(home, project) === undefined ? keepPrograms(home, project, named.map(({ mark }) => mark), now()) : undefined))
          .finally(() => seeing.delete(project));
      seeing.set(project, going);
      await going;
    },
    async unknown(folder) {
      const project = real(folder);
      if (knownPrograms(home, project) === undefined) await its.seen(project);
      // A copy has the hooks and settings of the project it is a copy of: what was let through there holds here.
      const of = copyAt(home, project)?.of;
      const known = [knownPrograms(home, project), of === undefined ? undefined : knownPrograms(home, of)];
      const named = (await namedIn(project)).filter(({ mark }) => !known.some((marks) => marks?.has(mark) === true));
      return named.length === 0 ? undefined : { project, named };
    },
    allow: (project, marks) => keepPrograms(home, real(project), marks, now()),
  };
  return its;
}

/** Where a link leads, also to where nothing is yet: git would make the file there. */
function leadsTo(link: string): string {
  let at = link;
  for (let links = 0; links < 40 && lstatSync(at, { throwIfNoEntry: false })?.isSymbolicLink() === true; links += 1) at = resolve(real(dirname(at)), readlinkSync(at));
  return real(at);
}

/** Where a remote's address leads on this computer; undefined: it is somewhere else, or nothing is there. */
function localPath(address: string, from: string): string | undefined {
  let path: string;
  try {
    // `host:path` is another computer, unless a folder comes before the colon; on Windows `C:\…` is not.
    if (/^file:\/\//i.test(address)) path = fileURLToPath(address);
    else if (isAbsolute(address) || !/^[^/\\]*:/.test(address)) path = resolve(from, address);
    else return undefined;
    return existsSync(path) && statSync(path).isDirectory() ? real(path) : undefined;
  } catch {
    return undefined;
  }
}
