/** The person's acts on the repository of a project on a server: all that holds on this computer, and what only a server brings. */

import { execFileSync } from 'node:child_process';
import { chmodSync, copyFileSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { afterAll, describe, expect, it, vi } from 'vitest';

import { real } from '@sccode/hands';
import { openHome } from '@sccode/home/store';

import { canBeFar, madeUpMachine, madeUpPlace } from '../hands/far/testing.ts';
import { atLeast, until } from '../limits.ts';
import { groundThere, repositoriesOf, repositoriesThere } from './farrepository.ts';
import { foundAt } from './fileside.ts';
import { programsOf } from './programs.ts';
import { programsCases } from './programscases.ts';
import { pullRequests } from './pullrequest.ts';
import { repositories, type Chosen } from './repository.ts';
import { repositoryCases } from './repositorycases.ts';

vi.setConfig({ testTimeout: atLeast(60_000) });

const ends: (() => void)[] = [];
afterAll(() => ends.forEach((end) => end()));
/** A server whose account has the git settings at `config`. */
function serverWith(config: string) {
  const far = madeUpMachine();
  ends.push(() => far.machine.close());
  copyFileSync(config, join(far.user, '.gitconfig'));
  return far;
}
/** As the files there are listed (`farfiles.ts`): in whole seconds, by their permissions. */
const stampOf = (path: string): string => {
  const found = foundAt(path);
  return found === undefined ? 'gone' : `${String(Math.floor(found.mtimeMs / 1000) * 1000)}-${String(found.size)}-${(found.mode & 0o7777).toString(8)}`;
};

describe.skipIf(!canBeFar)('on a server, as here', () => {
  repositoryCases({ acts: (root) => repositories({}, groundThere(serverWith(join(root, 'gitconfig')).machine)), stampOf });
  programsCases((root) => groundThere(serverWith(join(root, 'gitconfig')).machine));
});

function setup(files: Readonly<Record<string, string>>) {
  const root = real(mkdtempSync(join(tmpdir(), 'sccode-farrepository-')));
  ends.push(() => rmSync(root, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 }));
  writeFileSync(join(root, 'gitconfig'), '[user]\n\tname = Person\n\temail = person@example.invalid\n[init]\n\tdefaultBranch = main\n');
  const far = serverWith(join(root, 'gitconfig'));
  const git = (...args: string[]): string => execFileSync('git', args, { cwd: far.folder, env: { PATH: process.env['PATH'] ?? '', HOME: far.user, GIT_CONFIG_NOSYSTEM: '1' }, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }).trimEnd();
  const put = (path: string, content: string): void => {
    mkdirSync(join(far.folder, path, '..'), { recursive: true });
    writeFileSync(join(far.folder, path), content);
  };
  for (const [path, content] of Object.entries(files)) put(path, content);
  git('init', '-q');
  git('add', '-A');
  git('commit', '-qm', 'start');
  const hook = (name: string, script: string): void => {
    writeFileSync(join(far.folder, '.git/hooks', name), `#!/bin/sh\n${script}\n`);
    chmodSync(join(far.folder, '.git/hooks', name), 0o755);
  };
  const home = openHome(join(root, '.sccode'), 'seed');
  const { project } = madeUpPlace(home, far);
  const there = repositoriesThere(home, () => far.machine);
  /** What ran on this computer. */
  const ranHere: { readonly cwd: string; readonly args: readonly string[]; readonly input: string }[] = [];
  const gh = async (args: readonly string[], input: string) => (ranHere.push({ cwd: '', args, input }), { code: 0, out: 'https://github.com/team/shop/pull/7\n' });
  const acts = repositoriesOf(repositories({ env: async () => ({ PATH: process.env['PATH'] ?? '' }), tools: { gh } }), there);
  const pick = (path: string): Chosen => ({ path, stamp: stampOf(join(far.folder, path)) });
  return { ...far, root, git, put, hook, home, project, there, acts, pick, ranHere };
}

