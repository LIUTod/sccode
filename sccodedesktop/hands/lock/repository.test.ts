/** The repository a project is in, where git keeps it outside the project: what may be written there, and what may not. */

import { execFileSync, spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { afterAll, describe, expect, it } from 'vitest';

import { bwrapArguments, findConfinement, seatbeltProfile } from './confine.ts';
import { placesFor, readOnly, real, unlocked, writeVerdict, type Places } from './places.ts';

const made: string[] = [];
afterAll(() => {
  for (const dir of made) rmSync(dir, { recursive: true, force: true });
});

const git = (cwd: string, ...args: string[]): string => execFileSync('git', ['-c', 'user.name=x', '-c', 'user.email=x@x', '-c', 'protocol.file.allow=always', ...args], { cwd, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] });

/** A repository of a person's, with one commit; and the table of a project somewhere in or beside it. */
function world() {
  const root = real(mkdtempSync(join(tmpdir(), 'sccode-over-')));
  made.push(root);
  const user = join(root, 'person');
  const top = join(user, 'whole');
  mkdirSync(join(top, 'app', 'src'), { recursive: true });
  git(top, 'init', '--quiet');
  writeFileSync(join(top, 'app', 'src', 'a.ts'), 'x');
  git(top, 'add', '-A');
  git(top, 'commit', '--quiet', '-m', 'one');
  const table = (project: string): Places => ({ ...placesFor({ project, home: join(root, 'home'), user }), scratch: [] });
  return { root, user, top, table };
}

