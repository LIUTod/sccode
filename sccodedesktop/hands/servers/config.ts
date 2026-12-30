/**
 * How a server is reached: with the system's own ssh, by the person's own settings (`~/.ssh/config`), their keys and
 * their agent. sccode's servers are written before those in a file of settings of its own, so `ssh web-1 …` means the
 * same to a session, to what is typed in a terminal and to what watches it; of every other host theirs holds alone.
 */

import { readdirSync, readFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { basename, dirname, isAbsolute, join } from 'node:path';

import { isServerAddress } from '@sccode/home/store';

export interface Address {
  readonly to: string;
  readonly port?: number;
}

/** What the person typed: `deploy@web-1:2222`, with or without `ssh` and `-p 2222`, an address of the sixth version in brackets. Undefined when it is none. */
export function addressIn(typed: string): Address | undefined {
  const words = typed.trim().split(/\s+/);
  if (words[0] === 'ssh') words.shift();
  let port: string | undefined;
  const at = words.findIndex((word) => /^-p\d*$/.test(word));
  if (at !== -1) port = words[at] === '-p' ? (words.splice(at, 2)[1] ?? '') : words.splice(at, 1)[0]!.slice(2);
  const user = words.indexOf('-l');
  const name = user === -1 ? undefined : words.splice(user, 2)[1];
  if (words.length !== 1) return undefined;
  const [, before = name === undefined ? '' : `${name}@`, host, after] = /^(?:ssh:\/\/)?([^@]*@)?(\[[^\]]+\]|[^:[\]]+|[^[\]]*:[^[\]]*:[^[\]]*)(?::(\d+))?\/?$/.exec(words[0]!) ?? [];
  if (host === undefined) return undefined;
  const to = `${before}${host.replace(/^\[|\]$/g, '')}`;
  const number = Number(after ?? port);
  if (!isServerAddress(to) || ((after ?? port) !== undefined && !(Number.isInteger(number) && number > 0 && number < 65_536))) return undefined;
  return { to, ...((after ?? port) === undefined || number === 22 ? {} : { port: number }) };
}

/** `deploy@web-1:2222`, as it is shown; an address of the sixth version in brackets when a port follows. */
export const shownAs = ({ to, port }: Address): string => (port === undefined ? to : /:.*:/.test(to) ? `${to.replace(/([^@]*)$/, '[$1]')}:${String(port)}` : `${to}:${String(port)}`);

const isNumber = (host: string): boolean => /^[\d.]+$/.test(host) || host.includes(':');
/** What a server is called when nothing else is said: the first part of its name, or its whole address; another one of that name has a number after it. */
export function nameFor(to: string, taken: readonly string[]): string {
  const host = to.slice(to.lastIndexOf('@') + 1);
  const name = isNumber(host) ? host : host.split('.')[0]!;
  if (!taken.includes(name)) return name;
  for (let n = 2; ; n += 1) if (!taken.includes(`${name}-${String(n)}`)) return `${name}-${String(n)}`;
}

// ---------- the person's own settings

export interface KnownHost extends Address {
  readonly name: string;
}
const MOST_FILES = 64;

/** The files an `Include` names, with `*` and `?` in the last part of its path. */
function included(pattern: string, folder: string, home: string): string[] {
  const path = pattern.startsWith('~/') ? join(home, pattern.slice(2)) : isAbsolute(pattern) ? pattern : join(folder, pattern);
  const last = basename(path);
  if (!/[*?]/.test(last)) return [path];
  const names = new RegExp(`^${last.replace(/[.+^${}()|[\]\\]/g, '\\$&').replaceAll('*', '.*').replaceAll('?', '.')}$`);
  try {
    return readdirSync(dirname(path))
      .filter((name) => names.test(name) && (last.startsWith('.') || !name.startsWith('.')))
      .sort()
      .map((name) => join(dirname(path), name));
  } catch {
    return [];
  }
}

