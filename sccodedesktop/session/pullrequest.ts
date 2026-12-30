/**
 * Asking for a branch to be merged on the host its remote is at: through the host's own
 * command line tool where the person has it and is signed in, else by a page of the host's prepared for them to look at
 * and send. What it is filled with comes from the commits; the person changes it before it goes anywhere.
 */

import { homedir } from 'node:os';
import { isAbsolute } from 'node:path';

import { real } from '@sccode/hands';

import { LOOK, LOOK_ENV } from './gitlook.ts';
import type { Unknown } from './programs.ts';
import type { Ran, Repositories } from './repository.ts';

export interface RequestView {
  /** The branch it would be merged into, and those there are. */
  readonly base: string;
  readonly bases: readonly string[];
  /** How many commits it holds, and what is written of them. */
  readonly commits: number;
  readonly title: string;
  readonly body: string;
  /** How it is made: by the host's tool, on a page of the host's, or not at all (the remote is at no host). */
  readonly by: 'tool' | 'page' | 'none';
  readonly tool?: string;
  readonly host?: string;
}
export interface RequestForm {
  readonly remote: string;
  readonly base: string;
  readonly branch: string;
  readonly title: string;
  readonly body: string;
  /** An address the host wrote with the push. */
  readonly offered?: string;
}
export interface RequestMade {
  readonly ok: boolean;
  /** What the tool wrote. */
  readonly said: string;
  /** The request's own page, or the one prepared; with a refusal, one there is already. */
  readonly url?: string;
  readonly by: 'tool' | 'page';
  /** Not made: as for the acts on a repository (`NotDone`, `programs`). */
  readonly unknown?: Unknown;
}

export interface PullRequests {
  look(project: string, remote: string): Promise<RequestView>;
  open(project: string, form: RequestForm): Promise<RequestMade>;
}

export interface Site {
  readonly host: string;
  readonly path: string;
}
type What = Pick<RequestForm, 'base' | 'branch' | 'title' | 'body'>;
interface Kind {
  readonly at: RegExp;
  readonly page: (what: What) => string;
  readonly tool?: { readonly name: string; readonly create: (what: What) => readonly string[]; readonly input: boolean; /** What is added where the repository is not at hand; none: it cannot do without. */ readonly away?: (site: Site) => string };
}

const query = (fields: Readonly<Record<string, string>>): string => new URLSearchParams(Object.entries(fields).filter(([, value]) => value !== '')).toString();
const name = encodeURIComponent;
/** Hosts told by their name (a company's own is often named after its kind), each with its page for a new request. */
const KINDS: readonly Kind[] = [
  {
    at: /(^|\.)github\./,
    page: ({ base, branch, title, body }) => `/compare/${name(base)}...${name(branch)}?${query({ expand: '1', title, body })}`,
    // `--flag=value`: words that begin with a dash stay words.
    tool: { name: 'gh', create: ({ base, branch, title }) => ['pr', 'create', `--title=${title}`, '--body-file=-', `--base=${base}`, `--head=${branch}`], input: true, away: ({ host, path }) => `--repo=${host}/${path}` },
  },
  {
    at: /(^|\.)gitlab\./,
    page: ({ base, branch, title, body }) => `/-/merge_requests/new?${query({ 'merge_request[source_branch]': branch, 'merge_request[target_branch]': base, 'merge_request[title]': title, 'merge_request[description]': body })}`,
    tool: { name: 'glab', create: ({ base, branch, title, body }) => ['mr', 'create', `--title=${title}`, `--description=${body}`, `--target-branch=${base}`, `--source-branch=${branch}`, '--yes'], input: false },
  },
  { at: /(^|\.)bitbucket\./, page: ({ base, branch, title, body }) => `/pull-requests/new?${query({ source: branch, dest: base, title, description: body })}` },
  { at: /(^|\.)(gitee|codeberg|gitea|forgejo)\./, page: ({ base, branch }) => `/compare/${name(base)}...${name(branch)}` },
];
const kindOf = (site: Site): Kind | undefined => KINDS.find(({ at }) => at.test(site.host));
/** The command line tool there is for this host, by its name. */
export const toolOf = (site: Site): string | undefined => kindOf(site)?.tool?.name;

