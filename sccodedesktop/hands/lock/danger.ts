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

import { existsSync, lstatSync, readdirSync, readFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { basename, dirname, join, relative, resolve, sep } from 'node:path';

import { asWindows } from '../gitbash.ts';
import { inside, real, writeVerdict, type Places } from './places.ts';
import { commandsIn, type Command, type Dialect, type Word } from './reading.ts';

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
  /** For a delete: why an undo does not bring these back. */
  readonly why?: 'ignored' | 'outside' | 'not-kept';
}

/** Something an undo would not bring back, and why. */
export interface Lost {
  readonly path: string;
  readonly why: 'ignored' | 'outside' | 'not-kept';
}

/**
 * Of these paths of the project, what an undo would not bring back: the path itself, or what lies in it. `not-kept`:
 * there are no snapshots here, or it is a repository of its own, which they do not look into.
 */
export type LostIn = (paths: readonly string[]) => Promise<readonly Lost[]>;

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
}

/**
 * Folders and files that a build, a test run or an install makes again. Only when the project ignores them (what it
 * keeps is in the snapshots anyway): deleting these is everyday work and loses nothing.
 */
const MADE_AGAIN: ReadonlySet<string> = new Set([
  'node_modules', 'bower_components', '.venv', 'venv', '__pycache__', '.pytest_cache', '.mypy_cache', '.ruff_cache', '.tox', '.nox', '.eggs', 'htmlcov', '.ipynb_checkpoints',
  'dist', 'build', 'out', 'target', 'release', 'debug', 'obj', 'coverage', '.nyc_output', '.next', '.nuxt', '.output', '.svelte-kit', '.angular', '.astro', '.docusaurus', '.turbo', '.nx', '.cache', '.parcel-cache', '.vite', '.expo', '.gradle', '.dart_tool', 'deriveddata', 'pods', '.build', 'elm-stuff', '_build', 'deps', 'vendor', 'storybook-static', 'test-results', 'playwright-report',
  'tmp', 'temp', '.tmp', '.temp', 'logs', '.ds_store', 'thumbs.db', '.eslintcache', '.stylelintcache', '.coverage',
]);
const MADE_AGAIN_FILE = /\.(?:log|tmp|temp|pyc|pyo|o|obj|class|map|tsbuildinfo|swp|swo|bak|orig|pid|lock\.tmp|egg-info)$/i;

const madeAgain = (path: string, from: string): boolean => relative(from, path).split(sep).some((part) => MADE_AGAIN.has(part.toLowerCase())) || MADE_AGAIN_FILE.test(path);

/** The most deleted things named on the card; the rest are counted by the face. */
const NAMED = 20;

/** Variables set earlier in the same line, and the folder it has moved to (`undefined`: somewhere only the shell knows). */
interface State {
  readonly values: Map<string, string>;
  readonly folders: Map<string, string | undefined>;
  /** The folders `popd` goes back to, the last one left at the end. */
  readonly left: Map<string, (string | undefined)[]>;
}

/** A word's value, when it can be told without running anything. */
function valueOf(word: Word, state: State, user: string, cwd: string | undefined): string | undefined {
  let text = word.text;
  if (word.open) {
    if (!word.only) return undefined;
    for (const name of word.names) {
      const value = state.values.get(name) ?? (name === 'HOME' ? user : name === 'PWD' ? cwd : undefined);
      if (value === undefined) return undefined;
      text = text.replace(`\${${name}}`, () => value);
    }
  }
  // `~name` is another person's folder: not known here.
  if (word.tilde) return text === '~' || /^~[\\/]/.test(text) ? `${user}${text.slice(1)}` : undefined;
  return text;
}

