/** The host's part of one area: changes, undo, review, project files (`changes.ts`, `restore.ts`), and the person's own acts on the repository (`repository.ts`). */

import { resolve } from 'node:path';

import { localZone, sessionFolder } from '@sccode/home/store';
import { inside, real } from '@sccode/hands';

import type { Edited } from '../byhand.ts';
import { changesIn, type Changed, type Changes, type ChangesOf, type TurnChanged } from '../changes.ts';
import { dayIn } from '../digest.ts';
import { draftMessage } from '../draftmessage.ts';
import { repositoriesOf } from '../farrepository.ts';
import { pullRequests, type RequestForm, type RequestMade, type RequestView } from '../pullrequest.ts';
import { requestNews, type Handed, type NotRead, type OfBranch, type Standing, type Wanted } from '../requestnews.ts';
import { repositories, type BranchView, type Chosen, type Did, type RepositoryView } from '../repository.ts';
import type { UndoPlan } from '../restore.ts';
import { noteSpent } from '../usage.ts';
import type { TakeBack, TakenBack } from '../takeback.ts';
import type { FileSide } from '../fileside.ts';
import type { HostArea, HostParts } from './kit.ts';

export type { Edited } from '../byhand.ts';
export type { Changed, FileChange, TurnChanged } from '../changes.ts';
export type { PlannedFile, UndoPlan } from '../restore.ts';
export type { TakeBack, TakenBack } from '../takeback.ts';
export type { FileSide } from '../fileside.ts';
export type { RequestForm, RequestMade, RequestView } from '../pullrequest.ts';
export type { CheckView, Handed, NotRead, RequestNow, SaidThere, Standing, TalkView } from '../requestnews.ts';
export type { BranchView, Chosen, CommitView, Did, NotDone, PullView, RepositoryView } from '../repository.ts';
export type { NamedProgram, Unknown } from '../programs.ts';

/** What the person has done to the project's repository, by a press. */
export type RepositoryAct =
  | { readonly what: 'commit'; readonly files: readonly Chosen[]; readonly message: string }
  /** The commit made last from here, while it is not pushed: its changes are uncommitted again. */
  | { readonly what: 'uncommit'; readonly commit: string }
  | { readonly what: 'push'; readonly commit: string; readonly remote: string; readonly branch: string; readonly follow?: boolean }
  /** Hears what the remote has; no file changes. `quiet`: the window was opened, nobody pressed. */
  | { readonly what: 'fetch'; readonly quiet?: boolean }
  /** Takes in what was listed, up to `commit`. */
  | { readonly what: 'pull'; readonly commit: string }
  /** A file with a conflict is settled as it stands. */
  | { readonly what: 'resolve'; readonly path: string }
  /** Out of a merge under way, to how it was before it. */
  | { readonly what: 'unmerge' }
  /** To a branch: one here, one only the remote has, a new one. */
  | { readonly what: 'move'; readonly branch: string; readonly remote?: string; readonly create?: boolean }
  /** Ends what one of the others is running. */
  | { readonly what: 'stop' }
  /** The person looked at what an act would run (`why: 'programs'`) and lets these through, from now on. */
  | { readonly what: 'allow'; readonly marks: readonly string[] };

export type Requests =
  /** The files these turns changed, whoever did, with their lines; without `turns`, the session from its first moment to now. */
  | { readonly kind: 'changed'; readonly session: string; readonly turns?: readonly number[] }
  /** A changed file's two sides, by the names `changed` gave them. */
  | { readonly kind: 'sides'; readonly session: string; readonly path: string; readonly before?: string; readonly after?: string }
  /** What an undo to turn `to` would do to each file, worked out and not done. */
  | { readonly kind: 'undo-plan'; readonly session: string; readonly to: number }
  /** One file, or a stretch of one, put back as it was; what was put back, back again. Refused while a turn runs. */
  | { readonly kind: 'take-back'; readonly session: string; readonly what: TakeBack }
  /**
   * The person changed a file of the session's project themselves (`byhand.ts`): `text` as `toEdit` gives it, `was` the
   * contents they had in front of them; none, and it is made anew. While a turn runs, too.
   */
  | { readonly kind: 'save-file'; readonly session: string; readonly path: string; readonly text: string; readonly was?: string }
  /** How the project's repository stands: its branch, what a push would take where, what is staged. */
  | { readonly kind: 'repository'; readonly project: string }
  | { readonly kind: 'repository-branches'; readonly project: string }
  | { readonly kind: 'repository-do'; readonly project: string; readonly act: RepositoryAct }
  /** What a request to merge this branch would hold, and how this host takes one. */
  | { readonly kind: 'merge-request'; readonly project: string; readonly remote: string }
  | { readonly kind: 'merge-request-open'; readonly project: string; readonly form: RequestForm }
  /** How the request of this branch stands at its host: its checks, and what others wrote on it (`requestnews.ts`). `fresh`: the person pressed for it. */
  | ({ readonly kind: 'merge-request-now'; readonly project: string; readonly fresh?: true } & OfBranch)
  /** Words for a conversation, for the person to look at and send: its failed checks, or these comments. */
  | ({ readonly kind: 'merge-request-words'; readonly project: string; readonly of: Wanted } & OfBranch)
  /** Words for a commit of these files, or for a request to merge into `base`, by the model of the background. */
  | { readonly kind: 'draft-message'; readonly project: string; readonly language: 'zh' | 'en'; readonly files?: readonly Chosen[]; readonly into?: { readonly remote: string; readonly base: string } };
