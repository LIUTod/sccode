/**
 * The person's servers (`servers.json`): how each is reached, from where on they are told of it, and what else they set
 * for it. No password and no key is in it: those are the system's ssh to keep, or are asked for and held in memory. Of a
 * key in a file of its own, where that file is.
 *
 * { "servers": [{ "name": "web-1", "to": "deploy@web-1.example", "port": 2222, "key": "/…/web.pem", "jump": "ops@gate.example", "added": "…",
 * "lines": { "memory": 0.95 }, "looks": true, "patrol": "08:00", "paused": "…", "projects": ["/…/shop"] }],
 * "unlisted": [{ "name": "old", "to": "root@old.example" }] }
 *
 * `unlisted`: hosts of the person's own ssh settings they took out of the list of those to add; their settings stay as they are.
 * An entry that cannot be used holds back no other, and stays in the file as it is.
 */

import { existsSync, writeFileSync } from 'node:fs';
import { isAbsolute, join } from 'node:path';

import type { Home } from './home.ts';
import { BadSettings, readJson } from './json.ts';
import { renameOver } from './over.ts';

export type ServerReading = 'cpu' | 'memory' | 'disk';

export interface KeptServer {
  /** What it is called, by the person and in a command: `ssh web-1 …`. */
  readonly name: string;
  /** `user@address`, an address, or a name the person's own ssh settings know. */
  readonly to: string;
  readonly port?: number;
  /** The file with the private key it is signed in to with: where it is, never what is in it. */
  readonly key?: string;
  /** Reached through these, in this order: `ops@gate.example:2222,inner`. */
  readonly jump?: string;
  readonly added: string;
  /** From where on the person is told, 0 to 1; one that is not set goes by `LINES`. */
  readonly lines?: Readonly<Partial<Record<ServerReading, number>>>;
  /** The agent looks into it by itself, read-only, when it goes over a line. */
  readonly looks?: true;
  /** Looked through each day at this time of this computer: `08:00`. */
  readonly patrol?: string;
  /** Not watched, since when. */
  readonly paused?: string;
  /** The folders of the projects that work with it, the one that did last first. */
  readonly projects?: readonly string[];
}

/** From where on the person is told, where they set nothing. */
export const LINES: Readonly<Record<ServerReading, number>> = { cpu: 0.9, memory: 0.9, disk: 0.85 };

