/**
 * Which name the disk has for a path. Some take several for one: written in another case (macOS, Windows), or with the
 * marks of its letters apart from them (macOS). Whoever compares paths, or puts a file back under its name, asks here.
 */

import { lstatSync, readdirSync, realpathSync } from 'node:fs';
import { basename, dirname, join } from 'node:path';

/** Whether two names are one but for how their letters are put together. */
export const sameLetters = (a: string, b: string): boolean => a === b || a.normalize('NFC') === b.normalize('NFC');
const sameWords = (a: string, b: string): boolean => sameLetters(a.toLowerCase(), b.toLowerCase());

/**
 * The path as the disk has it, as far as it is there; what is not there of it stays as it is given. One that goes
 * through a link is given back as it is: that is another place, not another writing.
 */
export function onDisk(path: string): string {
  if (process.platform === 'linux') return path;
  const rest: string[] = [];
  for (let at = path; ; at = dirname(at)) {
    try {
      const found = lstatSync(at);
      // A link itself, not what it leads to: its folder is asked, and then what that calls it.
      const has = found.isSymbolicLink() ? join(realpathSync.native(dirname(at)), nameIn(dirname(at), basename(at))) : realpathSync.native(at);
      return sameWords(has, at) ? join(has, ...rest) : path;
    } catch {
      if (dirname(at) === at) return path;
      rest.unshift(basename(at));
    }
  }
}
function nameIn(folder: string, name: string): string {
  const all = readdirSync(folder);
  return all.includes(name) ? name : (all.find((one) => sameWords(one, name)) ?? name);
}

/** Whether the disk a folder is on takes names that differ in case for one, told by the names in it; undefined: none has a letter that tells. */
export function oneCase(folder: string): boolean | undefined {
  if (process.platform === 'linux') return false;
  const other = (name: string): string => (name === name.toLowerCase() ? name.toUpperCase() : name.toLowerCase());
  const tells = (path: string): boolean | undefined => {
    const turned = join(dirname(path), other(basename(path)));
    // Only letters of which both are one long: `ß` is `SS`, and that no disk takes for it.
    if (turned === path || turned.length !== path.length) return undefined;
    const [a, b] = [path, turned].map((one) => lstatSync(one, { bigint: true, throwIfNoEntry: false }));
    return a === undefined ? undefined : b !== undefined && a.ino === b.ino && a.dev === b.dev;
  };
  try {
    for (const name of readdirSync(folder)) {
      const said = tells(join(folder, name));
      if (said !== undefined) return said;
    }
  } catch {
    // Not to be looked into: nothing is told.
  }
  return undefined;
}
