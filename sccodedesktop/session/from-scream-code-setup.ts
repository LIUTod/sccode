/**
 * What the earlier scream-code was set up with, to bring it over (`requests/moving.ts`): its model connections and
 * their keys (`config.toml`), its outside services (`mcp.json`), its schedules (`host/jobs.json`). Read in this app's
 * own terms, each with what will not come along, or why it cannot come at all. What is read here holds keys: only
 * `requests/moving.ts` has it, and a face is told names, addresses and whether there is a key.
 */

import { createHash } from 'node:crypto';
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { basename, join } from 'node:path';

import { serviceFrom, type Every, type ModelSettings, type ServiceSettings } from '@sccode/home/store';

import { cleanKey, hostAt } from './keys.ts';
import { BadToml, parseToml } from './toml.ts';

/** Why one cannot be brought. */
export type OldWhy =
  /** Its interface is not spoken here. */
  | 'interface'
  /** It is not whole: a model without its service, a service with neither a command nor an address, a time that is none. */
  | 'unfinished'
  /** Its time has passed. */
  | 'past'
  /** It runs in some months only. */
  | 'months'
  /** It runs on days of the month or days of the week, whichever comes. */
  | 'both-days';
/** What of one does not come along. */
export type OldWithout =
  /** It was signed in to, not reached by a key. */
  | 'sign-in'
  /** It sent headers of its own. */
  | 'headers'
  /** It had several keys: the first comes. */
  | 'other-keys'
  /** Only some of its tools were offered. */
  | 'tools'
  /** It was held to reporting; here that is only said in its task. */
  | 'report-only'
  /** Its folder is not on this computer. */
  | 'folder';

export interface Old<T> {
  readonly id: string;
  readonly name: string;
  /** Where it leads, for a person to tell it by; never a key, nor what may hold one. */
  readonly about: readonly string[];
  readonly without: readonly OldWithout[];
  readonly off?: true;
  readonly is: T | OldWhy;
}
export interface OldSetup {
  readonly connections: readonly Old<ModelSettings>[];
  /** The one new sessions began with. */
  readonly chosen?: string;
  readonly services: readonly Old<ServiceSettings>[];
  readonly schedules: readonly Old<{ readonly project: string; readonly task: string; readonly every: Every }>[];
  /** Files that are there and cannot be read; the line alone where one is known. */
  readonly problems: readonly { readonly file: string; readonly line?: number }[];
}

type Raw = Readonly<Record<string, unknown>>;
const isMap = (value: unknown): value is Raw => typeof value === 'object' && value !== null && !Array.isArray(value);
const text = (value: unknown): string | undefined => (typeof value === 'string' && value.trim() !== '' ? value.trim() : undefined);
/** A field by its name in the file (`base_url`), or as the old code called it (`baseUrl`). */
const field = (table: Raw, name: string): unknown => table[name] ?? table[name.replace(/_([a-z])/g, (_whole, letter: string) => letter.toUpperCase())];

const INTERFACES: Readonly<Record<string, { readonly key: string; readonly address: string }>> = {
  anthropic: { key: 'ANTHROPIC_API_KEY', address: 'ANTHROPIC_BASE_URL' },
  openai: { key: 'OPENAI_API_KEY', address: 'OPENAI_BASE_URL' },
  openai_responses: { key: 'OPENAI_API_KEY', address: 'OPENAI_BASE_URL' },
  'google-genai': { key: 'GOOGLE_API_KEY', address: 'GOOGLE_GENAI_BASE_URL' },
};

/** An address without the name and password some are written with: `models.json` is there for the agent to read. */
function bareAddress(written: string | undefined): { readonly baseUrl: string | undefined; readonly login: boolean } {
  try {
    const url = new URL(written ?? '');
    if (url.username === '' && url.password === '' && url.search === '') return { baseUrl: written, login: false };
    url.username = url.password = url.search = '';
    return { baseUrl: url.toString(), login: true };
  } catch {
    return { baseUrl: written, login: false };
  }
}

