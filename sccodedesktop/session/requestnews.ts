/**
 * What comes of a request once it is made: whether its checks run, passed or failed, and what others wrote on
 * it. Read by the host's own command line tool, which the request was made with, with the person's own sign-in; nothing
 * is written there. The tool is run from the person's home and told where to ask, so nothing the project names runs.
 *
 * What a check or a reviewer wrote is handed to a conversation when the person asks for it: with where it is from, and
 * framed as words from outside (`hands/fence.ts`). Outside the frame stands only what is worked out here.
 */

import { homedir } from 'node:os';
import { stripVTControlCharacters } from 'node:util';

import { fenced } from '@sccode/hands';

import { QUIET, remotesOf, toolOf, type Site } from './pullrequest.ts';
import type { Ran, Repositories } from './repository.ts';
import { oneLine, startOf, Unread, WAYS, type Asking, type Found, type NotRead, type Read, type RequestNow } from './requesthosts.ts';

export type { CheckView, NotRead, RequestNow, SaidThere, TalkView } from './requesthosts.ts';

/** Neither: the branch has no request. Both: a part of it could not be read. */
export interface Standing {
  readonly request?: RequestNow;
  readonly unread?: NotRead;
}
/** Words for a conversation, with the name they go by there. */
export interface Handed {
  readonly name: string;
  readonly text: string;
  /** How many checks or comments it is of. */
  readonly count: number;
  /** Which of the comments asked for are in it. */
  readonly comments?: readonly string[];
}
export interface OfBranch {
  readonly remote: string;
  /** The branch's name at the remote. */
  readonly branch: string;
}
/** The checks that failed; or the comments with these ids, each with the talk it is in. */
export type Wanted = { readonly checks: true } | { readonly comments: readonly string[] };

export interface RequestNews {
  /** How the request of a branch stands; `fresh`: asked for by a press, so not what was read a moment ago. */
  stands(project: string, of: OfBranch, fresh?: boolean): Promise<Standing>;
  /** Neither `handed` nor `unread`: nothing of it is there any more. */
  words(project: string, of: OfBranch, wanted: Wanted): Promise<{ readonly handed?: Handed; readonly unread?: NotRead }>;
  /** The person asked something of this host by their own press: keys their shell sets for hosts of their own may go to it. */
  trusts(host: string): void;
}

const ASK_MS = 20_000;
const LOG_MS = 60_000;
/** Asked again sooner than this, the answer is the one before. */
const AGAIN_MS = 15_000;
/** Of a log, its end: this many lines, and no more than this many characters. */
const LOG_LINES = 100;
const LOG_CHARACTERS = 6000;
/** A log is looked through from its end, no further back than this. */
const LOG_BYTES = 4 * 1024 * 1024;
const MOST_LOGS = 5;
const COMMENT_CHARACTERS = 2000;
/** What one press hands over, at most. */
const HANDED_CHARACTERS = 24_000;
/** Keys from the person's shell that a tool sends to whatever host it is told to ask; a project's remote may name any. */
const KEYS = ['GH_ENTERPRISE_TOKEN', 'GITHUB_ENTERPRISE_TOKEN', 'GITLAB_TOKEN', 'GITLAB_ACCESS_TOKEN', 'OAUTH_TOKEN'];
const PUBLIC = new Set(['github.com', 'gitlab.com']);

const numbered = (one: string, at: number): string => `${String(at + 1)}. ${one}`;
const left = (count: number): string => `(${String(count)} more are not given here.)`;
const cut = (text: string): string => {
  const start = startOf(text, COMMENT_CHARACTERS);
  return text.length <= COMMENT_CHARACTERS ? text : `${start}\n[… ${String(text.length - start.length)} more characters]`;
};

