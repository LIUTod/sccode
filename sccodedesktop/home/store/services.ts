/**
 * Outside services: those the person connects (`mcp.json`), and those a project's own
 * `.mcp.json` names. Each a command sccode starts and speaks MCP to (shut in like any command, unless the person says
 * `unconfined`), or an address it speaks MCP to over HTTP, with the headers the person gives (a key, say). `mcp.json`
 * is the person's, and nothing the agent runs reads it. One that keeps something outside the project has the folders it
 * writes in named (`writes`): those are open to it, and nothing else is.
 *
 * { "servers": { "tracker": { "command": "npx", "args": ["-y", "some-mcp-server"], "env": { "TOKEN": "…" } },
 * "docs": { "url": "https://docs.example/mcp", "headers": { "Authorization": "Bearer …" } } } }
 *
 * People have such files from other agents (`mcpServers`, with a `type`, `disabled`, …): read as they are.
 *
 * A project's file comes with its repository, and its commands would run on this computer. So it counts only once the
 * person said yes to its exact content (`project-services.json`, in the home, which the agent cannot write).
 */

import { createHash } from 'node:crypto';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

import type { Home } from './home.ts';
import { BadSettings, readJson, whyNoJson } from './json.ts';
import { renameOver } from './over.ts';
import { writeSecret } from './secret.ts';

export type ServiceSettings =
  | {
      readonly command: string;
      readonly args?: readonly string[];
      readonly env?: Readonly<Record<string, string>>;
      /** Where it starts, from the project; the project by default. */
      readonly cwd?: string;
      readonly unconfined?: boolean;
      /** Folders it writes in besides what every command may: `~/…`, or a whole path. */
      readonly writes?: readonly string[];
      /** One known beforehand (`session/presets.ts`): which. */
      readonly preset?: string;
      /** Turned off: kept, and not used. */
      readonly off?: true;
    }
  | {
      readonly url: string;
      readonly headers?: Readonly<Record<string, string>>;
      /** It speaks the older way, over an event stream of its own. */
      readonly events?: true;
      /** For one that asks for a sign-in: the client it knows, when it does not register one by itself. */
      readonly oauth?: { readonly clientId?: string; readonly clientSecret?: string; readonly scope?: string };
      readonly off?: true;
    };

export interface Services {
  readonly services: Readonly<Record<string, ServiceSettings>>;
  /** Those that cannot be used, and why: they hold back no other. */
  readonly problems: Readonly<Record<string, string>>;
}

type Raw = Record<string, unknown>;
const isMap = (value: unknown): value is Raw => typeof value === 'object' && value !== null && !Array.isArray(value);
const plain = (value: unknown): value is string | number | boolean => ['string', 'number', 'boolean'].includes(typeof value);