/** Its model by its service's settings: as the old app put the two together for a request. */
function connection(id: string, model: Raw, provider: unknown): Old<ModelSettings> {
  const named = text(model['model']);
  const about = named === undefined ? [] : [named];
  if (named === undefined || !isMap(provider)) return { id, name: id, about, without: [], is: 'unfinished' };
  const protocol = String(provider['type']);
  const names = Object.hasOwn(INTERFACES, protocol) ? INTERFACES[protocol]! : undefined;
  if (names === undefined) return { id, name: id, about, without: [], is: 'interface' };
  const env = isMap(provider['env']) ? provider['env'] : {};
  const given = field(provider, 'api_key');
  const pool = (Array.isArray(given) ? given : [given]).flatMap((one) => (text(one) === undefined ? [] : [cleanKey(text(one)!)])).filter((one) => one !== '');
  const key = pool[0] ?? text(env[names.key]);
  const { baseUrl, login } = bareAddress(text(field(provider, 'base_url')) ?? text(env[names.address]));
  const window = field(model, 'max_context_size');
  const output = field(model, 'max_output_size');
  const can = Array.isArray(model['capabilities']) ? model['capabilities'].map((one) => String(one).trim().toLowerCase()) : [];
  const headers = field(provider, 'custom_headers');
  const host = hostAt({ protocol, baseUrl });
  return {
    id,
    name: id,
    about: [named, ...(host === undefined || host === '' ? [] : [host])],
    without: [
      ...(login || (key === undefined && isMap(provider['oauth'])) ? ['sign-in' as const] : []),
      ...((isMap(headers) && Object.keys(headers).length > 0) || text(field(provider, 'session_header')) !== undefined ? ['headers' as const] : []),
      ...(pool.length > 1 ? ['other-keys' as const] : []),
    ],
    is: {
      protocol,
      model: named,
      ...(baseUrl === undefined ? {} : { baseUrl }),
      ...(typeof window === 'number' && window > 0 ? { window } : {}),
      ...(typeof output === 'number' && output > 0 ? { output } : {}),
      ...(can.includes('image_in') ? { pictures: true } : {}),
      ...(can.includes('thinking') || can.includes('always_thinking') ? { thinks: true } : {}),
      ...(key === undefined ? {} : { key }),
    },
  };
}

/** Whether the old app kept a sign-in to a service: that there is one, never what it holds. */
function signedIn(kept: readonly string[], name: string, address: string): boolean {
  try {
    const url = new URL(address);
    url.hash = '';
    const safe = basename(name).replaceAll(/[^a-zA-Z0-9_-]/g, '_').replaceAll(/_+/g, '_');
    const mark = createHash('sha256').update(name).update('\0').update(url.toString()).digest('hex').slice(0, 24);
    return kept.includes(`${safe}-${mark}-tokens.json`);
  } catch {
    return false;
  }
}

function service(id: string, raw: unknown, signs: readonly string[]): Old<ServiceSettings> {
  // Only what code can write as a name: `mcp.<name>.<tool>`.
  const name = id.replace(/[^A-Za-z0-9_-]+/g, '_').replace(/^_+|_+$/g, '').slice(0, 64) || 'service';
  const read = serviceFrom(raw);
  if (typeof read === 'string' || !isMap(raw)) return { id, name, about: [], without: [], is: 'unfinished' };
  const variable = text(raw['bearerTokenEnvVar']);
  const is: ServiceSettings = 'url' in read && variable !== undefined ? { ...read, headers: { Authorization: `Bearer \${${variable}}`, ...read.headers } } : read;
  const { off: _off, ...settings } = is;
  let host: string | undefined;
  try {
    host = 'url' in is ? new URL(is.url).host : undefined;
  } catch {
    // An address with a variable where its host is.
  }
  const some = (value: unknown): boolean => Array.isArray(value) && value.length > 0;
  return {
    id,
    name,
    // Not its arguments, nor all of its address: a key may stand in either.
    about: [...('url' in is ? (host === undefined ? [] : [host]) : [basename(is.command.replaceAll('\\', '/'))]), ...Object.keys(('url' in is ? is.headers : is.env) ?? {})],
    without: [...('url' in is && signedIn(signs, id, is.url) ? ['sign-in' as const] : []), ...(some(raw['enabledTools']) || some(raw['disabledTools']) ? ['tools' as const] : [])],
    ...(is.off === true ? { off: true } : {}),
    is: settings as ServiceSettings,
  };
}

