/**
 * How hard a model can be told to think. Services differ: some take names of efforts, some only on and off, some a
 * number of tokens, and some models always think and cannot be told. The public catalogue says which for each model
 * (`readWays`); from it come the levels there are to choose from (`levelsOf`), the one used when none was chosen
 * (`standardOf`), and the nearest when a level chosen for one model is carried to another (`nearestOf`). No imports:
 * the window uses it too.
 */

/** From the least to the most. `on`: it thinks, and how much is its own business. */
export const LEVELS = ['off', 'on', 'minimal', 'low', 'medium', 'high', 'xhigh', 'max'] as const;
export type ThinkingEffort = (typeof LEVELS)[number];

/** What a model's service takes; none of these: it always thinks, as it sees fit. */
export interface ThinkingWays {
  /** The names of efforts; `none` is off. */
  readonly efforts?: readonly string[];
  /** It can be turned off, and on, apart from them. */
  readonly toggle?: true;
  /** It takes a number of tokens. */
  readonly budget?: true;
}

const isLevel = (name: string): name is ThinkingEffort => (LEVELS as readonly string[]).includes(name);

/** The catalogue's `reasoning_options`; undefined when it does not say. */
export function readWays(options: unknown): ThinkingWays | undefined {
  if (!Array.isArray(options)) return undefined;
  const of = (type: string): Record<string, unknown> | undefined => options.find((one: unknown): one is Record<string, unknown> => typeof one === 'object' && one !== null && (one as { type?: unknown }).type === type);
  const values = of('effort')?.['values'];
  const efforts = Array.isArray(values) ? values.flatMap((one: unknown) => (one === null ? ['none'] : typeof one === 'string' && one !== '' ? [one.toLowerCase()] : [])) : [];
  return { ...(efforts.length === 0 ? {} : { efforts }), ...(of('toggle') === undefined ? {} : { toggle: true as const }), ...(of('budget_tokens') === undefined ? {} : { budget: true as const }) };
}

/** The same, read back from the settings, where anything may have been written. */
export function waysIn(value: unknown): ThinkingWays | undefined {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) return undefined;
  const { efforts, toggle, budget } = value as Record<string, unknown>;
  const names = Array.isArray(efforts) ? efforts.filter((one): one is string => typeof one === 'string') : [];
  return { ...(names.length === 0 ? {} : { efforts: names }), ...(toggle === true ? { toggle: true as const } : {}), ...(budget === true ? { budget: true as const } : {}) };
}

/** Protocols that take a number of tokens; on the others a model that takes nothing else is turned off and on. */
const BY_TOKENS: ReadonlySet<string> = new Set(['anthropic', 'google-genai']);

/** The levels there are for a model, from the least to the most. Only `on`: it always thinks, and there is nothing to choose. */
export function levelsOf(ways: ThinkingWays, protocol: string): ThinkingEffort[] {
  const named = LEVELS.filter((level) => level !== 'off' && ways.efforts?.includes(level) === true);
  const some = named.length > 0 ? named : ways.budget === true && BY_TOKENS.has(protocol) ? (['low', 'medium', 'high'] as const) : (['on'] as const);
  return [...(ways.toggle === true || ways.efforts?.includes('none') === true || (ways.budget === true && named.length === 0 && !BY_TOKENS.has(protocol)) ? (['off'] as const) : []), ...some];
}

/** The level nearest to one a model does not have: the next more, else the next less. `on` is the usual one. */
export function nearestOf(levels: readonly ThinkingEffort[], level: ThinkingEffort): ThinkingEffort | undefined {
  if (levels.includes(level)) return level;
  if (level === 'on') return standardOf(levels);
  const from = LEVELS.indexOf(level);
  return LEVELS.slice(from + 1).find((one) => levels.includes(one)) ?? LEVELS.slice(0, from).findLast((one) => levels.includes(one));
}

/** The level used when none was chosen: the middle one, or the next above it. Undefined for a model that does not think. */
export const standardOf = (levels: readonly ThinkingEffort[]): ThinkingEffort | undefined => (levels.length === 0 ? undefined : nearestOf(levels, 'medium'));

const FAMILY_FIRST = /(opus|sonnet|haiku|fable|mythos)[-._](\d{1,2})(?!\d)(?:[-._](\d{1,2})(?!\d))?/;
const VERSION_FIRST = /(\d{1,2})[-._](\d{1,2})[-._](opus|sonnet|haiku)/;

export interface ClaudeName {
  readonly family: string;
  readonly major: number;
  readonly minor: number;
}

/** The family and version in a Claude model's name, however the service spells it; a version of one number is `.0`. */
export function claudeIn(model: string): ClaudeName | undefined {
  const name = model.toLowerCase();
  const first = FAMILY_FIRST.exec(name);
  if (first !== null) return { family: first[1]!, major: Number(first[2]), minor: Number(first[3] ?? 0) };
  const old = VERSION_FIRST.exec(name);
  return old === null ? undefined : { family: old[3]!, major: Number(old[1]), minor: Number(old[2]) };
}

export const atLeast = (name: ClaudeName, major: number, minor: number): boolean => name.major > major || (name.major === major && name.minor >= minor);

/** Claude's models that take an effort and think as much as each question needs; the ones before take a number of tokens. */
export const isAdaptive = (name: ClaudeName): boolean => name.family === 'fable' || name.family === 'mythos' || atLeast(name, 4, 6);

const FIVE = ['low', 'medium', 'high', 'xhigh', 'max'] as const;

/** What a model takes, by its name alone: for one the catalogue does not know, or before it was pulled. Only Claude's names say it. */
export function waysByName(model: string): ThinkingWays | undefined {
  const name = model.toLowerCase().includes('claude') ? claudeIn(model) : undefined;
  if (name === undefined || !(isAdaptive(name) || atLeast(name, 3, 7))) return undefined;
  if (name.family === 'fable' || name.family === 'mythos' || (name.family !== 'haiku' && atLeast(name, 5, 5))) return { efforts: FIVE };
  if (atLeast(name, 4, 7)) return { efforts: FIVE, toggle: true };
  if (atLeast(name, 4, 6)) return { efforts: ['low', 'medium', 'high', 'max'], toggle: true, budget: true };
  if (name.family === 'opus' && atLeast(name, 4, 5)) return { efforts: ['low', 'medium', 'high'], toggle: true, budget: true };
  return { toggle: true, budget: true };
}
