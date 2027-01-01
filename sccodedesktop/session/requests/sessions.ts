/**
 * The host's part of one area: the history (names, pinned, archived, deleted), projects, schedules and their runs,
 * what is going on for the workbench.
 */

import { existsSync, readFileSync, statSync } from 'node:fs';

import { addSchedule, badEvery, bringBack, changeSchedule, changeSettings, holderGone, keepProject, keepSession, lastRuns, latest, localZone, markMissed, mend, moveAside, next, noteRun, noteRunEnds, purge, readRecord, readRuns, readSchedules, sessionFolder, settleShelf, TRASH_DAYS, type Every, type RunEnd, type Schedule, type ScheduleChange, type ScheduleRun } from '@sccode/home/store';
import type { Line, TurnReason } from '@sccode/home/format';
import { real } from '@sccode/hands';

import { capped, PAUSED_THEN, type Together } from '../allowance.ts';
import { takeAwayLeft } from '../asitwas.ts';
import { changesIn } from '../changes.ts';
import { dayStart } from '../clock.ts';
import { membersIn, type MemberView } from '../crew.ts';
import { type Digest, dayIn } from '../digest.ts';
import { doingOf, follow, type Doing } from '../doing.ts';
import { goalGoesOn } from '../goal.ts';
import { commandsOn } from '../owncommands.ts';
import type { SessionSummary } from '../protocol.ts';
import { whileAway } from '../report.ts';
import { scheduleView, type ScheduleView } from '../schedule.ts';
import { empty, shelfOf, titles } from '../summary.ts';
import type { Session } from '../session.ts';
import { askTitle, greets, plainLine, taskName } from '../titles.ts';
import { tracking, type Tracking, type TrackTurn } from '../track.ts';
import { transcript } from '../transcript.ts';
import { went, type FilesWent, type TurnWent } from '../went.ts';
import { noteSpent } from '../usage.ts';
import type { HostArea, HostParts } from './kit.ts';

/** What the person writes of a schedule: every field for a new one but the last three. */
export interface ScheduleForm extends ScheduleChange {
  readonly task?: string;
}

export interface ProjectView {
  readonly path: string;
  /** Its folder is on this computer now. */
  readonly there: boolean;
  /** Sessions begun in it (archived ones too). */
  readonly sessions: number;
  /** When one of them last grew. */
  readonly last?: string;
  readonly pinned?: string;
  /** The folders a new session in it begins with, beside its own (`folders.ts`). */
  readonly folders?: readonly string[];
}

export interface DeletedView {
  readonly id: string;
  readonly title: string;
  readonly project: string;
  readonly deleted: string;
  /** When it is removed for good. */
  readonly until: string;
}

/**
 * A time a schedule came due or was run by hand: how it went, for those that began (what the person did in its session
 * later is not in it). Without a state, and with a session: nothing is known of it any more.
 */
export interface RunView extends Omit<ScheduleRun, 'end'>, Partial<Omit<RunEnd, 'session' | 'ended' | 'state'>> {
  readonly state?: TurnReason | 'running';
  /** Its session is not there any more. */
  readonly gone?: true;
}

/** How a run went, as far as its session's record says. */
type Went = Partial<Omit<RunEnd, 'session' | 'state'>> & Pick<RunView, 'state'>;

/** How many runs came out how: by a schedule's id, and a day of the person's (`2026-12-23`). One not made is `missed`, one nothing is known of `unknown`, one done but for what its last answer left undone `left`. */
export type RunDays = Readonly<Record<string, Readonly<Record<string, Readonly<Partial<Record<TurnReason | 'left' | 'running' | 'missed' | 'unknown', number>>>>>>>;

/** The program that runs the sessions: its number in the system, the seconds of a processor it has used since it began, and its memory in bytes. */
export interface Program {
  readonly pid: number;
  readonly cpu: number;
  readonly memory: number;
}

