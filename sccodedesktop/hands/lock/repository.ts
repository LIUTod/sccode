/**
 * The repository a project is worked on in, where git keeps it outside the project's own folder: the project is a folder
 * inside a repository, a checkout beside another (`git worktree`), or a submodule. Without these places a commit in such
 * a project is refused, though one in a project that holds its own `.git` is not.
 *
 * A file named `.git` only says where to look, and anyone can write one. It is believed when what it names belongs to
 * this project by the repository's own account: a checkout's folder names the checkout, a submodule's lies in the
 * repository above it.
 */

import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';

import { inside } from '@sccode/home/within';

export interface Repository {
  /** What git writes when something is committed there. */
  readonly writable: readonly string[];
  /** In those, what names programs git runs: its settings and its hooks, and what says that they are read from elsewhere (`commondir`). */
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
const whole = (folder: string): Repository => ({ writable: [folder], kept: ['config', 'config.worktree', 'hooks', 'commondir'].map((name) => join(folder, name)) });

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
    if (!its) return undefined;
    // Deleting a branch or a tag, and ending a cherry-pick, make files in the shared folder itself. Not the settings of
    // any checkout, nor the submodules of the first one: this one has its own.
    const { writable, kept } = whole(common);
    const checkouts = readdirSync(join(common, 'worktrees')).flatMap((name) => ['config.worktree', 'commondir'].map((one) => join(common, 'worktrees', name, one)));
    return { writable, kept: [...kept, join(common, 'modules'), ...checkouts] };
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
