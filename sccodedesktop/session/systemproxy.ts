/**
 * The system's proxy, for a process with no window: only the window can ask the system, address by address, and says so
 * (`surfaces/desktop/src/main/platform/ways.ts`). What it says holds at once, for this process and for what it runs, and
 * is kept for a start with no window.
 */

import { readFileSync } from 'node:fs';

import { layOver, type Environment } from '@sccode/hands/shell';
import { writeSecret } from '@sccode/home/store';
import { onUnreached, otherWay, systemProxies, unusableProxy, useSystemProxy, wayTo, type Ways } from '@sccode/model/proxy';

/** This computer itself: never through a proxy. */
const NEVER = ['localhost', '127.0.0.1', '::1'];
let known: Ways = {};
const isWays = (value: unknown): value is Ways => typeof value === 'object' && value !== null && !Array.isArray(value) && Object.values(value).every((answer) => typeof answer === 'string');

export interface Network {
  /** The system's answers, address by address: they hold from the next request on, and are kept. Anything else changes nothing. */
  take(ways: unknown): void;
  /** A model service could not be reached: the system may answer otherwise by now. */
  onUnreached(listener: () => void): void;
}

/**
 * Follows the system's proxy, which only the window can ask for (the service has no such call): its last answers, from
 * the file they are kept in, until it says them. A proxy the environment names by hand goes before it: then nothing is followed.
 */
export function followSystem({ kept, env = process.env, said }: { readonly kept: string; readonly env?: Environment; readonly said?: (line: string) => void }): Network {
  if (env['HTTPS_PROXY'] !== undefined || env['https_proxy'] !== undefined) return { take: () => undefined, onUnreached: () => undefined };
  const use = (ways: Ways): void => {
    known = ways;
    useSystemProxy(ways);
    said?.(`the system's proxy: ${systemProxies().join(', ') || unusableProxy() || 'none'}`);
  };
  layOver(systemEnvironment);
  let last = '';
  try {
    const text = readFileSync(kept, 'utf8');
    const ways: unknown = JSON.parse(text);
    if (isWays(ways)) {
      last = JSON.stringify(ways);
      use(ways);
    }
  } catch {
    // None yet, or not to be read: the window says it.
  }
  return {
    take(ways) {
      if (!isWays(ways) || JSON.stringify(ways) === last) return;
      last = JSON.stringify(ways);
      use(ways);
      try {
        writeSecret(kept, ways);
      } catch {
        // Not kept: the next start goes without it until a window says it.
      }
    },
    onUnreached,
  };
}

/** An environment for a program of the person's, with the system's proxy where it names none itself. */
export function systemEnvironment(env: Environment): Environment {
  const { proxy } = otherWay();
  if (proxy === undefined || ['HTTPS_PROXY', 'https_proxy', 'HTTP_PROXY', 'http_proxy'].some((name) => env[name] !== undefined)) return env;
  const direct = Object.keys(known).flatMap((origin) => (origin === '*' || wayTo(origin).proxy !== undefined ? [] : [new URL(origin).hostname]));
  return { ...env, HTTPS_PROXY: proxy, HTTP_PROXY: proxy, NO_PROXY: [...NEVER, ...direct].join(','), NODE_USE_ENV_PROXY: '1' };
}