/**
 * The hosts the person's own settings name, for them to choose from: each by its name, with who signs in and where.
 * Only those lines are read, no key. What stands for several hosts at once (`*`, `Match`) is none to choose.
 */
export function knownHosts(home: string = homedir()): KnownHost[] {
  const folder = join(home, '.ssh');
  const found = new Map<string, { host?: string; user?: string; port?: string }>();
  /** Those the lines now read are about; the settings before any `Host` are about all, and name none. */
  let now: { host?: string; user?: string; port?: string }[] = [];
  let files = 0;
  const read = (path: string, depth: number): void => {
    files += 1;
    if (files > MOST_FILES || depth > 8) return;
    let text: string;
    try {
      text = readFileSync(path, 'utf8');
    } catch {
      return;
    }
    for (const line of text.split(/\r?\n/)) {
      const [, key, rest] = /^\s*(\w+)(?:\s*=\s*|\s+)(.+?)\s*$/.exec(line) ?? [];
      if (key === undefined) continue;
      const values = [...rest!.matchAll(/"([^"]*)"|(\S+)/g)].map(([, quoted, bare]) => quoted ?? bare!);
      switch (key.toLowerCase()) {
        case 'host':
          now = values.some((one) => one.startsWith('!'))
            ? []
            : values.filter((one) => isServerAddress(one) && !one.includes('@')).map((name) => {
                const had = found.get(name) ?? {};
                found.set(name, had);
                return had;
              });
          break;
        case 'match':
          now = [];
          break;
        case 'include': {
          // What a file says of its own hosts ends with it.
          const about = now;
          for (const file of values.flatMap((one) => included(one, folder, home))) {
            read(file, depth + 1);
            now = about;
          }
          break;
        }
        // The first that is said holds, as ssh has it.
        case 'hostname':
          for (const one of now) one.host ??= values[0]!;
          break;
        case 'user':
          for (const one of now) one.user ??= values[0]!;
          break;
        case 'port':
          for (const one of now) one.port ??= values[0]!;
      }
    }
  };
  read(join(folder, 'config'), 0);
  return [...found].map(([name, { host = name, user, port }]) => ({ name, to: `${user === undefined ? '' : `${user}@`}${host.replaceAll('%h', name)}`, ...(port === undefined || port === '22' || !/^\d+$/.test(port) ? {} : { port: Number(port) }) }));
}

// ---------- sccode's

/** One of sccode's servers for ssh: `alias`: its name is one of the person's own settings, which say the rest. */
export interface Reached extends Address {
  readonly name: string;
  readonly alias: boolean;
  /** Where the connection that is open listens, for others to go through. */
  readonly shared?: string;
}

const inQuotes = (path: string): string => `"${path.replaceAll('\\', '/')}"`;

/** The file of settings: sccode's servers first, for ssh takes what is said first; then the person's own, and the system's. */
export function sshConfig(servers: readonly Reached[], home: string = homedir(), platform: NodeJS.Platform = process.platform, programData = process.env['ProgramData'] ?? 'C:/ProgramData'): string {
  const blocks = servers.map(({ name, to, port, alias, shared }) => {
    const at = to.lastIndexOf('@');
    return [
      `Host ${name}`,
      ...(alias ? [] : [`  HostName ${to.slice(at + 1).replaceAll('%', '%%')}`, ...(at === -1 ? [] : [`  User ${to.slice(0, at)}`]), `  Port ${String(port ?? 22)}`]),
      ...(shared === undefined ? [] : ['  ControlMaster no', `  ControlPath ${inQuotes(shared.replaceAll('%', '%%'))}`]),
    ].join('\n');
  });
  const system = platform === 'win32' ? `${programData}/ssh/ssh_config` : '/etc/ssh/ssh_config';
  // Within `Host *`: what is included after a host's own lines would hold for that host alone.
  return `${[...blocks, `Host *\n  Include ${inQuotes(join(home, '.ssh', 'config'))}\n  Include ${inQuotes(system)}`].join('\n\n')}\n`;
}
