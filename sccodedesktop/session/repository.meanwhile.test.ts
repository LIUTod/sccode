/**
 * The person's own git acts while a terminal of theirs commits in the same repository, at whatever moment: what was
 * looked at and agreed to is what is done, or nothing is. The terminal's commit comes before each run of git in turn.
 */

import { execFileSync } from 'node:child_process';
import { chmodSync, cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { afterAll, describe, expect, it, vi } from 'vitest';

import { real } from '@sccode/hands';

import { stampOf } from './fileside.ts';
import { repositories, type Did } from './repository.ts';

vi.setConfig({ testTimeout: 60_000 });
const made: string[] = [];
afterAll(() => {
  for (const dir of made) rmSync(dir, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 });
});

const environment = (root: string): Record<string, string> => ({ PATH: process.env['PATH'] ?? '', HOME: root, GIT_CONFIG_NOSYSTEM: '1', GIT_CONFIG_GLOBAL: join(root, 'gitconfig') });
const gitIn = (root: string, cwd: string, ...args: string[]): string => execFileSync('git', args, { cwd, env: environment(root), encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }).trimEnd();
const folder = (): string => {
  const root = real(mkdtempSync(join(tmpdir(), 'sccode-meanwhile-')));
  made.push(root);
  return root;
};
/** A project with its remote beside it, made once and copied for each moment. */
let first: string | undefined;
const begun = (): string => {
  if (first !== undefined) return first;
  const root = folder();
  writeFileSync(join(root, 'gitconfig'), '[user]\n\tname = Person\n\temail = person@example.invalid\n[init]\n\tdefaultBranch = main\n');
  const project = join(root, 'project');
  for (const dir of [project, join(root, 'bin')]) mkdirSync(dir);
  writeFileSync(join(project, 'a.txt'), 'a\n');
  writeFileSync(join(project, 'z.txt'), 'z\n');
  gitIn(root, root, 'init', '-q', '--bare', 'remote.git');
  for (const args of [['init', '-q'], ['add', '-A'], ['commit', '-qm', 'start'], ['remote', 'add', 'origin', '../remote.git'], ['push', '-q', '-u', 'origin', 'main']]) gitIn(root, project, ...args);
  return (first = root);
};

function setup() {
  const from = begun();
  const root = folder();
  cpSync(from, root, { recursive: true, preserveTimestamps: true });
  const [project, bin, remote, env] = [join(root, 'project'), join(root, 'bin'), join(root, 'remote.git'), environment(root)];
  const git = (...args: string[]): string => gitIn(root, project, ...args);
  // Counts how often git was started since `runs` was emptied; before the run named in `when`, the terminal commits.
  const own = execFileSync('/bin/sh', ['-c', 'command -v git'], { env, encoding: 'utf8' }).trim();
  writeFileSync(
    join(bin, 'git'),
    `#!/bin/sh
printf x >> '${root}/runs'
if [ -e '${root}/when' ] && [ "$(wc -c < '${root}/runs')" -eq "$(cat '${root}/when')" ]; then
  rm '${root}/when'; : > '${root}/came'
  (unset GIT_INDEX_FILE GIT_LITERAL_PATHSPECS; cd '${project}' && echo Z > z.txt && '${own}' commit -qm meanwhile -- z.txt) </dev/null >/dev/null 2>&1
fi
exec '${own}' "$@"
`,
  );
  chmodSync(join(bin, 'git'), 0o755);
  const acts = repositories({ env: async () => ({ ...env, PATH: `${bin}:${env['PATH']!}` }) });
  return {
    project,
    git,
    put: (path: string, content: string): void => writeFileSync(join(project, path), content),
    acts,
    commit: (message: string) => acts.commit(project, [{ path: 'a.txt', stamp: stampOf(join(project, 'a.txt')) }], message),
    /** The act, with the commit of the terminal's before its `nth` run of git; whether it came to that. */
    async during(nth: number, act: () => Promise<Did>): Promise<{ readonly did: Did; readonly came: boolean }> {
      writeFileSync(join(root, 'runs'), '');
      writeFileSync(join(root, 'when'), String(nth));
      const did = await act();
      rmSync(join(root, 'when'), { force: true });
      return { did, came: existsSync(join(root, 'came')) };
    },
    log: () => git('log', '--format=%s').split('\n'),
    there: () => gitIn(root, remote, 'log', '--format=%s', 'main').split('\n'),
    read: (path: string) => readFileSync(join(project, path), 'utf8'),
  };
}
type Setup = ReturnType<typeof setup>;
/** Every moment of an act there is (`from`: from that one on), each in a repository of its own, several at a time. */
async function each(one: (at: Setup, nth: number) => Promise<boolean>, from = 1): Promise<number> {
  let [next, last] = [from, Infinity];
  await Promise.all(
    Array.from({ length: 4 }, async () => {
      for (let nth = next++; nth < last; nth = next++) if (!(await one(setup(), nth))) last = Math.min(last, nth);
    }),
  );
  return last - 1;
}

