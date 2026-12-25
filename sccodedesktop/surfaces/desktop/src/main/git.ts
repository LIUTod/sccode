/**
 * A project's git state for the title bar: the branch, how far ahead of its upstream, how many files are not committed:
 * as many as the window of changes lists (`project.ts`, `head`). Read with `git status --porcelain=v1 -b` in the project
 * when asked (a project chosen, a turn ended, the window brought back), never on a timer. One look at a time: the
 * window is brought back more often than a large repository is read.
 */

import { execFile } from 'node:child_process';

import { behind, endWhole, gitProgram, LOOK, LOOK_ENV, oneAtATime, oneThread, passingOver, restsFor, tookTooLong, wasInTime } from '@sccode/session/gitlook';
import { wideOf } from '@sccode/session/wide';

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
  // A repository inside this one is not a file of it: named as a folder, whatever is in it.
  return { branch, ahead, changed: lines.slice(1).filter((line) => !/^\?\? .*\/"?$/.test(line)).length };
}

/**
 * The project's git state now; undefined where it is not a repository, git is not there, or it takes too long. Asked
 * aside, so a slow repository does not hold the window, and without git's lock, so the agent's own commands are not
 * turned away meanwhile. No program the repository names is run (`session/gitlook.ts`). Where looking for new files
 * takes too long, and in the person's own folder, they are not counted.
 */
export const gitStateIn = (project: string): Promise<GitState | undefined> => oneAtATime(`state:${project}`, () => stateNow(project));

const LONGEST_MS = 5000;
/** So often in a row before new files are not looked for. */
const MOST_LATE = 2;
async function stateNow(project: string): Promise<GitState | undefined> {
  const question = `new files:${project}`;
  let late = false;
  const git = (args: readonly string[]): Promise<{ readonly code: number | null; readonly out: Buffer }> =>
    new Promise((done) => {
      const options = { encoding: 'buffer' as const, windowsHide: true, maxBuffer: 32 * 1024 * 1024, env: { ...process.env, ...LOOK_ENV } };
      const child = execFile(gitProgram(), ['-C', project, ...LOOK, ...oneThread(project), ...args], options, (error, out) => {
        clearTimeout(timer);
        // More new files than are read at once: as good as too late.
        late ||= error?.code === 'ERR_CHILD_PROCESS_STDIO_MAXBUFFER';
        done({ code: error === null ? 0 : null, out });
      });
      late = false;
      const timer = setTimeout(() => {
        late = true;
        endWhole(child);
      }, LONGEST_MS);
      behind(child);
    });
  const over = await passingOver(git).catch(() => undefined);
  if (over === undefined) return undefined;
  const ask = (...how: readonly string[]) => git([...over.args, 'status', '--porcelain=v1', '-b', '--ignore-submodules', ...how, '--', '.']);
  const known = '--untracked-files=no';
  if (wideOf(project) !== undefined || restsFor(question) !== undefined) return stateFrom(await ask(known));
  const status = await ask('--untracked-files=all');
  if (!late) wasInTime(question);
  else {
    tookTooLong(question, 'it takes too long', MOST_LATE);
    return stateFrom(await ask(known));
  }
  return stateFrom(status);
}
const stateFrom = (status: { readonly code: number | null; readonly out: Buffer }): GitState | undefined => (status.code === 0 ? gitStateOf(status.out.toString('utf8')) : undefined);
