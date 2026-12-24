/** Where paths are in folders, as each system writes them (`on`: this one, but for a check of another's). */

import system, { type PlatformPath } from 'node:path';

/**
 * Where a path is in a folder, from there; undefined for the folder itself and what is outside of it. On Windows there
 * is no way from one drive to another: `relative` gives such a path back whole.
 */
export function within(folder: string, path: string, { relative, isAbsolute, sep }: PlatformPath = system): string | undefined {
  const between = relative(folder, path);
  return between === '' || between === '..' || between.startsWith(`..${sep}`) || isAbsolute(between) ? undefined : between;
}

/** Paths compare without case where the file system usually ignores it (macOS, Windows). */
export const asCompared = (path: string): string => (process.platform === 'darwin' || process.platform === 'win32' ? path.toLowerCase() : path);

/** Whether `path` is `root` or inside it (both as the system has them, links followed). */
export function inside(path: string, root: string): boolean {
  const { relative, isAbsolute, sep } = system;
  const between = relative(asCompared(root), asCompared(path));
  return between === '' || (between !== '..' && !between.startsWith(`..${sep}`) && !isAbsolute(between));
}

/** Which of these folders a path is in, the deepest when several hold it. All of them real. */
export function holderOf(path: string, roots: readonly string[]): string | undefined {
  let found: string | undefined;
  for (const root of roots) if (inside(path, root) && (found === undefined || root.length > found.length)) found = root;
  return found;
}

/**
 * Where a file is in the project, with `/` between the parts; one in a copy of it
 * (`copies/<id>/<folder of the repository>/`), where it is in that. Undefined when it is in neither.
 */
export function placeIn(copies: string, project: string, path: string, on: PlatformPath = system): string | undefined {
  const [, name, ...rest] = within(copies, path, on)?.split(on.sep) ?? [];
  const steps = project.split(on.sep);
  const its = name === undefined ? within(project, path, on) : within(steps.slice(steps.lastIndexOf(name) + 1).join(on.sep), rest.join(on.sep), on);
  return its?.split(on.sep).join('/');
}
