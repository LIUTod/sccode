/**
 * What the person set about a skill: turned off, and for one installed
 * from the window, where it came from and when. Not in the skill's own folder, which the agent may write: nothing it
 * writes is taken for the person's word. A file a skill, so that in the history one change is taken back without
 * touching another's.
 */

import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { basename, isAbsolute, join, relative, resolve, sep } from 'node:path';

import type { Home } from './home.ts';
import { renameOver } from './over.ts';

/** Where a skill was installed from: a folder or a file on this computer, or an address. */
export interface SkillSource {
  readonly kind: 'folder' | 'file' | 'git' | 'address';
  readonly where: string;
  /** For git: the commit it was at. */
  readonly commit?: string;
}

export interface SkillSettings {
  /** Which skill: `skills/<folder>` for one in the home, otherwise its folder's path. */
  readonly skill: string;
  /** Turned off, and since when: not given to the agent, left where it is. */
  readonly off?: string;
  readonly from?: SkillSource;
  /** When it was installed. */
  readonly at?: string;
}

const folder = (home: Home): string => join(home.root, 'skill-settings');

/** How a skill's folder is written: by its place in the home when it is there, so the home can be moved. */
export function skillKey(home: Home, path: string): string {
  const absolute = resolve(path);
  const within = relative(resolve(home.root), absolute);
  return within === '' || within === '..' || within.startsWith(`..${sep}`) || isAbsolute(within) ? absolute : within.split(sep).join('/');
}

const fileFor = (home: Home, key: string): string => {
  // The name is for a person looking at the folder; the hash tells two of the same name apart.
  const name = basename(key).replace(/[^\p{L}\p{N}._-]+/gu, '-').slice(0, 60);
  return join(folder(home), `${name}-${createHash('sha256').update(key).digest('hex').slice(0, 8)}.json`);
};

/** Everything set, by `skillKey`. A file that cannot be read is left out: it holds back no other. */
export function readSkillSettings(home: Home): ReadonlyMap<string, SkillSettings> {
  const found = new Map<string, SkillSettings>();
  if (!existsSync(folder(home))) return found;
  for (const name of readdirSync(folder(home)).sort()) {
    if (!name.endsWith('.json')) continue;
    try {
      const one = JSON.parse(readFileSync(join(folder(home), name), 'utf8')) as Partial<SkillSettings> | null;
      if (typeof one?.skill === 'string') found.set(one.skill, one as SkillSettings);
    } catch {
      continue;
    }
  }
  return found;
}

/** Changes what is set about the skill in `path`: the fields given, an undefined one taken away; undefined, all of it. */
export function setSkill(home: Home, path: string, change: { readonly off?: string | undefined; readonly from?: SkillSource | undefined; readonly at?: string | undefined } | undefined): void {
  const key = skillKey(home, path);
  const file = fileFor(home, key);
  const { skill: _skill, ...was } = readSkillSettings(home).get(key) ?? { skill: key };
  const next = change === undefined ? {} : Object.fromEntries(Object.entries({ ...was, ...change }).filter(([, value]) => value !== undefined));
  if (Object.keys(next).length === 0) {
    rmSync(file, { force: true });
    return;
  }
  mkdirSync(folder(home), { recursive: true });
  const partial = `${file}.${String(process.pid)}.partial`;
  writeFileSync(partial, `${JSON.stringify({ skill: key, ...next }, null, 2)}\n`);
  renameOver(partial, file);
}