describe.skipIf(!canBeFar)('a project on a server', () => {
  it('is acted on by its own path, and one of this computer as ever', async () => {
    const { acts, project, put, git, pick, root } = setup({ 'a.txt': 'a\n' });
    put('a.txt', 'A\n');
    expect(await acts.look(project)).toMatchObject({ branch: 'main', staged: [] });
    expect(await acts.commit(project, [pick('a.txt')], 'One')).toMatchObject({ ok: true, subject: 'One' });
    expect(git('log', '--format=%s').split('\n')).toEqual(['One', 'start']);
    expect(await acts.look(root)).toBeUndefined();
  });

  it('more than one command line takes: many files, and a long one in part', async () => {
    const long = `${Array.from({ length: 9_000 }, (_, i) => `line ${String(i)} of a file that is long`).join('\n')}\n`;
    const { acts, project, put, git, pick } = setup({ 'long.txt': long });
    const names = Array.from({ length: 1_500 }, (_, i) => `docs/${'a folder with a long name '.repeat(4)}/file ${String(i)}.md`);
    for (const name of names) put(name, 'x\n');
    put('long.txt', long.replace('line 10 of', 'TEN of').replace('line 8000 of', 'LATE of'));
    const without = [{ at: 8_001, now: 'LATE of a file that is long\n', was: 'line 8000 of a file that is long\n' }];
    expect(await acts.commit(project, [...names.map(pick), { ...pick('long.txt'), without }], 'Many')).toMatchObject({ ok: true });
    expect(git('show', '--name-only', '--format=', 'HEAD').split('\n')).toHaveLength(1_501);
    expect(git('show', 'HEAD:long.txt')).toBe(long.replace('line 10 of', 'TEN of').trimEnd());
    expect(git('status', '--porcelain')).toBe(' M long.txt');
  });

  it('that is not reached: said so, never taken for one without a repository or without changes', async () => {
    const { acts, project, put, pick, down, cut } = setup({ 'a.txt': 'a\n' });
    put('a.txt', 'A\n');
    expect(await acts.look(project)).toMatchObject({ branch: 'main' });
    const chosen = pick('a.txt');
    down('ssh: connect to host web-1 port 22: Connection refused');
    cut();
    for (const asked of [() => acts.look(project), () => acts.branches(project), () => acts.commit(project, [chosen], 'One'), () => acts.pull(project, '0'.repeat(40))]) await expect(asked()).rejects.toThrow('Connection refused');
    down(undefined);
    expect(await acts.commit(project, [chosen], 'One')).toMatchObject({ ok: true });
  });

  it('whose connection breaks while a hook runs: what came of it is not claimed, and the next commit goes on', async () => {
    const { acts, project, folder, put, hook, pick, cut, git } = setup({ 'a.txt': 'a\n' });
    hook('pre-commit', `touch '${folder}/began'; n=0; while [ $n -lt 200 ]; do sleep 0.1; n=$((n+1)); done`);
    put('a.txt', 'A\n');
    const going = acts.commit(project, [pick('a.txt')], 'One');
    void going.catch(() => undefined);
    await until(async () => existsSync(join(folder, 'began')));
    cut();
    await expect(going).rejects.toThrow('the connection was lost while it ran');
    rmSync(join(folder, 'began'));
    rmSync(join(folder, '.git/hooks/pre-commit'));
    expect(git('log', '--format=%s')).toBe('start');
    await until(async () => !existsSync(join(folder, '.git/index.lock')));
    expect(await acts.commit(project, [pick('a.txt')], 'One')).toMatchObject({ ok: true });
  });

  it('hooks the agent put there are named before they run, by the project as it is known here', async () => {
    const { there, home, project, root, hook } = setup({ 'a.txt': 'a\n' });
    const programs = programsOf({ home, ground: groundThere(serverWith(join(root, 'gitconfig')).machine), elsewhere: there });
    hook('pre-commit', 'npm test');
    await programs.seen(project);
    expect(await programs.unknown(project)).toBeUndefined();
    hook('pre-push', 'other');
    expect(await programs.unknown(project)).toMatchObject({ project, named: [{ name: '.git/hooks/pre-push', is: '#!/bin/sh\nother' }] });
  });

  it('not reached when the agent began: each hook is asked about; not reached at a press: that is said', async () => {
    const { there, home, project, root, hook, down } = setup({ 'a.txt': 'a\n' });
    const programs = programsOf({ home, ground: groundThere(serverWith(join(root, 'gitconfig')).machine), elsewhere: there });
    hook('pre-commit', 'npm test');
    down('ssh: connect to host web-1 port 22: Connection refused');
    // Both at once, by one look: the press is told, and the turn goes on.
    const both = [programs.unknown(project), programs.seen(project)] as const;
    await expect(both[0]).rejects.toThrow('Connection refused');
    await both[1];
    down(undefined);
    expect((await programs.unknown(project))?.named.map(({ name }) => name)).toEqual(['.git/hooks/pre-commit']);
  });

  it('a request to merge is opened from this computer, where the person is signed in', async () => {
    const { acts, project, git, ranHere } = setup({ 'a.txt': 'a\n' });
    git('remote', 'add', 'origin', 'git@github.com:team/shop.git');
    git('update-ref', 'refs/remotes/origin/main', 'HEAD');
    git('switch', '-qc', 'fix');
    git('commit', '-q', '--allow-empty', '-m', 'Fix it');
    const requests = pullRequests(acts, (one) => one === project);
    expect(await requests.look(project, 'origin')).toMatchObject({ base: 'main', commits: 1, title: 'Fix it', by: 'tool' });
    const form = { remote: 'origin', branch: 'fix', base: 'main', title: 'Fix it', body: 'Why.' };
    expect(await requests.open(project, form)).toMatchObject({ ok: true, by: 'tool', url: 'https://github.com/team/shop/pull/7' });
    expect(ranHere.at(-1)).toMatchObject({ args: ['pr', 'create', '--title=Fix it', '--body-file=-', '--base=main', '--head=fix', '--repo=github.com/team/shop'], input: 'Why.' });
  });

  it('git there is too old: that is said, with what is needed', async () => {
    const { acts, project, root, user } = setup({ 'a.txt': 'a\n' });
    const old = join(root, 'old');
    mkdirSync(old);
    // Answers as such a one does: what it does not know it says back.
    writeFileSync(join(old, 'git'), '#!/bin/sh\ncase "$*" in *version*) echo git version 1.8.3.1;; *absolute-git-dir*) echo true; echo --absolute-git-dir; echo;; esac\n', { mode: 0o755 });
    writeFileSync(join(user, '.profile'), `PATH='${old}':$PATH\nexport PATH\n`);
    await expect(acts.look(project)).rejects.toThrow('git 1.8.3.1 is too old: 2.17 or later is needed');
    await expect(acts.branches(project)).rejects.toThrow('git 1.8.3.1 is too old');
  });

  it('nothing of sccode stays in the repository there', async () => {
    const { acts, project, folder, put, pick } = setup({ 'a.txt': 'a\n' });
    put('a.txt', 'A\n');
    await acts.commit(project, [pick('a.txt')], 'One');
    expect(readdirSync(join(folder, '.git')).filter((name) => name.includes('sccode'))).toEqual([]);
    expect(readFileSync(join(folder, 'a.txt'), 'utf8')).toBe('A\n');
  });
});
