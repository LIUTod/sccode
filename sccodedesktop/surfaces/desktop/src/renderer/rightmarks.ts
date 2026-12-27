/**
 * What the windows that may stand at the right hold in a session now, as the marks of the strip (`dock.ts`): the
 * strip draws them (`sidedock.tsx`).
 */

import { useMemo } from 'react';

import { useNews } from './asides.ts';
import { marksOf, speaks, waits, type Docked, type Held, type Mark, type Standing } from './dock.ts';
import { useUnsaved } from './filedrafts.ts';
import { useKept } from './kept.ts';
import { nameOf, pages } from './pages.ts';
import { fileKey } from './projectfiles.ts';
import { useChangedCount } from './review.ts';
import { useStore, type Tool } from './store.ts';
import { terms } from './terminals.ts';
import { newsOf } from './termnews.ts';
import { leadOf, work } from './work.ts';

/** `placed`: what the person put there; kept by who asks, so the marks are worked out again only when one of them is another. */
export function useMarks(placed: readonly Docked[], session: string, small?: Tool): Mark[] {
  const project = useStore((state) => state.sessions[session]?.project) ?? '';
  const lead = leadOf(session);
  const away = useStore((state) => state.away[session]);
  // As words: a program printing in one of them draws nothing here until what a mark says is another thing.
  const shells = terms.use((now) =>
    JSON.stringify(
      now.all
        // They are the project's: all of them where their window was open in this session, else only what its agent opened.
        .filter((one) => one.project === project && (one.session === session || now.fronts[session]?.front !== undefined))
        .map((one): Partial<Mark> => {
          const news = newsOf(one, now.looked[one.id], performance.timeOrigin);
          const dot: Standing | undefined = one.exited !== undefined ? (one.exited.code === 0 ? 'ok' : 'bad') : one.using !== undefined || one.busy ? 'running' : news === undefined ? undefined : news === 'itself' ? 'new' : 'unread';
          return { n: one.n, name: one.name, terminal: one.id, dot, front: now.fronts[session]?.front === one.id };
        }),
    ),
  );
  const web = pages.use((now) => now.views[lead]);
  const [file] = useKept<string | undefined>(fileKey(session), undefined);
  const unsaved = useUnsaved(project);
  const counted = placed.some((one) => one.tool === 'changes');
  const lines = useStore((state) => (counted ? state.sessions[session]?.lines : undefined));
  const inTurn = useStore((state) => state.sessions[session]?.running === true);
  const changed = useChangedCount(session, lines, inTurn);
  const members = useStore((state) => {
    const all = state.members[session]?.members ?? [];
    const working = all.filter((one) => one.working).length;
    return `${String(all.length)} ${String(working)} ${state.questions.some((one) => one.session === session && one.member !== undefined) ? 'waiting' : working > 0 ? 'running' : ''}`;
  });
  const news = useNews(session);
  const card = useStore((state) => state.asideCards[session] === true);
  const jobs = work.use((now) => `${String(now.jobs[lead]?.length ?? 0)} ${String(now.jobs[lead]?.filter((job) => job.ended === undefined).length ?? 0)}`);
  return useMemo(() => {
    const [there, working, dot] = members.split(' ');
    const [begun, running] = jobs.split(' ').map(Number);
    // Closed by the person: only those with something to say are still told of.
    const left = <T extends Pick<Mark, 'dot'>>(tool: Tool, all: readonly T[]): readonly T[] => (away?.includes(tool) === true ? all.filter(speaks) : all);
    const terminal = left('terminal', JSON.parse(shells) as Omit<Mark, 'key' | 'tool'>[]);
    const browser = left(
      'browser',
      (web?.pages ?? []).map((page): Omit<Mark, 'key' | 'tool'> => ({
        n: page.page,
        name: nameOf(page),
        page: page.page,
        icon: page.icon,
        dot: page.proof === true ? 'waiting' : web?.working?.now === true && web.working.page === page.page ? 'running' : page.unseen === true ? 'new' : undefined,
        front: page.page === web?.front,
      })),
    );
    const live: readonly (readonly [Tool, boolean])[] = [
      ['browser', browser.length > 0],
      ['terminal', terminal.length > 0],
      ['members', dot === 'running' || dot === 'waiting'],
      ['jobs', running! > 0],
      ['files', unsaved !== ''],
      // On its card it is in sight, where its marks are.
      ['aside', news !== undefined && !card],
    ];
    // The file being read; where there is none, or it is saved, one that is not.
    const files = unsaved.split('\n');
    const shown = unsaved === '' || (file !== undefined && files.includes(file)) ? file : files[0];
    const held: Held = {
      live: live.filter(([, is]) => is).map(([tool]) => tool),
      terminal,
      browser,
      others: {
        ...(project === '' ? {} : { files: { name: shown?.slice(shown.lastIndexOf('/') + 1), dot: unsaved === '' ? undefined : 'unsaved' } }),
        ...(changed === 0 ? {} : { changes: { count: changed } }),
        ...(there === '0' ? {} : { members: { count: Number(working), dot: dot === 'running' || dot === 'waiting' ? dot : undefined } }),
        ...(begun === 0 ? {} : { jobs: { count: running, dot: running! > 0 ? 'running' : undefined } }),
        ...(news === undefined ? {} : { aside: { dot: news } }),
      },
    };
    return marksOf(placed, held, small);
  }, [placed, small, away, shells, web, file, unsaved, changed, members, jobs, project, news, card]);
}

/** Whether a window can be put in the background now: one that waits there, or whose members or commands are at work (`dock.ts`). */
export function useWaits(tool: Tool): boolean {
  const members = useStore((state) => tool === 'members' && state.members[state.active]?.members.some((one) => one.working) === true);
  const lead = useStore((state) => leadOf(state.active));
  const jobs = work.use((now) => tool === 'jobs' && now.jobs[lead]?.some((job) => job.ended === undefined) === true);
  return waits(tool) || members || jobs;
}
