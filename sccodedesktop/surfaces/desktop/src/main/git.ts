/**
 * A project's git state for the title bar: the branch, how far ahead of its upstream, how many paths are
 * not committed. Read with `git status --porcelain=v1 -b` in the project when asked (a project chosen, a turn ended, the
 * window brought back), never on a timer.
 */

import { execFile } from 'node:child_process';

import { gitProgram, LOOK, LOOK_ENV, passingOver } from '@sccode/session/gitlook';

export interface GitState {
  readonly branch: string;
  readonly ahead: number;
  readonly changed: number;
}

/** The state from git's own porcelain words; undefined when they hold none. */
export function gitStateOf(porcelain: string): GitState | undefined {
  const lines = porcelain.split('\n').filter((line) => line !== '');
  const head = lines[0];
  if (head === undefined || !head.startsWith('## ')) return undefined;
  const said = head.slice(3);
  const fresh = /^No commits yet on (.+)$/.exec(said);
  const branch = fresh !== null ? fresh[1]! : said.startsWith('HEAD (no branch)') ? 'HEAD' : said.split('...')[0]!.split(' ')[0]!;
  const ahead = Number(/\[ahead (\d+)/.exec(said)?.[1] ?? '0');
  return { branch, ahead, changed: lines.length - 1 };
}

/**
 * The project's git state now; undefined where it is not a repository, git is not there, or it takes too long. Asked
 * aside, so a slow repository does not hold the window, and without git's lock, so the agent's own commands are not
 * turned away meanwhile. No program the repository names is run (`session/gitlook.ts`).
 */
export async function gitStateIn(project: string): Promise<GitState | undefined> {
  const git = (args: readonly string[]): Promise<{ readonly code: number | null; readonly out: Buffer }> =>
    new Promise((done) => {
      const options = { encoding: 'buffer' as const, timeout: 5000, windowsHide: true, maxBuffer: 32 * 1024 * 1024, env: { ...process.env, ...LOOK_ENV } };
      execFile(gitProgram(), ['-C', project, ...LOOK, ...args], options, (error, out) => done({ code: error === null ? 0 : null, out }));
    });
  const over = await passingOver(git).catch(() => undefined);
  if (over === undefined) return undefined;
  const status = await git([...over.args, 'status', '--porcelain=v1', '-b', '--ignore-submodules=dirty']);
  return status.code === 0 ? gitStateOf(status.out.toString('utf8')) : undefined;
}
