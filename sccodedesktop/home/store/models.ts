/**
 * How sccode reaches the model services: `models.json` (the connections: protocol, model, address, window) and
 * `keys.json` (only the keys, by connection name). Split so the agent may read which models there are, and never
 * the keys (`hands/lock`). Plain data: what a connection becomes is the model side's business.
 */

import { existsSync, readFileSync, writeFileSync } from 'node:fs';

import type { Home } from './home.ts';
import { renameOver } from './over.ts';
import { writeSecret } from './secret.ts';

export interface ModelSettings {
  readonly protocol: string;
  readonly model: string;
  readonly baseUrl?: string;
  /** How many tokens it can hold: when the context nears this, the session asks for a handoff. */
  readonly window?: number;
  readonly thinking?: unknown;
  /** What the public catalogue said of it when it was chosen there: whose it is, its longest answer in tokens, whether it reads pictures and thinks. Shown, and there to be read. */
  readonly service?: string;
  readonly output?: number;
  readonly pictures?: boolean;
  readonly thinks?: boolean;
  /** How its service has it told how hard to think, as the catalogue says (`efforts`, `toggle`, `budget`: `model/wire/thinking.ts`): from this come the levels to choose from. */
  readonly ways?: unknown;
  /** Filled in from `keys.json`. */
  readonly key?: string;
}

export interface Models {
  /** What new sessions begin with; empty when the one it was is gone and none was chosen since. */
  readonly default: string;
  /** Which of them does the small work in the background (notes kept and tidied); absent: the default. */
  readonly background?: string;
  /** Which of them answers when the one in use keeps failing; absent: none does. */
  readonly fallback?: string;
  readonly models: Readonly<Record<string, ModelSettings>>;
}

/** Why the settings could not be used, said so the person can fix the file. */
export class BadSettings extends Error {}

const object = (value: unknown): value is Record<string, unknown> => typeof value === 'object' && value !== null && !Array.isArray(value);

function parse(path: string): unknown {
  try {
    return JSON.parse(readFileSync(path, 'utf8')) as unknown;
  } catch (error) {
    throw new BadSettings(`${path} is not valid JSON: ${(error as Error).message}`);
  }
}

/** The model settings at `models` (a home's `models.json`, or any file of the same shape), with keys from `keys`. */
export function readModels(models: string, keys?: string): Models {
  if (!existsSync(models)) throw new BadSettings(`there is no ${models}: say which model services to use`);
  const raw = parse(models);
  if (!object(raw) || !object(raw['models'])) throw new BadSettings(`${models} needs "models": { "<name>": { "protocol": …, "model": … } }`);
  const found: Record<string, ModelSettings> = {};
  for (const [name, entry] of Object.entries(raw['models'])) {
    if (!object(entry) || typeof entry['protocol'] !== 'string' || typeof entry['model'] !== 'string') {
      throw new BadSettings(`${models}: "${name}" needs "protocol" and "model"`);
    }
    if (entry['baseUrl'] !== undefined && typeof entry['baseUrl'] !== 'string') throw new BadSettings(`${models}: "${name}".baseUrl must be text`);
    if (entry['window'] !== undefined && (typeof entry['window'] !== 'number' || entry['window'] <= 0)) throw new BadSettings(`${models}: "${name}".window must be a positive number`);
    found[name] = {
      protocol: entry['protocol'],
      model: entry['model'],
      ...(typeof entry['baseUrl'] === 'string' ? { baseUrl: entry['baseUrl'] } : {}),
      ...(typeof entry['window'] === 'number' ? { window: entry['window'] } : {}),
      ...(entry['thinking'] === undefined ? {} : { thinking: entry['thinking'] }),
      ...(typeof entry['service'] === 'string' ? { service: entry['service'] } : {}),
      ...(typeof entry['output'] === 'number' ? { output: entry['output'] } : {}),
      ...(typeof entry['pictures'] === 'boolean' ? { pictures: entry['pictures'] } : {}),
      ...(typeof entry['thinks'] === 'boolean' ? { thinks: entry['thinks'] } : {}),
      ...(entry['ways'] === undefined ? {} : { ways: entry['ways'] }),
    };
  }
  const names = Object.keys(found);
  if (names.length === 0) throw new BadSettings(`${models} lists no models`);
  // Null: the one it was is gone (`changeModels`), and the person has several to choose from.
  const chosen = typeof raw['default'] === 'string' ? raw['default'] : raw['default'] === null && names.length > 1 ? '' : names[0]!;
  if (chosen !== '' && found[chosen] === undefined) throw new BadSettings(`${models}: the default "${chosen}" is not one of its models`);

  if (keys !== undefined && existsSync(keys)) {
    const secrets = parse(keys);
    if (!object(secrets)) throw new BadSettings(`${keys} needs { "<name>": "<key>" }`);
    for (const [name, key] of Object.entries(secrets)) {
      if (found[name] !== undefined && typeof key === 'string') found[name] = { ...found[name], key };
    }
  }
  // One that is not there any more counts as none named: the default does the background's work, and nothing stands in.
  const named = (role: 'background' | 'fallback'): Partial<Models> => (typeof raw[role] === 'string' && found[raw[role]] !== undefined ? { [role]: raw[role] } : {});
  return { default: chosen, ...named('background'), ...named('fallback'), models: found };
}

/** `models.json` as it is on disk while it is changed: what this code does not know in it is kept. */
export interface RawModels {
  /** Null: the one it was is gone, and none was chosen since. */
  default?: string | null;
  background?: string;
  fallback?: string;
  models: Record<string, Record<string, unknown>>;
  [other: string]: unknown;
}

/**
 * Changes the home's model settings and keys: both read as they are, changed by `change`, and written whole (the
 * settings aside first, then in their place; the keys where they stand, `secret.ts`). A file that is not JSON is the person's to mend: it is said, never written over.
 */
export function changeModels(home: Home, change: (settings: RawModels, keys: Record<string, string>) => void): void {
  const read = existsSync(home.models) ? parse(home.models) : {};
  if (!object(read)) throw new BadSettings(`${home.models} needs "models": { "<name>": { "protocol": …, "model": … } }`);
  const settings = { ...read, models: object(read['models']) ? { ...read['models'] } : {} } as RawModels;
  const secrets = existsSync(home.keys) ? parse(home.keys) : {};
  if (!object(secrets)) throw new BadSettings(`${home.keys} needs { "<name>": "<key>" }`);
  const keys = Object.fromEntries(Object.entries(secrets).filter((entry): entry is [string, string] => typeof entry[1] === 'string'));
  change(settings, keys);
  // The keys first: a name in the settings never waits for its key.
  writeSecret(home.keys, keys);
  const partial = `${home.models}.${String(process.pid)}.partial`;
  writeFileSync(partial, `${JSON.stringify(settings, null, 2)}\n`, { flush: true });
  renameOver(partial, home.models);
}

/** The home's own settings. */
export function homeModels(home: Home): Models {
  return readModels(home.models, home.keys);
}
