/**
 * Which programs of a project's repository the person knows of (what they are: `session/programs.ts`):
 * those that were there before the agent first worked in the project, and those
 * the person let through since. Kept as marks of their exact content, never the content. No hand the agent has writes
 * the home.
 */

import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';

import type { Home } from './home.ts';
import { renameOver } from './over.ts';
import { within } from './within.ts';

type Known = Record<string, { readonly at: string; readonly marks: readonly string[] }>;

const file = (home: Home): string => join(home.root, 'repository-programs.json');
/** Undefined: there is a file and it cannot be read. */
function known(home: Home): Known | undefined {
  if (!existsSync(file(home))) return {};
  try {
    const { projects } = JSON.parse(readFileSync(file(home), 'utf8')) as { readonly projects?: unknown };
    return typeof projects === 'object' && projects !== null ? (projects as Known) : undefined;
  } catch {
    return undefined;
  }
}
function write(home: Home, projects: Known): void {
  // A copy of a project (`copies/`) that was taken away does not come back; a project whose drive is not there may.
  const kept = Object.entries(projects).filter(([folder]) => within(home.root, folder) === undefined || existsSync(folder));
  const partial = `${file(home)}.${String(process.pid)}.partial`;
  writeFileSync(partial, `${JSON.stringify({ projects: Object.fromEntries(kept) }, null, 2)}\n`);
  renameOver(partial, file(home));
}

/**
 * The marks known in a project; undefined when nothing was ever kept of it. Else what was kept of the nearest folder
 * above it: an agent at work there could write here. A file that cannot be read knows none, so each is asked about.
 */
export function knownPrograms(home: Home, project: string): ReadonlySet<string> | undefined {
  const all = known(home);
  if (all === undefined) return new Set();
  for (let folder = project; ; folder = dirname(folder)) {
    const its = all[folder];
    if (its !== undefined) return new Set(Array.isArray(its.marks) ? its.marks : []);
    if (dirname(folder) === folder) return undefined;
  }
}

/** Keeps these marks for a project, with those known there before. */
export function keepPrograms(home: Home, project: string, marks: readonly string[], at: Date): void {
  write(home, { ...known(home), [project]: { at: at.toISOString(), marks: [...new Set([...(knownPrograms(home, project) ?? []), ...marks])] } });
}

/** The project was moved or renamed: what is known of it goes along. */
export function movePrograms(home: Home, from: string, to: string): void {
  const { [from]: its, ...rest } = known(home) ?? {};
  if (its !== undefined) write(home, { ...rest, [to]: its });
}