const DAYS = ['SU', 'MO', 'TU', 'WE', 'TH', 'FR', 'SA'];
/** The values a field of a five-field expression stands for; undefined when it is none. */
function valuesOf(written: string, low: number, high: number): Set<number> | undefined {
  const values = new Set<number>();
  for (const term of written.split(',')) {
    const found = /^(?:(\*)|(\d+)(?:-(\d+))?)(?:\/(\d+))?$/.exec(term);
    if (found === null) return undefined;
    const [, all, first, last, every] = found;
    const from = all === undefined ? Number(first) : low;
    // One value with a step goes on to the end, as most read it.
    const to = all !== undefined ? high : last !== undefined ? Number(last) : every !== undefined ? high : from;
    const step = every === undefined ? 1 : Number(every);
    if (from < low || to > high || from > to || step < 1) return undefined;
    for (let value = from; value <= to; value += step) values.add(value);
  }
  return values;
}

/** A five-field expression (minute, hour, day of the month, month, day of the week) as this app says when; or why it cannot. */
export function everyOf(cron: string, until?: Date): Every | OldWhy {
  const fields = cron.trim().split(/\s+/);
  if (fields.length !== 5) return 'unfinished';
  const [minutes, hours, dates, months, week] = ([[0, 59], [0, 23], [1, 31], [1, 12], [0, 7]] as const).map(([low, high], n) => valuesOf(fields[n]!, low, high));
  if (minutes === undefined || hours === undefined || dates === undefined || months === undefined || week === undefined) return 'unfinished';
  if (months.size < 12) return 'months';
  const days = new Set([...week].map((day) => day % 7));
  // Both given: it runs on either. When one of them is every day, that is every day.
  const either = fields[2] !== '*' && fields[4] !== '*';
  const everyDay = either ? dates.size === 31 || days.size === 7 : dates.size === 31 && days.size === 7;
  if (either && !everyDay) return 'both-days';

  const list = (values: ReadonlySet<number>): string => [...values].sort((a, b) => a - b).join(',');
  const pad = (value: number): string => String(value).padStart(2, '0');
  const [minute, hour] = [[...minutes][0]!, [...hours][0]!];
  const once = minutes.size === 1 && hours.size === 1;
  if (until === undefined) {
    if (everyDay && hours.size === 24 && minutes.size === 1) return { kind: 'hour', minute };
    if (everyDay && once) return { kind: 'day', at: `${pad(hour)}:${pad(minute)}` };
    if (!everyDay && dates.size === 31 && days.size === 1 && once) return { kind: 'week', day: [...days][0]! === 0 ? 7 : [...days][0]!, at: `${pad(hour)}:${pad(minute)}` };
  }
  const on = everyDay ? [] : dates.size < 31 ? [`BYMONTHDAY=${list(dates)}`] : [`BYDAY=${[1, 2, 3, 4, 5, 6, 0].filter((day) => days.has(day)).map((day) => DAYS[day]!).join(',')}`];
  const often = everyDay ? (hours.size === 24 ? 'HOURLY' : 'DAILY') : dates.size < 31 ? 'MONTHLY' : 'WEEKLY';
  const end = until === undefined ? [] : [`UNTIL=${until.toISOString().replace(/[-:]|\.\d+/g, '')}`];
  return { kind: 'rule', rule: [`FREQ=${often}`, ...on, ...(often === 'HOURLY' ? [] : [`BYHOUR=${list(hours)}`]), `BYMINUTE=${list(minutes)}`, ...end].join(';') };
}

