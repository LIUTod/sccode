/** What is not lost with a file though no snapshot holds it: committed as it is, or written by the session itself. */

import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, relative, sep } from 'node:path';

import { afterAll, describe, expect, it } from 'vitest';

import { hashOf, real, type Asking, type Confinement } from '@sccode/hands';
import type { Change, Line } from '@sccode/home/format';
import { openHome } from '@sccode/home/store';
import type { Answer } from '@sccode/kernel';

import { repositories } from './repository.ts';
import { APP_SEED, openSession, type Session } from './session.ts';
import { openSnapshots } from './snapshot.ts';
import { notCommitted, writtenHere } from './standby.ts';
import { posixShell } from './testing.ts';

const made: string[] = [];
const open: Session[] = [];
afterAll(async () => {
  for (const session of open) await session.close();
  for (const dir of made) rmSync(dir, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 });
});
function folder(): string {
  const root = real(mkdtempSync(join(tmpdir(), 'sccode-standby-')));
  made.push(root);
  return root;
}
const git = (cwd: string, ...args: string[]): string => execFileSync('git', ['-c', 'user.name=x', '-c', 'user.email=x@x', ...args], { cwd, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] });
/** A repository with a commit, and files in every state. */
function repository(root = folder()) {
  const project = join(root, 'project');
  const write = (path: string, text = 'x'): void => {
    mkdirSync(join(project, path, '..'), { recursive: true });
    writeFileSync(join(project, path), text);
  };
  for (const path of ['src/a.ts', 'src/b.ts', 'lib/c.ts', 'build/kept.txt', 'told/not-to-look.ts']) write(path);
  write('.gitignore', 'out/\n.env\n');
  git(project, 'init', '--quiet');
  git(project, 'add', '-A');
  git(project, 'commit', '--quiet', '-m', 'one');
  return { root, project, write };
}

describe('what the project\'s own repository holds', () => {
  it('a file in a commit as it is; not one changed, new, ignored, or in a repository of its own', async () => {
    const { project, write } = repository();
    const { run } = repositories({ env: async () => process.env });
    const lost = async (...paths: string[]) => (await notCommitted(run, project, paths.map((path) => join(project, path))))?.map((one) => [relative(project, one.path).split(sep).join('/'), one.why, one.own === true]);
    expect(await lost('src/a.ts', 'src', 'build')).toEqual([]);
    write('src/a.ts', 'changed');
    write('src/new.ts');
    write('out/x');
    write('.env');
    expect(await lost('src/a.ts')).toEqual([['src/a.ts', 'not-kept', true]]);
    expect(await lost('src/b.ts')).toEqual([]);
    expect(await lost('src')).toEqual([['src/a.ts', 'not-kept', true], ['src/new.ts', 'not-kept', true]]);
    // Which of them git has as it was, and which it was never told of.
    expect((await notCommitted(run, project, [join(project, 'src')]))!.map(({ changed }) => changed)).toEqual([true, undefined]);
    expect(await lost('out', '.env')).toEqual([['out', 'ignored', false], ['.env', 'ignored', false]]);
    // Added, never committed: no commit has it.
    write('lib/added.ts');
    git(project, 'add', 'lib/added.ts');
    expect(await lost('lib')).toEqual([['lib/added.ts', 'not-kept', true]]);
    // Git was told not to look at its changes: it cannot say.
    git(project, 'update-index', '--skip-worktree', 'told/not-to-look.ts');
    write('told/not-to-look.ts', 'changed');
    expect(await lost('told')).toEqual([['told/not-to-look.ts', 'not-kept', true]]);
    mkdirSync(join(project, 'other'));
    git(join(project, 'other'), 'init', '--quiet');
    write('other/x');
    expect(await lost('other')).toEqual([['other', 'not-kept', true]]);
    mkdirSync(join(project, 'nothing'));
    expect(await lost('nothing')).toEqual([]);
  });

  it('a file where a folder was is in no commit; what is beside it still is', async () => {
    const { project } = repository();
    const { run } = repositories({ env: async () => process.env });
    rmSync(join(project, 'src'), { recursive: true });
    writeFileSync(join(project, 'src'), 'new');
    expect(await notCommitted(run, project, [join(project, 'src'), join(project, 'lib/c.ts')])).toEqual([{ path: join(project, 'src'), why: 'not-kept', own: true }]);
  });

  it('a name with signs git reads as a pattern, and a project that is a folder in the repository', async () => {
    const { project, write } = repository();
    const { run } = repositories({ env: async () => process.env });
    write('src/[id] 页.ts');
    write('src/i.ts', 'new');
    expect(await notCommitted(run, project, [join(project, 'src/[id] 页.ts')])).toMatchObject([{ own: true }]);
    git(project, 'add', 'src/[id] 页.ts');
    git(project, 'commit', '--quiet', '-m', 'two');
    expect(await notCommitted(run, project, [join(project, 'src/[id] 页.ts')])).toEqual([]);
    expect(await notCommitted(run, join(project, 'src'), [join(project, 'src', 'b.ts')])).toEqual([]);
    expect(await notCommitted(run, join(project, 'src'), [join(project, 'src', 'i.ts')])).toMatchObject([{ own: true }]);
  });

  it('no repository: it does not say', async () => {
    const root = folder();
    writeFileSync(join(root, 'a'), 'x');
    expect(await notCommitted(repositories({ env: async () => process.env }).run, root, [join(root, 'a')])).toBeUndefined();
  });
});

