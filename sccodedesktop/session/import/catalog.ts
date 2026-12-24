/**
 * The other agents whose conversations can be brought in, and where each keeps them. Their names, folders and marks are
 * data, all of it in `session/agents/` (`agents.json`, `marks/`): the one place that names them. Without that folder
 * there are none, and only our own command line's sessions are offered.
 */

import { existsSync, readFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { extname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

import type { Format } from './formats.ts';

export interface OtherAgent {
  /** Kept with what is brought in, so it does not change; never the agent's name. */
  readonly id: string;
  /** As the person knows it. */
  readonly name: string;
  /** How its conversations are written: a file of records each (`formats.ts`), or a database of them (`stores.ts`). */
  readonly format: Format | 'message-parts' | 'state-db';
  /** Where the files are, when not as others of the format have them. `owners`: in a folder of sessions for each agent of its own. */
  readonly layout?: 'owners';
  /** Its folder, from the person's. */
  readonly home: readonly string[];
  /** The variable that moves it, and the rest of the way from there. */
  readonly moved?: { readonly by: string; readonly then?: readonly string[] };
  /** Where else it can be (another system, an older name): the first there is, after `home` unless it goes `first`. */
  readonly elsewhere?: readonly { readonly os?: string; readonly under?: string; readonly path: readonly string[]; readonly first?: boolean }[];
  /** Its sessions, from its folder. */
  readonly sessions: readonly string[];
  /** Folders there that each keep conversations of the same layout. */
  readonly places?: readonly string[];
  /** A file in its folder with the names given to its sessions. */
  readonly names?: readonly string[];
  /** What its databases can be called. */
  readonly databases?: string;
  /** Words of its format that are its own name (`formats.ts`, `Beside`). */
  readonly answers?: string;
  readonly summary?: string;
  /** Its mark's file in `marks/`; `light`: drawn in a light colour, for a dark ground. */
  readonly mark?: string;
  readonly light?: boolean;
}

const KEPT_IN = new URL('../agents/', import.meta.url);

/** What is known of other agents; `folder`: instead of ours, for tests. */
export function otherAgents(folder: string = fileURLToPath(KEPT_IN)): readonly OtherAgent[] {
  const file = join(folder, 'agents.json');
  return existsSync(file) ? (JSON.parse(readFileSync(file, 'utf8')) as { readonly agents: readonly OtherAgent[] }).agents : [];
}

const KINDS: Readonly<Record<string, string>> = { '.svg': 'image/svg+xml', '.png': 'image/png' };
/** Its mark as an address a window can draw. */
export function markOf(agent: OtherAgent, folder: string = fileURLToPath(KEPT_IN)): string | undefined {
  const kind = agent.mark === undefined ? undefined : KINDS[extname(agent.mark)];
  const file = join(folder, 'marks', agent.mark ?? '');
  return kind === undefined || !existsSync(file) ? undefined : `data:${kind};base64,${readFileSync(file).toString('base64')}`;
}

/**
 * The agent's folder in the person's own (`person`). The variables that move it, and places outside that folder, are
 * looked at only for the person themselves: with someone made up (tests, the self-test) nothing of theirs is read.
 */
export function homeOf(agent: OtherAgent, person: string, env: Readonly<Record<string, string | undefined>> = process.env, system: string = process.platform): string {
  const theirs = person === homedir() && env['SCCODE_PERSON'] === undefined;
  const usual = join(person, ...agent.home);
  const moved = theirs && agent.moved !== undefined ? env[agent.moved.by] : undefined;
  if (moved !== undefined && moved !== '') return join(moved, ...(agent.moved?.then ?? []));
  const others = (agent.elsewhere ?? []).flatMap(({ os, under, path, first = false }) => {
    const base = under === undefined ? person : theirs ? env[under] : undefined;
    return base === undefined || base === '' || (os !== undefined && os !== system) ? [] : [{ first, folder: join(base, ...path) }];
  });
  return [...others.filter(({ first }) => first).map(({ folder }) => folder), usual, ...others.filter(({ first }) => !first).map(({ folder }) => folder)].find((folder) => existsSync(folder)) ?? usual;
}
