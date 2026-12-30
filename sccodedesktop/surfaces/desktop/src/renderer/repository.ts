/**
 * The project's repository as the window acts on it (`session/repository.ts`): how it stands, what the next commit
 * takes and says, the act going on, and how the last one ended. Kept by project, so it is the same in each of its
 * sessions, and what was written of a message is there again when the window is opened again.
 */

import { useEffect } from 'react';

import type { BranchView, Chosen, Did, RepositoryAct, RepositoryView, RequestForm, RequestMade, RequestView } from '@sccode/session/requests/changes';

import type { Marks } from './chosen.ts';
import { latest } from './latest.ts';
import { live } from './live.ts';
import { getPrefs } from './prefs.ts';
import { pressed } from './programs.tsx';
import { failureOf } from './reading.ts';
import { askRequest } from './requests.ts';
import { followed, saidOf, useAsking, wantHead } from './review.ts';
import { actions, type SessionState } from './store.ts';

export type Act = Exclude<RepositoryAct['what'], 'stop' | 'allow'> | 'draft' | 'request';
/** How the last act ended, as long as it is worth showing: a failure, a commit's own output, a request's address. */
export interface Ended {
  readonly act: Act;
  readonly did?: Did;
  readonly requested?: RequestMade;
  /** It could not be asked at all. */
  readonly problem?: string;
  /** Pulled: how many commits. */
  readonly count?: number;
}
export interface Asking extends RequestView {
  readonly remote: string;
  readonly branch: string;
}
interface Its {
  /** null: no repository. */
  readonly repository?: RepositoryView | null;
  readonly problem?: string | undefined;
  readonly marks: Marks;
  readonly words: string;
  /** What stood there before a draft took its place. */
  readonly before?: string | undefined;
  /** The commit made last from here, and what was chosen for it: taken back, the choice is as it was. */
  readonly made?: { readonly commit: string; readonly marks: Marks } | undefined;
  readonly doing?: Act | undefined;
  readonly ended?: Ended | undefined;
  /** A push that would have the branch follow another, asked about first. */
  readonly pushing?: { readonly remote: string } | undefined;
  /** What a pull would bring is listed. */
  readonly looking?: true | undefined;
  /** The remote did not answer when the window was opened; what was said. */
  readonly unheard?: string | undefined;
  /** A request to merge being filled in. */
  readonly request?: Asking | 'loading' | undefined;
  /** The request stands where a file's difference would: the one being written, else the one there is, all of it. */
  readonly beside?: true | undefined;
  /** An address the host wrote with the last push. */
  readonly offered?: string | undefined;
}
const FIRST: Its = { marks: {}, words: '' };

const area = live<{ readonly by: Readonly<Record<string, Its>>; /** So many acts on each. */ readonly moves: Readonly<Record<string, number>> }>({ by: {}, moves: {} });
const its = (project: string): Its => area.get().by[project] ?? FIRST;
export const change = (project: string, next: Partial<Its>): void => area.set((now) => ({ by: { ...now.by, [project]: { ...(now.by[project] ?? FIRST), ...next } } }));
/** Files or parts pressed: from the marks as they are now, not as they were last drawn. */
export const mark = (project: string, press: (marks: Marks) => Marks): void => change(project, { marks: press(its(project).marks) });
export const useIts = (project: string): Its => area.use((now) => now.by[project] ?? FIRST);
/** Another one after each act that changed what the title bar says of a repository. */
export const useMoves = (): unknown => area.use((now) => now.moves);
export const movesOf = (project: string): number => area.get().moves[project] ?? 0;

const want = (project: string, acted?: boolean): void =>
  followed(`repository:${project}`, () =>
    latest(
      async () => {
        const answer = await actions.ask({ kind: 'repository', project });
        if (!answer.ok) throw new Error(failureOf(project, answer));
        return ('repository' in answer ? answer.repository : undefined) ?? null;
      },
      (repository) => change(project, { repository, problem: undefined }),
      (error) => change(project, { problem: saidOf(error) }),
    ),
  ).want(acted);

/** Asked again by a press, after it could not be told. */
export const askAgain = (project: string): void => want(project, true);

/** How the repository stands, asked again whenever its files are; its remote, when the window is opened. */
export function useRepository(session: SessionState, on: boolean): Its {
  useAsking(on, (acted) => want(session.project, acted), session.lines, session.project);
  useEffect(() => {
    if (on) void hear(session.project);
  }, [on, session.project]);
  return useIts(session.project);
}