describe('what the session wrote itself', () => {
  const at = (path: string, before: string | undefined, after: string | undefined): Change => ({ path, ...(before === undefined ? {} : { before: `files/${hashOf(before)}` }), ...(after === undefined ? {} : { after: `files/${hashOf(after)}` }) });
  const results = (...changes: Change[]): Line[] => changes.map((change) => ({ kind: 'result', changed: [change] }) as unknown as Line);

  it('a new file of its own as it left it, and a folder of nothing else; not one that was there, or was changed since', () => {
    const root = folder();
    const file = (path: string, text: string): string => {
      mkdirSync(join(root, path, '..'), { recursive: true });
      writeFileSync(join(root, path), text);
      return join(root, path);
    };
    const mine = file('mine/a.ts', 'two');
    const theirs = file('theirs.ts', 'after');
    const touched = file('touched.ts', 'by the person');
    const is = writtenHere(results(at(mine, undefined, 'one'), at(mine, 'one', 'two'), at(theirs, 'before', 'after'), at(touched, undefined, 'mine')));
    expect([mine, join(root, 'mine'), theirs, touched, join(root, 'gone')].map(is)).toEqual([true, true, false, false, false]);
    file('mine/b.ts', 'not said of');
    expect(is(join(root, 'mine'))).toBe(false);
    // The person changed it in between, and the session's hand then wrote over that.
    expect(writtenHere(results(at(mine, undefined, 'one'), at(mine, 'by the person', 'two')))(mine)).toBe(false);
    expect(writtenHere([...results(at(mine, undefined, 'two')), { kind: 'edit', changed: [at(mine, 'two', 'two')] } as unknown as Line])(mine)).toBe(false);
  });
});

describe('a session without snapshots', () => {
  const shutIn: Confinement = { kind: 'none', working: true, wrap: (argv) => [...argv] };
  it('asks before deleting what is held nowhere, and not for what the repository or the session itself has', async () => {
    const { root, project, write } = repository();
    write('src/new.ts');
    write('.env');
    const asked: Asking[] = [];
    let command = '';
    let turns = 0;
    const session = openSession({
      home: openHome(join(root, '.sccode'), APP_SEED), project, confinement: shutIn, shell: posixShell, env: process.env, timeZone: 'UTC', mode: 'ask',
      model: {
        ask: async (): Promise<Answer> =>
          (turns += 1) % 2 === 1
            ? { said: [], calls: [command === 'write' ? { tool: 'write', args: { path: 'notes/mine.md', content: 'mine\n' } } : { tool: 'shell', args: { command } }], cost: {}, finish: 'calls' }
            : { said: [{ type: 'text', text: 'Done.' }], calls: [], cost: {}, finish: 'end' },
      },
      snapshots: { ...openSnapshots(join(root, 'store'), project), take: async () => undefined },
      ask: async (question) => (asked.push(question), false),
    });
    open.push(session);
    const run = async (line: string): Promise<unknown> => {
      command = line;
      const before = asked.length;
      await session.send('go');
      return asked.slice(before).map((one) => one.dangers?.map(({ kind, what }) => [kind, ...what]));
    };
    expect(await run('rm lib/c.ts')).toEqual([]);
    expect(await run('write')).toEqual([]);
    expect(await run('rm notes/mine.md')).toEqual([]);
    expect(await run('rm src/new.ts')).toEqual([[['delete', 'src/new.ts']]]);
    expect(await run('rm -rf src')).toEqual([[['delete', 'src/new.ts']]]);
    expect(await run('rm .env')).toEqual([[['delete', '.env']]]);
    // Tracked, though named as build output is: in a commit as it is.
    expect(await run('rm -rf build')).toEqual([]);
    write('build/by-hand.txt');
    expect(await run('rm -rf build')).toEqual([[['delete', 'build/by-hand.txt']]]);
  });
});
