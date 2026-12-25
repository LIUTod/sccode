/**
 * Copies of a project for sessions to work in (`copies.ts`): made, looked at, brought to the project and taken away as
 * the person asks. A session begins in one as in any folder (`open`, with the copy's folder as the project). One whose
 * sessions were never spoken in, and in which nothing was done, is taken away when none of them is open.
 */

import { inside, real } from '@sccode/hands';

import { copiesIn, copies as copiesOf, copyAt, type Copy, type CopyDone, type CopyNote, type CopyView } from '../copies.ts';
import { repositories } from '../repository.ts';
import type { HostArea, HostParts } from './kit.ts';

export type { CopyDone, CopyFile, CopyNote, CopyView, CopyWhy } from '../copies.ts';
export type { OnlyHere } from '../onlyhere.ts';

export type CopyAct =
  /** What is in it goes into the project's files, not committed: all of it, or nothing and why. */
  | { readonly what: 'bring' }
  /** Its work becomes a branch of the project; what is not committed is committed first, with these words. */
  | { readonly what: 'branch'; readonly name: string; readonly message: string }
  /** `force`: also with work in it that was not brought over. */
  | { readonly what: 'remove'; readonly force?: true };

export type Requests =
  /** A copy of this project, as it was last committed; `open` begins a session in it. */
  | { readonly kind: 'copy-make'; readonly project: string }
  /** The copy a session's folder is, as it stands. */
  | { readonly kind: 'copy'; readonly project: string }
  /** Every copy there is, with the sessions in it. */
  | { readonly kind: 'copies' }
  | { readonly kind: 'copy-do'; readonly project: string; readonly act: CopyAct };
export type Answers =
  | { readonly copyDid: CopyDone }
  /** None: the folder is no copy, or was taken away. */
  | { readonly copy?: CopyView }
  | { readonly copies: readonly (CopyView & { readonly sessions: readonly string[]; readonly problem?: string })[] };
export type Notices = never;

