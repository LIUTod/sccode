/**
 * Which code a service runs: the latest change among the sources it is made of. A window and a service with different
 * stamps were started from different code (an update, or a change while developing); the window then has it replaced.
 */

import { readdirSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = fileURLToPath(new URL('../..', import.meta.url));
const PARTS = ['home', 'ruler', 'kernel', 'model', 'hands', 'session', join('surfaces', 'service')];

export function codeStamp(root: string = ROOT): string {
  let latest = 0;
  const walk = (dir: string): void => {
    let names: string[];
    try {
      names = readdirSync(dir);
    } catch {
      return;
    }
    for (const name of names) {
      if (name === 'node_modules' || name.startsWith('.')) continue;
      const path = join(dir, name);
      const stat = statSync(path);
      if (stat.isDirectory()) walk(path);
      else if (name.endsWith('.ts') && !name.endsWith('.test.ts')) latest = Math.max(latest, stat.mtimeMs);
    }
  };
  for (const part of PARTS) walk(join(root, part));
  return String(Math.floor(latest));
}