/** After an act: everything that shows the repository is read again. */
export function moved(project: string): void {
  want(project, true);
  wantHead(project, true);
  area.set(({ moves }) => ({ moves: { ...moves, [project]: (moves[project] ?? 0) + 1 } }));
}

async function act(project: string, what: Exclude<RepositoryAct, { what: 'stop' | 'allow' }>): Promise<Did | undefined> {
  if (its(project).doing !== undefined) return undefined;
  change(project, { doing: what.what, ended: undefined });
  const answer = await pressed({ kind: 'repository-do', project, act: what });
  const did = 'did' in answer ? answer.did : undefined;
  const ended: Ended = did === undefined ? { act: what.what, problem: failureOf(project, answer) } : { act: what.what, did };
  // A push that went is said by how the branch stands; a branch gone to, by its name; conflicts, by the merge under way; what the person did not let through, by them.
  change(project, { doing: undefined, ended: (did?.ok === true && what.what !== 'commit') || (did?.why === 'conflicts' && what.what === 'pull') || did?.why === 'programs' ? undefined : ended });
  moved(project);
  return did;
}
/** The window was opened, or a push was refused for what the remote has: what it has is heard beside whatever goes on. */
async function hear(project: string, quiet = true): Promise<void> {
  const answer = await actions.ask({ kind: 'repository-do', project, act: { what: 'fetch', quiet } });
  // Not a repository: said by the window already.
  if (!('did' in answer)) return;
  change(project, { unheard: answer.did.ok ? undefined : answer.did.said });
  want(project);
}
/** The person asks what the remote has. */
export async function check(project: string): Promise<void> {
  const did = await act(project, { what: 'fetch' });
  if (did?.ok === true) change(project, { unheard: undefined });
}
/** As long as this, what was heard of the remote is taken for how it is. */
const FRESH_MS = 60_000;
/** Takes in the commits listed. Heard a while ago, the remote is asked first, and other commits than were shown are shown before they are taken; one that does not answer leaves what was shown. */
export async function pull(project: string, shown = false): Promise<void> {
  const { repository } = its(project);
  if (repository?.pull === undefined) return;
  let listed = repository.pull;
  if (Date.now() - Date.parse(repository.heard ?? '1970-01-01') > FRESH_MS) {
    const did = await act(project, { what: 'fetch' });
    if (did === undefined || did.why === 'stopped' || did.why === 'programs') return;
    const answer = await actions.ask({ kind: 'repository', project });
    const now = 'repository' in answer ? answer.repository : undefined;
    if (now?.pull === undefined) return;
    change(project, { repository: now });
    if (now.pull.commit !== listed.commit) return change(project, { looking: true });
    listed = now.pull;
  }
  if (!listed.forward && !shown) return change(project, { looking: true });
  const did = await act(project, { what: 'pull', commit: listed.commit });
  change(project, { looking: undefined, ...(did?.ok === true ? { ended: { act: 'pull', did, count: listed.count } } : {}) });
}
/** The file is settled as it stands. */
export const resolve = (project: string, path: string): Promise<Did | undefined> => act(project, { what: 'resolve', path });
export const unmerge = (project: string): Promise<Did | undefined> => act(project, { what: 'unmerge' });
export const stop = (project: string): void => void actions.ask({ kind: 'repository-do', project, act: { what: 'stop' } });