/** What went wrong, by the tool's own words; without them it is only said that it did. */
function whyNot(ran: Ran, site: Site, tool: string): NotRead {
  const printed = new Set(ran.out.toString('utf8').split('\n').map((line) => line.trimEnd()));
  const said = ran.said.split('\n').filter((line) => !printed.has(line)).join('\n').trim().slice(-600);
  const has = (words: RegExp): boolean => words.test(said);
  const why =
    ran.code === null && has(/ENOENT/) ? 'tool'
    : has(/rate limit|HTTP 429|Too Many Requests/i) ? 'limit'
    : has(/auth login|not logged in|HTTP 401|401 Unauthorized|Bad credentials|invalid_token|token (?:was revoked|is expired)/i) ? 'signed-out'
    : ran.code === null || has(/error connecting|dial tcp|no such host|could not resolve host|timed? ?out|connection (?:refused|reset)|network is unreachable|TLS handshake|x509/i) ? 'network'
    : has(/HTTP 40[34]|40[34] (?:Forbidden|Not Found)|not accessible|could not resolve to a|SAML|insufficient_scope|scope/i) ? 'rights'
    : 'other';
  return { why, host: site.host, tool, said };
}

/** The end of a check's log: up to the last error it names, without its times, colours and folds. */
export function logEnd(log: string): string {
  const lines = stripVTControlCharacters(log)
    .replace(/\r\n/g, '\n')
    .split('\n')
    .map((line) => line.replace(/\r+$/, '').split('\r').at(-1)!.replace(/^\uFEFF?\d{4}-\d\d-\d\dT[\d:.]+Z (?:\d\d[OE][+ ])?/, '').trimEnd())
    .filter((line) => !/^(?:##\[endgroup\]|section_(?:start|end):\S*)$/.test(line));
  const last = lines.findLastIndex((line) => line.startsWith('##[error]'));
  const all = (last < 0 ? lines : lines.slice(0, last + 1)).map((line) => line.replace(/^##\[(\w+)\]/, (_, kind: string) => (kind === 'error' ? 'Error: ' : kind === 'warning' ? 'Warning: ' : '')));
  while (all.at(-1) === '') all.pop();
  while (all[0] === '') all.shift();
  let from = Math.max(0, all.length - LOG_LINES);
  let characters = all.slice(from).reduce((sum, line) => sum + line.length + 1, 0);
  while (characters > LOG_CHARACTERS && from < all.length - 1) characters -= all[from++]!.length + 1;
  const kept = all.slice(from).join('\n');
  // One long line: its end, not beginning between the two halves of a character.
  const end = kept.length <= LOG_CHARACTERS ? kept : `…${kept.slice(-LOG_CHARACTERS).replace(/^[\uDC00-\uDFFF]/, '')}`;
  return `${from === 0 ? '' : `[… ${String(from)} lines before]\n`}${end}`;
}

/** What goes to the conversation: `of` in sccode's words, `there` in the host's, to be framed as such. */
interface Told extends Pick<Handed, 'count' | 'comments'> {
  readonly of: string;
  readonly there: string;
}
/** The failed checks, each with what it said of itself and the end of its log (`logOf`). */
async function failedOf({ checks = [], more = 0, commit }: Read, logOf: (log: string) => Promise<string>): Promise<Told | undefined> {
  const failed = checks.filter((check) => check.state === 'failed' && check.allowed !== true);
  if (failed.length === 0) return undefined;
  const pieces: string[] = [];
  let [room, logs] = [HANDED_CHARACTERS, 0];
  for (const { name, url, told = '', log } of failed) {
    const parts = [`${name}${url === undefined ? '' : ` (${url})`}`, ...(told === '' ? [] : [cut(told)])];
    if (log !== undefined && (logs === MOST_LOGS || room < LOG_CHARACTERS)) parts.push('(its log is not given here)');
    else if (log !== undefined) {
      logs += 1;
      parts.push(await logOf(log));
    }
    const piece = numbered(parts.join('\n'), pieces.length);
    if (piece.length > room && pieces.length > 0) break;
    room -= piece.length;
    pieces.push(piece);
  }
  if (pieces.length < failed.length) pieces.push(left(failed.length - pieces.length));
  const on = /^[0-9a-f]{7,}$/.test(commit) ? `, on commit ${commit.slice(0, 7)}` : '';
  return { count: failed.length, of: `${String(failed.length)} of the ${String(checks.length + more)} checks of {request} failed${on}`, there: pieces.join('\n\n') };
}
/** The comments with these ids, each in its talk; the latest, when they are more than one press hands over. */
function commentsOf({ talks }: Read, ids: ReadonlySet<string>): Told | undefined {
  const all = talks
    .filter((talk) => talk.said.some((one) => ids.has(one.id)))
    .map(({ path, line, past, said }) => {
      const where = path === undefined ? 'On the request as a whole' : `${path}${line === undefined ? '' : `:${String(line)}`}${past === true ? ' (these lines changed since)' : ''}`;
      return { ids: said.map((one) => one.id).filter((id) => ids.has(id)), text: [where, ...said.map((one) => `${one.by}: ${cut(one.words)}`)].join('\n') };
    });
  let [from, room] = [all.length, HANDED_CHARACTERS];
  while (from > 0 && (from === all.length || all[from - 1]!.text.length <= room)) room -= all[--from]!.text.length;
  const given = all.slice(from);
  if (given.length === 0) return undefined;
  const comments = given.flatMap((one) => one.ids);
  const count = comments.length;
  return { count, comments, of: `${count === 1 ? '1 comment' : `${String(count)} comments`} on {request}`, there: [...given.map((one, at) => numbered(one.text, at)), ...(from === 0 ? [] : [left(from)])].join('\n\n') };
}

type Seen = Standing & { readonly full?: Read; readonly found?: Found };

export function requestNews(repository: Pick<Repositories, 'run'>, setup: { readonly now?: () => Date } = {}): RequestNews {
  const now = setup.now ?? (() => new Date());
  const { placeOf, git, siteFor } = remotesOf(repository);
  const trusted = new Set<string>();
  /** By project, remote and branch: the open request found, what was read of it last, and the reading under way. */
  const known = new Map<string, Found>();
  const last = new Map<string, { readonly when: number; readonly seen: Seen }>();
  const reading = new Map<string, Promise<Seen>>();
  const keyOf = (project: string, of: OfBranch): string => [placeOf(project), of.remote, of.branch].join('\0');

  /** Runs the tool from the person's home: there is nothing in it that a project wrote. */
  const run = (site: Site, tool: string, args: readonly string[], timeout: number, input?: string): Promise<Ran> => {
    const keys = PUBLIC.has(site.host) || trusted.has(site.host) ? [] : KEYS.map((key) => [key, ''] as const);
    return repository.run(homedir(), tool, ['api', `--hostname=${site.host}`, ...args], { env: { ...QUIET, ...Object.fromEntries(keys) }, timeout, ...(input === undefined ? {} : { input }) });
  };
  const asking = (site: Site, tool: string): Asking => ({
    site,
    tool,
    async json<T>(address: string, question?: object) {
      const ran = await (question === undefined ? run(site, tool, [address], ASK_MS) : run(site, tool, ['--input=-', address], ASK_MS, JSON.stringify(question)));
      const value = parsed(ran.out.toString('utf8')) as T | null | undefined;
      if (ran.code === 0 && value !== undefined) return { value };
      const unread = whyNot(ran, site, tool);
      // A question of several parts is answered as far as the person may see; for the others it says that they may not.
      if (question === undefined || (value as { readonly data?: unknown } | null | undefined)?.data == null) throw new Unread(unread);
      return { value, unread };
    },
  });
  const logOf = async (site: Site, tool: string, address: string): Promise<string> => {
    let ran = await run(site, tool, [address], LOG_MS);
    // Some versions give words with colours in them only when told that they may.
    if (ran.code !== 0 && ran.said.includes('--allow-escape-sequences')) ran = await run(site, tool, ['--allow-escape-sequences', address], LOG_MS);
    if (ran.code !== 0) return `(its log could not be read: ${oneLine(whyNot(ran, site, tool).said)})`;
    const end = logEnd(ran.out.subarray(-LOG_BYTES).toString('utf8'));
    return end === '' ? '(its log is empty)' : `The end of its log:\n${end}`;
  };

  const read = async (project: string, of: OfBranch): Promise<Seen> => {
    const root = placeOf(project);
    const site = await siteFor(root, of.remote);
    // A name no host can have is not given to a tool, nor shown in a command to type.
    if (site === undefined || !/^[\w.-]+$/.test(site.host)) return {};
    const tool = toolOf(site);
    const way = tool === undefined ? undefined : WAYS[tool];
    if (tool === undefined || way === undefined) return { unread: { why: 'host', host: site.host, said: '' } };
    const key = keyOf(project, of);
    try {
      const pushed = await git(root, ['rev-parse', '--verify', '--quiet', `refs/remotes/${of.remote}/${of.branch}`]);
      const found = known.get(key) ?? (await way.find(asking(site, tool), of.branch, pushed.code === 0 ? pushed.out.toString('utf8').trim() : undefined));
      if (found === undefined) return {};
      const full = await way.read(asking(site, tool), found);
      // After one that is over, the branch may get another.
      if (full.state === 'open') known.set(key, found);
      else known.delete(key);
      const { unread, checks, ...rest } = full;
      const request: RequestNow = { ...rest, ...(checks === undefined ? {} : { checks: checks.map(({ told: _told, log: _log, ...check }) => check) }), at: now().toISOString() };
      return { request, full, found, ...(unread === undefined ? {} : { unread }) };
    } catch (error) {
      if (error instanceof Unread) return { unread: error.reason };
      throw error;
    }
  };
  /** One reading at a time: whoever asks meanwhile is given its answer. */
  const readNow = (project: string, of: OfBranch): Promise<Seen> => {
    const key = keyOf(project, of);
    const its =
      reading.get(key) ??
      read(project, of)
        .then((seen) => (last.set(key, { when: now().getTime(), seen }), seen))
        .finally(() => reading.delete(key));
    reading.set(key, its);
    return its;
  };

  return {
    async stands(project, of, fresh = false) {
      const had = last.get(keyOf(project, of));
      const { request, unread } = !fresh && had !== undefined && now().getTime() - had.when < AGAIN_MS ? had.seen : await readNow(project, of);
      return { ...(request === undefined ? {} : { request }), ...(unread === undefined ? {} : { unread }) };
    },
    async words(project, of, wanted) {
      const { request, full, found, unread } = await readNow(project, of);
      const site = await siteFor(placeOf(project), of.remote);
      const tool = site === undefined ? undefined : toolOf(site);
      const nothing = unread === undefined ? {} : { unread };
      if (request === undefined || full === undefined || found === undefined || site === undefined || tool === undefined) return nothing;
      const told = 'checks' in wanted ? await failedOf(full, (log) => logOf(site, tool, WAYS[tool]!.logAt(found, log))) : commentsOf(full, new Set(wanted.comments));
      if (told === undefined) return nothing;
      const its = `request #${String(request.number)}`;
      return { handed: { name: `${'checks' in wanted ? 'failed checks' : 'review comments'} #${String(request.number)}`, count: told.count, ...(told.comments === undefined ? {} : { comments: told.comments }), text: `${told.of.replace('{request}', () => `${its} (${request.url})`)}, read at ${request.at}.\n\n${fenced(site.host, told.there)}` } };
    },
    trusts: (host) => void trusted.add(host),
  };
}

function parsed(text: string): unknown {
  try {
    return JSON.parse(text);
  } catch {
    return undefined;
  }
}