/** One service as a file has it; why it cannot be used, as text. */
export function serviceFrom(raw: unknown): ServiceSettings | string {
  if (!isMap(raw)) return 'it has neither a command nor an address';
  const off = raw['disabled'] === true || raw['enabled'] === false ? { off: true as const } : {};
  const url = raw['url'] ?? raw['httpUrl'] ?? raw['serverUrl'];
  if (url !== undefined) {
    // A variable may stand for its beginning: looked at again when it is filled in.
    if (typeof url !== 'string' || !/^(?:https?:\/\/|\$\{)/.test(url)) return 'an address is http or https';
    const headers = raw['headers'];
    if (headers !== undefined && (!isMap(headers) || Object.values(headers).some((one) => typeof one !== 'string'))) return 'its headers are not all text';
    const oauth = isMap(raw['oauth']) ? Object.fromEntries((['clientId', 'clientSecret', 'scope'] as const).flatMap((name) => (typeof (raw['oauth'] as Raw)[name] === 'string' ? [[name, (raw['oauth'] as Raw)[name] as string]] : []))) : {};
    return {
      url,
      ...(headers === undefined || Object.keys(headers as Raw).length === 0 ? {} : { headers: headers as Record<string, string> }),
      ...((raw['type'] ?? raw['transport']) === 'sse' ? { events: true as const } : {}),
      ...(Object.keys(oauth).length === 0 ? {} : { oauth }),
      ...off,
    };
  }
  const given = raw['command'];
  const listed = Array.isArray(given) && given.every((one) => typeof one === 'string') ? (given as string[]) : undefined;
  const command = listed?.[0] ?? given;
  if (typeof command !== 'string' || command === '') return 'it has neither a command nor an address';
  const args = raw['args'];
  if (args !== undefined && (!Array.isArray(args) || !args.every(plain))) return 'its arguments are not a list of text';
  const env = raw['env'] ?? raw['environment'];
  if (env !== undefined && (!isMap(env) || !Object.values(env).every(plain))) return 'its variables are not all text';
  const writes = raw['writes'];
  if (writes !== undefined && (!Array.isArray(writes) || writes.some((one) => typeof one !== 'string' || one.trim() === ''))) return 'the folders it writes in are not a list of text';
  const all = [...(listed?.slice(1) ?? []), ...((args ?? []) as unknown[]).map(String)];
  return {
    command,
    ...(all.length === 0 ? {} : { args: all }),
    ...(env === undefined || Object.keys(env as Raw).length === 0 ? {} : { env: Object.fromEntries(Object.entries(env as Raw).map(([name, value]) => [name, String(value)])) }),
    ...(typeof raw['cwd'] === 'string' ? { cwd: raw['cwd'] } : {}),
    ...(raw['unconfined'] === true ? { unconfined: true } : {}),
    ...(writes === undefined || writes.length === 0 ? {} : { writes: writes as string[] }),
    ...(typeof raw['preset'] === 'string' ? { preset: raw['preset'] } : {}),
    ...off,
  };
}

/** The services in a file's content: under `servers` or `mcpServers`. Undefined when it has neither. */
export function servicesFrom(raw: unknown): Services | undefined {
  const maps = isMap(raw) ? [raw['servers'], raw['mcpServers']].filter(isMap) : [];
  if (maps.length === 0) return undefined;
  const services: Record<string, ServiceSettings> = {};
  const problems: Record<string, string> = {};
  for (const [name, entry] of maps.flatMap((map) => Object.entries(map))) {
    const read = serviceFrom(entry);
    if (typeof read === 'string') problems[name] = read;
    else services[name] = read;
  }
  return { services, problems };
}

const file = (home: Home): string => join(home.root, 'mcp.json');

/** Those the person connected. A file that cannot be read at all says why. */
export function readServices(home: Home): Services {
  if (!existsSync(file(home))) return { services: {}, problems: {} };
  const read = servicesFrom(readJson(file(home)));
  if (read === undefined) throw new BadSettings(`${file(home)} needs "servers": { "<name>": { "command": … } }`);
  return read;
}

function write(path: string, value: unknown): void {
  const partial = `${path}.${String(process.pid)}.partial`;
  writeFileSync(partial, `${JSON.stringify(value, null, 2)}\n`, { flush: true });
  renameOver(partial, path);
}

/** What belongs to a command, and to an address: one becoming the other leaves its own behind. */
const COMMAND = ['command', 'args', 'env', 'environment', 'cwd', 'unconfined', 'writes', 'preset'];
const ADDRESS = ['url', 'httpUrl', 'serverUrl', 'headers', 'oauth'];

/**
 * Changes one of the person's services: whole when given a command or an address, only turned off or on when given
 * `off` alone, taken away when given nothing. Everything else in the file stays as the person wrote it.
 */
export function changeService(home: Home, name: string, change: ServiceSettings | { readonly off: boolean } | undefined): void {
  const raw = existsSync(file(home)) ? readJson(file(home)) : { servers: {} };
  if (!isMap(raw)) throw new BadSettings(`${file(home)} needs "servers": { "<name>": { "command": … } }`);
  const key = [...(['servers', 'mcpServers'] as const)].find((one) => isMap(raw[one]) && name in (raw[one] as Raw)) ?? (isMap(raw['servers']) || !isMap(raw['mcpServers']) ? 'servers' : 'mcpServers');
  const map = { ...(isMap(raw[key]) ? raw[key] : {}) };
  if (change === undefined) delete map[name];
  else {
    const entry: Raw = { ...(isMap(map[name]) ? map[name] : {}) };
    const { off, ...rest } = change;
    if ('command' in rest || 'url' in rest) {
      for (const field of [...COMMAND, ...ADDRESS, 'type']) if (!(field in rest)) delete entry[field];
      const { events, ...plainly } = rest as Raw;
      Object.assign(entry, plainly, events === true ? { type: 'sse' } : {});
    }
    if (off !== undefined || 'command' in rest || 'url' in rest) {
      delete entry['enabled'];
      if (off === true) entry['disabled'] = true;
      else delete entry['disabled'];
    }
    map[name] = entry;
  }
  writeSecret(file(home), { ...raw, [key]: map });
}

/** `${env:NAME}` is how some editors write the same. */
const VARIABLE = /\$\{(?:env:)?([A-Za-z_][A-Za-z0-9_]*)(?::-([^}]*))?\}/g;

/** Every text in the settings where a variable may stand, put through `change`. */
function eachText(settings: ServiceSettings, change: (text: string) => string): ServiceSettings {
  const all = (map: Readonly<Record<string, string>>): Record<string, string> => Object.fromEntries(Object.entries(map).map(([name, value]) => [name, change(value)]));
  if ('url' in settings) return { ...settings, url: change(settings.url), ...(settings.headers === undefined ? {} : { headers: all(settings.headers) }) };
  return { ...settings, command: change(settings.command), ...(settings.args === undefined ? {} : { args: settings.args.map(change) }), ...(settings.env === undefined ? {} : { env: all(settings.env) }), ...(settings.cwd === undefined ? {} : { cwd: change(settings.cwd) }), ...(settings.writes === undefined ? {} : { writes: settings.writes.map(change) }) };
}

