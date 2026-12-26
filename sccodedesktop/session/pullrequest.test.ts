/** A request to merge a branch: what it is filled with, the host's own tool when it is there and signed in, else a page of the host's prepared. */

import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { delimiter, join } from 'node:path';

import { afterAll, describe, expect, it } from 'vitest';

import { real } from '@sccode/hands';

import { pageFor, pullRequests, siteOf } from './pullrequest.ts';
import { repositories, type StandInFor } from './repository.ts';
import { gitFolders, programOf, slashes } from './testing.ts';

const made: string[] = [];
afterAll(() => {
  for (const dir of made) rmSync(dir, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 });
});

function setup(tool?: { readonly signedIn: boolean; readonly fails?: string }, ssh?: StandInFor) {
  const root = real(mkdtempSync(join(tmpdir(), 'sccode-request-')));
  made.push(root);
  const bin = join(root, 'bin');
  mkdirSync(bin);
  writeFileSync(join(root, 'gitconfig'), `[user]\n\tname = Person\n\temail = person@example.invalid\n[init]\n\tdefaultBranch = main\n[url "${slashes(root)}/"]\n\tinsteadOf = https://github.example.com/team/\n`);
  let stands = {};
  if (tool !== undefined) {
    stands = programOf(
      bin,
      'gh',
      `const { appendFileSync, readFileSync, writeFileSync } = require('node:fs');
      const { join } = require('node:path');
      const { signedIn, fails } = ${JSON.stringify(tool)};
      appendFileSync(join(__dirname, 'asked'), said.join(' ') + '\\n');
      if (said[0] === 'auth') process.exit(signedIn ? 0 : 1);
      writeFileSync(join(__dirname, 'body'), readFileSync(0));
      if (fails === undefined) console.log('https://github.example.com/team/app/pull/7');
      else console.error(fails);
      process.exit(fails === undefined ? 0 : 1);`,
    ).env;
  }
  // Only what these need, and not a tool of whoever runs the tests.
  const env = { PATH: [bin, ...gitFolders(root)].join(delimiter), HOME: root, GIT_CONFIG_NOSYSTEM: '1', GIT_CONFIG_GLOBAL: join(root, 'gitconfig'), ...stands };
  const project = join(root, 'project');
  mkdirSync(project);
  const git = (...args: string[]): string => execFileSync('git', args, { cwd: project, env, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }).trimEnd();
  execFileSync('git', ['init', '-q', '--bare', join(root, 'app.git')], { env });
  git('init', '-q');
  const commit = (message: string): string => (writeFileSync(join(project, 'a.txt'), message), git('add', '-A'), git('commit', '-qm', message));
  commit('start');
  git('remote', 'add', 'origin', 'https://github.example.com/team/app.git');
  git('push', '-q', '-u', 'origin', 'main');
  git('switch', '-qc', 'fix/超时');
  const repository = repositories({ env: async () => env, ...(ssh === undefined ? {} : { tools: { ssh } }) });
  const asked = (): string => (existsSync(join(root, 'asked')) ? readFileSync(join(root, 'asked'), 'utf8') : '');
  return { root, project, git, commit, asked, body: () => readFileSync(join(root, 'body'), 'utf8'), requests: pullRequests(repository) };
}

describe('where a repository lives, from its address', () => {
  it('in each way git writes one; a folder of this computer is nowhere', () => {
    expect(siteOf('git@github.com:team/app.git')).toEqual({ host: 'github.com', path: 'team/app' });
    expect(siteOf('ssh://git@code.example.com:2222/team/sub/app.git')).toEqual({ host: 'code.example.com', path: 'team/sub/app' });
    expect(siteOf('https://person:secret@gitlab.example.com/team/app/')).toEqual({ host: 'gitlab.example.com', path: 'team/app' });
    for (const none of ['/srv/app.git', '../app.git', 'C:\\work\\app', 'file:///srv/app.git']) expect(siteOf(none)).toBeUndefined();
  });

  it('the name a host has for ssh alone is not where its pages are', () => {
    expect(siteOf('ssh://git@ssh.github.com:443/team/app.git')).toEqual({ host: 'github.com', path: 'team/app' });
    expect(siteOf('ssh://git@altssh.gitlab.com:443/team/app.git')).toEqual({ host: 'gitlab.com', path: 'team/app' });
    expect(siteOf('git@altssh.bitbucket.org:team/app.git')).toEqual({ host: 'bitbucket.org', path: 'team/app' });
  });

  it('the page each kind of host has for one, filled in', () => {
    const what = { base: 'main', branch: 'fix/超时', title: 'A & B', body: 'Why?\n' };
    expect(pageFor({ host: 'github.com', path: 'team/app' }, what)).toBe('https://github.com/team/app/compare/main...fix%2F%E8%B6%85%E6%97%B6?expand=1&title=A+%26+B&body=Why%3F%0A');
    expect(pageFor({ host: 'gitlab.example.com', path: 'team/app' }, what)).toContain('/team/app/-/merge_requests/new?merge_request%5Bsource_branch%5D=fix%2F%E8%B6%85%E6%97%B6&merge_request%5Btarget_branch%5D=main&merge_request%5Btitle%5D=A+%26+B');
    // A host of a kind that is not known: the page it wrote with the push, else the repository's own.
    expect(pageFor({ host: 'code.example.com', path: 'team/app' }, what)).toBe('https://code.example.com/team/app');
    expect(pageFor({ host: 'code.example.com', path: 'team/app' }, what, 'https://code.example.com/team/app/pulls/new/fix')).toBe('https://code.example.com/team/app/pulls/new/fix');
    // Longer than an address may be: the body is cut, never the rest.
    expect(pageFor({ host: 'github.com', path: 'team/app' }, { ...what, body: '字'.repeat(9000) })!.length).toBeLessThan(8000);
  });
});