/** A moment on the wall clock of `zone`, to the minute: `2026-12-31T09:30`. */
function wallTime(at: Date, zone: string): string {
  const part = Object.fromEntries(new Intl.DateTimeFormat('en-GB', { timeZone: zone, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).formatToParts(at).map(({ type, value }) => [type, value]));
  return `${part['year']!}-${part['month']!}-${part['day']!}T${part['hour']!}:${part['minute']!}`;
}

function schedule(raw: unknown, now: Date, zone: string): OldSetup['schedules'] {
  if (!isMap(raw) || text(raw['id']) === undefined) return [];
  const task = text(raw['prompt']);
  const name = text(raw['title']) ?? task?.split('\n')[0]!.slice(0, 60) ?? String(raw['id']);
  const project = text(raw['workDir']);
  const starts = isMap(raw['starts']) ? raw['starts'] : {};
  const until = isMap(raw['until']) ? raw['until'] : {};
  const about = project === undefined ? [] : [project];
  const one = (is: OldSetup['schedules'][number]['is'], without: readonly OldWithout[] = []): OldSetup['schedules'] => [{ id: raw['id'] as string, name, about, without, ...(raw['enabled'] === false ? { off: true as const } : {}), is }];
  if (task === undefined || project === undefined) return one('unfinished');
  const time = (value: unknown): Date | undefined => (typeof value === 'number' && Math.abs(value) < 8.64e15 ? new Date(value) : undefined);
  let every: Every | OldWhy = 'unfinished';
  if (starts['kind'] === 'once') {
    const at = time(starts['at']);
    if (at !== undefined) every = at <= now ? 'past' : { kind: 'once', at: wallTime(at, zone) };
  } else if (typeof starts['cron'] === 'string') {
    const end = until['kind'] === 'date' ? time(until['at']) : undefined;
    every = end !== undefined && end <= now ? 'past' : everyOf(starts['cron'], end);
  }
  if (typeof every === 'string') return one(every);
  // What the old app held it to beside its task is said in the task: here a schedule has nothing else to say it with.
  const wanted = until['kind'] === 'outcome' ? text(until['criterion']) : undefined;
  const reports = raw['does'] === 'report';
  return one({ project, every, task: [task, ...(wanted === undefined ? [] : [`Until: ${wanted}`]), ...(reports ? ['Report only: change nothing.'] : [])].join('\n\n') }, [...(reports ? ['report-only' as const] : []), ...(existsSync(project) ? [] : ['folder' as const])]);
}

/** Everything the old home was set up with. Nothing in it is changed. */
export function oldSetup(home: string, now: Date, zone: string): OldSetup {
  const problems: { file: string; line?: number }[] = [];
  /** A file read, or nothing; what is wrong with it is said without a word of what is in it. */
  const read = <T>(file: string, parse: (written: string) => T): T | undefined => {
    const path = join(home, file);
    if (!existsSync(path)) return undefined;
    try {
      return parse(readFileSync(path, 'utf8').replace(/^\uFEFF/, ''));
    } catch (error) {
      problems.push({ file, ...(error instanceof BadToml ? { line: error.line } : {}) });
      return undefined;
    }
  };
  const list = (value: unknown): [string, unknown][] => (isMap(value) ? Object.entries(value) : []);

  const config = read('config.toml', parseToml);
  const providers = isMap(config?.['providers']) ? config['providers'] : {};
  const connections = list(config?.['models']).flatMap(([id, model]) => {
    if (!isMap(model)) return [];
    const from = text(model['provider']);
    return [connection(id, model, from === undefined || !Object.hasOwn(providers, from) ? undefined : providers[from])];
  });
  const chosen = text(config === undefined ? undefined : field(config, 'default_model'));

  const json = (written: string): unknown => (written.trim() === '' ? {} : (JSON.parse(written) as unknown));
  const services = read('mcp.json', json);
  const credentials = join(home, 'credentials', 'mcp');
  const signs = existsSync(credentials) ? readdirSync(credentials) : [];
  const jobs = read('host/jobs.json', json);
  return {
    connections,
    ...(chosen === undefined ? {} : { chosen }),
    services: list(isMap(services) ? services['mcpServers'] : undefined).map(([id, raw]) => service(id, raw, signs)),
    schedules: isMap(jobs) && Array.isArray(jobs['jobs']) ? jobs['jobs'].flatMap((raw) => schedule(raw, now, zone)) : [],
    problems,
  };
}