/** A name that is one word of a command, and no option. */
export const isServerName = (name: string): boolean => /^[\p{L}\p{N}_][\p{L}\p{N}_.:-]{0,62}$/u.test(name);
/** What ssh is given to reach it: no space, no option, nothing a shell or ssh's settings would take for its own. */
export const isServerAddress = (to: string): boolean => /^(?:[\p{L}\p{N}_][\p{L}\p{N}_.+-]*@)?(?:[\p{L}\p{N}_][\p{L}\p{N}_.:%-]*)$/u.test(to) && to.length <= 255;
/** A file ssh can be told of in its settings, between quotes: nothing in it that they would take for their own. */
export const isKeyPath = (path: unknown): path is string => typeof path === 'string' && path.length <= 1_024 && isAbsolute(path) && !/["\p{Cc}]|\$\{/u.test(path) && (process.platform === 'win32' || !path.includes('\\'));
/** What is reached through others: each with who signs in and its port, the address of the sixth version in brackets. */
export const isJump = (jump: unknown): jump is string =>
  typeof jump === 'string' && jump.length <= 1_024 && jump.split(',').every((one) => /^(?:[\p{L}\p{N}_][\p{L}\p{N}_.+-]*@)?(?:[\p{L}\p{N}_][\p{L}\p{N}_.-]*|\[[\da-fA-F:.]+\])(?::\d{1,5})?$/u.test(one));
const isTime = (value: unknown): value is string => typeof value === 'string' && /^(?:[01]\d|2[0-3]):[0-5]\d$/.test(value);
const isPort = (value: unknown): value is number => Number.isInteger(value) && (value as number) > 0 && (value as number) < 65_536;

type Raw = Record<string, unknown>;
const isMap = (value: unknown): value is Raw => typeof value === 'object' && value !== null && !Array.isArray(value);

/** One as the file has it; undefined when it cannot be used. */
function serverFrom(raw: unknown): KeptServer | undefined {
  if (!isMap(raw)) return undefined;
  const { name, to, port, key, jump, added, lines, looks, patrol, paused, projects } = raw;
  if (typeof name !== 'string' || !isServerName(name) || typeof to !== 'string' || !isServerAddress(to)) return undefined;
  const set = Object.fromEntries((Object.keys(LINES) as ServerReading[]).flatMap((id) => (isMap(lines) && typeof lines[id] === 'number' && lines[id] > 0 && lines[id] <= 1 ? [[id, lines[id]]] : [])));
  const folders = Array.isArray(projects) ? [...new Set(projects.filter((one) => typeof one === 'string' && one !== ''))] : [];
  return {
    name,
    to,
    ...(isPort(port) ? { port } : {}),
    ...(isKeyPath(key) ? { key } : {}),
    ...(isJump(jump) ? { jump } : {}),
    added: typeof added === 'string' ? added : new Date(0).toISOString(),
    ...(Object.keys(set).length === 0 ? {} : { lines: set }),
    ...(looks === true ? { looks } : {}),
    ...(isTime(patrol) ? { patrol } : {}),
    ...(typeof paused === 'string' ? { paused } : {}),
    ...(folders.length === 0 ? {} : { projects: folders }),
  };
}

/** A host of the person's own ssh settings: by its name, and where that leads. */
export type HostNamed = Pick<KeptServer, 'name' | 'to' | 'port'>;
const sameHost = (a: HostNamed, b: HostNamed): boolean => a.name === b.name && a.to === b.to && a.port === b.port;

const file = (home: Home): string => join(home.root, 'servers.json');

/** The entries of the file as they are, those that cannot be used among them. */
function entries(home: Home): { readonly whole: Raw; readonly list: readonly unknown[] } {
  if (!existsSync(file(home))) return { whole: {}, list: [] };
  const whole = readJson(file(home));
  if (!isMap(whole) || (whole['servers'] !== undefined && !Array.isArray(whole['servers']))) throw new BadSettings(`${file(home)} needs "servers": [{ "name": …, "to": … }]`);
  return { whole, list: (whole['servers'] ?? []) as unknown[] };
}

/** Those the person added, in the order they did. Of two with one name, the first. */
export function readServers(home: Home): KeptServer[] {
  const all = entries(home).list.flatMap((raw) => serverFrom(raw) ?? []);
  return all.filter((one, at) => all.findIndex(({ name }) => name === one.name) === at);
}

function write(home: Home, whole: Raw, list: readonly unknown[]): void {
  const partial = `${file(home)}.${String(process.pid)}.partial`;
  writeFileSync(partial, `${JSON.stringify({ ...whole, servers: list }, null, 2)}\n`, { flush: true });
  renameOver(partial, file(home));
}

/** One more; why it cannot be added, as text. */
export function addServer(home: Home, server: KeptServer): string | undefined {
  if (serverFrom(server) === undefined) return 'its name or its address cannot be used';
  const { whole, list } = entries(home);
  if (readServers(home).some(({ name }) => name === server.name)) return `there is a server named ${server.name}`;
  write(home, whole, [...list, server]);
  return undefined;
}

/** What the person sets for one: a field with its new value, or null to take it away. */
export type ServerPatch = { readonly [K in 'to' | 'port' | 'key' | 'jump' | 'lines' | 'looks' | 'patrol' | 'paused' | 'projects']?: KeptServer[K] | null };

/** Changed as it is in the file, with whatever else is in its entry. False: there is none of that name. */
export function changeServer(home: Home, name: string, patch: ServerPatch): boolean {
  const { whole, list } = entries(home);
  const at = list.findIndex((raw) => isMap(raw) && raw['name'] === name && serverFrom(raw) !== undefined);
  if (at === -1) return false;
  const next = { ...(list[at] as Raw), ...patch };
  const kept = Object.fromEntries(Object.entries(next).filter(([, value]) => value !== null && value !== undefined));
  if (serverFrom(kept) === undefined) throw new BadSettings('its address cannot be used');
  write(home, whole, list.with(at, kept));
  return true;
}

export function removeServer(home: Home, name: string): boolean {
  const { whole, list } = entries(home);
  const left = list.filter((raw) => !(isMap(raw) && raw['name'] === name));
  if (left.length === list.length) return false;
  write(home, whole, left);
  return true;
}

const unlistedIn = (whole: Raw): readonly unknown[] => (Array.isArray(whole['unlisted']) ? whole['unlisted'] : []);
const hostFrom = (raw: unknown): HostNamed | undefined => {
  if (!isMap(raw) || typeof raw['name'] !== 'string' || typeof raw['to'] !== 'string') return undefined;
  return { name: raw['name'], to: raw['to'], ...(isPort(raw['port']) ? { port: raw['port'] } : {}) };
};
/** Those taken out of the list of hosts to add. One whose settings lead elsewhere since is another, and listed. */
export function isUnlisted(home: Home): (host: HostNamed) => boolean {
  const all = unlistedIn(entries(home).whole).flatMap((raw) => hostFrom(raw) ?? []);
  return (host) => all.some((one) => sameHost(one, host));
}
/** Taken out of that list, or put back in it. */
export function setUnlisted(home: Home, { name, to, port }: HostNamed, out: boolean): void {
  const { whole, list } = entries(home);
  const its: HostNamed = { name, to, ...(port === undefined ? {} : { port }) };
  const others = unlistedIn(whole).filter((raw) => {
    const one = hostFrom(raw);
    return one === undefined || !sameHost(one, its);
  });
  write(home, { ...whole, unlisted: out ? [...others, its] : others }, list);
}