describe('a request to merge', () => {
  it('filled from its commits: one gives its own words, several a list; into the branch the remote begins with', async () => {
    const { project, commit, git, requests } = setup();
    commit('Time out after 5 s\n\nThe upstream may never answer.');
    git('push', '-q', 'origin', 'HEAD');
    expect(await requests.look(project, 'origin')).toMatchObject({ base: 'main', bases: ['main'], title: 'Time out after 5 s', body: 'The upstream may never answer.', commits: 1, by: 'page' });
    commit('Try once more');
    git('push', '-q', 'origin', 'HEAD:release');
    git('fetch', '-q');
    expect(await requests.look(project, 'origin')).toMatchObject({ bases: ['main', 'release'], title: '', body: '- Time out after 5 s\n- Try once more', commits: 2 });
  });

  it('by the host\'s own tool where it is signed in: what the person wrote, word for word; its address comes back', async () => {
    const { project, commit, git, asked, body, requests } = setup({ signedIn: true });
    commit('One');
    git('push', '-q', 'origin', 'HEAD');
    expect(await requests.look(project, 'origin')).toMatchObject({ by: 'tool', tool: 'gh' });
    const did = await requests.open(project, { remote: 'origin', base: 'main', branch: 'fix/超时', title: '--web $(x)', body: 'Line "one"\nline two' });
    expect(did).toEqual({ ok: true, said: expect.any(String) as unknown, url: 'https://github.example.com/team/app/pull/7', by: 'tool' });
    expect(asked().split('\n')).toContain('pr create --title=--web $(x) --body-file=- --base=main --head=fix/超时');
    expect(body()).toBe('Line "one"\nline two');
  });

  it('one there is already: its address, and that the tool refused', async () => {
    const { project, commit, git, requests } = setup({ signedIn: true, fails: 'a pull request for branch "x" already exists: https://github.example.com/team/app/pull/3' });
    commit('One');
    git('push', '-q', 'origin', 'HEAD');
    expect(await requests.open(project, { remote: 'origin', base: 'main', branch: 'fix/超时', title: 'One', body: '' })).toMatchObject({ ok: false, by: 'tool', url: 'https://github.example.com/team/app/pull/3', said: expect.stringContaining('already exists') as unknown });
  });

  it('a tool that is not signed in is not used: a page is prepared, for the person to send', async () => {
    const { project, commit, git, asked, requests } = setup({ signedIn: false });
    commit('One');
    git('push', '-q', 'origin', 'HEAD');
    expect(await requests.look(project, 'origin')).toMatchObject({ by: 'page' });
    expect(await requests.open(project, { remote: 'origin', base: 'main', branch: 'fix/超时', title: 'One', body: '' })).toMatchObject({ ok: true, by: 'page', url: expect.stringContaining('https://github.example.com/team/app/compare/main...') as unknown });
    expect(asked()).not.toContain('pr create');
  });

  it('a remote by a name of the person’s own ssh settings: the host those lead to', async () => {
    const asked: string[] = [];
    const leads: Readonly<Record<string, string>> = { 'GitHub-Work': 'github.com', 'github.com-home': 'ssh.github.com', forge: 'forge' };
    const { project, git, requests } = setup(undefined, async (args) => {
      asked.push(args.join(' '));
      const host = leads[args[1] ?? ''];
      return host === undefined ? { code: 255 } : { code: 0, out: `host ${args[1]!}\r\nuser git\r\nhostname ${host}\r\nport 22\r\n` };
    });
    const hostOf = async (address: string): Promise<string | undefined> => {
      git('remote', 'set-url', 'origin', address);
      return (await requests.look(project, 'origin')).host;
    };
    expect(await hostOf('git@GitHub-Work:team/app.git')).toBe('github.com');
    expect(await hostOf('ssh://git@github.com-home/team/app.git')).toBe('github.com');
    expect(await requests.open(project, { remote: 'origin', base: 'main', branch: 'fix', title: 'One', body: '' })).toMatchObject({ by: 'page', url: 'https://github.com/team/app/compare/main...fix?expand=1&title=One' });
    // Named in no settings, or ssh is not there: as it is written.
    expect(await hostOf('forge:team/app.git')).toBe('forge');
    expect(await hostOf('git@elsewhere:team/app.git')).toBe('elsewhere');
    expect(asked).toEqual(['-G GitHub-Work', '-G github.com-home', '-G github.com-home', '-G forge', '-G elsewhere']);
    // A whole name is the host's own, as is one that is not reached by ssh; one that begins with a dash would be read as a setting.
    expect([await hostOf('git@code.example.com:team/app.git'), await hostOf('https://forge/team/app.git'), await hostOf('git@-oProxyCommand=x:team/app.git')]).toEqual(['code.example.com', 'forge', '-oproxycommand=x']);
    expect(asked).toHaveLength(5);
  });

  it('a remote that is a folder has no pages', async () => {
    const { root, project, git, requests } = setup();
    git('remote', 'add', 'here', join(root, 'app.git'));
    git('fetch', '-q', 'here');
    expect(await requests.look(project, 'here')).toMatchObject({ by: 'none' });
  });
});