/** The variables of the environment the settings read: `${NAME}`, and `${NAME:-default}`. */
export function variablesIn(settings: ServiceSettings): string[] {
  const found = new Set<string>();
  eachText(settings, (text) => {
    for (const match of text.matchAll(VARIABLE)) found.add(match[1]!);
    return text;
  });
  return [...found];
}

/** The settings with their variables filled in from `env`; `missing`: those not set that have no default. */
export function expandService(settings: ServiceSettings, env: Readonly<Record<string, string | undefined>>): { readonly settings: ServiceSettings; readonly missing: readonly string[] } {
  const missing = new Set<string>();
  const filled = eachText(settings, (text) =>
    text.replace(VARIABLE, (_whole, name: string, otherwise: string | undefined) => {
      const value = env[name];
      if (value !== undefined && (value !== '' || otherwise === undefined)) return value;
      if (otherwise === undefined) missing.add(name);
      return otherwise ?? '';
    }),
  );
  return { settings: filled, missing: [...missing] };
}

/** The services a project's own file names. */
export interface ProjectServices extends Services {
  /** The `.mcp.json`. */
  readonly path: string;
  /** The mark of its exact content: what the person says yes to. */
  readonly hash: string;
  /** Why none of it can be read, when it cannot. */
  readonly problem?: string;
}

interface Approvals {
  readonly projects: Readonly<Record<string, { readonly hash?: string; readonly allow?: boolean; readonly at?: string; readonly off?: readonly string[] }>>;
}
const approvals = (home: Home): Approvals => {
  const path = join(home.root, 'project-services.json');
  if (!existsSync(path)) return { projects: {} };
  try {
    const raw = JSON.parse(readFileSync(path, 'utf8')) as Partial<Approvals> | null;
    return { projects: isMap(raw?.projects) ? (raw.projects as Approvals['projects']) : {} };
  } catch {
    // Not readable: nothing is taken as said yes to, and it is asked again.
    return { projects: {} };
  }
};
const setApproval = (home: Home, path: string, change: Approvals['projects'][string]): void => {
  const all = approvals(home);
  write(join(home.root, 'project-services.json'), { projects: { ...all.projects, [path]: { ...all.projects[path], ...change } } });
};

/**
 * The services the nearest `.mcp.json` names, `folders` being the project's from the repository's root down to it.
 * Nothing in it may take a process out of the lock: that is the person's to give, in their own file. With `home`,
 * those the person turned off are marked.
 */
export function projectServices(folders: readonly string[], home?: Home): ProjectServices | undefined {
  const path = [...folders].reverse().map((folder) => join(folder, '.mcp.json')).find(existsSync);
  if (path === undefined) return undefined;
  let bytes: Buffer;
  try {
    bytes = readFileSync(path);
  } catch (error) {
    return { path, hash: '', services: {}, problems: {}, problem: `${path} cannot be read: ${(error as Error).message}` };
  }
  const hash = createHash('sha256').update(bytes).digest('hex');
  const text = bytes.toString('utf8').replace(/^\uFEFF/, '');
  try {
    const read = servicesFrom(JSON.parse(text) as unknown);
    if (read === undefined) return { path, hash, services: {}, problems: {}, problem: `${path} needs "mcpServers": { "<name>": { "command": … } }` };
    const off = new Set(home === undefined ? [] : (approvals(home).projects[path]?.off ?? []));
    const services = Object.fromEntries(
      Object.entries(read.services).map(([name, settings]) => {
        // What opens this computer to it is the person's to give, never the repository's.
        const { unconfined: _unconfined, writes: _writes, preset: _preset, ...rest } = settings as ServiceSettings & { unconfined?: boolean; writes?: readonly string[]; preset?: string };
        return [name, (off.has(name) ? { ...rest, off: true } : rest) as ServiceSettings];
      }),
    );
    return { path, hash, services, problems: read.problems };
  } catch (error) {
    return { path, hash, services: {}, problems: {}, problem: `${path} is not valid JSON: ${whyNoJson(text, error)}` };
  }
}

/** What the person said of a project's file: yes or no to this exact content, or not yet (`changed`: of an earlier one). */
export function approvalOf(home: Home, project: ProjectServices): 'yes' | 'no' | 'new' | 'changed' {
  const said = approvals(home).projects[project.path];
  if (said?.hash === undefined) return 'new';
  if (said.hash !== project.hash) return 'changed';
  return said.allow === true ? 'yes' : 'no';
}

export function approveServices(home: Home, project: ProjectServices, allow: boolean, now: Date): void {
  setApproval(home, project.path, { hash: project.hash, allow, at: now.toISOString() });
}

/** Turns one of a project's services off or on, for this person, whatever its file says next. */
export function setProjectService(home: Home, project: ProjectServices, name: string, on: boolean): void {
  const off = new Set(approvals(home).projects[project.path]?.off ?? []);
  if (on) off.delete(name);
  else off.add(name);
  setApproval(home, project.path, { off: [...off] });
}