export type Requests =
  /** What the person sets about a session: its name ('' for none of theirs), pinned, archived. */
  | { readonly kind: 'keep-session'; readonly session: string; readonly title?: string; readonly pinned?: boolean; readonly archived?: boolean }
  /** Moved aside for thirty days with its members, then gone; not one at work, nor one another session carries on from. */
  /** One at work is refused, unless what goes on in it is to be stopped first (`stop`). */
  | { readonly kind: 'delete-session'; readonly session: string; readonly stop?: true }
  | { readonly kind: 'deleted-sessions' }
  | { readonly kind: 'restore-session'; readonly session: string }
  /** The projects worked in or chosen: pinned first, then the latest. */
  | { readonly kind: 'projects' }
  /** What the person sets about one: chosen, pinned, taken out of the list. */
  | { readonly kind: 'keep-project'; readonly project: string; readonly added?: true; readonly pinned?: boolean; readonly removed?: true }
  /** Every session with something under way. */
  | { readonly kind: 'doing' }
  /** What this program itself uses of the computer (`Program`). */
  | { readonly kind: 'program' }
  /** How the last turn of one that is at nothing now went, open or not (`went.ts`). */
  | { readonly kind: 'went'; readonly session: string }
  /** When it did what, its turns that went on at that time (ms) or since, open or not (`track.ts`). From then on what comes to that is told with `doing`. */
  | { readonly kind: 'track'; readonly session: string; readonly since: number }
  /** A schedule made, or (`schedule`) changed: only what is given. */
  | { readonly kind: 'save-schedule'; readonly schedule?: string; readonly set: ScheduleForm }
  /** Run now, whatever its times: they stay as they are. */
  | { readonly kind: 'run-schedule'; readonly schedule: string }
  /** What holds for all of them together, what is given changed first: every one paused or going on; the tokens their runs may spend in a day (null: no limit). */
  | { readonly kind: 'all-schedules'; readonly paused?: boolean; readonly cap?: number | null }
  /**
   * Its runs, the latest first: ten unless more are asked for, or those of one of the person's days (`day`). Without
   * `schedule`, the last run of each there is. `days`: how those of so many days came out as well, today's among them.
   */
  | { readonly kind: 'schedule-runs'; readonly schedule?: string; readonly limit?: number; readonly day?: string; readonly days?: number }
  /** The next times something would run, as the person writes when; or why it cannot be used. */
  | { readonly kind: 'when-next'; readonly every: Every; readonly timeZone?: string };
export type Answers =
  | { readonly summary: SessionSummary }
  | { readonly removed: true }
  | { readonly removed: false; readonly why: 'running' | 'carried' | 'elsewhere'; readonly by?: readonly { readonly id: string; readonly title: string }[] }
  | { readonly deleted: readonly DeletedView[] }
  /** `project`: the one just kept, by the folder's own name (a link to it is the same project). */
  | { readonly projects: readonly ProjectView[]; readonly project?: string }
  | { readonly doing: Readonly<Record<string, Doing>> }
  | { readonly program: Program }
  /** None: it had no turn, or one is under way. */
  | { readonly went?: TurnWent }
  | { readonly track: readonly TrackTurn[] }
  | { readonly schedule: ScheduleView }
  | { readonly together: Together }
  | { readonly ran: string }
  | { readonly runs: readonly RunView[]; readonly days?: RunDays }
  | { readonly next: readonly string[]; readonly bad?: string };
export type Notices =
  /** A session's line in the lists changed, or it left them (deleted). */
  | { readonly notice: 'listed'; readonly session: string; readonly summary?: SessionSummary }
  /** What a session is doing now, a few times a second at most; null: nothing any more. `track`: what began or ended since the last, of one whose track was asked for. */
  | { readonly notice: 'doing'; readonly session: string; readonly doing: Doing | null; readonly track?: readonly TrackTurn[] }
  /** The schedules changed: made, changed, run, taken away. */
  | { readonly notice: 'schedules-changed' };

/** How long changes to one session are gathered before they are told. */
const GATHER_MS = 250;
/** A session is asked a name for from at most this many turns, when none comes. */
const MOST_NAMELESS = 3;
/** How many of the next times are said as the person writes when. */
const NEXT_TIMES = 3;
const RUNS = 10;
/** The last words of a run are kept so long: a line or two of a list. */
const SAID = 300;
/** So many of the files a turn changed are named. */
const FILES_WENT = 6;
/** How long the runs' records are read before other work is let through: less than a frame. */
const SLICE_MS = 10;

