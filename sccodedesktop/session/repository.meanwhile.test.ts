/**
 * The person's own git acts while a terminal of theirs commits in the same repository, or goes to another branch, at
 * whatever moment: what was looked at and agreed to is what is done, or nothing is. What the terminal does comes before
 * each run of git in turn.
 */

import { execFileSync } from 'node:child_process';
import { chmodSync, cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { delimiter, join } from 'node:path';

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

const COMMITS = 'echo Z > z.txt && git commit -qm meanwhile -- z.txt';
/** `does`: what the terminal does. */
function setup(does = COMMITS) {
  const from = begun();
  const root = folder();
  cpSync(from, root, { recursive: true, preserveTimestamps: true });
  const [project, bin, remote, env] = [join(root, 'project'), join(root, 'bin'), join(root, 'remote.git'), environment(root)];
  const git = (...args: string[]): string => gitIn(root, project, ...args);
  // Counts how often git was started since `runs` was emptied; before the run named in `when`, the terminal does its part, once: of
  // two that start at the same time the one that takes `when` away. It is a
  // shell script: where there is no such shell (Windows), git stands there itself.
  if (process.platform !== 'win32') {
    const own = execFileSync('/bin/sh', ['-c', 'command -v git'], { env, encoding: 'utf8' }).trim();
    writeFileSync(
      join(bin, 'git'),
      `#!/bin/sh
printf x >> '${root}/runs'
if [ -e '${root}/when' ] && [ "$(wc -c < '${root}/runs')" -eq "$(cat '${root}/when')" ] 2>/dev/null && rm '${root}/when' 2>/dev/null; then
  : > '${root}/came'
  (unset GIT_INDEX_FILE GIT_LITERAL_PATHSPECS; PATH='${env['PATH']!}'; cd '${project}' && ${does}) </dev/null >/dev/null 2>&1
fi
exec '${own}' "$@"
`,
    );
    chmodSync(join(bin, 'git'), 0o755);
  }
  const acts = repositories({ env: async () => ({ ...env, PATH: `${bin}${delimiter}${env['PATH']!}` }) });
  return {
    project,
    git,
    put: (path: string, content: string): void => writeFileSync(join(project, path), content),
    acts,
    commit: (message: string) => acts.commit(project, [{ path: 'a.txt', stamp: stampOf(join(project, 'a.txt')) }], message),
    /** The act, with the terminal's part before its `nth` run of git; whether it came to that. */
    async during<T = Did>(nth: number, act: () => Promise<T>): Promise<{ readonly did: T; readonly came: boolean }> {
      writeFileSync(join(root, 'runs'), '');
      writeFileSync(join(root, 'when'), String(nth));
      const did = await act();
      rmSync(join(root, 'when'), { force: true });
      return { did, came: existsSync(join(root, 'came')) };
    },
    /** A hook of the repository's. */
    hook(name: string, script: string): void {
      const file = join(project, '.git/hooks', name);
      writeFileSync(file, `#!/bin/sh\n${script}\n`);
      chmodSync(file, 0o755);
    },
    log: (of = 'HEAD') => git('log', '--format=%s', of, '--').split('\n'),
    there: () => gitIn(root, remote, 'log', '--format=%s', 'main').split('\n'),
    read: (path: string) => readFileSync(join(project, path), 'utf8'),
  };
}
type Setup = ReturnType<typeof setup>;
/** Every moment of an act there is (`from`: from that one on), each in a repository of its own, several at a time. */
async function each(one: (at: Setup, nth: number) => Promise<boolean>, from = 1, does?: string): Promise<number> {
  let [next, last] = [from, Infinity];
  await Promise.all(
    Array.from({ length: 4 }, async () => {
      for (let nth = next++; nth < last; nth = next++) if (!(await one(setup(does), nth))) last = Math.min(last, nth);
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

  it('while the repository is looked at: the last commit and what a push would take are of one moment', async () => {
    let met = 0;
    // A look starts several runs of git at once, and the count passes some moments over: all up to one after its end are tried.
    await each(async (at, nth) => {
      const { did: view, came } = await at.during(nth, () => at.acts.look(at.project));
      if (came) met += 1;
      const { last, ahead, outgoing } = view!;
      const since = last!.subject === 'meanwhile';
      expect([nth, last!.commit, ahead, outgoing.map((one) => one.subject)]).toEqual(since ? [nth, at.git('rev-parse', 'HEAD'), 1, ['meanwhile']] : [nth, at.git('rev-parse', came ? 'HEAD^' : 'HEAD'), 0, []]);
      return nth < 24;
    });
    expect(met).toBeGreaterThan(5);
  });

  it('while a hook refuses one: it is said to be refused', async () => {
    const moments = await each(async (at, nth) => {
      // The terminal's own goes through.
      at.hook('pre-commit', '[ -n "$GIT_INDEX_FILE" ] && case "$GIT_INDEX_FILE" in *sccode-index*) echo no; exit 1 ;; esac\nexit 0');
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

describe.skipIf(process.platform === 'win32')('another branch gone to in a terminal while a commit is made', () => {
  /** A branch beside `main` with so many commits of its own; `main` is where the project is. */
  const beside = (at: Setup, commits: number): string[] => {
    at.git('switch', '-qc', 'feature');
    for (let n = 1; n <= commits; n += 1) {
      at.put('z.txt', `feature ${String(n)}\n`);
      at.git('commit', '-qam', `Feature ${String(n)}`);
    }
    at.git('switch', '-q', 'main');
    return at.log('feature');
  };
  /** The commit, and what the terminal does once it is there, while a hook after it still runs. */
  const after = async (at: Setup, act: () => void): Promise<Did> => {
    at.hook('post-commit', ': > .git/hooked\nwhile [ ! -e .git/goes-on ]; do sleep 0.05; done');
    at.put('a.txt', 'A\n');
    const going = at.commit('One');
    while (!existsSync(join(at.project, '.git/hooked'))) await new Promise((next) => setTimeout(next, 20));
    act();
    writeFileSync(join(at.project, '.git/goes-on'), '');
    return going;
  };

  it.each([1, 2])('once it is there: it is made, on its own branch, and the other keeps its %i', async (commits) => {
    const at = setup();
    const theirs = beside(at, commits);
    const did = await after(at, () => at.git('switch', '-q', 'feature'));
    expect(did).toMatchObject({ ok: true, commit: at.git('rev-parse', 'main'), subject: 'One' });
    expect([at.log('main'), at.log('feature')]).toEqual([['One', 'start'], theirs]);
    // The last commit here is the other branch's: not one to take back.
    expect((await at.acts.look(at.project))!.last).toEqual({ commit: at.git('rev-parse', 'feature'), subject: theirs[0] });
    at.git('stash');
    at.git('switch', '-q', 'main');
    expect((await at.acts.look(at.project))!.last).toMatchObject({ subject: 'One', undo: true });
  });

  it('once it is there, on no branch: it is made, and the branch gone to keeps its own', async () => {
    const at = setup();
    const theirs = beside(at, 1);
    at.git('switch', '-q', '--detach', 'main');
    const did = await after(at, () => at.git('switch', '-q', 'feature'));
    expect(did).toMatchObject({ ok: true, subject: 'One' });
    expect([at.git('show', `${did.commit!}:a.txt`), at.git('rev-parse', `${did.commit!}^`)]).toEqual(['A', at.git('rev-parse', 'main')]);
    expect([at.log('main'), at.log('feature')]).toEqual([['start'], theirs]);
    expect((await at.acts.look(at.project))!.last).not.toHaveProperty('undo');
  });

  it.each(['on a branch', 'on none'])('at whatever moment, %s: each branch keeps its own, and what is said to be made is there', async (begins) => {
    const moments = await each(
      async (at, nth) => {
        const theirs = beside(at, 1);
        if (begins === 'on none') at.git('switch', '-q', '--detach', 'main');
        at.put('a.txt', 'A\n');
        const { did, came } = await at.during(nth, () => at.commit('One'));
        if (!came) return false;
        expect([nth, at.log('feature').filter((subject) => subject !== 'One')]).toEqual([nth, theirs]);
        if (did.ok) {
          // On what there was when it was asked for, or on the other branch once that was gone to, with all it holds.
          const on = at.git('rev-parse', `${did.commit!}^`);
          expect([nth, did.subject, at.git('show', `${did.commit!}:a.txt`), at.git('show', `${did.commit!}:z.txt`)]).toEqual([nth, 'One', 'A', at.git('show', `${on}:z.txt`)]);
          if (begins === 'on a branch') expect([nth, at.git('branch', '--contains', did.commit!)]).not.toEqual([nth, '']);
        } else expect([nth, did.why, at.log('main'), at.log('feature'), at.read('a.txt')]).toEqual([nth, 'moved', ['start'], theirs, 'A\n']);
        return true;
      },
      1,
      'git switch -q feature',
    );
    expect(moments).toBeGreaterThan(5);
  });

  it('while a hook refuses it: it is said to be refused, and nothing is stepped back', async () => {
    const at = setup('git switch -q feature');
    const theirs = beside(at, 2);
    at.hook('pre-commit', ': > .git/hooked\nwhile [ ! -e .git/goes-on ]; do sleep 0.05; done\necho no; exit 1');
    at.put('a.txt', 'A\n');
    const going = at.commit('One');
    while (!existsSync(join(at.project, '.git/hooked'))) await new Promise((next) => setTimeout(next, 20));
    at.git('switch', '-q', 'feature');
    writeFileSync(join(at.project, '.git/goes-on'), '');
    expect(await going).toMatchObject({ ok: false, said: 'no', why: 'git' });
    expect([at.log('main'), at.log('feature')]).toEqual([['start'], theirs]);
  });
});

describe.skipIf(process.platform === 'win32')('a hook that writes the commit anew', () => {
  it('what is said to be made is the one there is, and it can be taken back', async () => {
    const at = setup();
    at.hook('post-commit', '[ -n "$AGAIN" ] && exit 0\nAGAIN=1 git commit -q --amend -m "One, numbered"');
    at.put('a.txt', 'A\n');
    const did = await at.commit('One');
    expect(did).toMatchObject({ ok: true, commit: at.git('rev-parse', 'HEAD'), subject: 'One, numbered' });
    expect((await at.acts.look(at.project))!.last).toHaveProperty('undo');
  });
});