export type Answers =
  | { readonly turns: readonly TurnChanged[] }
  | { readonly whole: Changed }
  | { readonly before?: FileSide; readonly after?: FileSide }
  | { readonly plan: UndoPlan }
  | { readonly taken: TakenBack }
  | { readonly edited: Edited }
  /** None: the folder is in no repository. */
  | { readonly repository?: RepositoryView }
  | { readonly branches?: readonly BranchView[] }
  | { readonly did: Did }
  | { readonly request: RequestView }
  | { readonly requested: RequestMade }
  | { readonly standing: Standing }
  | { readonly words: { readonly handed?: Handed; readonly unread?: NotRead } }
  | { readonly draft: { readonly text?: string; readonly failed?: string } };
export type Notices = never;

/** The person waits beside it: longer than this, and they write it themselves. */
const DRAFT_MS = 90_000;

export function changes(parts: HostParts): HostArea<Requests, Answers> {
  /** By what they are read from, so what a turn changed is worked out once for as long as its session is open. */
  const known = new WeakMap<object, Changes>();
  const of = (id: string): Changes => {
    const lead = parts.sessions().some((session) => session.id === id) ? undefined : parts.leadOf(id);
    if (lead === undefined) {
      const session = parts.known(id);
      const had = known.get(session) ?? changesIn(session);
      known.set(session, had);
      return had;
    }
    // A member's record is its lead's to write; its files are in its own folder, and it takes no snapshots.
    const its = parts.known(lead.lead).member(id);
    if (its === undefined) throw new Error(`session ${id} is not one of ${lead.lead}'s members`);
    const member: ChangesOf = { folder: sessionFolder(parts.home, id), lines: () => its.lines, snapshots: () => undefined, running: its.working };
    return changesIn(member);
  };
  /** Written once, by the session it was changed in (a member's: its lead's, which takes the snapshots); whoever else is at work there hears of it. */
  const saveFile = async ({ session: id, path, text, was }: Extract<Requests, { kind: 'save-file' }>): Promise<Edited> => {
    const lead = parts.sessions().some((session) => session.id === id) ? undefined : parts.leadOf(id);
    const session = parts.known(lead?.lead ?? id);
    const [head] = lead === undefined ? [] : (session.member(id)?.lines ?? []);
    const { edited, change } = await session.edit({ path: head?.kind === 'session' ? resolve(head.project, path) : path, text, ...(was === undefined ? {} : { was }) });
    if (change !== undefined)
      for (const one of parts.sessions()) {
        if (![parts.summary(one.id).project, ...one.folders().map((folder) => folder.path)].some((root) => inside(change.path, root))) continue;
        if (one !== session && one.running) one.edited(change);
        for (const member of one.members()) if (member.working) one.at(member.session)?.edited(change);
      }
    return edited;
  };
  const { env, tools } = parts.setup;
  const setting = { ...(env === undefined ? {} : { env: async () => env }), ...(tools === undefined ? {} : { tools }) };
  const its = repositoriesOf(repositories(setting), parts.repositoryThere);
  const requests = pullRequests(its, (project) => parts.repositoryThere(project) !== undefined);
  const news = requestNews(its, { now: parts.now });
  const stopping = new AbortController();
  /** The files under a turn at work would change without it knowing. */
  const atWork = (project: string): boolean => {
    const its = real(project);
    return parts.sessions().some((session) => session.running && (parts.summary(session.id).project === its || session.folders().some(({ path }) => inside(path, its) || inside(its, path))));
  };
  /** Acts not begun yet, while it is looked at what they would run: a stop is for them too. */
  const looking = new Set<{ readonly project: string; stopped?: true }>();
  const act = async (project: string, asked: RepositoryAct): Promise<Did> => {
    const under = (): boolean => (asked.what === 'move' || asked.what === 'pull' || asked.what === 'resolve' || asked.what === 'unmerge') && atWork(project);
    if (under()) return { ok: false, said: '', why: 'running' };
    if (asked.what === 'allow') {
      parts.programs.allow(project, asked.marks);
      return { ok: true, said: '' };
    }
    if (asked.what === 'stop') {
      const early = [...looking].filter((one) => one.project === real(project));
      for (const one of early) one.stopped = true;
      return { ok: its.stop(project) || early.length > 0, said: '' };
    }
    const mine: { readonly project: string; stopped?: true } = { project: real(project) };
    if (!(asked.what === 'fetch' && asked.quiet === true)) looking.add(mine);
    const unknown = await parts.programs.unknown(project).finally(() => looking.delete(mine));
    if (mine.stopped === true) return { ok: false, said: '', why: 'stopped' };
    // Nobody pressed anything: the remote is heard when they do.
    if (unknown !== undefined) return asked.what === 'fetch' && asked.quiet === true ? { ok: true, said: '' } : { ok: false, said: '', why: 'programs', unknown };
    // A turn may have begun meanwhile.
    if (under()) return { ok: false, said: '', why: 'running' };
    switch (asked.what) {
      case 'commit':
        return its.commit(project, asked.files, asked.message);
      case 'uncommit':
        return its.uncommit(project, asked.commit);
      case 'push':
        return its.push(project, asked);
      case 'fetch':
        return its.fetch(project, asked);
      case 'pull':
        return its.pull(project, asked.commit);
      case 'resolve':
        return its.resolve(project, asked.path);
      case 'unmerge':
        return its.unmerge(project);
      case 'move':
        return its.move(project, asked);
    }
  };
  const opened = async (project: string, form: RequestForm): Promise<RequestMade> => {
    const unknown = await parts.programs.unknown(project);
    return unknown === undefined ? requests.open(project, form) : { ok: false, said: '', by: 'tool', unknown };
  };
  return {
    kinds: ['changed', 'sides', 'undo-plan', 'take-back', 'save-file', 'repository', 'repository-branches', 'repository-do', 'merge-request', 'merge-request-open', 'merge-request-now', 'merge-request-words', 'draft-message'],
    async handle(request) {
      switch (request.kind) {
        case 'changed':
          return request.turns === undefined ? { whole: await of(request.session).all() } : { turns: await of(request.session).turns(request.turns) };
        case 'sides': {
          const session = of(request.session);
          const [before, after] = await Promise.all([request.before, request.after].map((ref) => (ref === undefined ? undefined : session.side(ref, request.path))));
          return { ...(before === undefined ? {} : { before }), ...(after === undefined ? {} : { after }) };
        }
        case 'undo-plan':
          return { plan: await parts.known(request.session).planUndo(request.to) };
        case 'take-back':
          return { taken: await parts.known(request.session).takeBack(request.what) };
        case 'save-file':
          return { edited: await saveFile(request) };
        case 'repository': {
          const repository = await its.look(request.project);
          return repository === undefined ? {} : { repository };
        }
        case 'repository-branches': {
          const found = await its.branches(request.project);
          return found === undefined ? {} : { branches: found.branches };
        }
        case 'repository-do':
          return { did: await act(request.project, request.act) };
        case 'merge-request': {
          const view = await requests.look(request.project, request.remote);
          // Signed in there, by a press of the person's: it is a host of theirs.
          if (view.by === 'tool') news.trusts(view.host!);
          return { request: view };
        }
        case 'merge-request-open':
          return { requested: await opened(request.project, request.form) };
        case 'merge-request-now':
          return { standing: await news.stands(request.project, request, request.fresh) };
        case 'merge-request-words':
          return { words: await news.words(request.project, request, request.of) };
        case 'draft-message': {
          const small = parts.background();
          if (small === undefined) throw new Error('no model is set up');
          const about = request.into === undefined ? await its.about(request.project, request.files ?? []) : await its.about(request.project, request.into);
          const { text, failed, cost } = await draftMessage(small.model, { of: request.into === undefined ? 'commit' : 'request', language: request.language, ...about }, AbortSignal.any([stopping.signal, AbortSignal.timeout(DRAFT_MS)]));
          noteSpent(parts.home, { day: dayIn(parts.setup.timeZone ?? localZone(), parts.now()), what: 'message', model: small.name, project: request.project, cost });
          return { draft: { ...(text === undefined ? {} : { text }), ...(failed === undefined ? {} : { failed }) } };
        }
      }
    },
    close: () => stopping.abort(),
  };
}