export function sessions(parts: HostParts): HostArea<Requests, Answers> {
  const { home, digests } = parts;
  const zone = parts.setup.timeZone ?? localZone();
  const stopping = new AbortController();

  // ---------- what changed, told a few times a second

  const followed = new Map<string, ReturnType<typeof follow>>();
  const last = new Map<string, string>();
  /** The tracks asked for, of sessions that are open. */
  const tracks = new Map<string, Tracking>();
  const doing = (session: Session): Doing | undefined => {
    let its = followed.get(session.id);
    if (its === undefined) followed.set(session.id, (its = follow()));
    return doingOf(session, its);
  };
  const changed = new Map<string, { listed: boolean; doing: boolean }>();
  let telling: ReturnType<typeof setTimeout> | undefined;
  const soon = (id: string, what: { listed?: true; doing?: true }): void => {
    const now = changed.get(id) ?? { listed: false, doing: false };
    changed.set(id, { listed: now.listed || what.listed === true, doing: now.doing || what.doing === true });
    telling ??= setTimeout(tellAll, GATHER_MS);
  };
  function tellAll(): void {
    telling = undefined;
    const now = [...changed];
    changed.clear();
    for (const [id, what] of now) {
      if (what.listed) tellListed(id);
      if (!what.doing) continue;
      const session = parts.sessions().find((one) => one.id === id);
      const its = session === undefined ? undefined : doing(session);
      const followedTrack = tracks.get(id);
      if (session === undefined) (followed.delete(id), tracks.delete(id));
      else followedTrack?.read(session.lines());
      const track = followedTrack?.fresh() ?? [];
      const said = JSON.stringify(its ?? null);
      if ((last.get(id) ?? 'null') === said && track.length === 0) continue;
      if (its === undefined) last.delete(id);
      else last.set(id, said);
      parts.tell({ notice: 'doing', session: id, doing: its ?? null, ...(track.length === 0 ? {} : { track }) });
    }
  }
  function tellListed(id: string): void {
    const digest = digests.of(id);
    if (digest === undefined || digest.lead !== undefined || empty(digest)) return;
    parts.tell({ notice: 'listed', session: id, ...(digest.aside === true ? {} : { summary: parts.summary(id) }) });
  }

  // ---------- names

  const asking = new Set<string>();
  /** The turns asked about that no name came of, by session. */
  const nameless = new Map<string, Set<number>>();
  /**
   * One short line from the model, once a turn is done that says what the session is about; a greeting does not, and is
   * not asked about. Only where sessions are listed, and never over a name the person or a schedule gave; one a model
   * made from a greeting, before greetings were passed over, is made again.
   */
  const name = async (session: Session): Promise<void> => {
    const { id } = session;
    if (parts.setup.face !== 'window' || asking.has(id) || parts.leadOf(id) !== undefined) return;
    const had = shelfOf(home).sessions[id];
    if (had?.title !== undefined && (had.titleBy !== 'model' || had.titleFrom !== undefined)) return;
    const turns = transcript(session.lines()).turns.filter((turn) => turn.state === 'done' && turn.by === 'person');
    const words = (turn: (typeof turns)[number], who: 'person' | 'agent'): string => turn.items.flatMap((item) => (item.kind === 'words' && item.who === who ? item.parts.flatMap((part) => (part.type === 'text' ? [part.text] : [])) : [])).join('\n').trim();
    if (had?.title !== undefined && turns[0] !== undefined && !greets(words(turns[0], 'person'))) {
      keepSession(home, id, { titleFrom: turns[0].n });
      return;
    }
    const tried = nameless.get(id) ?? new Set<number>();
    const from = tried.size >= MOST_NAMELESS ? undefined : turns.find((turn) => !tried.has(turn.n) && words(turn, 'person') !== '' && !greets(words(turn, 'person')));
    const small = parts.background(id);
    if (from === undefined || small === undefined) return;
    asking.add(id);
    const { title, cost } = await askTitle(small.model, { said: words(from, 'person'), answered: words(from, 'agent') }, stopping.signal).finally(() => asking.delete(id));
    const its = digests.of(id);
    const project = its?.belongs ?? its?.project;
    noteSpent(home, { day: dayIn(zone, parts.now()), what: 'title', model: small.name, ...(project === undefined ? {} : { project }), cost });
    if (stopping.signal.aborted) return;
    if (title === undefined) {
      nameless.set(id, tried.add(from.n));
      return;
    }
    // Named by the person meanwhile: theirs stands.
    if (shelfOf(home).sessions[id]?.title !== had?.title) return;
    keepSession(home, id, { title, titleBy: 'model', titleFrom: from.n });
    soon(id, { listed: true });
  };

  // ---------- one at a time

  const summaryAfter = (id: string): { readonly summary: SessionSummary } => {
    soon(id, { listed: true });
    return { summary: parts.summary(id) };
  };
  const own = (id: string) => {
    const digest = digests.of(id);
    if (digest === undefined || digest.lead !== undefined) throw new Error(`there is no session ${id}`);
    return digest;
  };

  /** Another program (a second sccode, a run without a window) is writing this record now. */
  const heldElsewhere = (id: string): boolean => {
    try {
      return !holderGone(JSON.parse(readFileSync(sessionFolder(home, id).lock, 'utf8')) as object);
    } catch {
      return false;
    }
  };

  /** The sessions of a session's members; its side questions are inside its own folder. */
  const membersOf = (id: string): string[] => digests.all().flatMap((one) => (one.lead?.session === id && one.side !== true ? [one.id] : []));
  const remove = async (id: string, stop: boolean): Promise<Answers> => {
    own(id);
    const session = parts.sessions().find((one) => one.id === id);
    if (!stop && session !== undefined && (doing(session) !== undefined || commandsOn(session.lines()).some((one) => one.end === undefined))) return { removed: false, why: 'running' };
    const all = digests.all();
    const kept = shelfOf(home).sessions;
    const members = membersOf(id);
    // A session carrying this one on reads its record: without it, it would lose the conversation it began from.
    const carrying = all.filter((one) => one.aside !== true && one.lead?.session !== id && one.from !== undefined && 'session' in one.from && (one.from.session === id || members.includes(one.from.session)));
    const titled = titles((other) => all.find((one) => one.id === other), kept);
    if (carrying.length > 0) return { removed: false, why: 'carried', by: carrying.map((one) => ({ id: one.id, title: titled(one.id) })) };
    if (stop && session !== undefined) {
      // By the person's hand, not cut off by the closing: back again, it does not go on by itself.
      session.stop();
      await session.halt();
    }
    await parts.close(id);
    if ([id, ...members].some(heldElsewhere)) return { removed: false, why: 'elsewhere' };
    moveAside(home, id, members, parts.now());
    // Nor found by what was said in them.
    for (const gone of [id, ...members]) void parts.search.grown(gone);
    tellListed(id);
    return { removed: true };
  };

  const deleted = (): DeletedView[] => {
    const all = new Map(digests.all().map((digest) => [digest.id, digest]));
    const shelf = shelfOf(home).sessions;
    const titled = titles((id) => all.get(id), shelf);
    return Object.entries(shelf)
      .flatMap(([id, kept]) => {
        const digest = all.get(id);
        if (kept.deleted === undefined || kept.lead !== undefined || digest === undefined) return [];
        return [{ id, title: titled(id), project: digest.project, deleted: kept.deleted, until: new Date(Date.parse(kept.deleted) + TRASH_DAYS * 86_400_000).toISOString() }];
      })
      .sort((a, b) => (a.deleted < b.deleted ? 1 : -1));
  };

  // ---------- projects

  const projects = (): ProjectView[] => {
    const { projects: kept, sessions: marks } = shelfOf(home);
    const found = new Map<string, { sessions: number; last: string; folders?: Digest['folders'] }>();
    for (const digest of digests.all()) {
      if (digest.lead !== undefined || digest.aside === true || marks[digest.id]?.deleted !== undefined || empty(digest) || digest.project === '') continue;
      const path = digest.belongs ?? digest.project;
      const one = found.get(path) ?? found.set(path, { sessions: 0, last: '' }).get(path)!;
      one.sessions += 1;
      if (digest.updated > one.last) one.last = digest.updated;
      if (digest.folders !== undefined && digest.folders.at >= (one.folders?.at ?? '')) one.folders = digest.folders;
    }
    for (const [path, { added }] of Object.entries(kept)) if (added !== undefined && !found.has(path)) found.set(path, { sessions: 0, last: '' });
    /** When it was last touched: worked in, or chosen. */
    const moved = (path: string, latest: string): string => [latest, kept[path]?.added ?? ''].sort().at(-1)!;
    return [...found]
      .filter(([path, { last: latest }]) => kept[path]?.removed === undefined || kept[path].removed < moved(path, latest))
      .sort(([a, one], [b, two]) => Number(kept[b]?.pinned !== undefined) - Number(kept[a]?.pinned !== undefined) || (moved(a, one.last) < moved(b, two.last) ? 1 : -1))
      .map(([path, { sessions: count, last: latest, folders }]) => ({ path, there: existsSync(path), sessions: count, ...(latest === '' ? {} : { last: latest }), ...(kept[path]?.pinned === undefined ? {} : { pinned: kept[path].pinned }), ...(folders === undefined || folders.paths.length === 0 ? {} : { folders: folders.paths }) }));
  };

  // ---------- schedules

  const nextTimes = (every: Every, timeZone: string, now: Date, count: number): Date[] => {
    const times: Date[] = [];
    for (let after = now; times.length < count; ) {
      const at = next(every, after, timeZone, every.kind === 'rule' ? now : new Date(0));
      if (at === undefined) break;
      times.push(at);
      after = at;
    }
    return times;
  };
  const badZone = (timeZone: string): string | undefined => {
    try {
      new Intl.DateTimeFormat('en', { timeZone });
      return undefined;
    } catch {
      return `there is no time zone ${timeZone}`;
    }
  };
  /** Why a schedule cannot be kept as written, or undefined when it can. */
  const fault = (form: ScheduleForm & { readonly timeZone: string }, now: Date): string | undefined => {
    if (form.task !== undefined && form.task.trim() === '') return 'say what each run is to do';
    if (form.project !== undefined && !existsSync(form.project)) return `the project ${form.project} is not there`;
    if (form.budget !== undefined && (!Number.isInteger(form.budget) || form.budget <= 0)) return 'the budget is a whole number of tokens above zero';
    if (typeof form.lateHours === 'number' && !(form.lateHours > 0)) return 'how late a run is still made is a number of hours above zero';
    if (form.mode !== undefined && form.mode !== null && form.mode !== 'read-only') return 'a schedule may be set read-only, nothing else';
    const zoneFault = badZone(form.timeZone);
    if (zoneFault !== undefined) return zoneFault;
    if (form.every === undefined) return undefined;
    return badEvery(form.every) ?? (nextTimes(form.every, form.timeZone, now, 1).length === 0 ? 'by that it never runs from now on' : undefined);
  };
  const find = (id: string): Schedule => {
    const found = readSchedules(home).find((one) => one.id === id);
    if (found === undefined) throw new Error(`there is no schedule ${id}`);
    return found;
  };
  const save = (id: string | undefined, form: ScheduleForm): ScheduleView => {
    const now = parts.now();
    const had = id === undefined ? undefined : find(id);
    const timeZone = form.timeZone ?? had?.timeZone ?? zone;
    const bad = fault({ ...form, timeZone }, now);
    if (bad !== undefined) throw new Error(bad);
    const name = typeof form.name === 'string' && form.name.trim() === '' ? null : typeof form.name === 'string' ? form.name.trim() : form.name;
    let schedule: Schedule;
    if (had !== undefined) schedule = changeSchedule(home, had.id, { ...form, ...(name === undefined ? {} : { name }), ...(form.task === undefined ? {} : { task: form.task.trim() }) }, now)!;
    else {
      const { task, project, every, budget, lateHours, mode } = form;
      if (task === undefined || project === undefined || every === undefined || budget === undefined) throw new Error('a schedule needs a task, a project, when, and a budget');
      schedule = addSchedule(home, { project, task: task.trim(), every, budget, timeZone, ...(typeof name === 'string' ? { name } : {}), ...(typeof lateHours === 'number' ? { lateHours } : {}), ...(mode === 'read-only' ? { mode } : {}) }, now);
    }
    parts.tell({ notice: 'schedules-changed' });
    return scheduleView(schedule, now, parts.allowance.held());
  };
  /** Pauses all of them or lets them go on, and sets the day's limit. What each was set to on its own stays. */
  const setTogether = ({ paused, cap }: { readonly paused?: boolean; readonly cap?: number | null }): void => {
    if (paused === undefined && cap === undefined) return;
    if (typeof cap === 'number' && !(Number.isInteger(cap) && cap > 0)) throw new Error('the daily limit is a whole number of tokens above zero');
    const now = parts.now().toISOString();
    const since = parts.allowance.settings().paused;
    const change = {
      ...(cap === undefined ? {} : { cap: cap ?? undefined }),
      ...(paused === true && since === undefined ? { paused: now } : paused === false && since !== undefined ? { paused: undefined, resumed: now } : {}),
    };
    if (Object.keys(change).length === 0) return;
    changeSettings(home, { schedules: change });
    parts.tell({ notice: 'schedules-changed' });
    if (paused !== false || since === undefined) return;
    // One that comes back has its next time; one whose only time went by meanwhile has none, and that is said.
    for (const schedule of readSchedules(home)) {
      if (schedule.every.kind !== 'once' || schedule.paused !== undefined || schedule.last !== undefined) continue;
      const at = latest(schedule.every, parts.now(), schedule.timeZone ?? zone);
      if (at === undefined || at.toISOString() <= since) continue;
      markMissed(home, schedule.id, at, PAUSED_THEN);
      noteRun(home, { schedule: schedule.id, name: taskName(schedule), due: at.toISOString(), at: now, why: PAUSED_THEN });
      parts.tell({ notice: 'scheduled', schedule: schedule.id, error: PAUSED_THEN });
    }
  };
  /** A record whose turn has no end, of a session that is not open: with the end it is given when it is (`mend`), at the time of its last line. */
  const closed = (lines: readonly Line[]): readonly Line[] => {
    const last = lines.at(-1);
    return last === undefined ? lines : [...lines, ...mend(lines, new Date(last.at)).map((fact, n): Line => ({ ...fact, line: last.line + 1 + n }))];
  };
  const lastTurn = async (id: string): Promise<{ readonly went?: TurnWent }> => {
    own(id);
    const session = parts.sessions().find((one) => one.id === id);
    const lines = session?.lines() ?? closed(readRecord(sessionFolder(home, id)).lines);
    const records = membersOf(id).map((one) => ({ session: one, lines: session?.member(one)?.lines ?? readRecord(sessionFolder(home, one)).lines }));
    const views = new Map((session?.members() ?? []).map((view) => [view.session, view]));
    // Read by the names of their folders, and told as they were given their work, as while the turn runs.
    const given = session === undefined ? lines.flatMap((line) => (line.kind === 'call' ? [line.id] : [])) : [...views.keys()];
    const place = (view: MemberView): number => given.indexOf(session === undefined ? view.call : view.session);
    const members = membersIn(parts.summary(id).project, records)
      .map(({ view, lines: its }) => ({ view: views.get(view.session) ?? view, lines: its }))
      .sort((a, b) => place(a.view) - place(b.view));
    const how = went(lines, members);
    if (how === undefined) return {};
    const { all, limit } = session?.spent() ?? { all: 0 };
    const its: TurnWent = limit === undefined ? how : { ...how, budget: { tokens: limit, spent: all } };
    const changes = changesIn(session ?? { folder: sessionFolder(home, id), lines: () => lines, snapshots: () => undefined, running: false });
    const [changed] = await changes.turns([its.turn.n]);
    if (changed === undefined || changed.count === 0) return { went: its };
    const files: FilesWent = {
      count: changed.count,
      added: changed.added,
      removed: changed.removed,
      first: changed.files.slice(0, FILES_WENT).map(({ path, added, removed }) => ({ path, ...(added === undefined ? {} : { added }), ...(removed === undefined ? {} : { removed }) })),
      ...(changed.why === undefined ? {} : { known: 'hands' as const }),
    };
    return { went: { ...its, files } };
  };
  const trackOf = (id: string, since: number): readonly TrackTurn[] => {
    own(id);
    const session = parts.sessions().find((one) => one.id === id);
    let its = session === undefined ? undefined : tracks.get(id);
    if (its === undefined) {
      its = tracking(parts.summary(id).project);
      its.read(session?.lines() ?? closed(readRecord(sessionFolder(home, id)).lines));
      // Nobody waits for what was there before the first asking: it is in the answer.
      its.fresh();
      if (session !== undefined) tracks.set(id, its);
    } else its.read(session!.lines());
    return its.since(since);
  };
  /** How a run went, from its session's record: the turns of its own, not what the person did there later. */
  const howItWent = (lines: readonly Line[], working: boolean): Went => {
    const { turns } = transcript(lines);
    const person = turns.findIndex((turn) => turn.by === 'person');
    const its = person < 0 ? turns : turns.slice(0, person);
    const end = its.at(-1);
    if (end === undefined) return {};
    const mine = new Set(its.map((turn) => turn.n));
    const refused = whileAway(lines, '').refused.filter((one) => mine.has(one.turn)).length;
    const said = plainLine(its.flatMap((turn) => turn.items).flatMap((item) => (item.kind === 'words' && item.who === 'agent' && item.handoff !== true ? [item.parts.map((part) => (part.type === 'text' ? part.text : '')).join('')] : [])).at(-1) ?? '', SAID);
    return {
      ...(end.ended === undefined ? {} : { ended: end.ended }),
      state: end.state === 'running' && !working ? 'lost' : end.state,
      ...(end.left === undefined ? {} : { left: end.left }),
      tokens: its.reduce((sum, turn) => sum + turn.tokens, 0),
      ms: its.reduce((sum, turn) => sum + (Date.parse(turn.ended ?? parts.now().toISOString()) - Date.parse(turn.started)), 0),
      ...(end.error === undefined ? {} : { error: end.error }),
      ...(refused === 0 ? {} : { refused }),
      ...(capped(end) ? { capped: true } : {}),
      ...(said === '' ? {} : { said }),
    };
  };
  /** Whether that is how it came out: one cut short by a crash may be taken up again, and has not ended for good. */
  const isEnd = (went: Went): went is Omit<RunEnd, 'session'> & Went => went.ended !== undefined && went.state !== undefined && went.state !== 'running';
  /** A run is over, or goes on after all and is over again: how it came out is written down. */
  const noteEnd = (session: Session): void => {
    const lines = session.lines();
    // Begun by a schedule, and not gone on with by the person yet.
    if (lines.find((line) => line.kind === 'turn-start')?.by !== 'schedule' || lines.some((line) => line.kind === 'turn-start' && line.by === 'person')) return;
    const went = howItWent(lines, false);
    // Of a session carried on from one, the run is the other's.
    if (!isEnd(went) || !readRuns(home).some((run) => run.session === session.id)) return;
    noteRunEnds(home, [{ session: session.id, ...went }]);
  };

  /** Those of a home from before, or cut short, by session: as they were while the record is the same. */
  const known = new Map<string, { readonly size: number; readonly mtimeMs: number; readonly went: Went }>();
  /** `found`: how those came out that were not written down. */
  const wentOf = (run: ScheduleRun, session: string, found: RunEnd[]): Went => {
    const working = parts.sessions().find((one) => one.id === session && one.running);
    if (working !== undefined && !working.lines().some((line) => line.kind === 'turn-start' && line.by === 'person')) return howItWent(working.lines(), true);
    if (run.end !== undefined) return run.end;
    const folder = sessionFolder(home, session);
    const its = statSync(folder.records, { throwIfNoEntry: false });
    if (its === undefined) return {};
    const had = known.get(session);
    if (had !== undefined && had.size === its.size && had.mtimeMs === its.mtimeMs) return had.went;
    const went = howItWent(readRecord(folder).lines, false);
    if (isEnd(went)) found.push({ session, ...went });
    known.set(session, { size: its.size, mtimeMs: its.mtimeMs, went });
    return went;
  };
  /** Goes through runs, letting other work through between. */
  const through = async (runs: readonly ScheduleRun[], look: (run: ScheduleRun, went: Went) => void): Promise<void> => {
    const found: RunEnd[] = [];
    let since = performance.now();
    for (const run of runs) {
      look(run, run.session === undefined ? {} : wentOf(run, run.session, found));
      if (performance.now() - since < SLICE_MS) continue;
      await new Promise((done) => setImmediate(done));
      since = performance.now();
    }
    try {
      noteRunEnds(home, found);
    } catch {
      // It cannot be written now: they are read again another time.
    }
  };
  const runViews = async (runs: readonly ScheduleRun[]): Promise<RunView[]> => {
    const views: RunView[] = [];
    await through(runs, ({ end: _end, ...run }, { ended: _ended, ...went }) => {
      views.push({ ...run, ...went, ...(run.session === undefined || existsSync(sessionFolder(home, run.session).records) ? {} : { gone: true as const }) });
    });
    return views;
  };
  const dayOf = (run: ScheduleRun): string => dayIn(zone, new Date(run.due ?? run.at));
  /** Late or on time, a run is made after it was due: none of these days is before the first one's beginning. */
  const runDays = async (count: number, schedule: string | undefined): Promise<RunDays> => {
    const from = dayStart(new Date(dayStart(parts.now(), zone).getTime() - (count - 1) * 86_400_000 + 43_200_000), zone).toISOString();
    const there = new Set(schedule === undefined ? readSchedules(home).map((one) => one.id) : [schedule]);
    const days: Record<string, Record<string, Partial<Record<string, number>>>> = {};
    await through(readRuns(home, { since: from }).filter((run) => there.has(run.schedule) && (run.due ?? run.at) >= from), (run, { state, left }) => {
      const how = run.session === undefined ? 'missed' : state === 'done' && left !== undefined ? 'left' : (state ?? 'unknown');
      const its = ((days[run.schedule] ??= {})[dayOf(run)] ??= {});
      its[how] = (its[how] ?? 0) + 1;
    });
    return days;
  };

  let purged = '';
  const scheduling = new Set<string>();
  return {
    kinds: ['keep-session', 'delete-session', 'deleted-sessions', 'restore-session', 'projects', 'keep-project', 'doing', 'program', 'went', 'track', 'save-schedule', 'run-schedule', 'all-schedules', 'schedule-runs', 'when-next'],
    async handle(request) {
      switch (request.kind) {
        case 'keep-session': {
          own(request.session);
          const now = parts.now().toISOString();
          const title = request.title?.replace(/\s+/g, ' ').trim();
          keepSession(home, request.session, {
            ...(title === undefined ? {} : title === '' ? { title: null, titleBy: null, titleFrom: null } : { title: title.slice(0, 200), titleBy: 'person' as const }),
            ...(request.pinned === undefined ? {} : { pinned: request.pinned ? now : null }),
            // Put away, it is not at the top any more.
            ...(request.archived === undefined ? {} : { archived: request.archived ? now : null, ...(request.archived ? { pinned: null } : {}) }),
          });
          // Archived, it is out of sight: nothing in it goes on by itself, neither a goal nor a turn set to.
          const session = request.archived === true ? parts.sessions().find((one) => one.id === request.session) : undefined;
          if (session !== undefined && goalGoesOn(session)) session.goalState('paused');
          session?.goOnLater(false);
          return summaryAfter(request.session);
        }
        case 'delete-session':
          return remove(request.session, request.stop === true);
        case 'deleted-sessions':
          return { deleted: deleted() };
        case 'restore-session':
          if (!bringBack(home, request.session)) throw new Error(`session ${request.session} is not among the deleted ones`);
          for (const back of [request.session, ...membersOf(request.session)]) void parts.search.grown(back);
          return summaryAfter(request.session);
        case 'projects':
          return { projects: projects() };
        case 'keep-project': {
          const now = parts.now().toISOString();
          const project = existsSync(request.project) ? real(request.project) : request.project;
          keepProject(home, project, {
            ...(request.added === true ? { added: now, removed: null } : {}),
            ...(request.pinned === undefined ? {} : { pinned: request.pinned ? now : null }),
            ...(request.removed === true ? { removed: now, pinned: null } : {}),
          });
          return { projects: projects(), project };
        }
        case 'doing':
          return { doing: Object.fromEntries(parts.sessions().flatMap((session) => ((its) => (its === undefined ? [] : [[session.id, its]]))(doing(session)))) };
        case 'program': {
          const { user, system } = process.cpuUsage();
          return { program: { pid: process.pid, cpu: (user + system) / 1_000_000, memory: process.memoryUsage.rss() } };
        }
        case 'went':
          return lastTurn(request.session);
        case 'track':
          return { track: trackOf(request.session, request.since) };
        case 'save-schedule':
          return { schedule: save(request.schedule, request.set) };
        case 'run-schedule':
          return { ran: parts.runSchedule(find(request.schedule)).id };
        case 'all-schedules':
          setTogether(request);
          return { together: parts.allowance.view() };
        case 'schedule-runs':
          return {
            runs: await runViews(request.schedule === undefined ? lastRuns(home, readSchedules(home).map((one) => one.id)) : request.day !== undefined ? readRuns(home, { schedule: request.schedule }).filter((run) => dayOf(run) === request.day) : readRuns(home, { schedule: request.schedule, limit: request.limit ?? RUNS })),
            ...(request.days === undefined ? {} : { days: await runDays(request.days, request.schedule) }),
          };
        case 'when-next': {
          const timeZone = request.timeZone ?? zone;
          const bad = badZone(timeZone) ?? badEvery(request.every);
          return bad === undefined ? { next: nextTimes(request.every, timeZone, parts.now(), NEXT_TIMES).map((at) => at.toISOString()) } : { next: [], bad };
        }
      }
    },
    heard(session, event) {
      // Words as they stream, the session's own or a member's, change nothing told here.
      if (event.kind === 'live' || (event.kind === 'member' && event.event.kind === 'live')) return;
      // The model set up a schedule, changed one or took one away (`schedule.ts`).
      if (event.kind === 'fact' && event.line.kind === 'call' && /^schedule\.(add|change|remove)$/.test(event.line.tool)) scheduling.add(event.line.id);
      if (event.kind === 'fact' && event.line.kind === 'result' && scheduling.delete(event.line.call)) parts.tell({ notice: 'schedules-changed' });
      if (event.kind === 'turn' && !event.running) {
        try {
          if (event.goesOn !== true) noteEnd(session);
        } catch {
          // It cannot be written now: read from its session when it is asked for.
        }
        void name(session).catch(() => undefined);
      }
      const line = event.kind === 'fact' ? event.line.kind : undefined;
      soon(session.id, { doing: true, ...(event.kind === 'turn' || line === 'turn-start' || line === 'undo' || line === 'set' || line === 'command' || (event.kind === 'fact' && event.line.kind === 'said' && event.line.who === 'person') ? { listed: true as const } : {}) });
    },
    beat(now) {
      // Written down while nothing runs: a home of thousands of sessions is not written again at every step of one.
      if (!parts.sessions().some((session) => session.running)) digests.keep();
      const day = dayIn(zone, now);
      if (day === purged) return;
      purged = day;
      try {
        settleShelf(home);
        purge(home, now);
        void takeAwayLeft(home);
      } catch {
        // The file cannot be read now: nothing is removed. Asking for the lists says what is wrong.
        purged = '';
      }
    },
    close() {
      stopping.abort();
      clearTimeout(telling);
    },
  };
}