/** What `NAME=value` sets, when that is what the word is and the value can be told. */
function assigned(word: Word, state: State, user: string, cwd: string | undefined): { readonly name: string; readonly value: string | undefined } | undefined {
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
function globbed(path: string): string[] | undefined {
  if (!/[*?[]/.test(path)) return [path];
  const parts = path.split(/[\\/]/);
  let found = [path.startsWith('/') || path.startsWith('\\') ? sep : ''];
  for (const [index, part] of parts.entries()) {
    if (index === 0 && part === '') continue;
    if (!/[*?[]/.test(part)) {
      found = found.map((base) => (base === '' ? part : join(base, part)));
      continue;
    }
    if (part.includes('[') || part.includes('**')) return undefined;
    const like = new RegExp(`^${part.replace(/[.+^${}()|\\]/g, '\\$&').replace(/\*/g, '.*').replace(/\?/g, '.')}$`);
    found = found.flatMap((base) => {
      try {
        return readdirSync(base === '' ? '.' : base).filter((name) => like.test(name) && (part.startsWith('.') || !name.startsWith('.'))).map((name) => join(base, name));
      } catch {
        return [];
      }
    });
    // Of very many the first will do: they are asked about together, and named only in part.
    if (found.length > MOST_FOUND) found = found.slice(0, MOST_FOUND);
  }
  return found;
}

const programOf = (text: string): string => basename(text.replace(/\\/g, '/')).replace(/\.(?:exe|cmd|bat|ps1)$/i, '').toLowerCase();

/** Programs that only start another: their own options, and the ones that take a value. */
const STARTERS: Readonly<Record<string, ReadonlySet<string>>> = {
  sudo: new Set(['-u', '--user', '-g', '--group', '-h', '--host', '-p', '--prompt', '-C', '-T', '-U', '-r', '-t', '-D']),
  doas: new Set(['-u', '-C']),
  env: new Set(['-u', '--unset', '-C', '--chdir', '-S']),
  command: new Set(),
  exec: new Set(['-a']),
  nohup: new Set(),
  builtin: new Set(),
  nice: new Set(['-n', '--adjustment']),
  ionice: new Set(['-c', '-n', '-p']),
  stdbuf: new Set(['-i', '-o', '-e']),
  timeout: new Set(['-k', '--kill-after', '-s', '--signal']),
  gtimeout: new Set(['-k', '--kill-after', '-s', '--signal']),
  caffeinate: new Set(['-t', '-w']),
  time: new Set(),
  npx: new Set(['-p', '--package']),
  bunx: new Set(),
  pnpx: new Set(),
  uvx: new Set(['--from', '--with']),
  dotenv: new Set(['-e', '-c']),
};
const SHELLS: ReadonlySet<string> = new Set(['sh', 'bash', 'zsh', 'dash', 'ksh', 'ash']);

interface Call {
  readonly program: string;
  /** The arguments whose value is known; an unknown one is undefined, in its place. */
  readonly args: readonly (string | undefined)[];
  readonly words: readonly Word[];
  readonly start: number;
  readonly end: number;
  /** Text on its input: a here-document, or what `echo` hands it through a pipe. */
  readonly input?: string;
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
const ENDS: readonly { readonly program: string; readonly words: readonly string[]; readonly kind: DangerKind; readonly not?: readonly string[]; readonly need?: readonly string[] }[] = [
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

/** Options of package managers and others that take a value, so the value is not taken for the command word. */
const VALUED: ReadonlySet<string> = new Set(['--filter', '-F', '--dir', '-C', '--prefix', '--cwd', '-w', '--workspace', '--registry', '--tag', '--access', '--otp', '--context', '-n', '--namespace', '--kubeconfig', '--profile', '--region', '-f', '--file', '-p', '--project-name', '--repo', '-R', '--schema', '--config', '-H', '--host', '-U', '--username', '-u', '--user', '-h', '-P', '--port', '-d', '--dbname', '-D', '--database', '--notes', '--notes-file', '--title', '-t', '--target']);

const DEVICE = /^\/dev\/(?!null$|zero$|full$|random$|urandom$|stdin$|stdout$|stderr$|fd\/|tty|shm\/)/;

/** The package that would be published, from the folder it is published from; `private` ones a registry refuses. */
function packageIn(folder: string | undefined): { readonly name: string } | 'private' | undefined {
  if (folder === undefined) return undefined;
  try {
    const its = JSON.parse(readFileSync(join(folder, 'package.json'), 'utf8')) as { name?: unknown; version?: unknown; private?: unknown };
    if (its.private === true) return 'private';
    return typeof its.name === 'string' ? { name: typeof its.version === 'string' ? `${its.name}@${its.version}` : its.name } : undefined;
  } catch {
    return undefined;
  }
}

/** What `git clean` takes with the files a repository ignores: where it looks (all of it when none is given), what it is told to leave, and whether whole folders go. */
interface Clean {
  readonly paths: readonly (string | undefined)[];
  readonly spared: readonly RegExp[];
  readonly folders: boolean;
}

/** A pattern as an ignore file has it, for a path from the project's own folder; undefined when it is more than `*` and `?`. */
function ignoring(pattern: string): RegExp | undefined {
  if (/[[\\!]|\*\*/.test(pattern)) return undefined;
  const its = pattern.replace(/\/$/, '');
  const like = its.replace(/^\//, '').replace(/[.+^${}()|]/g, '\\$&').replace(/\*/g, '[^/]*').replace(/\?/g, '[^/]');
  // One with a slash in it stands for a path; one without, for a name wherever it is.
  return new RegExp(`${its.includes('/') ? '^' : '(?:^|/)'}${like}(?:/|$)`);
}

/** What a `git` command does that cannot be taken back; deletions are looked at by the caller (`delete`). */
function gitDanger(call: Call): { readonly found?: Found; readonly folder?: string; readonly clean?: Clean; readonly worktree?: string } {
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
  switch (sub) {
    case 'push': {
      if (flag(rest, '--dry-run') || letter(rest, 'n')) return {};
      const [remote, ...refs] = operands(rest, new Set(['-o', '--push-option', '--receive-pack', '--exec', '--repo']));
      const named = known(refs).map((ref) => ref.replace(/^\+/, '').replace(/^.*:/, '').replace(/^refs\/(?:heads|tags)\//, ''));
      const deleting = flag(rest, '--delete') || letter(rest, 'd');
      const gone = known(refs).filter((ref) => ref.startsWith(':')).map((ref) => ref.slice(1).replace(/^refs\/(?:heads|tags)\//, ''));
      if (deleting) return { found: { kind: 'remote', what: named } };
      if (gone.length > 0) return { found: { kind: 'remote', what: gone } };
      const forced = flag(rest, '--force', '--force-with-lease', '--mirror') || letter(rest, 'f') || known(refs).some((ref) => ref.startsWith('+'));
      return forced ? { found: { kind: 'force-push', what: named.length > 0 ? named : remote === undefined ? [] : [remote] } } : {};
    }
    case 'filter-branch':
    case 'filter-repo':
      return { found: { kind: 'history', what: [] } };
    case 'reflog':
      return (rest.args[0] === 'expire' && known(rest.args).some((arg) => /^--expire(?:-unreachable)?=(?:now|all)$/.test(arg))) || rest.args[0] === 'delete' ? { found: { kind: 'history', what: [] } } : {};
    case 'gc':
    case 'prune':
      return known(rest.args).some((arg) => /^--(?:prune|expire)=(?:now|all)$/.test(arg)) ? { found: { kind: 'history', what: [] } } : {};
    case 'stash':
      return rest.args[0] === 'clear' || rest.args[0] === 'drop' ? { found: { kind: 'stash', what: rest.args[0] === 'drop' ? known(operands({ ...rest, args: rest.args.slice(1) })) : [] } } : {};
    case 'clean': {
      const ignored = letter(rest, 'x') || letter(rest, 'X');
      if (!ignored || !(letter(rest, 'f') || flag(rest, '--force')) || letter(rest, 'n') || flag(rest, '--dry-run')) return {};
      const leaves = ['-e', '--exclude'];
      const spared = optionValues(rest, leaves).map(ignoring);
      // Told to leave something only the shell knows: what goes cannot be told.
      if (spared.includes(undefined) || rest.args.some((arg, i) => arg === undefined && leaves.includes(rest.args[i - 1] ?? ''))) return {};
      const paths = operands(rest, new Set(leaves));
      return { clean: { paths, spared: spared as RegExp[], folders: paths.length > 0 || letter(rest, 'd') }, ...(folder === undefined ? {} : { folder }) };
    }
    case 'worktree': {
      const [act, path] = operands(rest);
      return act === 'remove' && (letter(rest, 'f') || flag(rest, '--force')) && path !== undefined ? { worktree: path } : {};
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
  const commands = commandsIn(line, dialect);
  if (commands === undefined) return [];
  const state: State = { values: new Map(), folders: new Map([['', ground.cwd]]), left: new Map() };
  const dangers: Danger[] = [];
  const project = real(ground.project);
  const roots = [project, ...(ground.folders ?? []).map(real)];
  /** The folder of the work a path is in: the deepest, when one is in another. */
  const rootOf = (path: string): string | undefined => roots.filter((root) => inside(path, root)).sort((a, b) => b.length - a.length)[0];

  const place = (path: string, cwd: string | undefined): string | undefined => {
    const its = dialect === 'posix' ? asWindows(path) : path;
    return /^(?:[\\/]|[A-Za-z]:[\\/])/.test(its) ? resolve(its) : cwd === undefined ? undefined : resolve(cwd, its);
  };

  /** Of the paths a command deletes, what is there and would not come back. */
  const lostOf = async (targets: readonly string[], within: boolean): Promise<Lost[]> => {
    const lost: Lost[] = [];
    const asked: string[] = [];
    for (const target of targets) {
      try {
        lstatSync(target);
      } catch {
        // Nothing there: nothing to lose.
        continue;
      }
      const path = join(real(dirname(target)), basename(target));
      const root = rootOf(path);
      if (root !== undefined) {
        if (relative(root, path).split(sep).includes('.git')) lost.push({ path, why: 'not-kept' });
        else if (!madeAgain(path, root)) asked.push(path);
      } else if (roots.some((one) => inside(one, path))) lost.push({ path, why: 'outside' });
      else if (writeVerdict(path, ground.places) === 'outside' && !ground.confined) lost.push({ path, why: 'outside' });
    }
    if (asked.length > 0) {
      const found = ground.lost === undefined ? asked.map((path): Lost => ({ path, why: 'not-kept' })) : await ground.lost(asked);
      for (const one of found) if (!madeAgain(one.path, rootOf(one.path) ?? project) && (within || asked.includes(one.path))) lost.push(one);
    }
    return lost;
  };
  const say = (path: string): string => {
    const root = rootOf(path);
    const between = root === undefined ? '' : relative(root, path).split(sep).join('/');
    // In a folder beside the project, by that folder's name.
    const its = root === undefined || root === project ? between : [basename(root), between].filter((part) => part !== '').join('/');
    const shown = root !== undefined ? its || '.' : path.startsWith(`${user}${sep}`) ? `~/${path.slice(user.length + 1).split(sep).join('/')}` : path;
    try {
      return lstatSync(path).isDirectory() && !shown.endsWith('/') ? `${shown}/` : shown;
    } catch {
      return shown;
    }
  };
  const addLost = (call: Call, lost: readonly Lost[]): void => {
    if (lost.length === 0) return;
    const git = lost.filter((one) => basename(one.path) === '.git' || relative(rootOf(one.path) ?? project, one.path).split(sep).includes('.git'));
    if (git.length > 0) dangers.push({ kind: 'history', start: call.start, end: call.end, what: git.map((one) => say(one.path)).slice(0, NAMED) });
    const rest = lost.filter((one) => !git.includes(one));
    if (rest.length > 0) dangers.push({ kind: 'delete', start: call.start, end: call.end, what: rest.map((one) => say(one.path)).slice(0, NAMED), why: rest[0]!.why });
  };

  /** What goes with these: a project deleted whole takes its history with it, which is in no snapshot. */
  const withHistory = (targets: readonly string[]): string[] => targets.flatMap((target) => (roots.includes(real(target)) ? [target, join(target, '.git')] : [target]));

  /** Every file the words name, patterns and braces written out; words only the shell knows are left out. */
  const targetsOf = (call: Call, values: readonly (string | undefined)[], words: readonly (Word | undefined)[], cwd: string | undefined): string[] =>
    values.flatMap((value, i) => {
      if (value === undefined || value === '') return [];
      const word = words[i];
      const written = word?.pattern === true ? braces(value) : [value];
      return written.flatMap((one) => {
        const at = place(one, cwd);
        if (at === undefined) return [];
        return word?.pattern === true ? (globbed(at) ?? []) : [at];
      });
    });

  const judge = async (call: Call, cwd: string | undefined): Promise<void> => {
    const { program } = call;
    const add = (found: Found): void => void dangers.push({ ...found, start: call.start, end: call.end });
    const wordOf = (value: string | undefined): Word | undefined => (value === undefined ? undefined : call.words[call.args.indexOf(value)]);
    if (program === 'rm' || program === 'unlink' || program === 'shred' || program === 'trash-empty') {
      const targets = operands(call, program === 'shred' ? new Set(['-n', '-s', '--iterations', '--size']) : new Set());
      return addLost(call, await lostOf(withHistory(targetsOf(call, targets, targets.map(wordOf), cwd)), true));
    }
    if (dialect === 'powershell' && ['remove-item', 'ri', 'del', 'erase', 'rd', 'rmdir'].includes(program)) {
      if (known(call.args).some((arg) => /^-whatif$/i.test(arg))) return;
      const targets = call.args.filter((arg) => arg !== undefined && !arg.startsWith('-'));
      return addLost(call, await lostOf(withHistory(targetsOf(call, targets, targets.map(wordOf), cwd)), true));
    }
    if (program === 'find' || program === 'gfind') {
      const first = call.args.findIndex((arg) => arg !== undefined && /^[-(!]/.test(arg));
      const roots = first < 0 ? call.args : call.args.slice(0, first);
      const deletes = known(call.args).includes('-delete') || call.args.some((arg, i) => (arg === '-exec' || arg === '-execdir') && programOf(call.args[i + 1] ?? '') === 'rm');
      // Which of the files in a folder it takes is its own business; only a folder that is itself not kept is said.
      if (deletes) addLost(call, await lostOf(targetsOf(call, roots.length === 0 ? ['.'] : roots, roots.map(wordOf), cwd), false));
      return;
    }
    if (program === 'git' || program === 'git-filter-repo') {
      if (program === 'git-filter-repo') return add({ kind: 'history', what: [] });
      const { found, folder, clean, worktree } = gitDanger(call);
      if (found !== undefined) add(found);
      const at = folder === undefined ? cwd : place(folder, cwd);
      const root = at === undefined ? undefined : rootOf(real(at));
      if (clean !== undefined && at !== undefined && root !== undefined) {
        const cleaned = clean.paths.length === 0 ? [at] : targetsOf(call, clean.paths, clean.paths.map(wordOf), at);
        const goes = (one: Lost): boolean => {
          if (one.why !== 'ignored' && cleaned.some((its) => real(its) === one.path)) return false;
          if (clean.spared.some((pattern) => pattern.test(relative(root, one.path).split(sep).join('/')))) return false;
          return clean.folders || lstatSync(one.path, { throwIfNoEntry: false })?.isDirectory() !== true;
        };
        addLost(call, (await lostOf(cleaned, true)).filter(goes));
      }
      if (worktree !== undefined) addLost(call, (await lostOf(targetsOf(call, [worktree], [undefined], at), true)).filter((one) => one.why !== 'ignored'));
      return;
    }
    if (program === 'bfg') return add({ kind: 'history', what: [] });
    if (['npm', 'pnpm', 'yarn', 'bun'].includes(program)) {
      const words = known(operands(call, VALUED));
      const publishes = words[0] === 'publish' || (program === 'yarn' && words[0] === 'npm' && words[1] === 'publish');
      if (publishes && !flag(call, '--dry-run')) {
        const its = packageIn(cwd);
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
        if (file === undefined || !existsSync(file) || (await lostOf([file], false)).length === 0) return;
      }
      return add({ kind: 'database', what: [...new Set(names)] });
    }
    if (program === 'mysqladmin') {
      const words = known(operands(call, VALUED));
      if (words[0] === 'drop') add({ kind: 'database', what: words.slice(1, 2) });
      return;
    }
    if (program === 'redis-cli') {
      if (known(call.args).some((arg) => /^flush(?:all|db)$/i.test(arg))) add({ kind: 'database', what: [] });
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
      return add({ kind: one.kind, what: words.slice(one.words.length, one.words.length + 3) });
    }
  };

  /** One command as it stands: assignments and starters taken off, what a shell is given read in its place. */
  const run = async (command: Command, before: Command | undefined, depth: number, range?: { readonly start: number; readonly end: number }): Promise<void> => {
    const key = command.within.join('.');
    if (!state.folders.has(key)) state.folders.set(key, state.folders.get(command.within.slice(0, -1).join('.')) ?? state.folders.get(''));
    const cwd = state.folders.get(key);
    const remember = (word: Word): void => {
      const set = assigned(word, state, user, cwd);
      if (set === undefined) return;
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
      const valued = STARTERS[program];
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
    if (program === 'cd' || program === 'pushd' || program === 'set-location') {
      const to = args.filter((arg) => arg === undefined || !arg.startsWith('-'))[0];
      if (program === 'pushd') state.left.set(key, [...(state.left.get(key) ?? []), cwd]);
      state.folders.set(key, args.length === 0 ? user : to === undefined || args.includes('-') ? undefined : place(to, cwd));
      return;
    }
    if (program === 'popd') {
      state.folders.set(key, state.left.get(key)?.pop());
      return;
    }
    if (program === 'export' || program === 'local' || program === 'readonly') {
      words.slice(1).forEach(remember);
      return;
    }
    const start = range?.start ?? words[0]!.start;
    const end = range?.end ?? command.end;
    if (SHELLS.has(program) || program === 'eval') {
      const given = program === 'eval' ? (args.includes(undefined) ? undefined : known(args).join(' ')) : args[args.findIndex((arg) => arg !== undefined && /^-[a-z]*c$/.test(arg)) + 1];
      const isGiven = program === 'eval' || args.some((arg) => arg !== undefined && /^-[a-z]*c$/.test(arg));
      const text = isGiven ? given : command.input;
      if (text === undefined || depth >= 3) return;
      const inner = commandsIn(text, 'posix');
      let last: Command | undefined;
      const held = state.folders.get(key);
      for (const one of inner ?? []) {
        await run({ ...one, within: command.within }, last, depth + 1, { start, end });
        last = one;
      }
      if (program !== 'eval') state.folders.set(key, held);
      return;
    }
    // What `echo` prints goes to the next command's input.
    const from = before !== undefined && before.then === '|' && ['echo', 'printf'].includes(before.words[0]?.text ?? '') ? before.words.slice(1).filter((word) => !word.open).map((word) => word.text).join(' ') : undefined;
    const input = command.input ?? from;
    await judge({ program, args, words: words.slice(1), start, end, ...(input === undefined ? {} : { input }) }, cwd);
  };

  let before: Command | undefined;
  for (const command of commands) {
    await run(command, before, 0);
    before = command;
  }
  return dangers;
}

/**
 * Commands whose effects reach beyond this computer, by what they run, not by the words that come in them. `undefined`:
 * the line cannot be read, and the text has to be gone by.
 */
export function outwardIn(line: string, dialect: Dialect = 'posix'): readonly { readonly start: number; readonly end: number }[] | undefined {
  const commands = commandsIn(line, dialect);
  if (commands === undefined) return undefined;
  const found: { start: number; end: number }[] = [];
  const look = (command: Command, range?: { readonly start: number; readonly end: number }, depth = 0): void => {
    let words = command.words;
    while (words.length > 0 && /^[A-Za-z_][A-Za-z0-9_]*=/.test(words[0]!.text)) words = words.slice(1);
    for (;;) {
      const valued = STARTERS[programOf(words[0]?.text ?? '')];
      if (valued === undefined) break;
      let next = 1;
      while (next < words.length && (words[next]!.text.startsWith('-') || /^[A-Za-z_][A-Za-z0-9_]*=/.test(words[next]!.text))) next += valued.has(words[next]!.text) ? 2 : 1;
      if (/^g?timeout$/.test(programOf(words[0]!.text))) next += 1;
      words = words.slice(next);
    }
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
    const [first, second] = plain(program === 'git' ? new Set(['-C', '-c', '--git-dir', '--work-tree']) : VALUED);
    const reaches =
      (program === 'git' && first === 'push') ||
      (['npm', 'pnpm', 'yarn', 'bun'].includes(program) && (first === 'publish' || first === 'unpublish' || (first === 'npm' && second === 'publish'))) ||
      (program === 'gh' && (first === 'api' || (first === 'pr' && ['create', 'merge', 'close', 'comment', 'review'].includes(second ?? '')) || (first === 'release' && ['create', 'delete', 'upload'].includes(second ?? '')) || (first === 'repo' && ['create', 'delete'].includes(second ?? '')) || (first === 'issue' && ['create', 'close', 'comment'].includes(second ?? '')))) ||
      (program === 'docker' && first === 'push') ||
      (program === 'kubectl' && ['apply', 'delete', 'scale', 'rollout', 'patch', 'replace'].includes(first ?? '')) ||
      (program === 'terraform' && ['apply', 'destroy'].includes(first ?? '')) ||
      ['ssh', 'scp', 'sftp'].includes(program) ||
      (program === 'rsync' && args.some((arg) => /^[^/]*:/.test(arg) && !arg.startsWith('-')));
    if (reaches) found.push(here);
  };
  for (const command of commands) look(command);
  return found;
}
