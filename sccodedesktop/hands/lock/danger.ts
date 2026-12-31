/**
 * What a command does that cannot be taken back: deleting what an undo does not bring
 * back, overwriting or deleting what is on a remote, rewriting a repository's history, dropping a database, publishing.
 * The lock asks the person for each of these, once, and no rule answers for them.
 *
 * It has to be right when it speaks: a warning people see for everyday commands is one they stop reading. So it goes by
 * the commands a line really runs (`reading.ts`), looks at what is on disk, and says nothing of what it cannot tell (a
 * path only the shell knows, a script it would have to open). It is a rule that reads text, not a wall: written another
 * way, a command gets past it, and the sandbox and the undo are what hold then.
 */

import { lstatSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { homedir, tmpdir } from 'node:os';
import * as own from 'node:path';
import type { posix } from 'node:path';

import { asWindows } from '../gitbash.ts';
import { fedBy, HANDED, HANDED_NAME, lineOf, looksFor, NO_ONES, runsHanded, startsForEach, textFor, workedOut, type Line } from './handed.ts';
import { hostAt, reachesOut, runThere } from './outward.ts';
import { inside, real, writeVerdict, type Places } from './places.ts';
import { commandsIn, programOf, startedIn, STARTERS, STARTERS_THERE, type Command, type Dialect, type Word } from './reading.ts';
import { takenAwayInWindows } from './windows.ts';

export type DangerKind =
  /** Files deleted that an undo does not bring back. */
  | 'delete'
  /** A branch on the remote overwritten. */
  | 'force-push'
  /** Something on a remote deleted: a branch, a repository, a bucket, a cluster's resources. */
  | 'remote'
  /** A repository's own history rewritten, or its folder deleted. */
  | 'history'
  /** Changes set aside with `git stash`, dropped. */
  | 'stash'
  /** Files put back as they are in a commit, with changes of theirs that are in none. */
  | 'changes'
  | 'database'
  /** Data volumes of containers removed. */
  | 'volume'
  /** A package or a release made public. */
  | 'publish'
  /** A disk erased or written over. */
  | 'disk';

export interface Danger {
  readonly kind: DangerKind;
  /** The part of the command line that does it. */
  readonly start: number;
  readonly end: number;
  /** To what, as short as it can be named: paths, a branch, a package, a table. Empty when it cannot be told. */
  readonly what: readonly string[];
  /** For a delete: why an undo does not bring these back; absent when only the shell knows what goes. */
  readonly why?: 'ignored' | 'outside' | 'not-kept';
}

/** Something an undo would not bring back, and why. */
export interface Lost {
  readonly path: string;
  readonly why: 'ignored' | 'outside' | 'not-kept';
  /** The project's own repository has been asked: it is in no commit as it is, nor ignored. */
  readonly own?: true;
  /** Of these, a file git has, but not as it is now. */
  readonly changed?: true;
}

/**
 * Of these paths of the project, what an undo would not bring back: the path itself, or what lies in it. `not-kept`:
 * there are no snapshots here, or it is a repository of its own, which they do not look into.
 */
export type LostIn = (paths: readonly string[]) => Promise<readonly Lost[]>;

type Soon<T> = T | Promise<T>;
/** How what a line names is looked up: on this computer's disk, or on that of the server it runs on. */
export interface Lookup {
  /** As that machine writes its paths. */
  readonly path: Pick<typeof posix, 'basename' | 'dirname' | 'join' | 'relative' | 'resolve' | 'sep'>;
  inside(path: string, folder: string): boolean;
  /** Links followed for the part of a path that is there. */
  real(path: string): Soon<string>;
  /** What is at a path, a link as itself; undefined when nothing is. */
  kind(path: string): Soon<'folder' | 'file' | undefined>;
  /** Whether it is a folder, or leads to one. */
  isFolder(path: string): Soon<boolean>;
  names(folder: string): Soon<readonly string[] | undefined>;
  text(path: string): Soon<string | undefined>;
  /** The path the lock's table has for it. */
  known(path: string): string;
}
export const HERE: Lookup = {
  path: own,
  inside,
  real,
  kind(path) {
    try {
      const found = lstatSync(path, { throwIfNoEntry: false });
      return found === undefined ? undefined : found.isDirectory() ? 'folder' : 'file';
    } catch (error) {
      // Under what is a file now there is nothing; where it cannot be looked, something may be.
      return (error as NodeJS.ErrnoException).code === 'ENOTDIR' ? undefined : 'file';
    }
  },
  isFolder(path) {
    try {
      return statSync(path).isDirectory();
    } catch {
      return false;
    }
  },
  names(folder) {
    try {
      return readdirSync(folder);
    } catch {
      return undefined;
    }
  },
  text(path) {
    try {
      return readFileSync(path, 'utf8');
    } catch {
      return undefined;
    }
  },
  known: (path) => path,
};

export interface Ground {
  readonly project: string;
  /** The folders worked in beside it: what is said of the project is said of each. */
  readonly folders?: readonly string[];
  /** Where the command runs. */
  readonly cwd: string;
  readonly places: Places;
  /** The operating system keeps the command to the places it may write: elsewhere it deletes nothing. */
  readonly confined: boolean;
  readonly lost?: LostIn;
  readonly dialect?: Dialect;
  readonly user?: string;
  /** The line runs on a server, whose paths all of these are: how they are looked up there. */
  readonly there?: Lookup;
}

/**
 * Folders and files that a build, a test run or an install makes again: deleting these is everyday work and loses
 * nothing. Of these names only programs make use, wherever they are.
 */
const MADE_AGAIN: ReadonlySet<string> = new Set([
  'node_modules', 'bower_components', '.venv', 'venv', '__pycache__', '.pytest_cache', '.mypy_cache', '.ruff_cache', '.tox', '.nox', '.eggs', 'htmlcov', '.ipynb_checkpoints',
  '.nyc_output', '.next', '.nuxt', '.output', '.svelte-kit', '.angular', '.astro', '.docusaurus', '.turbo', '.nx', '.cache', '.parcel-cache', '.vite', '.expo', '.gradle', '.dart_tool', 'deriveddata', '.build', 'elm-stuff', 'storybook-static', 'test-results', 'playwright-report',
  '.ds_store', 'thumbs.db', '.eslintcache', '.stylelintcache', '.coverage',
]);
const MADE_AGAIN_FILE = /\.(?:log|tmp|temp|pyc|pyo|o|class|tsbuildinfo|swp|swo|pid|lock\.tmp)$/i;
/** People name folders of their own so, too: made again when the project ignores them, or a build is described beside them. */
const MAYBE_MADE_AGAIN: ReadonlySet<string> = new Set(['dist', 'build', 'out', 'target', 'release', 'debug', 'obj', 'coverage', 'pods', '_build', 'deps', 'vendor', 'tmp', 'temp', '.tmp', '.temp', 'logs']);
const MAYBE_MADE_AGAIN_FILE = /\.(?:obj|map|bak|orig|egg-info)$/i;
/** Files that describe a build or what it is made of. */
const DESCRIBES_A_BUILD = /^(?:package\.json|deno\.jsonc?|tsconfig\.json|cargo\.toml|pyproject\.toml|setup\.(?:py|cfg)|requirements\.txt|go\.mod|pom\.xml|(?:build|settings)\.gradle(?:\.kts)?|build\.sbt|cmakelists\.txt|(?:gnu)?makefile|meson\.build|gemfile|composer\.json|podfile|package\.swift|pubspec\.yaml|mix\.exs|.+\.(?:sln|csproj|fsproj|vcxproj|xcodeproj|xcworkspace))$/i;

type Paths = Lookup['path'];
const partsOf = ({ relative, sep }: Paths, path: string, from: string): string[] => relative(from, path).split(sep);
const madeAgain = (paths: Paths, path: string, from: string): boolean => partsOf(paths, path, from).some((part) => MADE_AGAIN.has(part.toLowerCase())) || MADE_AGAIN_FILE.test(path);
const maybeMadeAgain = (paths: Paths, path: string, from: string): boolean => partsOf(paths, path, from).some((part) => MAYBE_MADE_AGAIN.has(part.toLowerCase())) || MAYBE_MADE_AGAIN_FILE.test(path);
/** Whether a build is described in the folder that holds one of these. */
async function builtThere(disk: Lookup, path: string, from: string): Promise<boolean> {
  const parts = partsOf(disk.path, path, from);
  for (const [n, part] of parts.entries()) {
    if (MAYBE_MADE_AGAIN.has(part.toLowerCase()) && ((await disk.names(disk.path.join(from, ...parts.slice(0, n)))) ?? []).some((name) => DESCRIBES_A_BUILD.test(name))) return true;
  }
  return false;
}
/** The name of a temporary folder or file made there and then. */
export const MADE_THERE = /^(["']?)(?:\$\(|`)\s*(?:\S*\/)?mktemp\b[^;&|()`]*(?:\)|`)\1$/;
/** What git leaves when it is cut off, and then refuses to work beside. */
const LEFT_LOCK = /\.lock$/;

/** The most deleted things named on the card; the rest are counted by the face. */
const NAMED = 20;

/** Variables set earlier in the same line, and the folder it has moved to (`undefined`: somewhere only the shell knows). */
interface State {
  readonly values: Map<string, string>;
  readonly folders: Map<string, string | undefined>;
  /** The folder it stood in before that one, which `cd -` goes back to. */
  readonly past: Map<string, string | undefined>;
  /** The folders `popd` goes back to, the last one left at the end. */
  readonly left: Map<string, (string | undefined)[]>;
  /** What a loop goes through, by its variable. */
  readonly loops: Map<string, readonly Word[]>;
  /** Variables holding a temporary folder or file made on the same line. */
  readonly made: Set<string>;
  /** On a server, the commands whose output a variable holds. */
  readonly from: Map<string, readonly Command[]>;
  /** What `$TMPDIR` is where the line runs, when that is not here. */
  readonly temporary?: string;
}

/** A word's value, when it can be told without running anything. */
export function valueOf(word: Pick<Word, 'text' | 'open' | 'only' | 'names' | 'tilde'>, state: Pick<State, 'values' | 'temporary'>, user: string, cwd: string | undefined): string | undefined {
  let text = word.text;
  if (word.open) {
    if (!word.only) return undefined;
    for (const name of word.names) {
      const value = state.values.get(name) ?? (name === 'HOME' ? user : name === 'PWD' ? cwd : name === 'TMPDIR' ? (state.temporary ?? tmpdir()) : undefined);
      if (value === undefined) return undefined;
      text = text.replace(`\${${name}}`, () => value);
    }
  }
  // `~name` is another person's folder: not known here.
  if (word.tilde) return text === '~' || /^~[\\/]/.test(text) ? `${user}${text.slice(1)}` : undefined;
  return text;
}

/** What `NAME=value` sets, when that is what the word is and the value can be told. */
export function assigned(word: Word, state: Pick<State, 'values' | 'temporary'>, user: string, cwd: string | undefined): { readonly name: string; readonly value: string | undefined } | undefined {
  const set = /^([A-Za-z_][A-Za-z0-9_]*)=(.*)$/s.exec(word.text);
  if (set === null) return undefined;
  return { name: set[1]!, value: valueOf({ ...word, text: set[2]!, tilde: set[2]!.startsWith('~') }, state, user, cwd) };
}

/** `{a,b}` written out, when it is that simple. */
function braces(text: string): string[] {
  const found = /^([^{}]*)\{([^{}]*,[^{}]*)\}(.*)$/s.exec(text);
  if (found === null) return [text];
  return found[2]!.split(',').flatMap((part) => braces(`${found[1]!}${part}${found[3]!}`));
}

/** The most files looked at for one pattern. */
const MOST_FOUND = 500;
/** The files a pattern names, as the shell would list them; undefined when that is more than `*` and `?` in names. */
async function globbed({ path: { join, sep }, names }: Lookup, path: string): Promise<string[] | undefined> {
  if (!/[*?[]/.test(path)) return [path];
  const parts = path.split(sep === '/' ? '/' : /[\\/]/);
  let found = [path.startsWith('/') || path.startsWith('\\') ? sep : ''];
  for (const [index, part] of parts.entries()) {
    if (index === 0 && part === '') continue;
    if (!/[*?[]/.test(part)) {
      found = found.map((base) => (base === '' ? part : join(base, part)));
      continue;
    }
    if (part.includes('[') || part.includes('**')) return undefined;
    const like = new RegExp(`^${part.replace(/[.+^${}()|\\]/g, '\\$&').replace(/\*/g, '.*').replace(/\?/g, '.')}$`);
    const next: string[] = [];
    for (const base of found) {
      // Of very many the first will do: they are asked about together, and named only in part.
      if (next.length > MOST_FOUND) break;
      for (const name of (await names(base === '' ? '.' : base)) ?? []) if (like.test(name) && (part.startsWith('.') || !name.startsWith('.'))) next.push(join(base, name));
    }
    found = next.slice(0, MOST_FOUND);
  }
  return found;
}

const SHELLS: ReadonlySet<string> = new Set(['sh', 'bash', 'zsh', 'dash', 'ksh', 'ash']);
/** What a shell goes to another folder by. */
export const GOES = /^(?:cd|chdir|sl|set-location|pushd|push-location|popd|pop-location)$/;
/**
 * What of a line says where the shell stands once it has run: the folders it goes to, and the variables that may name
 * them. Of each, the row of the line it begins in. What a shell of its own does (`( … )`) stays in that one.
 */
export function goesIn(line: string, dialect: Dialect = 'posix'): readonly { readonly text: string; readonly row: number }[] {
  return (commandsIn(line, dialect) ?? []).flatMap((command) => {
    if (command.within.length > 0) return [];
    const words = startedIn(command.words);
    const sets = words.length === 0 || /^(?:export|local|readonly)$/.test(words[0]!.text);
    const its = words.length === 0 ? command.words : words;
    // What is worked out on the way (`$(…)`) is a command of its own, and is not known.
    if (sets ? its.some((word) => word.open && !word.only) : !GOES.test(programOf(words[0]!.text))) return [];
    return [{ text: line.slice(its[0]!.start, its.at(-1)!.end), row: line.slice(0, its[0]!.start).split('\n').length - 1 }];
  });
}

interface Call {
  readonly program: string;
  /** The arguments whose value is known; an unknown one is undefined, in its place. */
  readonly args: readonly (string | undefined)[];
  readonly words: readonly Word[];
  readonly start: number;
  readonly end: number;
  /** Text on its input: a here-document, or what `echo` hands it through a pipe. */
  readonly input?: string;
  /** Whether all that a word only the shell knows may name is made again. */
  readonly again?: ((word: Word) => Promise<boolean>) | undefined;
}

const known = (args: readonly (string | undefined)[]): string[] => args.filter((arg): arg is string => arg !== undefined);
const flag = (call: Call, ...names: readonly string[]): boolean => known(call.args).some((arg) => names.some((name) => arg === name || arg.startsWith(`${name}=`)));
/** A one-letter option, alone or in a cluster (`-rf`). */
const letter = (call: Call, one: string): boolean => known(call.args).some((arg) => /^-[A-Za-z]+$/.test(arg) && arg.includes(one));
/** The arguments that are not options, those options that take a value skipped with it. */
function operands(call: Call, valued: ReadonlySet<string> = new Set()): (string | undefined)[] {
  const found: (string | undefined)[] = [];
  let ended = false;
  for (let i = 0; i < call.args.length; i += 1) {
    const arg = call.args[i];
    if (!ended && arg === '--') ended = true;
    else if (!ended && arg !== undefined && arg.startsWith('-') && arg !== '-') {
      if (valued.has(arg)) i += 1;
    } else found.push(arg);
  }
  return found;
}
/** The value after an option (`-c x`, `--command=x`). */
function optionValues(call: Call, names: readonly string[]): string[] {
  const found: string[] = [];
  call.args.forEach((arg, i) => {
    if (arg === undefined) return;
    const name = names.find((one) => arg === one || arg.startsWith(`${one}=`) || (one.length === 2 && arg.startsWith(one) && arg.length > 2 && !arg.startsWith('--')));
    if (name === undefined) return;
    const value = arg === name ? call.args[i + 1] : arg.slice(name.length).replace(/^=/, '');
    if (value !== undefined) found.push(value);
  });
  return found;
}

type Found = Omit<Danger, 'start' | 'end'>;

/** Statements that lose data: a database, a schema, a table dropped or emptied. Names of what, or none when it is safe. */
export function dropped(sql: string): string[] {
  const plain = sql.replace(/--[^\n]*/g, ' ').replace(/\/\*[\s\S]*?\*\//g, ' ').replace(/'(?:[^']|'')*'/g, "''");
  const found: string[] = [];
  const name = (text: string | undefined): string => (text ?? '').replace(/["`[\]]/g, '').replace(/[;,].*$/s, '');
  for (const statement of plain.split(';')) {
    const text = statement.replace(/\s+/g, ' ').trim();
    const drop = /^drop (?:database|schema|table|materialized view|keyspace) (?:if exists )?(\S+)/i.exec(text) ?? /^truncate (?:table )?(?:only )?(\S+)/i.exec(text) ?? /^alter table (?:if exists )?(?:only )?(\S+) drop (?:column )?(?!constraint|index|foreign|primary|default|not )\S+/i.exec(text) ?? /^delete from (?:only )?(\S+)$/i.exec(text);
    if (drop !== null) found.push(name(drop[1]));
  }
  return found;
}

const SQL_CLIENTS: Readonly<Record<string, readonly string[]>> = {
  psql: ['-c', '--command'],
  mysql: ['-e', '--execute'],
  mariadb: ['-e', '--execute'],
  sqlcmd: ['-Q', '-q'],
  cockroach: ['-e', '--execute'],
  'clickhouse-client': ['-q', '--query'],
  sqlite3: [],
  duckdb: ['-c', '-s'],
};

/** Command words that end something on a service, by program: every word given must come, in this order, among the first operands. */
const ENDS: readonly { readonly program: string; readonly words: readonly string[]; readonly kind: DangerKind; readonly not?: readonly string[]; readonly need?: readonly string[]; readonly what?: readonly string[] }[] = [
  { program: 'gh', words: ['repo', 'delete'], kind: 'remote' },
  { program: 'gh', words: ['release', 'delete'], kind: 'remote' },
  { program: 'gh', words: ['release', 'create'], kind: 'publish', not: ['--draft', '-d'] },
  { program: 'glab', words: ['repo', 'delete'], kind: 'remote' },
  { program: 'npm', words: ['unpublish'], kind: 'remote', not: ['--dry-run'] },
  { program: 'aws', words: ['s3', 'rb'], kind: 'remote' },
  { program: 'aws', words: ['s3', 'rm'], kind: 'remote', not: ['--dryrun'] },
  { program: 'gsutil', words: ['rm'], kind: 'remote' },
  { program: 'gsutil', words: ['rb'], kind: 'remote' },
  { program: 'terraform', words: ['destroy'], kind: 'remote' },
  { program: 'tofu', words: ['destroy'], kind: 'remote' },
  { program: 'terraform', words: ['apply'], kind: 'remote', need: ['-destroy', '--destroy'] },
  { program: 'pulumi', words: ['destroy'], kind: 'remote' },
  { program: 'kubectl', words: ['delete'], kind: 'remote', not: ['--dry-run'] },
  { program: 'helm', words: ['uninstall'], kind: 'remote', not: ['--dry-run'] },
  { program: 'helm', words: ['delete'], kind: 'remote', not: ['--dry-run'] },
  { program: 'heroku', words: ['apps:destroy'], kind: 'remote' },
  { program: 'heroku', words: ['pg:reset'], kind: 'database' },
  { program: 'fly', words: ['apps', 'destroy'], kind: 'remote' },
  { program: 'flyctl', words: ['apps', 'destroy'], kind: 'remote' },
  { program: 'docker', words: ['volume', 'rm'], kind: 'volume' },
  { program: 'docker', words: ['volume', 'prune'], kind: 'volume' },
  { program: 'docker', words: ['compose', 'down'], kind: 'volume', need: ['-v', '--volumes'] },
  { program: 'docker-compose', words: ['down'], kind: 'volume', need: ['-v', '--volumes'] },
  { program: 'docker', words: ['system', 'prune'], kind: 'volume', need: ['--volumes'] },
  { program: 'podman', words: ['volume', 'rm'], kind: 'volume' },
  { program: 'podman', words: ['volume', 'prune'], kind: 'volume' },
  // All that an account has run at set times, in no file that a snapshot keeps.
  { program: 'crontab', words: [], kind: 'delete', need: ['-r', '-ri', '-ir'], what: ['crontab'] },
  { program: 'dropdb', words: [], kind: 'database' },
  { program: 'prisma', words: ['migrate', 'reset'], kind: 'database' },
  { program: 'prisma', words: ['db', 'push'], kind: 'database', need: ['--force-reset'] },
  { program: 'supabase', words: ['db', 'reset'], kind: 'database' },
  { program: 'rails', words: ['db:drop'], kind: 'database' },
  { program: 'rails', words: ['db:reset'], kind: 'database' },
  { program: 'rails', words: ['db:migrate:reset'], kind: 'database' },
  { program: 'rake', words: ['db:drop'], kind: 'database' },
  { program: 'rake', words: ['db:reset'], kind: 'database' },
  { program: 'sequelize', words: ['db:drop'], kind: 'database' },
  { program: 'sequelize-cli', words: ['db:drop'], kind: 'database' },
  { program: 'typeorm', words: ['schema:drop'], kind: 'database' },
  { program: 'wp', words: ['db', 'reset'], kind: 'database' },
  { program: 'wp', words: ['db', 'drop'], kind: 'database' },
  { program: 'cargo', words: ['publish'], kind: 'publish', not: ['--dry-run', '-n'] },
  { program: 'twine', words: ['upload'], kind: 'publish' },
  { program: 'poetry', words: ['publish'], kind: 'publish', not: ['--dry-run'] },
  { program: 'uv', words: ['publish'], kind: 'publish', not: ['--dry-run'] },
  { program: 'flit', words: ['publish'], kind: 'publish' },
  { program: 'hatch', words: ['publish'], kind: 'publish' },
  { program: 'gem', words: ['push'], kind: 'publish' },
  { program: 'nuget', words: ['push'], kind: 'publish' },
  { program: 'dotnet', words: ['nuget', 'push'], kind: 'publish' },
  { program: 'mvn', words: ['deploy'], kind: 'publish' },
  { program: 'vsce', words: ['publish'], kind: 'publish' },
  { program: 'ovsx', words: ['publish'], kind: 'publish' },
  { program: 'pod', words: ['trunk', 'push'], kind: 'publish' },
  { program: 'dart', words: ['pub', 'publish'], kind: 'publish', not: ['--dry-run', '-n'] },
  { program: 'flutter', words: ['pub', 'publish'], kind: 'publish', not: ['--dry-run', '-n'] },
  { program: 'mix', words: ['hex.publish'], kind: 'publish', not: ['--dry-run'] },
  { program: 'changeset', words: ['publish'], kind: 'publish' },
  { program: 'lerna', words: ['publish'], kind: 'publish' },
];

/** What stands before the command in `docker exec` and the like and takes a value. */
const CONTAINER_TAKES: ReadonlySet<string> = new Set(['-H', '--host', '-c', '--context', '--config', '-l', '--log-level', '-f', '--file', '-p', '--project-name', '--project-directory', '--profile', '--ansi', '--progress', '--parallel', '-e', '--env', '--env-file', '-u', '--user', '-w', '--workdir', '--index', '--detach-keys', '--name', '--label', '-v', '--volume', '--publish', '--entrypoint']);
/** The words of what a command has run in a container (`docker exec db …`, `docker compose exec db …`, `kubectl exec db -- …`); undefined for one that has nothing run in one. */
function runInContainer(words: readonly Word[]): readonly Word[] | undefined {
  const program = programOf(words[0]!.text);
  if (program === 'kubectl') {
    const at = words.findIndex(({ text }) => text === '--');
    return words.slice(1, Math.max(at, 1)).some(({ text }) => text === 'exec') ? words.slice(at + 1) : undefined;
  }
  if (!/^(?:docker|podman|nerdctl)(?:-compose)?$/.test(program)) return undefined;
  const past = (at: number): number => (words[at]?.text.startsWith('-') === true ? past(at + (CONTAINER_TAKES.has(words[at]!.text) ? 2 : 1)) : at);
  const first = past(1);
  const composed = program.endsWith('-compose') || words[first]?.text === 'compose';
  const does = /^(?:compose|container)$/.test(words[first]?.text ?? '') ? past(first + 1) : first;
  return words[does]?.text === 'exec' || (composed && words[does]?.text === 'run') ? words.slice(past(does + 1) + 1) : undefined;
}
/** What works on files, a repository or a device: in a container these are its own. */
const ITS_OWN = /^(?:rm|unlink|shred|trash-empty|g?find|git|git-filter-repo|bfg|npm|pnpm|yarn|bun|sqlite3|duckdb|mkfs.*|wipefs|dd|diskutil|xargs)$/;

/** Options of package managers and others that take a value, so the value is not taken for the command word. */
const VALUED: ReadonlySet<string> = new Set(['--filter', '-F', '--dir', '-C', '--prefix', '--cwd', '-w', '--workspace', '--registry', '--tag', '--access', '--otp', '--context', '-n', '--namespace', '--kubeconfig', '--profile', '--region', '-f', '--file', '-p', '--project-name', '--repo', '-R', '--schema', '--config', '-H', '--host', '-U', '--username', '-u', '--user', '-h', '-P', '--port', '-d', '--dbname', '-D', '--database', '--notes', '--notes-file', '--title', '-t', '--target']);

/** Those of `mysqladmin`, where `-f` and `-p` stand alone. */
const ADMIN_VALUED: ReadonlySet<string> = new Set(['-h', '--host', '-u', '--user', '-P', '--port', '-S', '--socket', '-i', '--sleep', '-c', '--count', '--protocol', '--connect-timeout', '--shutdown-timeout']);

/** What a search finds, where it starts something for it: no line has a variable of this name. */
const FOUND = 'find {}';
const FOUND_NAME: Word = { ...HANDED_NAME, text: `\${${FOUND}}`, names: [FOUND] };
const STARTS = /^-(?:exec|ok)(?:dir)?$/;

const DEVICE = /^\/dev\/(?!null$|zero$|full$|random$|urandom$|stdin$|stdout$|stderr$|fd\/|tty|shm\/)/;

/** The package that would be published, from the folder it is published from; `private` ones a registry refuses. */
async function packageIn(disk: Lookup, folder: string | undefined): Promise<{ readonly name: string } | 'private' | undefined> {
  if (folder === undefined) return undefined;
  try {
    const its = JSON.parse((await disk.text(disk.path.join(folder, 'package.json'))) ?? '') as { name?: unknown; version?: unknown; private?: unknown };
    if (its.private === true) return 'private';
    return typeof its.name === 'string' ? { name: typeof its.version === 'string' ? `${its.name}@${its.version}` : its.name } : undefined;
  } catch {
    return undefined;
  }
}

/** What `git clean` takes: where it looks (all of it when none is given), what it is told to leave, and whether whole folders go. */
interface Clean {
  readonly paths: readonly (string | undefined)[];
  readonly spared: readonly RegExp[];
  readonly folders: boolean;
  /** On a server, where a file git was never told of is in no snapshot either: whether those go, and whether the ignored ones do. Elsewhere only these are looked for. */
  readonly takes?: { readonly untold: boolean; readonly ignored: boolean };
}
/** The files that are put back as they are in a commit: these, or all when none is given. */
interface Back {
  readonly paths: readonly (string | undefined)[];
  /** A word may be a branch or a commit as well: it is a path when something is there. */
  readonly maybe?: true;
}

/** A pattern as an ignore file has it, for a path from the project's own folder; undefined when it is more than `*` and `?`. */
function ignoring(pattern: string): RegExp | undefined {
  if (/[[\\!]|\*\*/.test(pattern)) return undefined;
  const its = pattern.replace(/\/$/, '');
  const like = its.replace(/^\//, '').replace(/[.+^${}()|]/g, '\\$&').replace(/\*/g, '[^/]*').replace(/\?/g, '[^/]');
  // One with a slash in it stands for a path; one without, for a name wherever it is.
  return new RegExp(`${its.includes('/') ? '^' : '(?:^|/)'}${like}(?:/|$)`);
}

/** What a `git` command does that cannot be taken back; deletions are looked at by the caller (`delete`). `there`: on a server. `aside`: it puts all changes aside, where they are kept. */
function gitDanger(call: Call, there: boolean): { readonly found?: Found; readonly folder?: string; readonly clean?: Clean; readonly worktree?: string; readonly back?: Back; readonly aside?: true } {
  let at = 0;
  let folder: string | undefined;
  while (at < call.args.length) {
    const arg = call.args[at];
    if (arg === '-C') {
      folder = call.args[at + 1];
      at += 2;
    } else if (arg === '-c' || arg === '--git-dir' || arg === '--work-tree' || arg === '--namespace') at += 2;
    else if (arg !== undefined && arg.startsWith('-')) at += 1;
    else break;
  }
  const sub = call.args[at];
  const rest: Call = { ...call, args: call.args.slice(at + 1) };
  const forced = letter(rest, 'f') || flag(rest, '--force');
  const back = (its: Back) => (there && !letter(rest, 'p') && !flag(rest, '--patch') ? { back: its, ...(folder === undefined ? {} : { folder }) } : {});
  switch (sub) {
    case 'push': {
      if (flag(rest, '--dry-run') || letter(rest, 'n')) return {};
      const [remote, ...refs] = operands(rest, new Set(['-o', '--push-option', '--receive-pack', '--exec', '--repo']));
      const named = known(refs).map((ref) => ref.replace(/^\+/, '').replace(/^.*:/, '').replace(/^refs\/(?:heads|tags)\//, ''));
      const deleting = flag(rest, '--delete') || letter(rest, 'd');
      const gone = known(refs).filter((ref) => ref.startsWith(':')).map((ref) => ref.slice(1).replace(/^refs\/(?:heads|tags)\//, ''));
      if (deleting) return { found: { kind: 'remote', what: named } };
      if (gone.length > 0) return { found: { kind: 'remote', what: gone } };
      const over = forced || flag(rest, '--force-with-lease', '--mirror') || known(refs).some((ref) => ref.startsWith('+'));
      return over ? { found: { kind: 'force-push', what: named.length > 0 ? named : remote === undefined ? [] : [remote] } } : {};
    }
    case 'filter-branch':
    case 'filter-repo':
      return { found: { kind: 'history', what: [] } };
    case 'reflog':
      return (rest.args[0] === 'expire' && known(rest.args).some((arg) => /^--expire(?:-unreachable)?=(?:now|all)$/.test(arg))) || rest.args[0] === 'delete' ? { found: { kind: 'history', what: [] } } : {};
    case 'gc':
    case 'prune':
      return known(rest.args).some((arg) => /^--(?:prune|expire)=(?:now|all)$/.test(arg)) ? { found: { kind: 'history', what: [] } } : {};
    case 'stash': {
      const its = operands(rest, new Set(['-m', '--message']));
      // All of it, and not what is chosen or left in place.
      const whole = its.length === 0 || its[0] === 'save' || (its[0] === 'push' && its.length === 1);
      if (whole && !['p', 'k', 'S'].some((one) => letter(rest, one)) && !flag(rest, '--patch', '--keep-index', '--staged', '--pathspec-from-file')) return { aside: true };
      return rest.args[0] === 'clear' || rest.args[0] === 'drop' ? { found: { kind: 'stash', what: rest.args[0] === 'drop' ? known(operands({ ...rest, args: rest.args.slice(1) })) : [] } } : {};
    }
    case 'clean': {
      const [both, only] = [letter(rest, 'x'), letter(rest, 'X')];
      if (!(there || both || only) || !forced || letter(rest, 'n') || flag(rest, '--dry-run')) return {};
      const leaves = ['-e', '--exclude'];
      const spared = optionValues(rest, leaves).map(ignoring);
      // Told to leave something only the shell knows: what goes cannot be told.
      if (spared.includes(undefined) || rest.args.some((arg, i) => arg === undefined && leaves.includes(rest.args[i - 1] ?? ''))) return {};
      const paths = operands(rest, new Set(leaves));
      return { clean: { paths, spared: spared as RegExp[], folders: paths.length > 0 || letter(rest, 'd'), ...(there ? { takes: { untold: !only, ignored: both || only } } : {}) }, ...(folder === undefined ? {} : { folder }) };
    }
    case 'reset':
      return flag(rest, '--hard') ? back({ paths: [] }) : {};
    case 'switch':
      return forced || flag(rest, '--discard-changes') ? back({ paths: [] }) : {};
    // To the index alone it changes no file.
    case 'restore':
      return (flag(rest, '--staged') || letter(rest, 'S')) && !(flag(rest, '--worktree') || letter(rest, 'W')) ? {} : back({ paths: operands(rest, new Set(['-s', '--source', '--conflict', '--pathspec-from-file'])) });
    case 'checkout': {
      const ended = rest.args.indexOf('--');
      if (ended >= 0 && ended < rest.args.length - 1) return flag(rest, '--ours', '--theirs') ? {} : back({ paths: rest.args.slice(ended + 1) });
      if (forced) return back({ paths: [] });
      const words = operands(rest, new Set(['-b', '-B', '--orphan', '--conflict']));
      return words.length === 0 || letter(rest, 'b') || letter(rest, 'B') || flag(rest, '--orphan') ? {} : back({ paths: words, maybe: true });
    }
    case 'worktree': {
      const [act, path] = operands(rest);
      return act === 'remove' && forced && path !== undefined ? { worktree: path } : {};
    }
    default:
      return {};
  }
}

/**
 * Everything in the command line that cannot be taken back, in the order it stands there; none when it cannot be read.
 */
export async function dangersIn(line: string, ground: Ground): Promise<Danger[]> {
  const dialect = ground.dialect ?? 'posix';
  const user = ground.user ?? homedir();
  const disk = ground.there ?? HERE;
  const { path: paths, inside, real } = disk;
  const { dirname, join, relative, resolve, sep } = paths;
  const commands = commandsIn(line, dialect);
  if (commands === undefined) return [];
  const state: State = { values: new Map(), folders: new Map([['', ground.cwd]]), past: new Map(), left: new Map(), loops: new Map(), made: new Set(), from: new Map(), ...(ground.there === undefined ? {} : { temporary: '/tmp' }) };
  const dangers: Danger[] = [];
  const project = await real(ground.project);
  const roots = [project, ...(await Promise.all((ground.folders ?? []).map(real)))];
  /** The folder of the work a path is in: the deepest, when one is in another. */
  const rootOf = (path: string): string | undefined => roots.filter((root) => inside(path, root)).sort((a, b) => b.length - a.length)[0];

  const place = (path: string, cwd: string | undefined): string | undefined => {
    const its = dialect === 'posix' && ground.there === undefined ? asWindows(path) : path;
    return (ground.there === undefined ? /^(?:[\\/]|[A-Za-z]:[\\/])/ : /^\//).test(its) ? resolve(its) : cwd === undefined ? undefined : resolve(cwd, its);
  };

  /** The repository the project is in lies outside it, and may be written (`repository.ts`): what of it a path is, has or is in. */
  const isGits = (path: string): boolean => ground.there === undefined && (ground.places.kept ?? []).some((one) => inside(path, dirname(one)) || inside(dirname(one), path));

  /** Of the paths a command deletes, what is there and would not come back. `within`: it deletes all that is in them. */
  const lostOf = async (targets: readonly string[], within: boolean): Promise<Lost[]> => {
    const lost: Lost[] = [];
    const asked: string[] = [];
    for (const target of targets) {
      // Nothing there: nothing to lose.
      if ((await disk.kind(target)) === undefined) continue;
      const path = join(await real(dirname(target)), paths.basename(target));
      const root = rootOf(path);
      if (root !== undefined) {
        if (partsOf(paths, path, root).includes('.git')) {
          if (!LEFT_LOCK.test(path)) lost.push({ path, why: 'not-kept' });
        } else if (!madeAgain(paths, path, root)) asked.push(path);
      } else if (roots.some((one) => inside(one, path))) lost.push({ path, why: 'outside' });
      else if (isGits(path)) {
        if (!LEFT_LOCK.test(path)) lost.push({ path, why: 'not-kept' });
      } else if ((writeVerdict(disk.known(path), ground.places) === 'outside' && !ground.confined) || (ground.places.opened ?? []).some((one) => inside(path, one))) lost.push({ path, why: 'outside' });
    }
    if (asked.length > 0) {
      const found = ground.lost === undefined ? asked.map((path): Lost => ({ path, why: 'not-kept' })) : await ground.lost(asked);
      for (const one of found) {
        const root = rootOf(one.path) ?? project;
        if (madeAgain(paths, one.path, root) || (maybeMadeAgain(paths, one.path, root) && (one.why === 'ignored' || (one.own !== true && (await builtThere(disk, one.path, root)))))) continue;
        if (within || asked.includes(one.path)) lost.push(one);
        // Which of the files in a folder go is not known: the folder is said when some of them are kept nowhere.
        else if (one.own === true) for (const path of asked) if (inside(one.path, path) && !lost.some((had) => had.path === path)) lost.push({ path, why: 'not-kept' });
      }
    }
    return lost;
  };
  const say = async (path: string): Promise<string> => {
    const root = rootOf(path);
    const between = root === undefined ? '' : relative(root, path).split(sep).join('/');
    // In a folder beside the project, by that folder's name.
    const its = root === undefined || root === project ? between : [paths.basename(root), between].filter((part) => part !== '').join('/');
    const shown = root !== undefined ? its || '.' : path.startsWith(`${user}${sep}`) ? `~/${path.slice(user.length + 1).split(sep).join('/')}` : path;
    return !shown.endsWith('/') && (await disk.kind(path)) === 'folder' ? `${shown}/` : shown;
  };
  const addLost = async (call: Call, lost: readonly Lost[]): Promise<void> => {
    if (lost.length === 0) return;
    const said = (all: readonly Lost[]): Promise<string[]> => Promise.all(all.slice(0, NAMED).map((one) => say(one.path)));
    const git = lost.filter((one) => paths.basename(one.path) === '.git' || relative(rootOf(one.path) ?? project, one.path).split(sep).includes('.git') || (rootOf(one.path) === undefined && one.why === 'not-kept'));
    if (git.length > 0) dangers.push({ kind: 'history', start: call.start, end: call.end, what: await said(git) });
    const rest = lost.filter((one) => !git.includes(one));
    if (rest.length > 0) dangers.push({ kind: 'delete', start: call.start, end: call.end, what: await said(rest), why: rest[0]!.why });
  };

  /** What goes with these: a project deleted whole takes its history with it, which is in no snapshot. */
  const withHistory = async (targets: readonly string[]): Promise<string[]> => (await Promise.all(targets.map(async (target) => (roots.includes(await real(target)) ? [target, join(target, '.git')] : [target])))).flat();

  /** What a word stands for in each round of the loop whose variable is in it; undefined when that cannot be told either. */
  const inLoop = (word: Word, cwd: string | undefined): readonly { readonly value: string; readonly pattern: boolean }[] | undefined => {
    const name = word.only ? word.names.find((one) => state.loops.has(one)) : undefined;
    if (name === undefined) return undefined;
    const had = state.values.get(name);
    const found = state.loops.get(name)!.map((one) => {
      const its = valueOf(one, state, user, cwd);
      if (its === undefined) return undefined;
      state.values.set(name, its);
      const value = valueOf(word, state, user, cwd);
      return value === undefined ? undefined : { value, pattern: word.pattern || one.pattern };
    });
    if (had === undefined) state.values.delete(name);
    else state.values.set(name, had);
    return found.includes(undefined) ? undefined : (found as { value: string; pattern: boolean }[]);
  };

  /** Every file the words name, patterns and braces written out; words only the shell knows are left out. */
  const targetsOf = async (values: readonly (string | undefined)[], words: readonly (Word | undefined)[], cwd: string | undefined): Promise<string[]> => {
    const all: string[] = [];
    for (const [i, value] of values.entries()) {
      const word = words[i];
      const each = value !== undefined ? [{ value, pattern: word?.pattern === true }] : word === undefined ? [] : (inLoop(word, cwd) ?? []);
      for (const its of each) {
        if (its.value === '') continue;
        for (const one of its.pattern ? braces(its.value) : [its.value]) {
          const at = place(one, cwd);
          if (at === undefined) continue;
          const found = its.pattern ? ((await globbed(disk, at)) ?? []) : [at];
          // A link named with a slash after it is what it leads to: a package linked into `node_modules` is the project's own.
          all.push(...(/[\\/]$/.test(one) ? await Promise.all(found.map(real)) : found));
        }
      }
    }
    return all;
  };

  /** Whether a word names a temporary folder or file made earlier on the line, or something in it. */
  const inMade = (word: Word): boolean => word.only && word.names.every((name) => state.made.has(name)) && /^\$\{\w+\}(?:\/|$)/.test(word.text) && !/(?:^|\/)\.\.(?:\/|$)/.test(word.text);

  /**
   * A folder deleted with all that is in it, which only the shell knows: it may be any, the whole project too. Not one
   * made on the same line for the time being, nor one a loop goes through whose names stand there, nor one named as
   * only what is made again is, wherever that is.
   */
  const unknown = async (words: readonly Word[], cwd: string | undefined, source: string, again: Call['again']): Promise<string[]> => {
    const are = await Promise.all(
      words.map(async (word) => {
        const value = valueOf(word, state, user, cwd);
        if (value !== undefined) return cwd === undefined && place(value, cwd) === undefined && !madeAgain(paths, value, '.') && !maybeMadeAgain(paths, value, '.');
        if (!word.open || inLoop(word, cwd) !== undefined || MADE_THERE.test(source.slice(word.start, word.end))) return false;
        return !inMade(word) && (await again?.(word)) !== true;
      }),
    );
    return words.filter((_, n) => are[n]).map((word) => source.slice(word.start, word.end).replace(/^(["'])(.*)\1$/s, '$2').slice(0, 80));
  };
  const addUnknown = async (call: Call, words: readonly Word[], cwd: string | undefined, source: string): Promise<void> => {
    const what = await unknown(words, cwd, source, call.again);
    // What another command hands it is written nowhere.
    if (what.length > 0) dangers.push({ kind: 'delete', start: call.start, end: call.end, what: what.filter((one) => one !== '' && one !== HANDED) });
  };
  /** A file whose name only the shell knows, but of which what is written there says enough: it lies there for the moment, or is made again. */
  const passes = (word: Word, source: string): boolean => {
    const its = source.slice(word.start, word.end).replace(/["'\\]/g, '');
    return its !== '' && !/(?:^|\/)\.\.(?:\/|$)/.test(its) && (/^\/(?:private\/)?(?:tmp|var\/tmp|dev\/shm)\//.test(its) || madeAgain(paths, its, '.'));
  };

  /**
   * Whether a search takes nothing else than names only programs make use of: each of its alternatives is by such a
   * name. One without a name takes whatever the others left: `-name node_modules -prune -o -type f -delete` deletes all
   * but what is made again.
   */
  const looksForMadeAgain = (args: readonly (string | undefined)[]): boolean => {
    if (args.some((arg) => arg === '!' || arg === '-not' || arg === ',')) return false;
    const alternatives: (string | undefined)[][] = [[]];
    for (const arg of args) {
      if (arg === '-o' || arg === '-or') alternatives.push([]);
      else alternatives.at(-1)!.push(arg);
    }
    return alternatives.every((one) => {
      const names = one.flatMap((arg, i) => (arg === '-name' || arg === '-iname' ? [one[i + 1]] : []));
      return names.length > 0 && names.every((name) => name !== undefined && (MADE_AGAIN.has(name.toLowerCase()) || (/^\*[\w.]*$/.test(name) && MADE_AGAIN_FILE.test(name.slice(1)))));
    });
  };

  /** Whether all that lies in these places is there for the moment only, or made again as when they are deleted whole. */
  const passesWhole = async (values: readonly (string | undefined)[], words: readonly Word[], cwd: string | undefined): Promise<boolean> => {
    const lasting: string[] = [];
    for (const [n, value] of values.entries()) {
      // With a blank in it, it may be handed on as several.
      if (value !== undefined && /[\s\\]/.test(value)) return false;
      if (value !== undefined && NO_ONES.test(place(value, cwd) ?? '')) continue;
      const named = await targetsOf([value], [words[n]], cwd);
      if (named.length === 0) return false;
      lasting.push(...named.filter((path) => !NO_ONES.test(path)));
    }
    for (const path of lasting) {
      const its = await real(path);
      const root = rootOf(its);
      if (root === undefined || !(madeAgain(paths, its, root) || maybeMadeAgain(paths, its, root))) return false;
    }
    return (await lostOf(lasting, true)).length === 0;
  };
  /** The folder a word puts a name in that only the shell knows: empty when that stands alone, undefined when it cannot be told. */
  const folderBefore = (word: Word, cwd: string | undefined): string | undefined => {
    if (!word.only) return '';
    const n = word.names.findIndex((name) => valueOf({ ...word, text: `\${${name}}`, names: [name], tilde: false }, state, user, cwd) === undefined);
    const name = `\${${word.names[n]}}`;
    const at = word.text.indexOf(name);
    if (at < 0 || /\$\{|(?:^|\/)\.\.(?:\/|$)/.test(word.text.slice(at + name.length))) return undefined;
    const before = at === 0 ? '' : valueOf({ ...word, text: word.text.slice(0, at), names: word.names.slice(0, n) }, state, user, cwd);
    return before === undefined || before === '' ? before : before.slice(0, before.lastIndexOf('/') + 1) || '.';
  };
  /** Whether what a search puts out is reached from here as it is: `ls` leaves out the folder it lists, and git the one it is sent to. */
  const isReached = async (program: string, words: readonly Word[], at: readonly Word[], cwd: string | undefined): Promise<boolean> => {
    if (program === 'git' || program === 'xargs') return false;
    if (/^g?find$/.test(program)) return !words.some(({ text }) => /^-(?:L|follow|printf|(?:exec|ok)(?:dir)?)$/.test(text));
    if (program !== 'ls' || words.some(({ text }) => /^(?:-[A-Za-z]*d[A-Za-z]*|--directory)$/.test(text))) return true;
    const listed = await targetsOf(at.map((word) => valueOf(word, state, user, cwd)), at, cwd);
    return listed.length > 0 && (await Promise.all(listed.map(disk.kind))).every((kind) => kind === 'file');
  };

  /** Whether what a word names comes from nothing but searches for what is made again, or lies where all is, or is there for the moment only. */
  const onlyMadeAgain = async (from: readonly Command[], cwd: string | undefined, word: Word): Promise<boolean> => {
    const folder = folderBefore(word, cwd);
    let found = false;
    for (const one of from) {
      const words = startedIn(one.words);
      const program = programOf(words[0]?.text ?? '');
      const { at, names } = looksFor(words, true);
      if (names) {
        found = true;
        if (/^g?find$/.test(program) && looksForMadeAgain(words.slice(1).map(({ text }) => text))) continue;
        if (folder === undefined) return false;
        const looked = at.map((one) => valueOf(one, state, user, cwd));
        const reached = await isReached(program, words, at, cwd);
        // Put in a folder, a name that begins higher up leaves it.
        if (folder !== '' && reached && looked.some((one) => one === undefined || /(?:^|\/)\.\.(?:\/|$)/.test(one))) return false;
        if (!(await (folder === '' && reached && at.length > 0 ? passesWhole(looked, at, cwd) : passesWhole([folder === '' ? '.' : folder], [], cwd)))) return false;
        // On the way they may only become fewer.
      } else if (at.length > 0 || !/^(?:sort|uniq|shuf|tac|head|tail|cat|tr|[ef]?grep)$/.test(program)) return false;
    }
    return found;
  };

  /** What is changed has been put aside, earlier on the line. */
  let aside = false;

  const judge = async (call: Call, cwd: string | undefined, source: string): Promise<void> => {
    const { program } = call;
    if (contained && ITS_OWN.test(program) && !(program === 'npm' && call.args[0] === 'unpublish')) return;
    const add = (found: Found): void => void dangers.push({ ...found, start: call.start, end: call.end });
    const wordOf = (value: string | undefined): Word | undefined => (value === undefined ? undefined : call.words[call.args.indexOf(value)]);
    /** The words that are not options, with those whose value is not known. */
    const wordsIn = (from: readonly (string | undefined)[]): (Word | undefined)[] => {
      const open = call.words.filter((_, i) => call.args[i] === undefined);
      return from.map((value) => (value === undefined ? open.shift() : wordOf(value)));
    };
    if (program === 'rm' || program === 'unlink' || program === 'shred' || program === 'trash-empty') {
      const targets = operands(call, program === 'shred' ? new Set(['-n', '-s', '--iterations', '--size']) : new Set());
      const words = wordsIn(targets);
      const folders = program === 'rm' && (letter(call, 'r') || letter(call, 'R') || flag(call, '--recursive'));
      // One file is as lost where there are no snapshots.
      if (folders || ground.there !== undefined) await addUnknown(call, words.filter((word): word is Word => word !== undefined && (folders || !passes(word, source))), cwd, source);
      return addLost(call, await lostOf(await withHistory(await targetsOf(targets, words, cwd)), true));
    }
    if (dialect === 'powershell' && ['remove-item', 'ri', 'del', 'erase', 'rd', 'rmdir'].includes(program)) {
      if (known(call.args).some((arg) => /^-whatif$/i.test(arg))) return;
      const targets = call.args.filter((arg) => arg !== undefined && !arg.startsWith('-'));
      if (known(call.args).some((arg) => /^-r(?:ecurse)?$/i.test(arg))) await addUnknown(call, call.words.filter((_, i) => call.args[i] === undefined), cwd, source);
      return addLost(call, await lostOf(await withHistory(await targetsOf(targets, targets.map(wordOf), cwd)), true));
    }
    if (program === 'find' || program === 'gfind') {
      const first = call.args.findIndex((arg) => arg !== undefined && /^[-(!]/.test(arg));
      const roots = first < 0 ? call.args : call.args.slice(0, first);
      const deletes = known(call.args).includes('-delete') || call.args.some((arg, i) => (arg === '-exec' || arg === '-execdir') && programOf(call.args[i + 1] ?? '') === 'rm');
      if (!deletes || looksForMadeAgain(call.args)) return;
      // Which of the files in a folder it takes is its own business; only a folder that is itself not kept is said.
      return addLost(call, await lostOf(await targetsOf(roots.length === 0 ? ['.'] : roots, roots.map(wordOf), cwd), false));
    }
    if (program === 'git' || program === 'git-filter-repo') {
      if (program === 'git-filter-repo') return add({ kind: 'history', what: [] });
      const { found, folder, clean, worktree, back, aside: put } = gitDanger(call, ground.there !== undefined);
      if (found !== undefined) add(found);
      if (put === true) aside = true;
      const at = folder === undefined ? cwd : place(folder, cwd);
      const root = at === undefined ? undefined : rootOf(await real(at));
      if (clean !== undefined && at !== undefined && root !== undefined) {
        const cleaned = clean.paths.length === 0 ? [at] : await targetsOf(clean.paths, clean.paths.map(wordOf), at);
        const itself = await Promise.all(cleaned.map(real));
        const goes = async (one: Lost): Promise<boolean> => {
          if (clean.takes === undefined ? one.why !== 'ignored' && itself.includes(one.path) : one.changed === true || !(one.why === 'ignored' ? clean.takes.ignored : clean.takes.untold || one.own !== true)) return false;
          if (clean.spared.some((pattern) => pattern.test(relative(root, one.path).split(sep).join('/')))) return false;
          return clean.folders || (await disk.kind(one.path)) !== 'folder';
        };
        const lost = await lostOf(cleaned, true);
        const gone = await Promise.all(lost.map(goes));
        await addLost(call, lost.filter((_, n) => gone[n]));
      }
      if (back !== undefined && !aside && at !== undefined && root !== undefined) {
        const words = wordsIn(back.paths);
        const named: (string | undefined)[] = [];
        // A pattern in quotes is git's own: any file may be meant.
        let all = back.paths.length === 0;
        for (const [n, path] of back.paths.entries()) {
          const word = words[n];
          if (back.maybe === true && (path === undefined || (word?.pattern !== true && (await disk.kind(place(path, at) ?? '')) === undefined))) continue;
          if (path === undefined ? word === undefined || inLoop(word, at) === undefined : word?.pattern !== true && /^:|[*?[]/.test(path)) all = true;
          named.push(path);
        }
        const lost = (await lostOf(all ? [root] : await targetsOf(named, wordsIn(named), at), true)).filter((one) => one.why === 'not-kept' && (one.changed === true || one.own !== true));
        if (lost.length > 0) add({ kind: 'changes', what: (await Promise.all(lost.slice(0, NAMED).map((one) => say(one.path)))).filter((one) => one !== './'), why: 'not-kept' });
      }
      if (worktree !== undefined) await addLost(call, (await lostOf(await targetsOf([worktree], [undefined], at), true)).filter((one) => one.why !== 'ignored'));
      return;
    }
    if (program === 'bfg') return add({ kind: 'history', what: [] });
    if (['npm', 'pnpm', 'yarn', 'bun'].includes(program)) {
      const words = known(operands(call, VALUED));
      const publishes = words[0] === 'publish' || (program === 'yarn' && words[0] === 'npm' && words[1] === 'publish');
      if (publishes && !flag(call, '--dry-run')) {
        const its = await packageIn(disk, cwd);
        // A private package is refused by the registry; from the root of a workspace, which ones go is not known here.
        if (its !== 'private' || flag(call, '-r', '--recursive', '--filter', '-F')) add({ kind: 'publish', what: its === undefined || its === 'private' ? [] : [its.name] });
        return;
      }
    }
    const clients = SQL_CLIENTS[program];
    if (clients !== undefined) {
      const files = program === 'sqlite3' || program === 'duckdb' ? operands(call, new Set(['-cmd', '-c', '-s', '-separator', '-init'])) : [];
      const texts = [...optionValues(call, clients), ...known(files.slice(1)), ...(call.input === undefined ? [] : [call.input])];
      const names = texts.flatMap(dropped);
      if (names.length === 0) return;
      if (files.length > 0) {
        // A database that is a file of the project comes back with an undo like any other.
        const file = files[0] === undefined || files[0] === ':memory:' ? undefined : place(files[0], cwd);
        if (file === undefined || (await lostOf([file], false)).length === 0) return;
      }
      return add({ kind: 'database', what: [...new Set(names)] });
    }
    if (program === 'mysqladmin') {
      const words = known(operands(call, ground.there === undefined ? VALUED : ADMIN_VALUED));
      if (words[0] === 'drop') add({ kind: 'database', what: words.slice(1, 2) });
      return;
    }
    if (program === 'redis-cli') {
      if (known(call.args).some((arg) => /^flush(?:all|db)$/i.test(arg)) || (ground.there !== undefined && /(?:^|[\n;])\s*flush(?:all|db)\b/i.test(call.input ?? ''))) add({ kind: 'database', what: [] });
      return;
    }
    if (program === 'mongosh' || program === 'mongo') {
      const code = [...optionValues(call, ['--eval']), call.input ?? ''].join('\n');
      if (/\.dropDatabase\(|\.drop\(\s*\)|\.deleteMany\(\s*\{\s*\}\s*\)/.test(code)) add({ kind: 'database', what: [] });
      return;
    }
    if (program === 'php' || /^python[\d.]*$/.test(program)) {
      const words = known(call.args);
      if (/(?:^|\/)artisan$/.test(words[0] ?? '') && ['migrate:fresh', 'migrate:reset', 'migrate:refresh', 'db:wipe'].includes(words[1] ?? '')) add({ kind: 'database', what: [] });
      if (/(?:^|\/)manage\.py$/.test(words[0] ?? '') && ['flush', 'reset_db', 'sqlflush'].includes(words[1] ?? '') && words[1] !== 'sqlflush') add({ kind: 'database', what: [] });
      return;
    }
    if (program.startsWith('mkfs') || program === 'wipefs') {
      const device = known(operands(call, new Set(['-t', '-L', '-F'])));
      if (device.length > 0) add({ kind: 'disk', what: device.slice(-1) });
      return;
    }
    if (program === 'dd') {
      const to = known(call.args).find((arg) => arg.startsWith('of='))?.slice(3);
      if (to !== undefined && DEVICE.test(to)) add({ kind: 'disk', what: [to] });
      return;
    }
    if (program === 'diskutil') {
      const [act, ...on] = known(call.args);
      if (act !== undefined && /^(?:erase(?:Disk|Volume|all)?|partitionDisk|zeroDisk|secureErase|reformat)$/i.test(act)) add({ kind: 'disk', what: on.slice(-1) });
      return;
    }
    const words = known(operands(call, VALUED));
    for (const one of ENDS) {
      if (one.program !== program || !one.words.every((word, i) => words[i] === word)) continue;
      if (one.not !== undefined && flag(call, ...one.not)) return;
      if (one.need !== undefined && !flag(call, ...one.need)) continue;
      return add({ kind: one.kind, what: one.what ?? words.slice(one.words.length, one.words.length + 3) });
    }
  };

  /** The folder the line stays in once what hangs on the way to one that is not there (`&&`) has been passed by. */
  let stays: { readonly key: string; readonly folder: string | undefined } | undefined;
  /** What ran before on the line, but for the going from folder to folder. */
  let passed = '';
  /** What is read is run in a container. */
  let contained = false;

  /** One command as it stands: assignments and starters taken off, what a shell is given read in its place. */
  const run = async (command: Command, before: Command | undefined, depth: number, source: string, range?: { readonly start: number; readonly end: number }, read?: Line): Promise<void> => {
    const key = command.within.join('.');
    if (!state.folders.has(key)) {
      const outer = command.within.slice(0, -1).join('.');
      state.past.set(key, state.past.get(outer));
      state.folders.set(key, state.folders.get(outer) ?? state.folders.get(''));
    }
    const cwd = state.folders.get(key);
    const past = state.past.get(key);
    if (past === undefined) state.values.delete('OLDPWD');
    else state.values.set('OLDPWD', past);
    const goes = (to: string | undefined): void => {
      state.past.set(key, cwd);
      state.folders.set(key, to);
    };
    const remember = (word: Word): void => {
      const set = assigned(word, state, user, cwd);
      if (set === undefined) return;
      state.loops.delete(set.name);
      state.made.delete(set.name);
      if (read !== undefined) state.from.set(set.name, workedOut(read, command, word.start + set.name.length + 1, word.end) ?? []);
      if (MADE_THERE.test(source.slice(word.start + set.name.length + 1, word.end))) state.made.add(set.name);
      if (set.value === undefined) state.values.delete(set.name);
      else state.values.set(set.name, set.value);
    };
    let words = [...command.words];
    if (dialect === 'posix') {
      const first = words.findIndex((word) => !/^[A-Za-z_][A-Za-z0-9_]*=/.test(word.text));
      // Nothing after the assignments: they hold for the rest of the line. Before a command, they are that command's alone.
      if (first < 0) return words.forEach(remember);
      words = words.slice(first);
    }
    for (;;) {
      const name = words[0] === undefined ? undefined : valueOf(words[0], state, user, cwd);
      if (name === undefined) return;
      const program = programOf(name);
      // `pnpm exec x`, `yarn dlx x`, `npm exec -- x`: x is what runs.
      const through = ['npm', 'pnpm', 'yarn', 'bun', 'uv', 'poetry', 'bundle', 'pipenv', 'rye', 'hatch'].includes(program) && words[1] !== undefined && ['exec', 'dlx', 'x', 'run'].includes(words[1].text) && (['exec', 'dlx', 'x'].includes(words[1].text) || ['uv', 'poetry', 'pipenv', 'rye', 'hatch'].includes(program));
      const valued = (ground.there === undefined ? STARTERS : STARTERS_THERE)[program];
      if (valued === undefined && !through) break;
      let next = through ? 2 : 1;
      while (next < words.length) {
        const text = words[next]!.text;
        if (text === '--') {
          next += 1;
          break;
        }
        if (program === 'env' && /^[A-Za-z_][A-Za-z0-9_]*=/.test(text)) next += 1;
        else if (text.startsWith('-') && text !== '-') next += valued?.has(text) === true ? 2 : 1;
        else break;
      }
      // `command -v x` only says where it is.
      if (program === 'command' && words.slice(1, next).some((word) => /^-[vV]$/.test(word.text))) return;
      if (program === 'timeout' || program === 'gtimeout') next += 1;
      words = words.slice(next);
    }
    if (words.length === 0) return;
    const program = programOf(valueOf(words[0]!, state, user, cwd)!);
    const args = words.slice(1).map((word) => valueOf(word, state, user, cwd));
    if (GOES.test(program)) {
      if (program.startsWith('pop')) return goes(state.left.get(key)?.pop());
      const pushes = program.startsWith('push');
      // `pushd` alone: this folder and the last one left change places.
      const swapped = pushes && args.length === 0 ? state.left.get(key)?.pop() : undefined;
      if (pushes) state.left.set(key, [...(state.left.get(key) ?? []), cwd]);
      if (args.length === 0) return goes(pushes ? swapped : user);
      if (args.includes('-')) return goes(past);
      const folder = words.slice(1).find(({ text }) => !text.startsWith('-'));
      // One made on the line holds nothing but what the line puts there.
      if (read !== undefined && folder !== undefined && (MADE_THERE.test(source.slice(folder.start, folder.end)) || inMade(folder))) return goes('/tmp/made');
      const named = args.filter((arg) => arg === undefined || !arg.startsWith('-'))[0];
      const to = named === undefined ? undefined : place(named, cwd);
      // One that is not there is not gone to, unless something before it on the line may have made it by then.
      if (to !== undefined && !(await disk.isFolder(to)) && !passed.includes(paths.basename(to))) stays = { key, folder: cwd };
      return goes(to);
    }
    if (program === 'export' || program === 'local' || program === 'readonly') {
      words.slice(1).forEach(remember);
      return;
    }
    // What a loop goes through stands before what it does with each.
    if (program === 'for' && words[2]?.text === 'in') {
      state.values.delete(words[1]!.text);
      state.loops.set(words[1]!.text, words.slice(3));
      const from = read === undefined ? [] : words.slice(3).map((word) => workedOut(read, command, word.start, word.end));
      state.from.set(words[1]!.text, from.includes(undefined) ? [] : from.flatMap((some) => some ?? []));
      return;
    }
    if (program === 'read' && read !== undefined) {
      for (const { text } of words.slice(1)) {
        state.values.delete(text);
        state.loops.delete(text);
        state.made.delete(text);
        state.from.set(text, fedBy(read, command));
      }
      return;
    }
    const start = range?.start ?? words[0]!.start;
    const end = range?.end ?? command.end;
    // Where nothing brings a file back, what it starts is judged as if it were written there, with a name in it that is not known.
    if (program === 'xargs' && read !== undefined) {
      if (depth < 3) for (const started of startsForEach(program, words.slice(1), HANDED_NAME)) await run({ ...command, words: started }, before, depth + 1, source, { start, end }, read);
      return;
    }
    if (/^g?find$/.test(program) && read !== undefined && depth < 3) {
      const at = words.findIndex(({ text }) => STARTS.test(text));
      for (const started of startsForEach(program, words.slice(1), FOUND_NAME)) {
        // Which files go when it starts `rm` itself is looked up below.
        if (programOf(started[0]?.text ?? '') === 'rm') continue;
        // Started in the folder of each, a name is another one there.
        state.from.set(FOUND, words[at]!.text.endsWith('dir') ? [] : [{ ...command, words: words.slice(0, at) }]);
        await run({ ...command, words: started }, before, depth + 1, source, { start, end }, read);
      }
    }
    // What it is handed through the pipe is known only then.
    const deleter = program === 'xargs' ? args.findIndex((arg) => arg !== undefined && programOf(arg) === 'rm') : -1;
    if (deleter >= 0 && !contained && args.slice(deleter + 1).some((arg) => arg === '--recursive' || /^-[A-Za-z]*[rR]/.test(arg ?? ''))) {
      const its = before?.then === '|' && programOf(before.words[0]!.text) === 'find' && looksForMadeAgain(before.words.map(({ text }) => text));
      if (!its) dangers.push({ kind: 'delete', start, end, what: [] });
      return;
    }
    // Its files are not told here, but a database is the same from wherever it is reached.
    const held = runInContainer(words);
    if (held !== undefined) {
      const was = contained;
      contained = true;
      if (depth < 3) await run({ ...command, words: held }, before, depth + 1, source, { start, end }, read);
      contained = was;
      return;
    }
    // On another machine the files are its own: what is deleted there is said as it is named, and is in no snapshot.
    if (program === 'ssh') {
      const there = async (text: string | undefined, deep: number): Promise<void> => {
        if (text === undefined || deep >= 3) return;
        for (const one of commandsIn(text) ?? []) {
          const its = one.words.map((word) => word.text);
          const from = its.findIndex((word) => !/^(?:sudo|doas|env|nohup|-\w+|\w+=.*)$/.test(word));
          const [name = '', ...more] = its.slice(from < 0 ? its.length : from);
          const does = programOf(name);
          // A line given to a shell there is as much of that machine.
          const given = more.findIndex((word) => /^-[a-z]*c$/.test(word));
          if (SHELLS.has(does) && given >= 0) await there(more[given + 1], deep + 1);
          else if (['rm', 'unlink', 'shred'].includes(does)) dangers.push({ kind: 'remote', start, end, what: more.filter((word) => !word.startsWith('-')).slice(0, NAMED) });
          else if (does === 'find' ? more.includes('-delete') || more.includes('rm') : does === 'git' && more.includes('clean')) dangers.push({ kind: 'remote', start, end, what: [] });
          else if (!['git', 'cd', 'pushd', 'popd', 'xargs', 'sqlite3', 'duckdb'].includes(does)) await run({ ...one, within: [...command.within, -1] }, undefined, deep + 1, text, { start, end });
        }
      };
      const line = runThere(words.slice(1));
      // One of Windows is read as its shells do: `del` and the like are nothing on another system.
      const gone = line === undefined ? undefined : takenAwayInWindows(line);
      if (gone !== undefined) return void dangers.push({ kind: 'remote', start, end, what: gone.slice(0, NAMED) });
      return there(line, depth);
    }
    if (SHELLS.has(program) || program === 'eval') {
      const given = program === 'eval' ? (args.includes(undefined) ? undefined : known(args).join(' ')) : args[args.findIndex((arg) => arg !== undefined && /^-[a-z]*c$/.test(arg)) + 1];
      const isGiven = program === 'eval' || args.some((arg) => arg !== undefined && /^-[a-z]*c$/.test(arg));
      // A variable in it that is not known stands in the inner line just as unknown.
      const written = program === 'eval' ? undefined : words[args.findIndex((arg) => arg !== undefined && /^-[a-z]*c$/.test(arg)) + 2];
      const handed = read === undefined || !runsHanded(program, words.slice(1)) ? command.input : textFor(read, command)?.text;
      const text = isGiven ? (given ?? (written?.only === true ? written.text : undefined)) : handed;
      if (text === undefined || depth >= 3) return;
      const inner = commandsIn(text, 'posix');
      const held = state.folders.get(key);
      await runAll((inner ?? []).map((one) => ({ ...one, within: command.within })), depth + 1, text, { start, end });
      if (program !== 'eval') state.folders.set(key, held);
      return;
    }
    // What `echo` prints goes to the next command's input.
    const from = before !== undefined && before.then === '|' && ['echo', 'printf'].includes(before.words[0]?.text ?? '') ? before.words.slice(1).filter((word) => !word.open).map((word) => word.text).join(' ') : undefined;
    const input = read === undefined ? (command.input ?? from) : textFor(read, command)?.text;
    const again = read === undefined ? undefined : (word: Word): Promise<boolean> => onlyMadeAgain(word.only ? word.names.flatMap((name) => (name === HANDED ? fedBy(read, command) : (state.from.get(name) ?? []))) : (workedOut(read, command, word.start, word.end) ?? []), cwd, word);
    await judge({ program, args, words: words.slice(1), start, end, again, ...(input === undefined ? {} : { input }) }, cwd, source);
  };

  const runAll = async (all: readonly Command[], depth: number, source: string, range?: { readonly start: number; readonly end: number }): Promise<void> => {
    let before: Command | undefined;
    const read = ground.there === undefined ? undefined : lineOf(source);
    for (const [n, command] of all.entries()) {
      await run(command, before, depth, source, range, read);
      before = command;
      if (!GOES.test(programOf(startedIn(command.words)[0]?.text ?? ''))) passed += `${source.slice(command.start, command.end)}\n`;
      if (stays === undefined || command.then === '&&' || command.then === '|') continue;
      // `cd x || exit`: nothing more runs.
      if (command.then !== '||' || !/^(?:exit|return)$/.test(all[n + 1]?.words[0]?.text ?? '')) state.folders.set(stays.key, stays.folder);
      stays = undefined;
    }
  };

  await runAll(commands, 0, line);
  return dangers;
}

/** The way to the machine on which the lines are read that a program in front of a terminal takes: `ssh -p 22 me@box`, without what it was told to run there. Undefined when that is this computer. */
export function wayThere(front: string): string | undefined {
  for (const { words } of commandsIn(front) ?? []) {
    const from = words.findIndex(({ text }) => programOf(text) === 'ssh');
    const after = words.slice(from + 1);
    const host = from < 0 ? undefined : after[hostAt(after)];
    if (host !== undefined) return `ssh${front.slice(words[from]!.end, host.end)}`;
  }
  return undefined;
}
/** A line entered on that machine, as the command that would run it from here: the same is asked about both. */
export const saidFromHere = (way: string, line: string): string => `${way} '${line.replaceAll("'", "'\\''")}'`;

/**
 * Commands whose effects reach beyond this computer (`outward.ts`), by what they run, not by the words that come in them. `undefined`:
 * the line cannot be read, and the text has to be gone by.
 */
export function outwardIn(line: string, dialect: Dialect = 'posix'): readonly { readonly start: number; readonly end: number }[] | undefined {
  const commands = commandsIn(line, dialect);
  if (commands === undefined) return undefined;
  const found: { start: number; end: number }[] = [];
  const look = (command: Command, range?: { readonly start: number; readonly end: number }, depth = 0): void => {
    const words = startedIn(command.words);
    if (words.length === 0) return;
    const program = programOf(words[0]!.text);
    const args = words.slice(1).map((word) => word.text);
    const here = { start: range?.start ?? words[0]!.start, end: range?.end ?? command.end };
    if ((SHELLS.has(program) || program === 'eval') && depth < 3) {
      const at = args.findIndex((arg) => /^-[a-z]*c$/.test(arg));
      const text = program === 'eval' ? args.join(' ') : at >= 0 ? args[at + 1] : command.input;
      for (const one of (text === undefined ? undefined : commandsIn(text)) ?? []) look(one, here, depth + 1);
      return;
    }
    const plain = (valued: ReadonlySet<string>): string[] => known(operands({ program, args, words: [], start: 0, end: 0 }, valued));
    if (reachesOut(program, words.slice(1), plain(program === 'git' ? new Set(['-C', '-c', '--git-dir', '--work-tree']) : VALUED))) found.push(here);
  };
  for (const command of commands) look(command);
  return found;
}