/** The names some hosts have for ssh alone, where its usual port is shut: there are no pages at those. */
const FOR_SSH: ReadonlyMap<string, string> = new Map([['ssh.github.com', 'github.com'], ['altssh.gitlab.com', 'gitlab.com'], ['altssh.bitbucket.org', 'bitbucket.org']]);
const hostNamed = (host: string): string => FOR_SSH.get(host.toLowerCase()) ?? host.toLowerCase();

/** The host and the repository there that a remote's address names; undefined when it is on no host. */
export function siteOf(address: string): Site | undefined {
  // `git@host:team/app.git`: a letter alone before the colon is a disk.
  const short = /^(?:[^@/\\]+@)?([^:/\\]{2,}):(?!\/\/)([^\\]+)$/.exec(address);
  const long = /^(?:https?|ssh|git):\/\/(?:[^@/]+@)?([^:/]+)(?::\d+)?\/(.+)$/.exec(address);
  const [, host, path] = long ?? short ?? [];
  if (host === undefined || path === undefined) return undefined;
  return { host: hostNamed(host), path: path.replace(/^\/+|\/+$/g, '').replace(/\.git$/, '') };
}

/** An address longer than this is refused by some browsers and hosts. */
const LONGEST = 7500;
export function pageFor(site: Site, what: What, offered?: string): string | undefined {
  const at = `https://${site.host}/${site.path}`;
  const kind = kindOf(site);
  if (kind === undefined) return offered ?? at;
  let { body } = what;
  for (;;) {
    const page = `${at}${kind.page({ ...what, body })}`;
    if (page.length <= LONGEST || body === '') return page;
    body = body.slice(0, Math.floor(body.length * Math.min(0.9, LONGEST / page.length)));
  }
}

const lines = (ran: Ran): string[] => ran.out.toString('utf8').split('\n').map((line) => line.trim()).filter((line) => line !== '');
const LOOK_MS = 15_000;
const SSH_MS = 5_000;
/** An address reached by ssh, at a name that is no host's: one word, or an end no name on the web has (`github.com-work`). */
const OWN_NAME = /^(?:ssh:\/\/|(?!\w+:\/\/))(?:[^@/\\]+@)?([a-z\d][\w-]*|[a-z\d][\w.-]*\.(?!xn--)\w+[-_][\w-]*)[:/]/i;

/** What looks at a project's remotes: its folder, git asked without running what the repository names, and where a remote is. */
export function remotesOf(repository: Pick<Repositories, 'run'>): { placeOf(project: string): string; git(root: string, args: readonly string[]): Promise<Ran>; siteFor(root: string, remote: string): Promise<Site | undefined> } {
  const git = (root: string, args: readonly string[]): Promise<Ran> => repository.run(root, 'git', [...LOOK, ...args], { env: LOOK_ENV, timeout: LOOK_MS });
  return {
    git,
    placeOf(project) {
      if (!isAbsolute(project)) throw new Error(`${project} is not a project folder`);
      return real(project);
    },
    // The address as it is written, not as git's settings turn it: those name how to reach the host, not the host.
    async siteFor(root, remote) {
      const address = lines(await git(root, ['config', '--get', `remote.${remote}.pushurl`]))[0] ?? lines(await git(root, ['config', '--get', `remote.${remote}.url`]))[0] ?? '';
      const site = siteOf(address);
      const own = OWN_NAME.exec(address)?.[1];
      if (site === undefined || own === undefined) return site;
      // A name given in the person's settings for ssh (one for each account, mostly): ssh says where it leads, and connects to nothing.
      const ran = await repository.run(root, 'ssh', ['-G', own], { timeout: SSH_MS });
      const host = lines(ran).map((line) => /^hostname ([\w.-]+)$/.exec(line)?.[1]).find((found) => found !== undefined);
      return ran.code !== 0 || host === undefined ? site : { ...site, host: hostNamed(host) };
    },
  };
}

