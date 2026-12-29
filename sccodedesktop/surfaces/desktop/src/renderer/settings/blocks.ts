/**
 * The connections as the services they are of: a block for each service and key, its models in it. What is wrong with
 * the service or its key is said once, for the block; what is wrong with one model, in that model's row.
 */

import { sameService } from '@sccode/session/keys';
import type { SettingsView } from '@sccode/session/protocol';

import type { Failed, Tried } from './trouble.ts';

export type Connection = SettingsView['models'][string];
type Models = Readonly<Record<string, Connection>>;
export type Tries = Readonly<Record<string, Tried | 'busy' | undefined>>;

export interface Block {
  /** What it goes by in the page: one of its models, the same whichever stands first and whatever its key or address. */
  readonly id: string;
  /** Its models, in the order they stand in. */
  readonly names: readonly string[];
  /** Its key as it may be shown; undefined: it has none. */
  readonly mask?: string | undefined;
}
export function blocksOf(models: Models): Block[] {
  const blocks: string[][] = [];
  for (const [name, one] of Object.entries(models)) {
    const its = blocks.find((names) =>
      names.some((other) => {
        const there = models[other]!;
        return sameService(one, there) && one.plan === there.plan && (one.hasKey ? one.keyWith?.includes(other) === true : !there.hasKey);
      }),
    );
    if (its === undefined) blocks.push([name]);
    else its.push(name);
  }
  return blocks.map((names) => {
    const first = models[names[0]!]!;
    return { id: [...names].sort()[0]!, names, ...(first.hasKey ? { mask: first.keyMask ?? '····' } : {}) };
  });
}

/** What is typed as the size of a model's context, where it was `had`. Undefined: as it was, there is nothing to keep. */
export function sizeIn(typed: string, had: number | undefined): { readonly size: number | undefined } | 'wrong' | undefined {
  const text = typed.replace(/[,\uff0c\s]/g, '').toLowerCase();
  const found = /^(\d+(?:\.\d+)?)(k|m)?$/.exec(text);
  const size = found === null ? undefined : Math.round(Number(found[1]) * (found[2] === 'm' ? 1_000_000 : found[2] === 'k' ? 1000 : 1));
  if (text !== '' && size === undefined) return 'wrong';
  if (size === had) return undefined;
  return size !== undefined && size < 1000 ? 'wrong' : { size };
}

/** Of the service or its key, whichever model was asked; the others may be of that model alone. */
const SHARED: ReadonlySet<Failed['why']> = new Set(['key', 'credit', 'address', 'unreachable', 'certificate', 'proxy', 'timeout', 'limit', 'server']);

export type Stand = { readonly how: 'busy' } | { readonly how: 'ok'; readonly tried: Extract<Tried, { answered: true }> } | { readonly how: 'bad'; /** Which was asked. */ readonly name: string; readonly failed: Failed };
/** How the service stands, as its models answered when they were last tried; undefined: nothing says. */
export function standOf(names: readonly string[], of: Tries): Stand | undefined {
  let bad: Stand | undefined;
  let ok: Stand | undefined;
  for (const name of names) {
    const tried = of[name];
    if (tried === undefined) continue;
    if (tried === 'busy') return { how: 'busy' };
    if (tried.answered) ok ??= { how: 'ok', tried };
    else if (SHARED.has(tried.why)) bad ??= { how: 'bad', name, failed: tried };
  }
  return ok ?? bad;
}

/** What a model's own row has to say of it: why it failed, unless its block says so already. */
export function saidOf(tried: Tried | 'busy' | undefined, stand: Stand | undefined): Failed | undefined {
  if (tried === undefined || tried === 'busy' || tried.answered) return undefined;
  return stand?.how === 'bad' && stand.failed.why === tried.why ? undefined : tried;
}

/** Which of its models are asked to see how a service stands: those in use, else the first; and each that failed before. */
export function toTry(names: readonly string[], of: Tries, used: readonly string[]): string[] {
  const asked = names.filter((name) => used.includes(name));
  const failed = names.filter((name) => {
    const tried = of[name];
    return tried !== undefined && tried !== 'busy' && !tried.answered;
  });
  return [...new Set([...(asked.length > 0 ? asked : names.slice(0, 1)), ...failed])];
}

/** So many of a block's models are shown at most, and so many of more than that; past so many blocks, only those that matter. */
const MOST = 8;
const FIRST = 6;
const BLOCKS = 8;
/** The models shown before the rest is asked for; `matter`: those in use, open, or with something to say. */
export function rowsOf(names: readonly string[], matter: ReadonlySet<string>, blocks: number): readonly string[] {
  if (blocks <= BLOCKS && names.length <= MOST) return names;
  const first = blocks > BLOCKS ? 0 : FIRST;
  return names.filter((name, at) => at < first || matter.has(name));
}
