/**
 * The repository a project is worked on in, where git keeps it outside the project's own folder: the project is a folder
 * inside a repository, a checkout beside another (`git worktree`), or a submodule. Without these places a commit in such
 * a project is refused, though one in a project that holds its own `.git` is not.
 *
 * A file named `.git` only says where to look, and anyone can write one. It is believed when what it names belongs to
 * this project by the repository's own account: a checkout's folder names the checkout, a submodule's lies in the
 * repository above it.
 */

import { existsSync, readFileSync, statSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';

import { inside } from '@sccode/home/within';

export interface Repository {
  /** What git writes when something is committed there. */
  readonly writable: readonly string[];
  /** In those, what names programs git runs: its settings and its hooks. */
  readonly kept: readonly string[];
}

const isRepository = (folder: string): boolean => existsSync(join(folder, 'HEAD')) && existsSync(join(folder, 'objects'));
const firstLine = (file: string): string | undefined => {
  try {
    return readFileSync(file, 'utf8').split('\n')[0]!.trim();
  } catch {
    return undefined;
  }
};
const whole = (folder: string): Repository => ({ writable: [folder], kept: ['config', 'config.worktree', 'hooks'].map((name) => join(folder, name)) });

/** What a file named `.git` in `top` leads to, when that is so. */
function ledTo(top: string, file: string, real: (path: string) => string): Repository | undefined {
  const named = /^gitdir: (.+)$/.exec(firstLine(file) ?? '')?.[1];
  if (named === undefined) return undefined;
  const folder = real(resolve(top, named));
  const shared = firstLine(join(folder, 'commondir'));
  if (shared !== undefined) {
    const common = real(resolve(folder, shared));
    const back = firstLine(join(folder, 'gitdir'));
    const its = dirname(folder) === join(common, 'worktrees') && back !== undefined && real(resolve(folder, back)) === real(file) && isRepository(common);
    return its ? { writable: [folder, ...['objects', 'refs', 'logs'].map((name) => join(common, name))], kept: [join(folder, 'config.worktree'), join(common, 'config'), join(common, 'hooks')] } : undefined;
  }
  const over = folder.split(/[\\/]\.git[\\/]modules[\\/]/)[0]!;
  return over !== folder && inside(top, over) && isRepository(folder) ? whole(folder) : undefined;
}

/** Of the repository `project` is in, what lies outside it; undefined when there is none, when it holds its own, or when the repository is the person's own folder. */
export function repositoryOver(project: string, user: string, real: (path: string) => string): Repository | undefined {
  const home = real(user);
  for (let at = project; ; at = dirname(at)) {
    // One over the person's whole folder holds much more than this project.
    if (inside(home, at) || dirname(at) === at) return undefined;
    const git = join(at, '.git');
    const found = statSync(git, { throwIfNoEntry: false });
    if (found === undefined) continue;
    if (found.isFile()) return ledTo(at, git, real);
    return at === project || !isRepository(git) ? undefined : whole(real(git));
  }
}
