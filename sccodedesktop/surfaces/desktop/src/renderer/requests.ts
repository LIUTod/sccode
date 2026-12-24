/**
 * The request to merge of a project's branch, once it is made, as the window follows it: asked about while it stands
 * before the person, seldom otherwise, and never while the window cannot be seen (`requestnow.ts` says how soon). What
 * the person has seen of it is kept in the page's own storage. Words of it go into the input when they press for them.
 */

import { useEffect, useMemo } from 'react';

import type { RequestNow, Standing } from '@sccode/session/requests/changes';

import { t } from './i18n.ts';
import { draftOf, focusInput, handedOver, keepDraft } from './inputs.ts';
import { live } from './live.ts';
import { checksSaid, dueIn, newIn, newsOf, saidThere, seeing, unreadSaid, type Known, type Seen } from './requestnow.ts';
import { actions, getState } from './store.ts';

/** The branch at its remote that the request is of. */
export interface OfBranch {
  readonly remote: string;
  readonly branch: string;
}
interface Followed extends OfBranch, Known {
  /** Words of it are being got: the failed checks, or comments. */
  readonly handing?: 'checks' | 'comments' | undefined;
}

const KEY = 'sccode.requests';
/** Requests whose seen parts are kept, the latest. */
const MOST = 60;
const kept = (): Readonly<Record<string, Seen>> => {
  try {
    return (JSON.parse(localStorage.getItem(KEY) ?? 'null') as Record<string, Seen> | null) ?? {};
  } catch {
    return {};
  }
};
interface Requests {
  readonly by: Readonly<Record<string, Followed>>;
  /** By the request's address. */
  readonly seen: Readonly<Record<string, Seen>>;
  /** The one of which all is open now, and what had been seen of it when it was opened. */
  readonly all?: { readonly request: RequestNow; readonly before: Seen | undefined } | undefined;
}
const area = live<Requests>({ by: {}, seen: kept() });

const same = (a: OfBranch | undefined, b: OfBranch | undefined): boolean => a !== undefined && a.remote === b?.remote && a.branch === b.branch;
const its = (project: string, of: OfBranch): Followed | undefined => {
  const now = area.get().by[project];
  return same(now, of) ? now : undefined;
};
const put = (project: string, next: Followed): void => area.set(({ by }) => ({ by: { ...by, [project]: next } }));

/** What is known of the request of this branch. */
export const useRequest = (project: string, of: OfBranch | undefined): Followed | undefined => area.use(({ by }) => (same(by[project], of) ? by[project] : undefined));
export const useSeen = (request: RequestNow | undefined): Seen | undefined => area.use(({ seen }) => (request === undefined ? undefined : seen[request.url]));
export function see(request: RequestNow, what: Parameters<typeof seeing>[2]): void {
  const was = area.get().seen[request.url];
  const next = seeing(was, request, what);
  if (was !== undefined && was.failed === next.failed && was.comments.length === next.comments.length) return;
  const { [request.url]: _was, ...others } = area.get().seen;
  area.set({ seen: Object.fromEntries([...Object.entries(others), [request.url, next] as const].slice(-MOST)) });
  try {
    localStorage.setItem(KEY, JSON.stringify(area.get().seen));
  } catch {
    // Storage full or not there: it is remembered as long as the window lives.
  }
}

/** All of it is before the person, however it is laid out: what was new when it was opened stays marked until it is closed. */
export function showAll(request: RequestNow): void {
  if (area.get().all?.request.url !== request.url) closeAll();
  const { all, seen } = area.get();
  area.set({ all: { request, before: all === undefined ? seen[request.url] : all.before } });
}
/** Closed, or its window gone: all of it is seen. */
export function closeAll(): void {
  const { all } = area.get();
  if (all === undefined) return;
  area.set({ all: undefined });
  see(all.request, 'both');
}
const beforeAll = ({ all, seen }: Requests, { url }: RequestNow): Seen | undefined => (all?.request.url === url ? all.before : seen[url]);
/** What is marked as new where all of it is shown. */
export const newInAll = (request: RequestNow): string[] => newIn(request, beforeAll(area.get(), request));
export function useNewInAll(request: RequestNow | undefined): ReadonlySet<string> {
  const before = area.use((now) => (request === undefined ? undefined : beforeAll(now, request)));
  useEffect(() => {
    if (request !== undefined) showAll(request);
  }, [request]);
  return useMemo(() => new Set(request === undefined ? [] : newIn(request, before)), [request, before]);
}

