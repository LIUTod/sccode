/**
 * What two kinds of hosts are asked of a request to merge, and what their answers come to: the same facts from both.
 * Asked by the host's own command line tool, which knows the person's sign-in; what it answers may lack anything.
 */

import { stripVTControlCharacters } from 'node:util';

import type { Site } from './pullrequest.ts';

export interface CheckView {
  readonly name: string;
  /** `stopped`: ended by someone before it was done. */
  readonly state: 'running' | 'passed' | 'failed' | 'stopped' | 'skipped';
  /** Failing, it does not hold the request up. */
  readonly allowed?: true;
  readonly url?: string;
}
export interface SaidThere {
  readonly id: string;
  readonly by: string;
  readonly words: string;
  readonly at: string;
  /** Written by the account that reads it. */
  readonly mine?: true;
}
/** A comment with what was answered to it, not settled; on a line of a file, or on the request as a whole. */
export interface TalkView {
  readonly path?: string;
  readonly line?: number;
  /** The lines it is on changed since. */
  readonly past?: true;
  readonly url?: string;
  readonly said: readonly SaidThere[];
}
export interface RequestNow {
  readonly number: number;
  readonly url: string;
  readonly title: string;
  readonly state: 'open' | 'merged' | 'closed';
  readonly draft?: true;
  /** The commit the checks are of. */
  readonly commit: string;
  /** Each once, as it last ran; none when they could not be read. */
  readonly checks?: readonly CheckView[];
  /** Checks there are beyond those listed. */
  readonly more?: number;
  /** The one written on last, last. */
  readonly talks: readonly TalkView[];
  /** When this was read. */
  readonly at: string;
}
/** Why it could not be read. `host`: this kind of host cannot be asked from here; `tool`: its tool is not on this computer. */
export interface NotRead {
  readonly why: 'host' | 'tool' | 'signed-out' | 'network' | 'rights' | 'limit' | 'other';
  readonly host: string;
  readonly tool?: string;
  /** What the tool wrote. */
  readonly said: string;
}
/** The host refused, or could not be asked. */
export class Unread extends Error {
  readonly reason: NotRead;
  constructor(reason: NotRead) {
    super(reason.said);
    this.reason = reason;
  }
}
/** Asking a host, by its tool. What it throws is an `Unread`. */
export interface Asking {
  readonly site: Site;
  readonly tool: string;
  /** What is at an address of its interface; with `question`, what it answers to that. `unread`: a part of the question it did not answer, and why. */
  json<T>(address: string, question?: object): Promise<{ readonly value: Maybe<T>; readonly unread?: NotRead }>;
}
/** A check, with what it said of itself and the number its log is kept by. */
export interface Check extends CheckView {
  readonly told?: string;
  readonly log?: string;
}
export interface Read extends Omit<RequestNow, 'at' | 'checks'> {
  readonly checks?: readonly Check[];
  readonly unread?: NotRead;
}
/** Where a request is: its repository there, and its number. */
export interface Found {
  readonly path: string;
  readonly number: number;
}
export interface Way {
  /** The request of this branch that is open; one that is over, only when the branch still stands at `head`, where it ended. */
  find(ask: Asking, branch: string, head: string | undefined): Promise<Found | undefined>;
  read(ask: Asking, found: Found): Promise<Read>;
  /** The address of a check's log. */
  logAt(found: Found, log: string): string;
}

type Maybe<T> = T | null | undefined;