/** `isAway`: whether a project lies on another computer than the tools do. */
export function pullRequests(repository: Pick<Repositories, 'run'>, isAway: (project: string) => boolean = () => false): PullRequests {
  const { placeOf, git, siteFor } = remotesOf(repository);
  /** The tool of this host, when it is on this computer and signed in there. */
  const toolFor = async (site: Site, project: string): Promise<NonNullable<Kind['tool']> | undefined> => {
    const tool = kindOf(site)?.tool;
    if (tool === undefined || (isAway(project) && tool.away === undefined)) return undefined;
    // Nothing of the project is asked, so not from in there.
    const signed = await repository.run(homedir(), tool.name, ['auth', 'status', '--hostname', site.host], { env: QUIET, timeout: LOOK_MS });
    return signed.code === 0 ? tool : undefined;
  };

  return {
    async look(project, remote) {
      const root = placeOf(project);
      const [site, head, refs, own] = await Promise.all([
        siteFor(root, remote),
        git(root, ['symbolic-ref', '--quiet', '--short', `refs/remotes/${remote}/HEAD`]).then((ran) => lines(ran)[0]?.slice(remote.length + 1)),
        git(root, ['for-each-ref', '--sort=-committerdate', '--count=200', '--format=%(symref)%00%(refname:lstrip=3)', `refs/remotes/${remote}`]).then((ran) => ran.out.toString('utf8').split('\n').flatMap((line) => (line.startsWith('\0') ? [line.slice(1)] : []))),
        git(root, ['branch', '--show-current']).then((ran) => lines(ran)[0]),
      ]);
      const bases = refs.filter((branch) => branch !== own);
      const base = [head, 'main', 'master', 'develop'].find((branch) => branch !== undefined && bases.includes(branch)) ?? bases[0] ?? '';
      const commits = base === '' ? [] : (await git(root, ['log', '-z', '--reverse', '-200', '--no-merges', '--format=%s%n%b', `refs/remotes/${remote}/${base}..HEAD`, '--'])).out.toString('utf8').split('\0').filter((one) => one.trim() !== '');
      const [subject = '', ...rest] = (commits[0] ?? '').split('\n');
      const written = commits.length === 1 ? { title: subject, body: rest.join('\n').trim() } : { title: '', body: commits.map((one) => `- ${one.split('\n')[0]!}`).join('\n') };
      const tool = site === undefined ? undefined : await toolFor(site, project);
      // `main` first of those offered: where most of them go.
      return { base, bases: base === '' ? [] : [base, ...bases.filter((branch) => branch !== base)], commits: commits.length, ...written, by: site === undefined ? 'none' : tool === undefined ? 'page' : 'tool', ...(tool === undefined ? {} : { tool: tool.name }), ...(site === undefined ? {} : { host: site.host }) };
    },

    async open(project, form) {
      const root = placeOf(project);
      const site = await siteFor(root, form.remote);
      if (site === undefined) throw new Error(`the remote ${form.remote} is at no host`);
      const tool = await toolFor(site, project);
      if (tool === undefined) {
        const url = pageFor(site, form, form.offered);
        return { ok: true, said: '', by: 'page', ...(url === undefined ? {} : { url }) };
      }
      const ran = await repository.run(root, tool.name, [...tool.create(form), ...(isAway(project) ? [tool.away!(site)] : [])], { env: QUIET, timeout: 120_000, ...(tool.input ? { input: form.body } : {}) });
      const url = (ran.said.match(/https?:\/\/[^\s"')]+/g) ?? []).at(-1);
      return { ok: ran.code === 0, said: ran.said, by: 'tool', ...(url === undefined ? {} : { url }) };
    },
  };
}

/** No questions asked and no news of its own: there is no terminal to answer on. */
export const QUIET = { GH_PROMPT_DISABLED: '1', GH_NO_UPDATE_NOTIFIER: '1', GLAB_CHECK_UPDATE: 'false', NO_COLOR: '1', NO_PROMPT: '1' };