/** Asks how it stands. `fresh`: the person pressed, or did something that changes it. */
export async function askRequest(project: string, { remote, branch }: OfBranch, fresh = false): Promise<void> {
  const of = { remote, branch };
  if (its(project, of)?.asking === true) return;
  put(project, { ...(its(project, of) ?? of), asking: true });
  const answer = await actions.ask({ kind: 'merge-request-now', project, ...of, ...(fresh ? { fresh } : {}) });
  const now = its(project, of);
  // Another branch by now.
  if (now === undefined) return;
  const { request, unread }: Standing = 'standing' in answer ? answer.standing : { unread: { why: 'other', host: '', said: answer.ok ? '' : answer.error } };
  // Not read this time, it is as it was last read.
  put(project, { ...now, asking: undefined, read: Date.now(), request: request ?? (unread === undefined ? undefined : now.request), unread });
}

/** Asked about whenever it is due, while the window can be seen. `looked`: it stands before the person. */
function useAsked(project: string, of: OfBranch | undefined, looked: boolean): void {
  const known = useRequest(project, of);
  useEffect(() => {
    if (of === undefined) return;
    let timer: number | undefined;
    const plan = (): void => {
      window.clearTimeout(timer);
      const wait = document.visibilityState === 'visible' ? dueIn(its(project, of), looked, Date.now()) : undefined;
      if (wait !== undefined) timer = window.setTimeout(() => void askRequest(project, of), wait);
    };
    plan();
    document.addEventListener('visibilitychange', plan);
    return () => {
      window.clearTimeout(timer);
      document.removeEventListener('visibilitychange', plan);
    };
  }, [project, of?.remote, of?.branch, looked, known?.read, known?.asking]);
}
export function useLookedAt(project: string, of: OfBranch | undefined): Followed | undefined {
  useAsked(project, of, true);
  return useRequest(project, of);
}
/** The request known in this project, followed at rest: for what says from afar that there is news of it. */
function useFollowed(project: string | undefined): RequestNow | undefined {
  const known = area.use(({ by }) => (project === undefined ? undefined : by[project]));
  useAsked(project ?? '', known, false);
  return known?.request;
}

/** What there is new of it since the person last saw it, for what stands outside its window; undefined: nothing. */
export function useNews(project: string | undefined): { readonly bad: boolean; readonly words: string } | undefined {
  const request = useFollowed(project);
  const seen = useSeen(request);
  if (request === undefined) return undefined;
  const { failed, comments } = newsOf(request, seen);
  if (failed + comments === 0) return undefined;
  const parts = [failed === 0 ? '' : checksSaid(request).words, comments === 0 ? '' : t('{n} 条新评论', { n: comments })].filter((words) => words !== '');
  return { bad: failed > 0, words: t('合并请求 #{n}：{what}', { n: request.number, what: parts.join(t('，')) }) };
}

/** The failed checks, or comments (these; else the new ones; else all there are), put beside the words in the input: nothing is sent. */
export async function hand(project: string, of: OfBranch, what: 'checks' | 'comments', ids?: readonly string[]): Promise<void> {
  const now = its(project, of);
  const { request } = now ?? {};
  if (now === undefined || request === undefined || now.handing !== undefined) return;
  const { active: session } = getState();
  const fresh = newIn(request, area.get().seen[request.url]);
  const comments = ids ?? (fresh.length > 0 ? fresh : saidThere(request));
  put(project, { ...now, handing: what });
  const answer = await actions.ask({ kind: 'merge-request-words', project, remote: of.remote, branch: of.branch, of: what === 'checks' ? { checks: true } : { comments } });
  const after = its(project, of);
  if (after !== undefined) put(project, { ...after, handing: undefined });
  const { handed, unread } = 'words' in answer ? answer.words : { handed: undefined, unread: undefined };
  if (handed === undefined) {
    actions.say(unread !== undefined ? unreadSaid(unread) : !answer.ok ? answer.error : what === 'checks' ? t('没有未通过的检查') : t('这些评论已解决或已删除'));
    return void askRequest(project, of, true);
  }
  keepDraft(session, { pastes: handedOver(draftOf(session).pastes ?? [], handed.name, handed.text) });
  see(request, what === 'checks' ? 'checks' : (handed.comments ?? []));
  if (getState().active === session) focusInput();
}