/** The first `most` of a text, not ending between the two halves of a character outside the basic plane. */
export const startOf = (text: string, most: number): string => text.slice(0, (text.charCodeAt(most - 1) & 0xfc00) === 0xd800 ? most - 1 : most);
/** Words for one line: of a name, or a title. */
export const oneLine = (text: string, most = 200): string => {
  const line = stripVTControlCharacters(text).replace(/\s+/g, ' ').trim();
  return line.length <= most ? line : `${startOf(line, most - 1)}…`;
};
/** What a page of the host's shows of it: a comment in HTML stands there for nobody to see. */
const shown = (body: Maybe<string>): string => (body ?? '').replace(/<!--[\s\S]*?(?:-->|$)/g, '').replace(/\r\n/g, '\n').trim();
const linkOf = (url: Maybe<string>): { readonly url?: string } => (url != null && /^https?:\/\/[^\s"'<>]+$/.test(url) ? { url } : {});
/** Those with something others wrote; the one written on last, last. */
const inOrder = (talks: readonly (TalkView | undefined)[]): TalkView[] =>
  talks
    .filter((talk) => talk !== undefined)
    .filter((talk) => talk.said.some((one) => one.mine !== true))
    .sort((a, b) => a.said.at(-1)!.at.localeCompare(b.said.at(-1)!.at));
const nothing = (ask: Asking): NotRead => ({ why: 'other', host: ask.site.host, tool: ask.tool, said: '' });

// ---------- the one asked by `gh`

interface List<T> {
  readonly totalCount?: number;
  readonly nodes?: Maybe<readonly Maybe<T>[]>;
}
const nodes = <T>(list: Maybe<List<T>>): T[] => (list?.nodes ?? []).filter((one): one is NonNullable<typeof one> => one != null) as T[];
interface HubRequest {
  readonly number: number;
  readonly state: string;
  readonly headRefOid: string;
  readonly headRepositoryOwner?: Maybe<{ readonly login: string }>;
}
interface HubFound {
  readonly data?: Maybe<{
    readonly repository?: Maybe<{
      readonly pullRequests?: Maybe<List<HubRequest>>;
      readonly parent?: Maybe<{ readonly name: string; readonly owner: { readonly login: string }; readonly pullRequests?: Maybe<List<HubRequest>> }>;
    }>;
  }>;
}
interface HubCheck {
  readonly __typename: string;
  readonly name?: string;
  readonly status?: string;
  readonly conclusion?: Maybe<string>;
  readonly databaseId?: Maybe<number>;
  readonly startedAt?: Maybe<string>;
  readonly detailsUrl?: Maybe<string>;
  readonly title?: Maybe<string>;
  readonly summary?: Maybe<string>;
  readonly checkSuite?: Maybe<{ readonly app?: Maybe<{ readonly slug: string }>; readonly workflowRun?: Maybe<{ readonly event: string; readonly workflow?: Maybe<{ readonly name: string }> }> }>;
  /** Of the older kind, set by a service from outside. */
  readonly context?: string;
  readonly state?: string;
  readonly targetUrl?: Maybe<string>;
  readonly description?: Maybe<string>;
  readonly createdAt?: Maybe<string>;
}
interface HubWritten {
  readonly id: string;
  readonly author?: Maybe<{ readonly login: string }>;
  readonly body?: Maybe<string>;
  readonly createdAt?: Maybe<string>;
  readonly submittedAt?: Maybe<string>;
  readonly url?: Maybe<string>;
  readonly viewerDidAuthor?: boolean;
  readonly isMinimized?: boolean;
}
interface HubThread {
  readonly isResolved: boolean;
  readonly isOutdated: boolean;
  readonly path: string;
  readonly line?: Maybe<number>;
  readonly originalLine?: Maybe<number>;
  readonly comments?: Maybe<List<HubWritten>>;
}
interface HubRead {
  readonly data?: Maybe<{
    readonly repository?: Maybe<{
      readonly pullRequest?: Maybe<{
        readonly title: string;
        readonly state: string;
        readonly isDraft: boolean;
        readonly headRefOid: string;
        readonly commits?: Maybe<List<{ readonly commit: { readonly statusCheckRollup?: Maybe<{ readonly contexts?: Maybe<List<HubCheck>> }> } }>>;
        readonly comments?: Maybe<List<HubWritten>>;
        readonly reviews?: Maybe<List<HubWritten>>;
        readonly reviewThreads?: Maybe<List<HubThread>>;
      }>;
    }>;
  }>;
  readonly errors?: Maybe<readonly { readonly path?: Maybe<readonly (string | number)[]> }[]>;
}

const BRANCHS = `pullRequests(headRefName: $branch, first: 20, orderBy: { field: CREATED_AT, direction: DESC }) { nodes { number state headRefOid headRepositoryOwner { login } } }`;
const FIND = `query($owner: String!, $name: String!, $branch: String!) { repository(owner: $owner, name: $name) { ${BRANCHS} parent { name owner { login } ${BRANCHS} } } }`;
const WRITTEN = 'id author { login } body createdAt url viewerDidAuthor isMinimized';
const READ = `query($owner: String!, $name: String!, $number: Int!) { repository(owner: $owner, name: $name) { pullRequest(number: $number) {
  title state isDraft headRefOid
  commits(last: 1) { nodes { commit { statusCheckRollup { contexts(first: 100) { totalCount nodes {
    __typename
    ... on CheckRun { name status conclusion databaseId startedAt detailsUrl title summary checkSuite { app { slug } workflowRun { event workflow { name } } } }
    ... on StatusContext { context state targetUrl description createdAt }
  } } } } } }
  comments(last: 50) { nodes { ${WRITTEN} } }
  reviews(last: 50) { nodes { ${WRITTEN} submittedAt } }
  reviewThreads(last: 100) { nodes { isResolved isOutdated path line originalLine comments(last: 20) { nodes { ${WRITTEN} } } } }
} } }`;

interface HubRun {
  readonly check: Check;
  /** The same in all its runs. */
  readonly key: string;
  readonly when: string;
  /** What it ran for. */
  readonly event?: string | undefined;
}
function hubRun(one: HubCheck): HubRun {
  if (one.__typename !== 'CheckRun') {
    const state = one.state === 'SUCCESS' ? 'passed' : one.state === 'FAILURE' || one.state === 'ERROR' ? 'failed' : 'running';
    return { key: `status ${one.context ?? ''}`, when: one.createdAt ?? '', check: { name: oneLine(one.context ?? ''), state, ...linkOf(one.targetUrl), told: shown(one.description) } };
  }
  const app = one.checkSuite?.app?.slug;
  const workflow = one.checkSuite?.workflowRun?.workflow?.name;
  const event = one.checkSuite?.workflowRun?.event;
  const state =
    one.status !== 'COMPLETED' || one.conclusion === 'STALE' ? 'running'
    : one.conclusion === 'SUCCESS' ? 'passed'
    : one.conclusion === 'SKIPPED' || one.conclusion === 'NEUTRAL' ? 'skipped'
    : one.conclusion === 'CANCELLED' ? 'stopped'
    : 'failed';
  return {
    key: JSON.stringify([app, workflow, one.name, event]),
    when: one.startedAt ?? '',
    event,
    check: {
      name: oneLine(workflow === undefined ? (one.name ?? '') : `${workflow} / ${one.name ?? ''}`),
      state,
      ...linkOf(one.detailsUrl),
      told: [shown(one.title), shown(one.summary)].filter((text) => text !== '').join('\n'),
      ...(app === 'github-actions' && Number.isInteger(one.databaseId) ? { log: String(one.databaseId) } : {}),
    },
  };
}
/** Each as it ran last; two of one name, run for different reasons, say for which. */
function hubChecks(all: readonly HubCheck[]): Check[] {
  const latest = new Map<string, HubRun>();
  for (const run of all.map(hubRun)) {
    const had = latest.get(run.key);
    if (had === undefined || had.when <= run.when) latest.set(run.key, run);
  }
  const each = [...latest.values()];
  return each.map(({ check, event }) => (event !== undefined && each.filter((other) => other.check.name === check.name).length > 1 ? { ...check, name: `${check.name} (${event})` } : check));
}
/** A talk of what is to be seen of it; none when nothing is. */
function hubTalk(all: readonly HubWritten[], where: Omit<TalkView, 'said' | 'url'> = {}): TalkView | undefined {
  const said = all
    .filter((one) => one.isMinimized !== true && shown(one.body) !== '')
    .map((one): SaidThere => ({ id: one.id, by: oneLine(one.author?.login ?? 'ghost', 100), words: shown(one.body), at: one.submittedAt ?? one.createdAt ?? '', ...(one.viewerDidAuthor === true ? { mine: true } : {}) }));
  return said.length === 0 ? undefined : { ...where, ...linkOf(all[0]?.url), said };
}

const HUB: Way = {
  async find(ask, branch, head) {
    const [owner = '', name = ''] = ask.site.path.split('/');
    const { value, unread } = await ask.json<HubFound>('graphql', { query: FIND, variables: { owner, name, branch } });
    const repository = value?.data?.repository;
    if (repository == null) throw new Unread(unread ?? nothing(ask));
    // A branch of the same name in someone else's fork is another branch.
    const its = (list: Maybe<List<HubRequest>>): readonly HubRequest[] => nodes(list).filter((one) => one.headRepositoryOwner?.login.toLowerCase() === owner.toLowerCase());
    const { parent } = repository;
    const all = [
      ...its(repository.pullRequests).map((one) => ({ one, path: ask.site.path })),
      ...its(parent?.pullRequests).map((one) => ({ one, path: `${parent!.owner.login}/${parent!.name}` })),
    ].filter(({ one, path }) => Number.isInteger(one.number) && /^[\w.-]+\/[\w.-]+$/.test(path));
    const found = all.find(({ one }) => one.state === 'OPEN') ?? all.find(({ one }) => one.headRefOid === head);
    return found === undefined ? undefined : { path: found.path, number: found.one.number };
  },
  async read(ask, { path, number }) {
    const [owner, name] = path.split('/');
    const { value, unread } = await ask.json<HubRead>('graphql', { query: READ, variables: { owner, name, number } });
    const its = value?.data?.repository?.pullRequest;
    if (its == null) throw new Unread(unread ?? nothing(ask));
    const contexts = nodes(its.commits)[0]?.commit.statusCheckRollup?.contexts;
    const more = (contexts?.totalCount ?? 0) - nodes(contexts).length;
    // A key that may read the request may not be let to its checks.
    const refused = value?.errors?.some((one) => one.path?.includes('commits') === true) === true;
    return {
      number,
      url: `https://${ask.site.host}/${path}/pull/${String(number)}`,
      title: oneLine(its.title),
      state: its.state === 'MERGED' ? 'merged' : its.state === 'CLOSED' ? 'closed' : 'open',
      ...(its.isDraft ? { draft: true } : {}),
      commit: its.headRefOid,
      ...(refused ? {} : { checks: hubChecks(nodes(contexts)) }),
      ...(more > 0 ? { more } : {}),
      talks: inOrder([
        ...nodes(its.comments).map((one) => hubTalk([one])),
        ...nodes(its.reviewThreads).filter((one) => !one.isResolved).map((one) => {
          const line = one.line ?? one.originalLine ?? undefined;
          return hubTalk(nodes(one.comments), { path: oneLine(one.path, 500), ...(line === undefined ? {} : { line }), ...(one.isOutdated ? { past: true } : {}) });
        }),
        ...nodes(its.reviews).map((one) => hubTalk([one])),
      ]),
      ...(unread === undefined ? {} : { unread }),
    };
  },
  logAt: ({ path }, log) => `repos/${path}/actions/jobs/${log}/logs`,
};

// ---------- the one asked by `glab`

interface LabRequest {
  readonly iid: number;
  readonly title?: string;
  readonly state?: string;
  readonly draft?: boolean;
  readonly sha?: Maybe<string>;
  readonly source_project_id?: Maybe<number>;
  readonly head_pipeline?: Maybe<{ readonly id: number }>;
  readonly pipeline?: Maybe<{ readonly id: number }>;
}
interface LabJob {
  readonly id: number;
  readonly name?: string;
  readonly stage?: string;
  readonly status?: string;
  readonly allow_failure?: boolean;
  readonly web_url?: Maybe<string>;
}
interface LabTalk {
  readonly notes?: Maybe<readonly {
    readonly id: number;
    readonly body?: Maybe<string>;
    readonly system?: boolean;
    readonly created_at?: Maybe<string>;
    readonly author?: Maybe<{ readonly username: string }>;
    readonly resolvable?: boolean;
    readonly resolved?: Maybe<boolean>;
    readonly position?: Maybe<{ readonly new_path?: Maybe<string>; readonly old_path?: Maybe<string>; readonly new_line?: Maybe<number>; readonly old_line?: Maybe<number> }>;
  }[]>;
}
const STATES: Readonly<Record<string, CheckView['state']>> = { success: 'passed', failed: 'failed', canceled: 'stopped', canceling: 'stopped', skipped: 'skipped', manual: 'skipped' };
const PAGE = 100;
/** Talks are given the oldest first: read on to the end, though not for ever. */
const PAGES = 10;
const labAt = (path: string): string => `projects/${encodeURIComponent(path)}`;

function labTalk(talk: LabTalk, page: string, me: string | undefined): TalkView | undefined {
  // What the host itself notes there (a commit added, a title changed) is nobody's words.
  const notes = (talk.notes ?? []).filter((note) => note.system !== true && shown(note.body) !== '');
  const asked = notes.filter((note) => note.resolvable === true);
  const [first] = notes;
  if (first === undefined || (asked.length > 0 && asked.every((note) => note.resolved === true))) return undefined;
  const path = first.position?.new_path ?? first.position?.old_path;
  const line = first.position?.new_line ?? first.position?.old_line;
  return {
    ...(path == null ? {} : { path: oneLine(path, 500) }),
    ...(line == null ? {} : { line }),
    url: `${page}#note_${String(first.id)}`,
    said: notes.map((note) => ({ id: String(note.id), by: oneLine(note.author?.username ?? '', 100), words: shown(note.body), at: note.created_at ?? '', ...(me !== undefined && note.author?.username === me ? { mine: true } : {}) })),
  };
}

const LAB: Way = {
  async find(ask, branch, head) {
    const { value: own } = await ask.json<{ readonly id: number; readonly forked_from_project?: Maybe<{ readonly path_with_namespace: string }> }>(labAt(ask.site.path));
    const wanted = new URLSearchParams({ source_branch: branch, order_by: 'created_at', sort: 'desc', per_page: '5' }).toString();
    const from = own?.forked_from_project?.path_with_namespace;
    const places = [ask.site.path, ...(from !== undefined && /^[\w./-]+$/.test(from) ? [from] : [])];
    const all = await Promise.all(places.map(async (path) => ((await ask.json<readonly LabRequest[]>(`${labAt(path)}/merge_requests?${wanted}`)).value ?? []).filter((one) => one.source_project_id === own?.id && Number.isInteger(one.iid)).map((one) => ({ one, path }))));
    const found = all.flat().find(({ one }) => one.state === 'opened') ?? all.flat().find(({ one }) => one.sha != null && one.sha === head);
    return found === undefined ? undefined : { path: found.path, number: found.one.iid };
  },
  async read(ask, { path, number }) {
    const at = `${labAt(path)}/merge_requests/${String(number)}`;
    const talks = async (): Promise<LabTalk[]> => {
      const all: LabTalk[] = [];
      for (let page = 1; page <= PAGES; page += 1) {
        const { value } = await ask.json<readonly LabTalk[]>(`${at}/discussions?per_page=${String(PAGE)}${page === 1 ? '' : `&page=${String(page)}`}`);
        all.push(...(value ?? []));
        if ((value ?? []).length < PAGE) break;
      }
      return all;
    };
    const whoami = ask.json<{ readonly username: string }>('user').then(({ value }) => value?.username, () => undefined);
    const [{ value: its }, discussions, me] = await Promise.all([ask.json<LabRequest>(at), talks(), whoami]);
    if (its == null) throw new Unread(nothing(ask));
    const pipeline = its.head_pipeline ?? its.pipeline;
    const jobs = pipeline == null ? [] : await ask.json<readonly LabJob[]>(`${labAt(path)}/pipelines/${String(pipeline.id)}/jobs?per_page=${String(PAGE)}`).then(({ value }) => value ?? [], refusal);
    const page = `https://${ask.site.host}/${path}/-/merge_requests/${String(number)}`;
    return {
      number,
      url: page,
      title: oneLine(its.title ?? ''),
      state: its.state === 'merged' ? 'merged' : its.state === 'closed' ? 'closed' : 'open',
      ...(its.draft === true ? { draft: true } : {}),
      commit: its.sha ?? '',
      ...('why' in jobs
        ? { unread: jobs }
        : {
            checks: jobs.map((job): Check => ({
              name: oneLine(`${job.stage ?? ''} / ${job.name ?? ''}`),
              state: STATES[job.status ?? ''] ?? 'running',
              ...(job.allow_failure === true && job.status === 'failed' ? { allowed: true } : {}),
              ...linkOf(job.web_url),
              log: String(job.id),
            })),
          }),
      talks: inOrder(discussions.map((talk) => labTalk(talk, page, me))),
    };
  },
  logAt: ({ path }, log) => `${labAt(path)}/jobs/${log}/trace`,
};
/** Why it was refused; anything else goes on. */
const refusal = (error: unknown): NotRead => {
  if (error instanceof Unread) return error.reason;
  throw error;
};

/** By the name of the tool. */
export const WAYS: Readonly<Record<string, Way>> = { gh: HUB, glab: LAB };
