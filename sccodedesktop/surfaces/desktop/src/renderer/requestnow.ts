/**
 * What is said of a request to merge once it is made, worked out from how it stands at its host
 * (`session/requestnews.ts`): its checks in one line, which comments are new to the person, why it could not be read,
 * and how soon it is asked about again.
 */

import type { CheckView, NotRead, RequestNow } from '@sccode/session/requests/changes';

import { phrase, t } from './i18n.ts';
import { causeOf } from './problems.ts';

/** What of a request the person has seen: comments by their ids, and which checks failed on which commit. */
export interface Seen {
  readonly comments: readonly string[];
  readonly failed?: string;
}
/** How it stands, as the window knows it. */
export interface Known {
  readonly request?: RequestNow | undefined;
  readonly unread?: NotRead | undefined;
  /** When it was read, or tried, last. */
  readonly read?: number | undefined;
  readonly asking?: true | undefined;
}

/** Checks that failed and hold the request up. */
export const failedIn = ({ checks = [] }: RequestNow): readonly CheckView[] => checks.filter((check) => check.state === 'failed' && check.allowed !== true);
const count = ({ checks = [] }: RequestNow, state: CheckView['state']): number => checks.filter((check) => check.state === state).length;

/** Its checks in a line. `ok` only when every one of them is known to have passed. */
export function checksSaid(request: RequestNow): { readonly mood: 'bad' | 'running' | 'ok' | 'none'; readonly words: string } {
  const { checks, more = 0 } = request;
  if (checks === undefined) return { mood: 'none', words: t('无法读取检查结果') };
  if (checks.length === 0) return { mood: 'none', words: t('没有检查') };
  const failed = failedIn(request);
  const [running, stopped] = [count(request, 'running'), count(request, 'stopped')];
  if (failed.length > 0) {
    const words = failed.length === 1 ? t('{name} 未通过', { name: failed[0]!.name }) : t('{n} 项检查未通过', { n: failed.length });
    return { mood: 'bad', words: running === 0 ? words : t('{words}，{n} 项运行中', { words, n: running }) };
  }
  if (running > 0) return { mood: 'running', words: t('检查运行中：已完成 {done} / {all}', { done: checks.length - running, all: checks.length + more }) };
  if (stopped > 0) return { mood: 'none', words: t('{n} 项检查已取消', { n: stopped }) };
  if (more > 0) return { mood: 'none', words: t('已列出的 {n} 项检查已通过，另有 {more} 项未列出', { n: checks.length, more }) };
  const allowed = count(request, 'failed');
  return { mood: 'ok', words: allowed === 0 ? t('检查已通过') : t('检查已通过；{n} 项非必需的检查未通过', { n: allowed }) };
}

/** What others wrote, by its ids. */
export const saidThere = ({ talks }: RequestNow): string[] => talks.flatMap(({ said }) => said.filter((one) => one.mine !== true).map((one) => one.id));
export function newIn(request: RequestNow, seen: Seen | undefined): string[] {
  const known = new Set(seen?.comments);
  return saidThere(request).filter((id) => !known.has(id));
}
/** Which checks failed, and of which commit. */
const failedAs = (request: RequestNow): string => JSON.stringify([request.commit, ...failedIn(request).map((check) => check.name).sort()]);
export function newsOf(request: RequestNow, seen: Seen | undefined): { readonly failed: number; readonly comments: number } {
  if (request.state !== 'open') return { failed: 0, comments: 0 };
  return { failed: seen?.failed === failedAs(request) ? 0 : failedIn(request).length, comments: newIn(request, seen).length };
}
/** At most this many comments of one request are remembered as seen, the latest. */
const MOST = 500;
/** Once the person has seen its checks, or its comments (these alone, when only some were seen). */
export function seeing(seen: Seen | undefined, request: RequestNow, what: 'checks' | 'both' | readonly string[]): Seen {
  const comments = what === 'checks' ? [] : what === 'both' ? saidThere(request) : what;
  const failed = what === 'checks' || what === 'both' ? failedAs(request) : seen?.failed;
  return { comments: [...new Set([...(seen?.comments ?? []), ...comments])].slice(-MOST), ...(failed === undefined ? {} : { failed }) };
}

const SECOND = 1000;
const MINUTE = 60 * SECOND;
/** In how long it is to be asked about; undefined: not by itself. `looked`: it stands before the person. */
export function dueIn(known: Known | undefined, looked: boolean, now: number): number | undefined {
  if (known?.asking === true) return undefined;
  if (known?.read === undefined) return looked ? 0 : undefined;
  const { request, unread, read } = known;
  if (unread?.why === 'host' || (!looked && request?.state !== 'open')) return undefined;
  const pace =
    unread?.why === 'limit' ? 10 * MINUTE
    : !looked || (unread !== undefined && unread.why !== 'network') ? 5 * MINUTE
    : request !== undefined && count(request, 'running') > 0 ? 30 * SECOND
    : 2 * MINUTE;
  return Math.max(0, read + pace - now);
}

const WHY: Readonly<Record<NotRead['why'], string>> = {
  host: phrase('暂不支持从 {host} 读取检查结果和评论。'),
  tool: phrase('本机没有命令行工具 {tool}，无法从 {host} 读取检查结果和评论。'),
  'signed-out': phrase('{tool} 未登录 {host}，无法读取检查结果和评论。在终端中运行 {command} 登录。'),
  network: phrase('无法连接 {host}，检查结果和评论未更新。'),
  rights: phrase('已登录的账号没有权限读取此仓库在 {host} 上的检查结果和评论。'),
  limit: phrase('{host} 暂时限制了读取次数，稍后再次读取。'),
  other: phrase('无法读取检查结果和评论：{said}'),
};
export const unreadSaid = ({ why, host, tool = '', said }: NotRead): string => t(WHY[why], { host, tool, said: causeOf(said), command: `${tool} auth login --hostname ${host}` });

/** The names what is handed over goes by in the record (`requestnews.ts`), as the window says them. */
const NAMES: readonly (readonly [RegExp, string])[] = [
  [/^failed checks #(\d+)$/, phrase('未通过的检查 · #{n}')],
  [/^review comments #(\d+)$/, phrase('评论 · #{n}')],
];
/** Undefined: it is no words of a request. */
export function handedName(name: string): string | undefined {
  for (const [pattern, words] of NAMES) {
    const found = pattern.exec(name);
    if (found !== null) return t(words, { n: found[1]! });
  }
  return undefined;
}