export async function commit(project: string, files: readonly Chosen[]): Promise<void> {
  const { marks, words } = its(project);
  const did = await act(project, { what: 'commit', files, message: words.trim() === '' ? (its(project).repository?.message ?? '') : words.trim() });
  if (did?.ok === true) change(project, { words: '', before: undefined, marks: {}, made: did.commit === undefined ? undefined : { commit: did.commit, marks } });
}
export async function uncommit(project: string, commit: string): Promise<void> {
  const did = await act(project, { what: 'uncommit', commit });
  if (did?.ok !== true) return;
  const { words, made } = its(project);
  // Its words come back, unless others were begun.
  change(project, { marks: made?.commit === commit ? made.marks : {}, made: undefined, ...(words.trim() === '' ? { words: did.message ?? '' } : {}) });
}
export async function push(project: string, to: { readonly remote: string; readonly branch: string }, follow: boolean): Promise<void> {
  const last = its(project).repository?.last;
  if (last === undefined) return;
  change(project, { pushing: undefined });
  const did = await act(project, { what: 'push', commit: last.commit, ...to, ...(follow ? { follow } : {}) });
  if (did?.ok === true) {
    change(project, { offered: did.offered });
    // A request of this branch holds other commits now, and its checks run again.
    void askRequest(project, to, true);
  }
  if (did?.why === 'behind') await hear(project, false);
}
/** To another branch, or a new one; how it ended is for whoever asked. */
export async function move(project: string, to: Omit<Extract<RepositoryAct, { what: 'move' }>, 'what'>): Promise<Did | string> {
  const answer = await pressed({ kind: 'repository-do', project, act: { what: 'move', ...to } });
  if (!('did' in answer)) return failureOf(project, answer);
  if (answer.did.ok) {
    change(project, { marks: {}, ended: undefined, request: undefined, beside: undefined, pushing: undefined, looking: undefined, offered: undefined });
    moved(project);
  }
  return answer.did;
}
export async function branchesOf(project: string): Promise<readonly BranchView[] | string> {
  const answer = await actions.ask({ kind: 'repository-branches', project });
  return 'branches' in answer ? (answer.branches ?? []) : failureOf(project, answer);
}

/** Words by the model of the background; `take` puts them where they go. */
async function draft(project: string, about: { readonly files: readonly Chosen[] } | { readonly into: { readonly remote: string; readonly base: string } }): Promise<string | undefined> {
  if (its(project).doing !== undefined) return undefined;
  change(project, { doing: 'draft', ended: undefined });
  const answer = await actions.ask({ kind: 'draft-message', project, language: getPrefs().language, ...about });
  const made = 'draft' in answer ? answer.draft : { failed: failureOf(project, answer) };
  change(project, { doing: undefined, ...(made.text === undefined ? { ended: { act: 'draft', problem: made.failed ?? '' } } : {}) });
  return made.text;
}
export async function draftWords(project: string, files: readonly Chosen[]): Promise<void> {
  const before = its(project).words;
  const text = await draft(project, { files });
  if (text === undefined) return;
  // Typed on meanwhile: what the person wrote is what can be brought back.
  const now = its(project).words;
  change(project, { words: text, before: now.trim() === '' ? (before.trim() === '' ? undefined : before) : now });
}

// ---------- a request to merge

export async function lookAtRequest(project: string, remote: string, branch: string): Promise<void> {
  change(project, { request: 'loading', beside: true, ended: undefined });
  const answer = await actions.ask({ kind: 'merge-request', project, remote });
  if (its(project).request !== 'loading') return;
  change(project, 'request' in answer ? { request: { ...answer.request, remote, branch } } : { request: undefined, ended: { act: 'request', problem: failureOf(project, answer) } });
}
export function changeRequest(project: string, next: Partial<Asking>): void {
  const { request } = its(project);
  if (request !== undefined && request !== 'loading') change(project, { request: { ...request, ...next } });
}
export async function draftRequest(project: string): Promise<void> {
  const { request } = its(project);
  if (request === undefined || request === 'loading') return;
  const text = await draft(project, { into: { remote: request.remote, base: request.base } });
  if (text === undefined) return;
  const at = text.indexOf('\n');
  changeRequest(project, at < 0 ? { title: text } : { title: text.slice(0, at).trim(), body: text.slice(at).trim() });
}
/** Made by the host's tool, or its page prepared: then the address is given back, to be opened. */
export async function openRequest(project: string): Promise<string | undefined> {
  const { request, offered, doing } = its(project);
  if (request === undefined || request === 'loading' || doing !== undefined) return undefined;
  const { remote, base, branch, title, body } = request;
  change(project, { doing: 'request', ended: undefined });
  const form: RequestForm = { remote, base, branch, title: title.trim(), body: body.trim(), ...(offered === undefined ? {} : { offered }) };
  const answer = await pressed({ kind: 'merge-request-open', project, form });
  const made = 'requested' in answer ? answer.requested : undefined;
  change(project, { doing: undefined, ended: made?.unknown !== undefined ? undefined : made === undefined ? { act: 'request', problem: failureOf(project, answer) } : { act: 'request', requested: made }, ...(made?.ok === true ? { request: undefined } : {}) });
  if (made?.ok === true) void askRequest(project, { remote, branch }, true);
  return made?.by === 'page' ? made.url : undefined;
}