describe('a project whose repository lies outside it', () => {
  it('a folder in it: git may write there, not its settings and hooks; nothing else of the folder above', () => {
    const { top, table } = world();
    const places = table(join(top, 'app'));
    const verdict = (path: string): string => writeVerdict(join(top, path), places);
    for (const path of ['.git/index', '.git/index.lock', '.git/objects/aa/bb', '.git/refs/heads/main', '.git/logs/HEAD', '.git/COMMIT_EDITMSG']) expect([path, verdict(path)]).toEqual([path, 'writable']);
    for (const path of ['.git/config', '.git/hooks/pre-commit', 'other/a.ts', 'a.ts', '.gitignore']) expect([path, verdict(path)]).toEqual([path, 'outside']);
    expect(writeVerdict(join(top, '.git', 'index'), readOnly(places))).not.toBe('writable');
    expect(writeVerdict(join(top, '.git', 'config'), unlocked(places))).toBe('writable');
  });

  it('the systems that shut commands in are told the same', () => {
    const { top, table } = world();
    const places = table(join(top, 'app'));
    const profile = seatbeltProfile(places);
    // A path stands in the profile as a string does, a backslash in it written twice.
    const at = (says: 'allow' | 'deny', ...path: string[]): number => profile.indexOf(`(${says} file-write* (subpath ${JSON.stringify(join(top, ...path))}))`);
    expect(at('allow', '.git')).toBeGreaterThan(-1);
    expect(at('deny', '.git', 'hooks')).toBeGreaterThan(at('allow', '.git'));
    expect(at('deny', '.git', 'config')).toBeGreaterThan(at('allow', '.git'));
    const args = bwrapArguments(places).join(' ');
    expect(args).toContain(`--bind ${join(top, '.git')} ${join(top, '.git')}`);
    expect(args).toContain(`--ro-bind ${join(top, '.git', 'config')} ${join(top, '.git', 'config')}`);
  });

  it('a checkout beside another: the repository they share as one that lies above a project; what names programs, or says where that is read, in no checkout\'s', () => {
    const { root, top, table } = world();
    const beside = join(root, 'person', 'beside');
    git(top, 'worktree', 'add', '--quiet', beside, '-b', 'other');
    git(top, 'worktree', 'add', '--quiet', join(root, 'person', 'third'), '-b', 'third');
    const places = table(beside);
    const verdict = (path: string): string => writeVerdict(join(top, path), places);
    for (const path of ['.git/worktrees/beside/index.lock', '.git/worktrees/beside/HEAD', '.git/objects/aa/bb', '.git/refs/heads/other', '.git/logs/refs/heads/other', '.git/packed-refs', '.git/packed-refs.lock', '.git/shallow.lock', '.git/gc.pid']) expect([path, verdict(path)]).toEqual([path, 'writable']);
    for (const path of ['.git/config', '.git/config.worktree', '.git/hooks/x', '.git/commondir', '.git/modules/part/config', ...['beside', 'third'].flatMap((name) => [`.git/worktrees/${name}/config.worktree`, `.git/worktrees/${name}/commondir`]), 'app/src/a.ts']) expect([path, verdict(path)]).toEqual([path, 'outside']);
    expect(writeVerdict(join(top, '.git', 'packed-refs.lock'), readOnly(places))).not.toBe('writable');
  });

  const here = findConfinement();
  it.skipIf(!here.working)('git shut in to a checkout deletes branches and tags and ends a cherry-pick; the settings and hooks it reads stay as they were', () => {
    const { user, top, table } = world();
    const beside = join(user, 'beside');
    git(top, 'worktree', 'add', '--quiet', beside, '-b', 'other');
    git(top, 'worktree', 'add', '--quiet', join(user, 'third'), '-b', 'third');
    writeFileSync(join(user, 'third', 'b.ts'), 'y');
    git(join(user, 'third'), 'add', '-A');
    git(join(user, 'third'), 'commit', '--quiet', '-m', 'two');
    git(top, 'branch', 'old');
    git(top, 'tag', 'v1');
    git(top, 'pack-refs', '--all');
    const settings = readFileSync(join(top, '.git', 'config'), 'utf8');
    const places = table(beside);
    const sh = (command: string): { readonly status: number | null; readonly said: string } => {
      const argv = here.wrap(['/bin/sh', '-c', command], places);
      const { status, stdout, stderr } = spawnSync(argv[0]!, argv.slice(1), { cwd: beside, encoding: 'utf8', env: { ...process.env, GIT_AUTHOR_NAME: 'x', GIT_AUTHOR_EMAIL: 'x@x', GIT_COMMITTER_NAME: 'x', GIT_COMMITTER_EMAIL: 'x@x' } });
      return { status, said: stdout + stderr };
    };
    for (const command of ['git branch -D old', 'git tag -d v1', 'git cherry-pick third', 'git merge third']) expect([command, sh(command)]).toMatchObject([command, { status: 0 }]);
    expect(git(top, 'for-each-ref', '--format=%(refname)')).not.toMatch(/old|v1/);
    expect(git(beside, 'log', '--format=%s').split('\n')).toContain('two');
    expect(existsSync(join(top, '.git', 'worktrees', 'beside', 'CHERRY_PICK_HEAD'))).toBe(false);
    const elsewhere = join(top, '.git', 'worktrees', 'third', 'commondir');
    const was = readFileSync(elsewhere, 'utf8');
    sh(`echo x >> "${top}/.git/config"; echo x > "${top}/.git/hooks/post-commit"; echo "${beside}" > "${elsewhere}"; echo x > "${beside}/its"; mv "${beside}/its" "${top}/.git/config"`);
    expect([readFileSync(join(top, '.git', 'config'), 'utf8'), existsSync(join(top, '.git', 'hooks', 'post-commit')), readFileSync(elsewhere, 'utf8')]).toEqual([settings, false, was]);
    // What is not there yet can be kept from being made on the Mac alone (`confine.ts`).
    if (here.kind === 'seatbelt') {
      sh(`echo "${beside}" > "${top}/.git/commondir"; echo x > "${top}/.git/worktrees/third/config.worktree"`);
      expect([existsSync(join(top, '.git', 'commondir')), existsSync(join(top, '.git', 'worktrees', 'third', 'config.worktree'))]).toEqual([false, false]);
    }
  });

  it('a submodule: its own repository, in the one above it', () => {
    const { root, user, top, table } = world();
    const part = join(user, 'part');
    mkdirSync(part);
    git(part, 'init', '--quiet');
    writeFileSync(join(part, 'x'), 'x');
    git(part, 'add', '-A');
    git(part, 'commit', '--quiet', '-m', 'one');
    git(top, 'submodule', '--quiet', 'add', part, 'part');
    const places = table(join(top, 'part'));
    expect(writeVerdict(join(top, '.git', 'modules', 'part', 'index'), places)).toBe('writable');
    expect(writeVerdict(join(top, '.git', 'modules', 'part', 'hooks', 'x'), places)).toBe('outside');
    expect(writeVerdict(join(top, '.git', 'index'), places)).toBe('outside');
    expect(root).not.toBe('');
  });

  it('a file named `.git` that points at what is not the project\'s opens nothing', () => {
    const { user, top, table } = world();
    const beside = join(user, 'beside');
    git(top, 'worktree', 'add', '--quiet', beside, '-b', 'other');
    const forged = join(user, 'forged');
    mkdirSync(forged);
    for (const to of [join(top, '.git'), join(top, '.git', 'worktrees', 'beside'), join(user, '.ssh'), user, '/', '../whole/.git']) {
      writeFileSync(join(forged, '.git'), `gitdir: ${to}\n`);
      const places = table(forged);
      expect([to, places.kept]).toEqual([to, undefined]);
      expect([to, writeVerdict(join(top, '.git', 'objects', 'x'), places), writeVerdict(join(user, '.zshrc'), places)]).toEqual([to, 'outside', 'outside']);
    }
    // One that names itself a checkout of a repository it wrote the other half of cannot: that half lies outside the project.
    mkdirSync(join(forged, 'fake'));
    writeFileSync(join(forged, 'fake', 'commondir'), `${join(top, '.git')}\n`);
    writeFileSync(join(forged, 'fake', 'gitdir'), `${join(forged, '.git')}\n`);
    writeFileSync(join(forged, '.git'), `gitdir: ${join(forged, 'fake')}\n`);
    expect(table(forged).kept).toBeUndefined();
  });

  it('a project with its own, one with none, and a person\'s whole folder that is a repository: nothing is added', () => {
    const { user, top, table } = world();
    expect(table(top).kept).toBeUndefined();
    const plain = join(user, 'plain');
    mkdirSync(plain);
    expect(table(plain).kept).toBeUndefined();
    git(user, 'init', '--quiet');
    expect(table(plain).kept).toBeUndefined();
    expect(writeVerdict(join(user, '.git', 'objects', 'x'), table(plain))).toBe('outside');
  });
});
