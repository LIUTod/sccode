/**
 * What there is to bring in beside conversations, from the earlier app (`requests/moving.ts`) or another agent
 * (`requests/import.ts`): how each stands against what is here already, by which name it would come, and how a face may
 * be shown it. What is found holds keys; what is shown says only that there is one.
 */

import { basename } from 'node:path';

import { changeService, readServices, type Home, type ServiceSettings } from '@sccode/home/store';

/** One that was found, in this app's own terms; or why it cannot come. */
export interface Found<T, Why extends string, Without extends string> {
  readonly id: string;
  readonly name: string;
  /** Where it leads, for a person to tell it by; never a key, nor what may hold one. */
  readonly about: readonly string[];
  /** What of it does not come along. */
  readonly without: readonly Without[];
  readonly off?: true;
  readonly is: T | Why;
}

/** One as a face may show it. */
export interface Shown<Why extends string, Without extends string> {
  readonly id: string;
  /** What it will be called here. */
  readonly name: string;
  /** Where it leads: a model and its host; a command, or a host, and the names of its variables; a project; what a skill is for. */
  readonly about: readonly string[];
  /** `there`: here already, by this name or another. */
  readonly state: 'new' | 'there' | 'cannot';
  readonly why?: Why;
  /** What of it does not come along. */
  readonly without?: readonly Without[];
  /** A key comes with it. */
  readonly key?: true;
  /** It was turned off there. */
  readonly off?: true;
}

/** One by the name it will have, and how it stands. */
export interface Ready<T, Why extends string, Without extends string> {
  readonly old: Found<T, Why, Without>;
  readonly name: string;
  readonly state: 'new' | 'there' | 'cannot';
}

/** `name`, or the first of `name 2`, `name 3`, … that is not taken. */
export function free(name: string, taken: { has(name: string): boolean }, apart: string, most: number): string {
  if (!taken.has(name)) return name;
  for (let n = 2; ; n += 1) {
    const end = `${apart}${String(n)}`;
    const one = `${name.slice(0, most - end.length)}${end}`;
    if (!taken.has(one)) return one;
  }
}

/** Each by the name it will have, those that are here already told by what they are. */
export function named<T, Why extends string, Without extends string>(all: readonly Found<T, Why, Without>[], here: ReadonlySet<string>, there: (is: T) => boolean, nameOf: (name: string, taken: ReadonlySet<string>) => string): Ready<T, Why, Without>[] {
  const taken = new Set(here);
  return all.map((old) => {
    const state = typeof old.is === 'string' ? 'cannot' : there(old.is as T) ? 'there' : 'new';
    const name = nameOf(old.name, state === 'new' ? taken : new Set());
    if (state === 'new') taken.add(name);
    return { old, name, state };
  });
}

export const shown = <T, Why extends string, Without extends string, More extends object>({ old, name, state }: Ready<T, Why, Without>, more: (is: T) => More): Shown<Why, Without> & Partial<More> => ({
  id: old.id,
  name,
  about: old.about,
  state,
  ...(typeof old.is === 'string' ? { why: old.is as Why } : more(old.is as T)),
  ...(old.without.length === 0 ? {} : { without: old.without }),
  ...(old.off === undefined ? {} : { off: old.off }),
} as Shown<Why, Without> & Partial<More>);

/** Those of `ids` that can come; the others are passed over. */
export const chosen = <T, Why extends string, Without extends string>(all: readonly Ready<T, Why, Without>[], ids: readonly string[]): { readonly name: string; readonly is: T; readonly old: Found<T, Why, Without> }[] => all.filter((one) => one.state === 'new' && ids.includes(one.old.id)).map(({ old, name }) => ({ name, is: old.is as T, old }));

// ---------- outside services

/** Only what code can write as a name: `mcp.<name>.<tool>`. */
export const callable = (id: string): string => id.replace(/[^A-Za-z0-9_-]+/g, '_').replace(/^_+|_+$/g, '').slice(0, 64) || 'service';

/** What runs, or the host, and the names of its variables. Not its arguments, nor all of its address: a key may stand in either. */
export function aboutService(is: ServiceSettings): string[] {
  let host: string | undefined;
  try {
    host = 'url' in is ? new URL(is.url).host : undefined;
  } catch {
    // An address with a variable where its host is.
  }
  return [...('url' in is ? (host === undefined ? [] : [host]) : [basename(is.command.replaceAll('\\', '/'))]), ...Object.keys(('url' in is ? is.headers : is.env) ?? {})];
}

/** Whether a value of a service is a key itself, not where one is read from. */
const holdsKey = (is: ServiceSettings): boolean => Object.values(('url' in is ? is.headers : is.env) ?? {}).some((value) => value !== '' && !/^(?:Bearer )?\$\{\w+\}$/.test(value));

export const shownService = <Why extends string, Without extends string>(one: Ready<ServiceSettings, Why, Without>): Shown<Why, Without> => shown(one, (is) => (holdsKey(is) ? { key: true as const } : {}));

/** Services beside those of this home: the same by any name is there; another by a name that is taken gets its own. */
export function readyServices<Why extends string, Without extends string>(home: Home, all: readonly Found<ServiceSettings, Why, Without>[]): Ready<ServiceSettings, Why, Without>[] {
  const mine = readServices(home);
  const mark = ({ off: _off, ...is }: ServiceSettings): string => JSON.stringify(Object.entries(is).sort(([a], [b]) => a.localeCompare(b)));
  const have = new Set(Object.values(mine.services).map(mark));
  return named(all, new Set([...Object.keys(mine.services), ...Object.keys(mine.problems)]), (is) => have.has(mark(is)), (name, taken) => free(name, taken, '-', 64));
}

/** Puts the chosen ones into this home's settings, one that was turned off still off; gives their names. None is started by it. */
export function takeServices<Why extends string, Without extends string>(home: Home, all: readonly Found<ServiceSettings, Why, Without>[], ids: readonly string[]): string[] {
  const its = chosen(readyServices(home, all), ids);
  for (const { name, is, old } of its) changeService(home, name, old.off === true ? { ...is, off: true } : is);
  return its.map(({ name }) => name);
}
