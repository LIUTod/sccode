/**
 * What the person sets for the program itself: not what a window looks
 * like, and not how the agent works (that is told to it). Each area of the program has a section of its own; what is
 * not known here is kept as it is. No hand the agent has writes the home.
 */

import { existsSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

import type { Home } from './home.ts';
import { BadSettings, readJson } from './json.ts';
import { renameOver } from './over.ts';

export interface HomeSettings {
  readonly memory?: {
    /** Notes kept by itself once a session has gone quiet (`session/reviews.ts`); on without it. */
    readonly keep?: boolean;
    /** A model asked, as a session begins, which earlier ones it is about (`session/meant.ts`); on without it. */
    readonly look?: boolean;
  };
  readonly background?: {
    /** When the computer is kept from falling asleep by itself while there is work (`surfaces/service/awake.ts`); `mains` without it. */
    readonly awake?: 'mains' | 'always' | 'never';
  };
  /** What holds for the scheduled tasks together (`session/allowance.ts`). */
  readonly schedules?: {
    /** Since when all of them are paused; and when they last went on: what came due before that is not made up. */
    readonly paused?: string | undefined;
    readonly resumed?: string | undefined;
    /** Tokens their runs may spend in a day of the person's; no limit without it. */
    readonly cap?: number | undefined;
  };
  /** The learning sccode does by itself (`session/learning.ts`). */
  readonly learning?: {
    /** On without it. */
    readonly on?: boolean;
    /** Whether it may look at pages of the web; off without it. */
    readonly web?: boolean;
    /** Tokens it may spend in a day of the person's; the program's own measure without it. */
    readonly cap?: number | undefined;
  };
}

const AWAKE: readonly unknown[] = ['mains', 'always', 'never', undefined];

const moment = (value: unknown): boolean => value === undefined || (typeof value === 'string' && !Number.isNaN(Date.parse(value)));
const amount = (value: unknown): boolean => value === undefined || (Number.isInteger(value) && (value as number) > 0);

const file = (home: Home): string => join(home.root, 'settings.json');
const object = (value: unknown): value is Record<string, unknown> => typeof value === 'object' && value !== null && !Array.isArray(value);

/** The settings; none without a file. A file that cannot be used says why. */
export function readSettings(home: Home): HomeSettings {
  if (!existsSync(file(home))) return {};
  const raw = readJson(file(home));
  if (!object(raw)) throw new BadSettings(`${file(home)} needs { … }`);
  const { memory, background, schedules, learning } = raw;
  if (memory !== undefined && (!object(memory) || !['keep', 'look'].every((one) => ['boolean', 'undefined'].includes(typeof memory[one])))) throw new BadSettings(`${file(home)}: memory needs { "keep": true or false, "look": true or false }`);
  if (background !== undefined && (!object(background) || !AWAKE.includes(background['awake']))) throw new BadSettings(`${file(home)}: background needs { "awake": "mains", "always" or "never" }`);
  if (schedules !== undefined && (!object(schedules) || !moment(schedules['paused']) || !moment(schedules['resumed']) || !amount(schedules['cap']))) throw new BadSettings(`${file(home)}: schedules needs { "paused": a time, "resumed": a time, "cap": tokens }`);
  if (learning !== undefined && (!object(learning) || !['on', 'web'].every((one) => ['boolean', 'undefined'].includes(typeof learning[one])) || !amount(learning['cap']))) throw new BadSettings(`${file(home)}: learning needs { "on": true or false, "web": true or false, "cap": a number of tokens }`);
  return raw as HomeSettings;
}

/** Changes the fields given, in their sections (undefined takes one away); the rest stays as it is. */
export function changeSettings(home: Home, change: HomeSettings): HomeSettings {
  const next: Record<string, unknown> = { ...readSettings(home) };
  for (const [section, fields] of Object.entries(change)) next[section] = { ...(object(next[section]) ? next[section] : {}), ...(fields as object) };
  const partial = `${file(home)}.${String(process.pid)}.partial`;
  writeFileSync(partial, `${JSON.stringify(next, null, 2)}\n`, { flush: true });
  renameOver(partial, file(home));
  return next;
}
