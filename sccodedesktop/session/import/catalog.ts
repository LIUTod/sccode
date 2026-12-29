/**
 * The other agents whose conversations, outside services and skills can be brought in, and where each keeps them.
 * Their names, folders and marks are data, all of it in `session/agents/` (`agents.json`, `marks/`): the one place that
 * names them. Without that folder there are none, and only our own command line's sessions are offered.
 */

import { existsSync, readFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { extname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

import type { Format } from './formats.ts';

/** A folder an agent keeps its things in. */
export interface Place {
  /** From the person's own folder. */
  readonly home: readonly string[];
  /** The variable that moves it, and the rest of the way from there. */
  readonly moved?: { readonly by: string; readonly then?: readonly string[] };
  /** Where else it can be (another system, an older name): the first there is, after `home` unless it goes `first`. */
  readonly elsewhere?: readonly { readonly os?: string; readonly under?: string; readonly path: readonly string[]; readonly first?: boolean }[];
}

/** Where an agent keeps the outside services it was given for the person as a whole, and how it writes them (`setup.ts`). */
export interface ServicesKept {
  /** Files in its folder: the first there is, or `every` one. The name says how they are written: TOML, else JSON with whatever people leave in it. */
  readonly files: readonly (readonly string[])[];
  readonly every?: boolean;
  /** One more, beside its folder; in it when the person's variable moved that. */
  readonly beside?: string;
  /** The ways to the services in a file, by their names: the first that leads to some. */
  readonly under: readonly (readonly string[])[];
  /** The way to a list of those turned off. */
  readonly off?: readonly string[];
  /** How it writes a variable of the environment, beside `${NAME}`: a pattern with the name in a group, or a sign that stands for itself. */
  readonly variable?: string;
  /** What a value looks like that is worked out each time: from a command, or from a file. */
  readonly made?: string;
  /** Those it puts there itself, which run only inside it. */
  readonly own?: readonly string[];
}

export interface OtherAgent extends Place {
  /** What it is started with to be asked, over its input and output, what is left of the plan it is signed in to. */
  readonly limits?: readonly [string, ...string[]];
  /** Where that program is when it is not on the path: inside an application, by system; in the person's own folder too. */
  readonly inside?: Readonly<Partial<Record<NodeJS.Platform, readonly string[]>>>;
  /** What it is started with to draw a picture from words given over its input, and where under its folder each run's are kept. */
  readonly draws?: { readonly with: readonly [string, ...string[]]; readonly pictures: string };
  /** Kept with what is brought in, so it does not change; never the agent's name. */
  readonly id: string;
  /** As the person knows it. */
  readonly name: string;
  /** How its conversations are written: a file of records each (`formats.ts`), or a database of them (`stores.ts`). */
  readonly format: Format | 'message-parts' | 'state-db';
  /** Where the files are, when not as others of the format have them. `owners`: in a folder of sessions for each agent of its own. */
  readonly layout?: 'owners';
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
  /** Its services and skills, when they are not in the folder of its sessions. */
  readonly setup?: Place;
  readonly services?: ServicesKept;
  /** Folders of skills there; `bundled`: a file in them with the names of those it came with, a line each, up to a colon. */
  readonly skills?: { readonly folders: readonly (readonly string[])[]; readonly bundled?: string };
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

/** Where its program is when it is not on the path. */
export const insideOf = ({ inside }: OtherAgent): readonly string[] => (inside?.[process.platform] ?? []).flatMap((place) => [place, join(homedir(), place)]);

type Env = Readonly<Record<string, string | undefined>>;
/** Whether what is set on this computer is this person's: with someone made up (tests, the self-test) nothing of it is read. */
const theirs = (person: string, env: Env): boolean => person === homedir() && env['SCCODE_PERSON'] === undefined;
/** Where the person's own variable puts the folder, when it does. */
export function movedTo({ moved }: Place, person: string, env: Env = process.env): string | undefined {
  const to = theirs(person, env) && moved !== undefined ? env[moved.by] : undefined;
  return to === undefined || to === '' ? undefined : join(to, ...(moved?.then ?? []));
}

/**
 * The agent's folder in the person's own (`person`). The variables that move it, and places outside that folder, are
 * looked at only for the person themselves.
 */
export function homeOf(place: Place, person: string, env: Env = process.env, system: string = process.platform): string {
  const moved = movedTo(place, person, env);
  if (moved !== undefined) return moved;
  const usual = join(person, ...place.home);
  const others = (place.elsewhere ?? []).flatMap(({ os, under, path, first = false }) => {
    const base = under === undefined ? person : theirs(person, env) ? env[under] : undefined;
    return base === undefined || base === '' || (os !== undefined && os !== system) ? [] : [{ first, folder: join(base, ...path) }];
  });
  return [...others.filter(({ first }) => first).map(({ folder }) => folder), usual, ...others.filter(({ first }) => !first).map(({ folder }) => folder)].find((folder) => existsSync(folder)) ?? usual;
}
