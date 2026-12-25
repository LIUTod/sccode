/**
 * What another agent was set up with beside its conversations: the outside services it was given and the skills it has,
 * for the person as a whole, not those of one project. Where they are and how they are written is in the catalogue
 * (`catalog.ts`). Each is read in this app's own terms, with what will not come along, or why it cannot come at all.
 * Everything there is only read, and nothing is run. What is found holds keys: it goes to this home's settings and
 * nowhere else (`requests/import.ts`).
 */

import { createHash } from 'node:crypto';
import { existsSync, lstatSync, readdirSync, readFileSync, realpathSync, statSync } from 'node:fs';
import { basename, join, relative, sep } from 'node:path';

import { plainJson, serviceFrom, type Home, type ServiceSettings } from '@sccode/home/store';

import { folderName, LEFT_OUT, LIMIT } from '../install.ts';
import { findSkills, readSkill, skillFolders } from '../skills.ts';
import { BadToml, parseToml } from '../toml.ts';
import { homeOf, movedTo, type OtherAgent, type ServicesKept } from './catalog.ts';
import { aboutService, callable, free, named, type Found, type Ready } from './offered.ts';

/** Why one cannot come. */
export type OfferWhy =
  /** A service that is spoken to in a way not spoken here. */
  | 'interface'
  /** It is not whole: a service with neither a command nor an address, a skill that does not say what it is for. */
  | 'unfinished'
  /** The service is started on another computer. */
  | 'remote'
  /** The agent put the service there itself: it runs only inside it. */
  | 'theirs'
  /** What the service runs, or where it is, is worked out by the agent each time. */
  | 'worked-out'
  /** The skill holds more files, or larger ones, than one may. */
  | 'too-big';
/** What of one does not come along. */
export type OfferWithout =
  /** The person signs in to it, and does so here again. */
  | 'sign-in'
  /** Only some of its tools were offered. */
  | 'tools'
  /** A value the agent worked out each time, from a command or a file: to be given here. */
  | 'worked-out'
  /** Links in the skill's folder. */
  | 'links';

export interface Offers {
  readonly services: readonly Found<ServiceSettings, OfferWhy, OfferWithout>[];
  readonly skills: readonly Ready<{ readonly folder: string }, OfferWhy, OfferWithout>[];
  /** Files of services that cannot be read, the line alone where one is known; `large`: larger than any is. */
  readonly problems: readonly { readonly file: string; readonly line?: number; readonly large?: true }[];
}

type Raw = Readonly<Record<string, unknown>>;
const isMap = (value: unknown): value is Raw => typeof value === 'object' && value !== null && !Array.isArray(value);
const text = (value: unknown): string | undefined => (typeof value === 'string' && value.trim() !== '' ? value.trim() : undefined);
const some = (value: unknown): boolean => (Array.isArray(value) ? value.length > 0 : isMap(value) && Object.keys(value).length > 0);
const slashes = (path: string): string => path.split(sep).join('/');

// ---------- outside services

/** Some keep the services in one file with everything else they know, which grows to tens of megabytes. */
const MOST_BYTES = 64 * 1_048_576;

/** The files an agent's services can be in, whether they are there or not. */
export function serviceFiles(agent: OtherAgent, person: string, env?: Readonly<Record<string, string | undefined>>): string[] {
  if (agent.services === undefined) return [];
  const { files, beside } = agent.services;
  const place = agent.setup ?? agent;
  const home = homeOf(place, person, env);
  return [...files.map((path) => join(home, ...path)), ...(beside === undefined ? [] : [join(movedTo(place, person, env) ?? person, beside)])];
}

interface Kept {
  readonly state: string;
  readonly services: Raw;
  readonly off: readonly unknown[];
}
/** What was taken out of a file, for as long as it stays the same: the rest of it is let go at once. */
const known = new Map<string, Kept>();
function keptIn(path: string, how: ServicesKept, state: string): Kept {
  const had = known.get(path);
  if (had?.state === state) return had;
  const written = readFileSync(path, 'utf8').replace(/^\uFEFF/, '');
  let all: unknown;
  if (/\.toml$/i.test(path)) all = parseToml(written);
  else if (written.trim() !== '') {
    try {
      all = JSON.parse(written);
    } catch {
      all = JSON.parse(plainJson(written));
    }
  }
  const at = (way: readonly string[]): unknown => way.reduce<unknown>((value, name) => (isMap(value) && Object.hasOwn(value, name) ? value[name] : undefined), all);
  const off = how.off === undefined ? undefined : at(how.off);
  const kept = { state, services: how.under.map(at).find(isMap) ?? {}, off: Array.isArray(off) ? off : [] };
  known.set(path, kept);
  return kept;
}

