/**
 * Git asked how a repository stands, without running a program the repository names.
 *
 * Its settings, its hooks and its `.gitattributes` are files of the project, which what the agent runs may write
 * (`git init` and `git remote add` write them too), and git runs what they name wherever it is called from: a status
 * runs `core.fsmonitor`, and `filter.<name>.clean` on a changed file. sccode's own git runs outside the lock, so what
 * only looks runs none of them. The person's own settings, in their home, hold as everywhere.
 *
 * Every question goes with `LOOK` and `LOOK_ENV`. One that reads the files of the project (`status`, a `diff` with
 * them, `add`), or that writes an index, also one of its own (`write-tree`: a file as young as the index is read once
 * more), goes with what `passingOver` gives as well: filters have names of their own, so git is asked first which the
 * repository names. And it leaves inner repositories alone (`--ignore-submodules`, `nestedOf`): git looks
 * into one by running itself there, under that one's settings.
 */

import { EMPTY_TO_GIT, NOT_FROM_HERE } from '@sccode/home/store';

export { behind, clearLocks, EMPTY_TO_GIT, endWhole, gitProgram, linkText, madeWhole, NOT_FROM_HERE, oneAtATime, oneThread, programAt, restsFor, Round, tookTooLong, wasInTime } from '@sccode/home/store';

/** No hook, no watcher of files, no program that shows whether a commit is signed. */
export const LOOK: readonly string[] = ['core.fsmonitor=false', `core.hooksPath=${EMPTY_TO_GIT}`, 'log.showSignature=false', 'core.quotePath=false'].flatMap((one) => ['-c', one]);
/** Git's lock not taken, nobody asked for a password; and nothing fetched: an object kept only at the remote would be got through `core.sshCommand`. */
export const LOOK_ENV: Readonly<Record<string, string>> = { ...NOT_FROM_HERE, GIT_OPTIONAL_LOCKS: '0', GIT_TERMINAL_PROMPT: '0', GIT_NO_LAZY_FETCH: '1', GIT_ALLOW_PROTOCOL: 'none' };

/** What git ends with when it does not know an option. */
export const NOT_KNOWN = 129;

/** Runs git in one folder. */
export type Git = (args: readonly string[]) => Promise<{ readonly code: number | null; readonly out: Buffer }>;

export interface Setting {
  /** As git writes it: the section and the variable in small letters, what is between them as it is. */
  readonly key: string;
  readonly value: string;
  /** The repository's own, or of a file it includes; not the person's. */
  readonly own: boolean;
}

/** Every setting that holds there, in git's order: the last of a key counts. */
export async function settingsIn(git: Git): Promise<Setting[]> {
  const ran = await git(['config', '--list', '--show-scope', '-z']);
  if (ran.code === NOT_KNOWN) return settingsApart(git);
  if (ran.code !== 0) throw new Error('the settings of this repository cannot be read by git');
  const pieces = ran.out.toString('utf8').split('\0');
  const found: Setting[] = [];
  for (let at = 0; at + 1 < pieces.length; at += 2) {
    const [scope, entry] = [pieces[at]!, pieces[at + 1]!];
    const end = entry.indexOf('\n');
    // A key alone stands for true.
    found.push({ key: end < 0 ? entry : entry.slice(0, end), value: end < 0 ? 'true' : entry.slice(end + 1), own: scope === 'local' || scope === 'worktree' });
  }
  return found;
}

/** The same of a git that does not say where a setting is from (before 2.26): the repository's own are asked for by themselves. */
async function settingsApart(git: Git): Promise<Setting[]> {
  const listed = async (...which: readonly string[]): Promise<readonly string[]> => {
    const { code, out } = await git(['config', ...which, '--list', '-z']);
    if (code !== 0) throw new Error('the settings of this repository cannot be read by git');
    return out.toString('utf8').split('\0').filter((entry) => entry !== '');
  };
  const inside = (await git(['rev-parse', '--git-dir'])).code === 0;
  const [all, own] = await Promise.all([listed(), inside ? listed('--local', '--includes') : []]);
  // Listed after the person's own, before what git was called with.
  const its = new Set(own);
  return all.map((entry) => {
    const end = entry.indexOf('\n');
    return { key: end < 0 ? entry : entry.slice(0, end), value: end < 0 ? 'true' : entry.slice(end + 1), own: its.has(entry) };
  });
}

const FILTER = /^filter\.(.+)\.[^.]+$/s;
const HOOK = /^hook\.(.+)\.[^.]+$/s;
/** Programs that the filter for large files, which is mostly the person's own, runs for a repository. */
const FOR_LARGE = /^lfs\.(?:extension|customtransfer)\.|^lfs\.(?:.+\.)?standalonetransferagent$/s;

export interface Over {
  /** Go before git's command. */
  readonly args: readonly string[];
  /** The filters not run at all: a file kept through one is as it is on disk. */
  readonly filters: ReadonlySet<string>;
}

/** What keeps git from running the filters a repository names: each is as the person's own settings have it, or none. */
export async function passingOver(git: Git): Promise<Over> {
  const all = await settingsIn(git);
  const own = all.filter((one) => one.own).map(({ key }) => key);
  const named = (pattern: RegExp): string[] => own.flatMap((key) => pattern.exec(key)?.[1] ?? []);
  const large = own.some((key) => FOR_LARGE.test(key));
  const filters = new Set<string>();
  const args: string[] = [];
  const set = (key: string, value: string): void => {
    // `-c` ends the key at the first `=`: this one would stay as it is.
    if (key.includes('=')) throw new Error(`git cannot be kept from running what this repository names as ${key}`);
    args.push('-c', `${key}=${value}`);
  };
  for (const name of new Set([...named(FILTER), ...(large ? ['lfs'] : [])])) {
    const none = name === 'lfs' && large;
    const its = (field: string): boolean => none || own.includes(`filter.${name}.${field}`);
    const mine = (field: string): string => (none ? undefined : all.findLast((one) => !one.own && one.key === `filter.${name}.${field}`)?.value) ?? '';
    // Only what the repository says of it: a `process` said to be empty turns `clean` off as well.
    for (const field of ['clean', 'smudge', 'process']) if (its(field)) set(`filter.${name}.${field}`, mine(field));
    const runs = mine('process') !== '' || (mine('clean') !== '' && !its('process'));
    if (!runs) filters.add(name);
    if (!runs || its('required')) set(`filter.${name}.required`, runs ? mine('required') || 'false' : 'false');
  }
  // Hooks named in settings, which newer versions of git run beside those in the folder.
  for (const name of new Set(named(HOOK))) set(`hook.${name}.enabled`, 'false');
  return { args, filters };
}
