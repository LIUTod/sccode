/**
 * The home on disk: where everything is, and making it the first time.
 */

import { chmodSync, existsSync, mkdirSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';

import { KEY_FILES } from './closed.ts';
import { writeSecret } from './secret.ts';

export interface Home {
  readonly root: string;
  readonly seed: string;
  readonly notes: string;
  readonly skills: string;
  readonly sessions: string;
  readonly history: string;
  readonly derived: string;
  readonly models: string;
  readonly keys: string;
}

/** `~/.sccode`, unless `SCCODE_HOME` says otherwise (a separate home for development and tests). */
export function defaultHome(): string {
  return process.env['SCCODE_HOME'] ?? join(homedir(), '.sccode');
}

export function homeAt(root: string): Home {
  return {
    root,
    seed: join(root, 'seed.md'),
    notes: join(root, 'notes'),
    skills: join(root, 'skills'),
    sessions: join(root, 'sessions'),
    history: join(root, 'history'),
    derived: join(root, 'derived'),
    models: join(root, 'models.json'),
    keys: join(root, 'keys.json'),
  };
}

/** The home, made if it is not there; the seed copied in the first time from `seed` (the app's own). */
export function openHome(root: string, seed: string): Home {
  const home = homeAt(root);
  for (const dir of [home.root, home.notes, join(home.notes, 'projects'), home.skills, home.sessions, home.history, home.derived]) mkdirSync(dir, { recursive: true });
  try {
    // What was said and what commands printed is the person's alone: no other account of the computer enters. Also one
    // made before; Windows keeps a person's folder from others by itself.
    if (process.platform !== 'win32') chmodSync(home.root, 0o700);
  } catch {
    // Not this account's to close (a disk without such rights, a folder given by another): it is worked in as it is.
  }
  if (!existsSync(home.seed)) writeFileSync(home.seed, seed);
  // There from the beginning, for the lock to cover (`secret.ts`).
  for (const [name, empty] of Object.entries(KEY_FILES)) if (!existsSync(join(home.root, name))) writeSecret(join(home.root, name), empty);
  return home;
}