/** One service, by whatever names its file has for what it is made of. */
function service(id: string, raw: unknown, how: ServicesKept, person: string, off: boolean): Offers['services'][number] {
  const name = callable(id);
  const cannot = (why: OfferWhy): Offers['services'][number] => ({ id, name, about: [], without: [], is: why });
  if (how.own?.includes(id) === true) return cannot('theirs');
  if (!isMap(raw)) return cannot('unfinished');
  const field = (...names: readonly string[]): unknown => names.map((one) => raw[one]).find((value) => value !== undefined && value !== null);

  const url = field('url', 'httpUrl', 'serverUrl');
  if (/^(?:ws|websocket|sdk)$/i.test(text(field('type', 'transport')) ?? '') || (typeof url === 'string' && /^(?!https?:)[a-z][\w+.-]*:/i.test(url))) return cannot('interface');
  if ((text(field('environment_id', 'environmentId', 'executor')) ?? 'local') !== 'local') return cannot('remote');

  const [variable, made] = [how.variable, how.made].map((pattern) => (pattern === undefined ? undefined : new RegExp(pattern, 'g')));
  const isMade = (value: unknown): boolean => made !== undefined && typeof value === 'string' && value.search(made) >= 0;
  /** The text with its variables as they are written here. */
  const ours = (written: string): string => {
    const plain = written.replace(/\$\{env:(?=\w)/g, '${');
    return variable === undefined ? plain : plain.replace(variable, (...found: unknown[]) => {
      const one = found.slice(1).find((group) => typeof group === 'string') as string;
      return /^\w/.test(one) ? `\${${one}}` : one;
    });
  };
  const each = (value: unknown): unknown => (typeof value === 'string' ? ours(value).replace(/^~[\\/]/, () => join(person, sep)) : Array.isArray(value) ? value.map(each) : (value ?? undefined));
  const [command, args, cwd] = [field('command'), field('args'), text(field('cwd'))];
  if ([url, cwd, ...[command, args].flat()].some(isMade)) return cannot('worked-out');

  const without = new Set<OfferWithout>();
  /** The variables of a command, or the headers of an address. */
  const values = (value: unknown): unknown => {
    if (!isMap(value)) return value;
    return Object.fromEntries(Object.entries(value).flatMap(([key, one]) => (isMade(one) ? (without.add('worked-out'), []) : [[key, typeof one === 'string' ? ours(one) : one]])));
  };
  if (field('headersHelper', 'http_headers_helper') !== undefined) without.add('worked-out');
  if (['enabledTools', 'disabledTools', 'enabled_tools', 'disabled_tools', 'includeTools', 'excludeTools', 'toolFilter'].some((one) => some(raw[one]))) without.add('tools');

  const bearer = text(field('bearerTokenEnvVar', 'bearer_token_env_var'));
  const fromVariables = field('env_http_headers');
  const given = values(field('headers', 'http_headers'));
  const headers = given !== undefined && !isMap(given) ? given : {
    ...(bearer === undefined ? {} : { Authorization: `Bearer \${${bearer}}` }),
    ...(isMap(fromVariables) ? Object.fromEntries(Object.entries(fromVariables).map(([key, one]) => [key, `\${${String(one)}}`])) : {}),
    ...given,
  };
  const signs = isMap(raw['oauth']) ? raw['oauth'] : {};
  const scopes = signs['scope'] ?? signs['scopes'] ?? raw['scopes'];
  // Here these are taken as they stand: one read from elsewhere is given when signing in.
  const plainly = (value: unknown): string | undefined => (typeof value === 'string' && !isMade(value) && !ours(value).includes('${') ? value : undefined);
  const oauth = { clientId: plainly(signs['clientId'] ?? signs['client_id']), clientSecret: plainly(signs['clientSecret'] ?? signs['client_secret']), scope: Array.isArray(scopes) ? scopes.join(' ') : scopes };
  if (url !== undefined && (some(signs) || some(raw['scopes']) || raw['auth'] === 'oauth' || field('authProviderType') !== undefined)) without.add('sign-in');

  // Only what is named here: whether it is shut in is for the person to say in this app.
  const read = serviceFrom({
    ...(url === undefined ? { command: each(command), args: each(args), env: values(field('env', 'environment')), cwd: each(cwd) } : { url: each(url), headers, oauth, type: field('type', 'transport') }),
    disabled: off || raw['disabled'],
    enabled: raw['enabled'],
  });
  if (typeof read === 'string') return cannot('unfinished');
  const { off: isOff, ...is } = read;
  return { id, name, about: aboutService(read), without: [...without], ...(isOff === true ? { off: true } : {}), is: is as ServiceSettings };
}

function servicesOf(agent: OtherAgent, person: string): Pick<Offers, 'services' | 'problems'> {
  const how = agent.services;
  if (how === undefined) return { services: [], problems: [] };
  const there = serviceFiles(agent, person).filter((path) => existsSync(path));
  const found = new Map<string, Offers['services'][number]>();
  const problems: Offers['problems'][number][] = [];
  for (const path of how.every === true ? there : there.slice(0, 1)) {
    const file = path.startsWith(join(person, sep)) ? `~/${slashes(relative(person, path))}` : path;
    try {
      const { size, mtimeMs } = statSync(path);
      if (size > MOST_BYTES) {
        problems.push({ file, large: true });
        continue;
      }
      const { services, off } = keptIn(path, how, `${String(mtimeMs)} ${String(size)}`);
      for (const [id, raw] of Object.entries(services)) found.set(id, service(id, raw, how, person, off.includes(id)));
    } catch (error) {
      // Not what the reader says of it: that has a piece of the file in it.
      problems.push({ file, ...(error instanceof BadToml ? { line: error.line } : {}) });
    }
  }
  return { services: [...found.values()], problems };
}

// ---------- skills

interface Tree {
  /** Its plain files and how large each is. */
  readonly files: ReadonlyMap<string, number>;
  readonly links: boolean;
}
/** What would be copied of a folder (`install.ts`); undefined when that is more than one skill may be. */
function treeOf(folder: string): Tree | undefined {
  const files = new Map<string, number>();
  let links = false;
  let bytes = 0;
  const look = (at: string): boolean =>
    readdirSync(at, { withFileTypes: true }).every((entry) => {
      const path = join(at, entry.name);
      if (LEFT_OUT.has(entry.name)) return true;
      if (entry.isDirectory()) return look(path);
      links ||= entry.isSymbolicLink();
      if (!entry.isFile()) return true;
      const { size } = lstatSync(path);
      files.set(slashes(relative(folder, path)), size);
      return files.size <= LIMIT.files && (bytes += size) <= LIMIT.bytes;
    });
  return look(folder) ? { files, links } : undefined;
}
const tried = <T>(work: () => T, otherwise: T): T => {
  try {
    return work();
  } catch {
    return otherwise;
  }
};

/** A skill's folder, by what tells it from another. */
interface Known {
  readonly folder: string;
  /** Its SKILL.md itself, whatever links lead to it, and a mark of what is in that. */
  readonly file: string;
  readonly mark: string;
}
function knownBy(folder: string): Known {
  const file = join(folder, 'SKILL.md');
  return { folder, file: tried(() => realpathSync.native(file), file), mark: tried(() => createHash('sha256').update(readFileSync(file)).digest('hex'), file) };
}
/** Whether two are one skill: the same files, or the same once copied. */
const alike = (one: Known, other: Known): boolean =>
  one.file === other.file ||
  (one.mark === other.mark &&
    tried(() => {
      const [its, others] = [treeOf(one.folder), treeOf(other.folder)];
      return its !== undefined && its.files.size === others?.files.size && [...its.files].every(([path, size]) => others.files.get(path) === size) && [...its.files.keys()].every((path) => readFileSync(join(one.folder, path)).equals(readFileSync(join(other.folder, path))));
    }, false));

/** The skills used here already: this home's, and those of the places kept for every agent, which are used where they are. */
export interface Here {
  readonly names: ReadonlySet<string>;
  readonly skills: readonly Known[];
  /** Where those that were installed came from. */
  readonly from: ReadonlySet<string | undefined>;
}
export function hereNow(home: Home, person: string): Here {
  const skills = findSkills({ home, folders: [], user: person });
  return { names: new Set(skills.flatMap(({ name, folder }) => [name, basename(folder)])), skills: skills.map(({ folder }) => knownBy(folder)), from: new Set(skills.map(({ from }) => from?.where)) };
}

function skillsOf(agent: OtherAgent, person: string, here: Here | undefined): Offers['skills'] {
  if (agent.skills === undefined) return [];
  const { folders, bundled } = agent.skills;
  const its = homeOf(agent.setup ?? agent, person);
  const found: Found<Known, OfferWhy, OfferWithout>[] = [];
  const seen: Known[] = [];
  for (const parts of folders) {
    const root = join(its, ...parts);
    const came = new Set(bundled === undefined ? [] : tried(() => readFileSync(join(root, bundled), 'utf8').split(/\r?\n/).map((line) => line.replace(/:[^:]*$/, '').trim()), []));
    for (const folder of skillFolders(root)) {
      const { name, description, problem } = readSkill(join(folder, 'SKILL.md'));
      if (came.has(name) || came.has(basename(folder))) continue;
      const one = knownBy(folder);
      if (seen.some((other) => alike(other, one))) continue;
      seen.push(one);
      const tree = problem === undefined ? tried<Tree | OfferWhy>(() => treeOf(folder) ?? 'too-big', 'unfinished') : 'unfinished';
      found.push({ id: slashes(relative(its, folder)), name, about: description === '' ? [] : [description], without: typeof tree !== 'string' && tree.links ? ['links'] : [], is: typeof tree === 'string' ? tree : one });
    }
  }
  return named(found, here?.names ?? new Set(), (one) => here !== undefined && (here.from.has(one.folder) || here.skills.some((other) => alike(other, one))), (name, taken) => {
    // Each has a folder of its own in the home, and two names that a disk takes for one are one.
    const plain = (one: string): string => folderName(one, 'skill').toLowerCase();
    const had = new Set([...taken].map(plain));
    return free(name, { has: (one) => had.has(plain(one)) }, '-', 64);
  });
}

/** What of an agent there is to bring in beside its conversations; how a skill stands is beside what is `here`. */
export function offersOf(agent: OtherAgent, person: string, here?: Here): Offers {
  return { ...servicesOf(agent, person), skills: skillsOf(agent, person, here) };
}