// A program of the name `git` that is a script is found on these alone.
describe.skipIf(process.platform === 'win32')('a commit made in a terminal meanwhile', () => {
  it('while one is taken back: that one goes and no other, or none', async () => {
    const moments = await each(async (at, nth) => {
      at.put('a.txt', 'A\n');
      const { commit } = await at.commit('One');
      const { did, came } = await at.during(nth, () => at.acts.uncommit(at.project, commit!));
      if (!came) return false;
      // Refused with both there; or taken back before the other was made.
      expect([nth, did.ok, did.why, at.log()]).toEqual(did.ok ? [nth, true, undefined, ['meanwhile', 'start']] : [nth, false, 'moved', ['meanwhile', 'One', 'start']]);
      return true;
    });
    expect(moments).toBeGreaterThan(5);
  });

  it('while one is pushed: what was listed goes, or nothing', async () => {
    const moments = await each(async (at, nth) => {
      at.put('a.txt', 'A\n');
      const { commit } = await at.commit('One');
      const { did, came } = await at.during(nth, () => at.acts.push(at.project, { commit: commit!, remote: 'origin', branch: 'main', follow: true }));
      if (!came) return false;
      expect([nth, did.why, at.there()]).toEqual(did.ok ? [nth, undefined, ['One', 'start']] : [nth, 'moved', ['start']]);
      expect(at.log()).toEqual(['meanwhile', 'One', 'start']);
      return true;
    });
    expect(moments).toBeGreaterThan(5);
  });

  it('while one is made: neither is lost, and what is said to be made is that one', async () => {
    const moments = await each(async (at, nth) => {
      at.put('a.txt', 'A\n');
      const { did, came } = await at.during(nth, () => at.commit('One'));
      if (!came) return false;
      const has = at.git('show', 'HEAD:z.txt');
      expect([nth, has, at.read('a.txt')]).toEqual([nth, 'Z', 'A\n']);
      if (did.ok) expect([nth, [...at.log()].sort(), did.subject, at.git('show', `${did.commit!}:a.txt`)]).toEqual([nth, ['One', 'meanwhile', 'start'], 'One', 'A']);
      else expect([nth, did.why, at.log(), at.git('diff', 'HEAD', '--name-only')]).toEqual([nth, 'moved', ['meanwhile', 'start'], 'a.txt']);
      return true;
    });
    expect(moments).toBeGreaterThan(5);
  });

  it('while a hook refuses one: it is said to be refused', async () => {
    const moments = await each(async (at, nth) => {
      const hook = join(at.project, '.git/hooks/pre-commit');
      // The terminal's own goes through.
      writeFileSync(hook, '#!/bin/sh\n[ -n "$GIT_INDEX_FILE" ] && case "$GIT_INDEX_FILE" in *sccode-index*) echo no; exit 1 ;; esac\nexit 0\n');
      chmodSync(hook, 0o755);
      at.put('a.txt', 'A\n');
      const { did, came } = await at.during(nth, () => at.commit('One'));
      if (!came) return false;
      expect([nth, did.ok, at.log()]).toEqual([nth, false, ['meanwhile', 'start']]);
      expect((await at.acts.look(at.project))!.last).not.toHaveProperty('undo');
      return true;
      // Before where the branch stands is read, it is a refusal like any other.
    }, 4);
    expect(moments).toBeGreaterThan(5);
  });
});

describe('a commit taken back while a merge is under way in the repository', () => {
  it('begun in a terminal since: it stays until that is done with, and so does its work once the merge is given up', async () => {
    const at = setup();
    at.git('switch', '-qc', 'feature');
    at.put('z.txt', 'theirs\n');
    at.git('commit', '-qam', 'Theirs');
    at.git('switch', '-q', 'main');
    at.put('z.txt', 'ours\n');
    at.git('commit', '-qam', 'Ours');
    at.put('a.txt', 'A\n');
    const { commit } = await at.commit('One');
    expect((await at.acts.look(at.project))!.last).toHaveProperty('undo');
    // Both changed z.txt.
    expect(() => at.git('merge', 'feature')).toThrow();
    expect(await at.acts.uncommit(at.project, commit!)).toEqual({ ok: false, said: '', why: 'doing' });
    expect((await at.acts.unmerge(at.project)).ok).toBe(true);
    expect([at.read('a.txt'), at.read('z.txt'), at.log()]).toEqual(['A\n', 'ours\n', ['One', 'Ours', 'start']]);
    expect((await at.acts.uncommit(at.project, commit!)).ok).toBe(true);
    expect([at.read('a.txt'), at.log()]).toEqual(['A\n', ['Ours', 'start']]);
  });
});