export function copies(parts: HostParts): HostArea<Requests, Answers> {
  const its = copiesOf({ home: parts.home, run: repositories(parts.setup.env === undefined ? {} : { env: async () => parts.setup.env! }).run, now: parts.now });
  /** One act at a time on each. */
  const busy = new Set<string>();
  /** Not looked through since it was made or a session in it was open. */
  const unsure = new Set(copiesIn(parts.home).map((copy) => copy.id));
  /** Those that were to go and could not (a program that was ending still held a file, say): when that was, and how often. */
  const held = new Map<string, { readonly at: number; readonly times: number }>();

  const sessionsIn = (copy: Copy) => parts.digests.all().filter((one) => one.lead === undefined && one.aside !== true && one.belongs !== undefined && inside(one.project, copy.folder));
  const openIn = (folder: string) => parts.sessions().filter((session) => inside(parts.summary(session.id).project, folder));
  const alone = async (copy: Copy, act: () => Promise<CopyDone>): Promise<CopyDone> => {
    if (busy.has(copy.id)) return { ok: false, why: 'busy' };
    busy.add(copy.id);
    try {
      return await act();
    } finally {
      busy.delete(copy.id);
    }
  };
  const tellSessions = (copy: Copy, note: CopyNote): void => {
    for (const session of openIn(copy.folder)) if (!session.running) session.ofCopy(note);
  };
  const remove = async (copy: Copy, force: boolean): Promise<CopyDone> => {
    const view = await its.look(copy).catch(() => undefined);
    const lost = view === undefined || (view.brought !== true && view.kept !== true && view.count + view.commits > 0);
    const only = force ? undefined : await its.only(copy);
    if (!force && (lost || only !== undefined)) return { ok: false, why: 'work', ...(lost && view !== undefined ? { files: view.files } : {}), ...(only === undefined ? {} : { only }) };
    // Nothing may hold a file of it open, and a session goes on elsewhere only from its record. Words sent there while
    // git looked have begun a turn that nobody was asked about.
    const open = openIn(copy.folder);
    if (open.some((session) => session.running)) return { ok: false, why: 'running' };
    tellSessions(copy, { state: 'removed', ...(view?.brought === true ? { files: view.count } : {}), ...(view?.kept === true ? { branch: copy.branch } : {}), ...(lost ? { lost } : {}) });
    for (const session of open) await parts.close(session.id);
    for (const one of parts.terminals.list().map((each) => each.view())) if (inside(one.project, copy.folder)) await parts.terminals.close(one.id, 'person');
    return its.remove(copy, force);
  };
  const act = (copy: Copy, asked: CopyAct): Promise<CopyDone> =>
    alone(copy, async () => {
      // Files under a turn at work would change without it knowing, or go.
      const atWork = [...openIn(copy.folder), ...(asked.what === 'bring' ? parts.sessions().filter((session) => parts.summary(session.id).project === copy.of) : [])].some((session) => session.running);
      if (atWork) return { ok: false, why: 'running' };
      if (asked.what === 'remove') return remove(copy, asked.force === true);
      // What is brought over goes through the project's repository too.
      const unknown = (await parts.programs.unknown(copy.project)) ?? (asked.what === 'bring' ? await parts.programs.unknown(copy.of) : undefined);
      if (unknown !== undefined) return { ok: false, why: 'programs', unknown };
      const [done, only] = await Promise.all(asked.what === 'bring' ? [its.bring(copy), its.only(copy)] : [its.branchOff(copy, asked.name, asked.message)]);
      if (done.ok) tellSessions(copy, { state: 'brought', ...(asked.what === 'bring' ? { files: done.files?.length ?? 0 } : { branch: asked.name }) });
      return done.ok && only !== undefined ? { ...done, only } : done;
    });

  return {
    kinds: ['copy-make', 'copy', 'copies', 'copy-do'],
    async handle(request) {
      switch (request.kind) {
        case 'copy-make': {
          const from = copyAt(parts.home, request.project)?.of ?? real(request.project);
          const unknown = await parts.programs.unknown(from);
          if (unknown !== undefined) return { copyDid: { ok: false, why: 'programs', unknown } };
          const made = await its.make(from);
          const copy = made.project === undefined ? undefined : copyAt(parts.home, made.project);
          if (copy !== undefined) {
            unsure.add(copy.id);
            await parts.programs.seen(copy.project);
          }
          return { copyDid: made };
        }
        case 'copy': {
          const copy = copyAt(parts.home, request.project);
          return copy === undefined ? {} : { copy: await its.look(copy) };
        }
        case 'copies':
          return {
            copies: await Promise.all(
              copiesIn(parts.home).map(async (copy) => {
                const sessions = sessionsIn(copy).map((one) => one.id);
                try {
                  return { ...(await its.look(copy)), sessions };
                } catch (error) {
                  const { project, of, branch, made, left } = copy;
                  return { project, of, branch, made, left, there: true, files: [], count: 0, commits: 0, sessions, problem: error instanceof Error ? error.message : String(error) };
                }
              }),
            ),
          };
        case 'copy-do': {
          const copy = copyAt(parts.home, request.project);
          return { copyDid: copy === undefined ? { ok: false, why: 'gone' } : await act(copy, request.act) };
        }
      }
    },
    /** Looked at once after its last session was closed: nothing is run while nothing changes. */
    async beat() {
      for (const id of [...unsure]) {
        const copy = copiesIn(parts.home).find((one) => one.id === id);
        if (copy === undefined) {
          unsure.delete(id);
          continue;
        }
        // Made a moment ago, its session is not open yet.
        const now = parts.now().getTime();
        const before = held.get(id);
        if (openIn(copy.folder).length > 0 || now - Math.max(Date.parse(copy.made), before?.at ?? 0) < 60_000) continue;
        unsure.delete(id);
        held.delete(id);
        const untouched = !sessionsIn(copy).some((one) => one.turns > 0) && (await its.untouched(copy).catch(() => undefined));
        if (untouched === false) continue;
        const done = untouched === undefined ? undefined : await alone(copy, () => remove(copy, false)).catch(() => undefined);
        if (done?.ok === true || done?.why === 'work' || (before?.times ?? 0) >= 5) continue;
        unsure.add(id);
        held.set(id, { at: now, times: (before?.times ?? 0) + 1 });
      }
    },
  };
}
