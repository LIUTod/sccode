/**
 * Learning by itself: when it begins, and what is kept of it. An ordinary unwatched session, read-only but for the
 * agent's own skills and notes, with what is left of the day's tokens as its budget. What is worth learning, and
 * whether anything is, the model decides; the program only gives it the account and the time (`learnwords.ts`).
 *
 * It begins by itself while nothing runs, some time after the person was last there (a turn of theirs, sccode started,
 * the computer woken), when the account (`friction.ts`) holds something that came since it was last looked at, on mains power, and with enough of the day's tokens left. It
 * makes way: a turn of the person's anywhere ends it, and so does the last window closing when nothing is to go on
 * without one; the same account is begun with again then. Asked for by the person it begins at once, and goes on beside
 * their work until they stop it. Turned off, either ends. Its session may be open in a window: from the first turn the
 * person begins there the run is over, and what is made in it is theirs (`theirs`).
 *
 * One mechanism, one product, so that nothing is done twice: a correction that a line of the standing instructions now
 * rests on, on trial or kept, is not new here (`Friction.drafted`), a task a schedule does or is offered for is not in
 * the account, and a session that learns can change neither the instructions nor the schedules: the lock refuses both
 * while read-only.
 *
 * With the web open to it, a skill written once a page was asked for is not in use while the session runs (`held`),
 * whichever of its files that was. At its end that version stays in the history, the folder is as it was before, and the
 * person is asked (`found`).
 */

import { randomBytes } from 'node:crypto';
import { existsSync, lstatSync, readdirSync, statSync } from 'node:fs';
import { rm, rmdir } from 'node:fs/promises';
import { dirname, join } from 'node:path';

import { tokensOf, type Line } from '@sccode/home/format';
import { AS_IT_IS, farAt, growthNow, keepGrowth, listSessions, readGrowth, readRecord, sessionFolder, skillKey, type AsideLine, type FoundLine, type History, type Home, type LearningLine, type LearntLine, type Version } from '@sccode/home/store';
import type { TurnEnd } from '@sccode/kernel';

import { bringBack, turnIn } from './aside.ts';
import { runsOf } from './asitwas.ts';
import { dayIn } from './clock.ts';
import { commandsIn, goesOn } from './doing.ts';
import { friction, newFrom, newSince, type Friction } from './friction.ts';
import { learningSettings } from './learning.ts';
import { learnWords, writesChinese } from './learnwords.ts';
import { markOf } from './proof.ts';
import type { LearningView, LearntView, WatchView } from './requests/learning.ts';
import type { Session, SessionEvent } from './session.ts';
import { waitsForYes } from './skillbook.ts';
import { readSkill, skillFolders } from './skills.ts';
import { openFound, type Branch } from './tree.ts';
import { personTurns, readTurns, turnOf } from './turns.ts';
import { spentFor } from './usage.ts';

/** So long after the last turn it takes the person to be away. The look back over a session comes after ten minutes (`reviews.ts`), so its notes are in the account by then. */
export const IDLE_MS = 20 * 60_000;
/** With less than this left of the day's tokens it does not begin: reading the account and one session it names takes as much. */
export const LEAST_TOKENS = 60_000;
/** How long an answer about the power holds: on Windows each takes a program of its own. */
const POWER_MS = 120_000;
/** Where one could not begin, it is looked at again after so long: the mains, the notes and the day change by themselves. */
const AGAIN_MS = 10 * 60_000;
/** The most of what was learnt a face is given: the latest. */
const RUNS = 50;

/** What a session to learn in is opened with. */
export interface LearnOpening {
  readonly project: string;
  readonly title: string;
  /** Who began it. */
  readonly by: 'app' | 'person';
  readonly budget: number;
  readonly web: boolean;
  /** Whether it, or a member of its, has asked for a page yet. */
  readonly pages: { opened: boolean };
  /** A call of its, or of a member's, that may have changed skills is over; or a page is about to be asked for the first time. */
  readonly wrote: () => void | Promise<void>;
  /** Whether the person has begun a turn in it: the run is over, and what is made from then on is theirs. */
  readonly theirs: () => boolean;
}
export interface LearnOpened {
  readonly session: Session;
  /** Begins its turn with these words of the program's. */
  begin(words: string): Promise<TurnEnd>;
  /** It is over: closed, unless a face has it open. */
  done(): void;
}

export interface LearnerSetup {
  readonly home: Home;
  readonly history: History;
  readonly now: () => Date;
  readonly zone: string;
  /** The sessions open now. */
  readonly sessions: () => readonly Session[];
  /** Whether there is a model to ask. */
  readonly model: () => boolean;
  /** What grew here (`tree.ts`). */
  readonly branches: () => Promise<readonly Branch[]>;
  /** Whether the computer is on mains power; undefined when that cannot be told. */
  readonly onMains: () => Promise<boolean | undefined>;
  /** Whether the commands of a session that learns run here: they are shut off from the network, or none does. */
  readonly commands: boolean;
  /** Opens a session to learn in; undefined while nothing is to begin by itself. */
  readonly open: (its: LearnOpening) => LearnOpened | undefined;
  /** It began, ended, or was let go of. */
  readonly changed: () => void;
}

export interface Learner {
  view(): Promise<LearningView>;
  /** Begins now, the person asking for it; throws, saying why, when it cannot. */
  begin(): Promise<void>;
  /** The person stops it. */
  stop(): void;
  /** The switches or the day's measure were changed. */
  set(): void;
  beat(now: Date): Promise<void>;
  heard(session: Session, event: SessionEvent): void;
  /** The computer slept, and is awake again. */
  woke(): void;
  /** Nothing is to go on by itself now: one it began makes way. */
  rest(): void;
  /** The program ends: what came of a run at work is kept when it is there again. */
  close(): Promise<void>;
}

interface Run {
  readonly opened: LearnOpened;
  readonly at: string;
  readonly by: LearningLine['by'];
  /** Whether learning by itself was turned on when that was last looked at. */
  on: boolean;
  readonly web: boolean;
  readonly pages: { readonly opened: boolean };
  /** The skills' folders as they were when last looked at (`marksNow`). */
  marks: ReadonlyMap<string, string | undefined>;
  /** The change each skill is put back to: the last before a page was asked for, or as another left it since. */
  versions: Map<string, string>;
  /** Those its calls changed. */
  readonly wrote: Set<string>;
  /** Spent before its budget was last set. */
  before: number;
  /** The person has begun a turn in its session. */
  theirs: boolean;
  stopped?: NonNullable<LearntLine['stopped']>;
  end?: TurnEnd;
  settling?: Promise<void>;
}

/** Takes away what can be: on Windows not what another program has open, which is mostly so for a moment. */
const takeAway = (path: string): Promise<void> => rm(path, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 }).catch(() => undefined);

type TurnStart = Extract<Line, { readonly kind: 'turn-start' }>;
/** What a run was, as the records have it: its session's turns until the person began one there, and its members'. */
interface Recorded {
  readonly lines: readonly Line[];
  /** Whether a turn is one of these. */
  readonly has: (turn: { readonly session: string; readonly turn: number } | undefined) => boolean;
}

/** Whether what a session was at until then was learning: with no turn of its after that kept as learnt, or cut off before it was kept. */
export function learntTurns(home: Home): (session: string, until: string) => boolean {
  const over = new Map<string, string>();
  for (const line of readGrowth(home)) {
    if (line.kind === 'learning') over.set(line.session, '\uffff');
    else if (line.kind === 'learnt') over.set(line.session, line.at);
  }
  return (session, until) => until <= (over.get(session) ?? '');
}

/** What gives it a page. */
const PAGES: ReadonlySet<string> = new Set(['web.fetch', 'browser.open']);

/** The pages read, in order, each once, with the name the page has when it says one. */
export function pagesIn(lines: readonly Line[]): { readonly title: string; readonly url: string }[] {
  const asked = new Map<string, string>();
  const pages = new Map<string, string>();
  for (const line of lines) {
    if (line.kind === 'call' && PAGES.has(line.tool)) {
      const { url } = (line.args ?? {}) as { readonly url?: unknown };
      if (typeof url === 'string') asked.set(line.id, url);
    } else if (line.kind === 'result' && line.ok && asked.has(line.call)) {
      const url = asked.get(line.call)!;
      const text = line.text ?? (line.parts ?? []).flatMap((part) => (part.type === 'text' ? [part.text] : [])).join('\n');
      const title = /^# (.+)$/m.exec(text)?.[1]?.trim().slice(0, 200) ?? '';
      pages.set(url, pages.get(url) || title || url);
    }
  }
  return [...pages].map(([url, title]) => ({ title, url }));
}

export function openLearner(setup: LearnerSetup): Learner {
  const { home, history, now, zone, sessions } = setup;
  let run: Run | undefined;
  let beginning = false;
  let closed = false;
  let power: { readonly at: number; readonly on: Promise<boolean | undefined> } | undefined;
  /** When the person was last there: a turn of theirs began or ended; as the program starts, or the computer wakes, someone has just come. */
  let heardAt = now().getTime();
  /** When it was last looked whether one is to begin, and the settings as they were then; undefined: it is looked at the next beat. */
  let looked: { readonly at: number; readonly settings: string } | undefined;
  /** The person's settings, models and keys, by when each was last written. */
  const settingsNow = (): string => [join(home.root, 'settings.json'), home.models, home.keys].map((file) => ((stat) => `${String(stat?.size)} ${String(stat?.mtimeMs)}`)(statSync(file, { throwIfNoEntry: false }))).join('\n');

  const day = (at: string): string => dayIn(at, zone);
  const learnt = (): LearntLine[] => readGrowth(home).filter((line): line is LearntLine => line.kind === 'learnt');
  const spentIn = (its: Run): number => its.before + its.opened.session.spent().all;
  /** By the day each began. */
  const spent = (): number => {
    const today = day(now().toISOString());
    return learnt().reduce((all, line) => (day(line.began) === today ? all + line.tokens : all), 0) + (run !== undefined && day(run.at) === today ? spentIn(run) : 0);
  };
  /** The last time that is done with: what was new then is not begun with again. */
  const last = (): LearntLine | undefined => learnt().findLast((line) => line.ended === 'finished' || line.ended === 'budget' || line.stopped === 'person');
  const mains = (): Promise<boolean | undefined> => {
    const at = now().getTime();
    if (power === undefined || Math.abs(at - power.at) >= POWER_MS) power = { at, on: setup.onMains().catch(() => undefined) };
    return power.on;
  };

  /** Once for each home it was cut off in: a run the program stopped in is closed, its skills with it. */
  let whole: Promise<void> | undefined;
  const settled = (): Promise<void> =>
    (whole ??= (async () => {
      const lines = readGrowth(home);
      const over = new Set(lines.flatMap((line) => (line.kind === 'learnt' ? [line.session] : [])));
      for (const line of lines) if (line.kind === 'learning' && !over.has(line.session)) await close(line, { ended: 'stopped', stopped: 'lost' });
      await loose();
    })().catch((error: unknown) => {
      whole = undefined;
      throw error;
    }));
  /** What could not be put back as its run ended: tried again as the program starts, and before the next run. */
  const loose = async (): Promise<void> => {
    for (const session of new Set([...growthNow(home).held.values()].map((one) => one.session))) {
      const its = recorded(session);
      await offer(session, its, pagesIn(its.lines));
    }
  };

  const read = (of: Home, one: string): readonly Line[] => {
    try {
      return readRecord(sessionFolder(of, one)).lines;
    } catch {
      return [];
    }
  };
  const tokensIn = (lines: readonly Line[]): number => lines.reduce((all, line) => (line.kind === 'model' ? all + tokensOf(line) : all), 0);
  /** What the tasks a session had done again spent, and its searches with a model's service: in no line of its own. */
  const spentBeside = (id: string): number => {
    const runs = runsOf(home, id);
    return (existsSync(runs.sessions) ? listSessions(runs).reduce((all, one) => all + tokensIn(read(runs, one)), 0) : 0) + spentFor(home, id, '');
  };
  const recorded = (id: string): Recorded => {
    const all = read(home, id);
    const theirs = all.find((line): line is TurnStart => line.kind === 'turn-start' && line.by === 'person');
    const own = theirs === undefined ? all : all.slice(0, all.indexOf(theirs));
    const members = new Set([...own.flatMap((line) => (line.kind === 'result' && line.session !== undefined ? [line.session] : [])), ...(run?.opened.session.id === id ? run.opened.session.members().map((one) => one.session) : [])]);
    return { has: (turn) => turn !== undefined && (turn.session === id ? theirs === undefined || turn.turn < theirs.n : members.has(turn.session)), lines: [...own, ...[...members].flatMap((one) => read(home, one))] };
  };

  /**
   * The skills there are, by their folders under the home's (`office/notes`), each by what of it was last written;
   * undefined where that cannot be told. No link is followed, for one may lead back to where it is: a skill reached
   * through one lies elsewhere and goes by that link alone.
   */
  const marksNow = (): Map<string, string | undefined> => {
    const files = (path: string): string[] => {
      const at = lstatSync(path, { throwIfNoEntry: false });
      if (at === undefined) return [];
      return at.isDirectory() ? readdirSync(path).flatMap((name) => files(join(path, name))) : [`${path} ${String(at.size)} ${String(at.mtimeMs)}`];
    };
    const mark = (skill: string): string | undefined => {
      const way = skill.split('/').map((_, at, parts) => join(home.skills, ...parts.slice(0, at + 1)));
      try {
        return files(way.find((path) => lstatSync(path).isSymbolicLink()) ?? way.at(-1)!).sort().join('\n');
      } catch {
        return undefined;
      }
    };
    return new Map(skillFolders(home.skills).map((folder) => skillKey(home, folder).slice('skills/'.length)).map((skill) => [skill, mark(skill)]));
  };
  /** The change each skill's folder was last left by, of those that are there. */
  const versionsIn = (changes: ReadonlyMap<string, readonly Version[]>): Map<string, string> => new Map([...changes].flatMap(([folder, its]) => (its.find((one) => one.beside !== true)?.gone === true ? [] : [[folder.slice('skills/'.length), its[0]!.id]])));
  /**
   * Whether a version is said to be another's than the run's: the person's, a change brought in, or what another
   * session's calls made. Whichever keep comes first after a write takes it: what a turn only found as it ended, or no
   * one is named for, may be the run's and is taken for that.
   */
  const others = (message: string, its: Pick<Recorded, 'has'>): boolean => {
    const turn = turnIn(message);
    return turn === undefined ? /^(?:the person |brought in from |the skill )/.test(message) : turn.by === 'made' && !its.has(turn);
  };
  /**
   * What became of a skill since the change `before`, of the changes to it. `mine`: those of the run's, the newest first.
   * `theirs`: another's version is the newest, and stands with all that is in it. What another's scripts wrote beside
   * themselves is no version: it lets go of nothing the run changed, and is not put back with it.
   */
  const since = (changes: readonly Version[], before: string | undefined, its: Pick<Recorded, 'has'>): { readonly theirs: boolean; readonly mine: readonly Version[] } => {
    const at = changes.findIndex((one) => one.id === before);
    // Another session's, that took in more since: it goes by another id, and is the newest of those.
    const from = at >= 0 || before === undefined ? at : changes.findIndex((one) => others(one.message, its));
    const news = changes.slice(0, from < 0 ? undefined : from);
    const last = news.find((one) => one.beside !== true || !others(one.message, its));
    return { theirs: last === undefined ? changes.length > 0 && changes[0]!.id !== before : others(last.message, its), mine: news.filter((one) => !others(one.message, its)) };
  };
  /**
   * Of the skills changed since it was last looked, or that may have been, those the run wrote. Once a page was asked for
   * they are held back, and that at once; whose they are is looked at again as the run ends (`offer`).
   */
  const wrote = async (its: Run): Promise<void> => {
    const marks = marksNow();
    const changed = [...new Set([...marks.keys(), ...its.marks.keys()])].filter((skill) => marks.get(skill) === undefined || marks.get(skill) !== its.marks.get(skill));
    its.marks = marks;
    if (changed.length === 0) return;
    const { opened } = its.pages;
    const session = its.opened.session.id;
    const all = recorded(session);
    const versions = await history.versions(true);
    const stands = versionsIn(versions);
    const { held } = growthNow(home);
    for (const skill of changed) {
      const changes = versions.get(`skills/${skill}`) ?? [];
      const before = its.versions.get(skill);
      const { theirs, mine } = since(changes, before, all);
      const line = { kind: 'held' as const, at: now().toISOString(), session, skill };
      const was = held.get(skill);
      if (!theirs && (opened || was !== undefined)) {
        // Still held back from a run before, and changed by this one: it is this one's now, put back to what it was before either.
        const to = was === undefined ? before : was.before;
        if (was === undefined || (was.session !== session && mine.length > 0)) keepGrowth(home, { ...line, ...(to === undefined ? {} : { before: to }) });
      } else {
        if (stands.has(skill)) its.versions.set(skill, stands.get(skill)!);
        else if (changes.length > 0) its.versions.delete(skill);
        if (was !== undefined) keepGrowth(home, { ...line, over: true });
      }
      // Still the version it was: only what a script keeps beside itself changed, or nothing that can be told.
      if (!theirs && (changes.length === 0 ? before === undefined : mine.some((one) => one.beside !== true))) its.wrote.add(skill);
    }
    // Until a page is asked for, a change takes in those right after it, and then goes by another id for each skill it is of.
    if (!opened && versions.size > 0) its.versions = stands;
  };

  /** What it wrote after asking for pages: kept as a version and offered, the folder as it was before. What cannot be put back now stays held. */
  const offer = async (session: string, its: Recorded, pages: FoundLine['pages']): Promise<FoundLine[]> => {
    const offered: FoundLine[] = [];
    // A skill before those in its folder.
    const held = [...growthNow(home).held].filter(([, { session: by }]) => by === session).sort(([a], [b]) => a.localeCompare(b));
    if (held.length === 0) return offered;
    // Nothing is taken from the folder that the history does not have.
    const found = 'changes found before a skill was held back';
    await history.keep(found);
    if (history.why() !== undefined) return offered;
    for (const [skill, { before, runs }] of held) {
      const over = (): void => keepGrowth(home, { kind: 'held', at: now().toISOString(), session, skill, over: true });
      const folder = join(home.skills, skill);
      const changes = (await history.versions(true)).get(`skills/${skill}`) ?? [];
      // What a run before changed, and could not put back, goes back with it.
      const all = [its, ...runs.filter((one) => one !== session).map(recorded)];
      const { theirs, mine } = since(changes, before, { has: (turn) => all.some((one) => one.has(turn)) });
      const last = mine[0];
      // Back by now, or changed or removed by the person meanwhile: that stands.
      if (theirs) {
        over();
        continue;
      }
      // Not in the history, as what lies behind a link is not: nothing is taken from there.
      if (changes.length === 0 && before === undefined) {
        if (!existsSync(join(folder, 'SKILL.md'))) over();
        continue;
      }
      // One the run removed cannot be read, and is not offered.
      const { name, description, problem, project } = readSkill(join(folder, 'SKILL.md'));
      // Whether what it says or runs was changed, and what else was.
      const says = mine.some((one) => one.beside !== true);
      const data = before === undefined ? [] : [...new Set(mine.flatMap((one) => one.data ?? []))];
      const mark = says ? markOf(folder) : undefined;
      let same = before === changes[0]?.id;
      if (before === undefined) {
        // Made in a folder of skills there were before, it goes alone.
        const alone = held.some(([one, { before: its }]) => its !== undefined && one.startsWith(`${skill}/`));
        const file = join(folder, 'SKILL.md');
        const away = async (): Promise<void> => {
          if (history.why() !== undefined) return;
          // Without this file it is no skill; while it cannot be taken away, all of it stays for the next time.
          await takeAway(file);
          if (existsSync(file) || alone) return;
          await takeAway(folder);
          for (let at = dirname(folder); at !== home.skills; at = dirname(at)) await rmdir(at).catch(() => undefined);
        };
        await history.own(found, away, waitsForYes(skill));
        if (existsSync(file)) continue;
      } else if (!same) {
        const whole: History = { ...history, bring: (of, id, words) => history.bring(of, id, words, data) };
        // One out of use before is so still: written anew is what says or runs something else.
        const brought = await bringBack(home, whole, skill, before, waitsForYes(skill), says ? asideBefore(skill, session) : undefined, now);
        if ('error' in brought && brought.error !== AS_IT_IS) {
          // Some of it may be back all the same: as the run left it again, so that the next time finds it whole.
          if (last !== undefined) await whole.bring(`skills/${skill}`, last.id, found);
          await history.keep(found);
          continue;
        }
        same = 'error' in brought;
      }
      if (last !== undefined && problem === undefined && !same) {
        const line: FoundLine = { kind: 'found', at: now().toISOString(), id: `f-${randomBytes(4).toString('hex')}`, session, skill, name, why: description, version: last.id, ...(data.length === 0 ? {} : { data }), ...(mark === undefined ? {} : { mark }), ...(project === undefined ? {} : { project }), pages };
        keepGrowth(home, line);
        offered.push(line);
      }
      over();
    }
    return offered;
  };
  /** The line it was out of use by before that session began. */
  const asideBefore = (skill: string, session: string): AsideLine | undefined => {
    const lines = readGrowth(home);
    const began = lines.findIndex((line) => line.kind === 'learning' && line.session === session);
    const was = lines.slice(0, Math.max(0, began)).findLast((line) => (line.kind === 'aside' || line.kind === 'put-back') && line.skill === skill);
    return was?.kind === 'aside' ? was : undefined;
  };

  /** Keeps what came of a run. Whatever fails meanwhile, what it spent is counted, and the same account is not begun with again. */
  const close = async (began: LearningLine, how: Pick<LearntLine, 'ended' | 'stopped'>, its?: Run): Promise<void> => {
    const { session } = began;
    const all = recorded(session);
    const tokens = Math.max(tokensIn(all.lines) + spentBeside(session), its === undefined ? 0 : spentIn(its));
    const pages = began.web ? pagesIn(all.lines) : [];
    let came: Pick<LearntLine, 'made' | 'dropped'> = { made: [], dropped: 0 };
    try {
      if (its !== undefined) await history.keep(`changes found after turn ${String(its.opened.session.lines().findLast((line): line is TurnStart => line.kind === 'turn-start' && line.by !== 'person')?.n ?? 1)} of session ${session}`);
      if (its !== undefined) await wrote(its);
      const offered = await offer(session, all, pages);
      // As they were before by now: what it made of those is what is offered.
      const heldBack = new Set(readGrowth(home).flatMap((line) => (line.kind === 'held' && line.session === session ? [line.skill] : [])));
      const made = (await setup.branches()).filter((one) => one.view.state !== 'cut' && (all.has(one.made) || (one.view.kind === 'skill' && ((skill) => its?.wrote.has(skill) === true && !heldBack.has(skill))(one.view.id.slice('skill:'.length))))).map((one) => ({ id: one.view.id, name: one.view.name }));
      const versions = await history.versions();
      const written = new Set([...(its?.wrote ?? []), ...[...versions].flatMap(([folder, its]) => (its.some((one) => all.has(turnIn(one.message))) ? [folder.slice('skills/'.length)] : []))]);
      const stands = new Set([...made.flatMap((one) => (one.id.startsWith('skill:') ? [one.id.slice('skill:'.length)] : [])), ...offered.map((one) => one.skill)]);
      // What could not be put back yet is offered once it can be; what the history does not have never is.
      const waiting = [...growthNow(home).held.keys()].filter((skill) => versions.has(`skills/${skill}`));
      came = { made: [...made, ...offered.map((one) => ({ name: one.name }))], dropped: [...written].filter((skill) => !stands.has(skill) && !waiting.includes(skill)).length };
    } finally {
      keepGrowth(home, { kind: 'learnt', at: now().toISOString(), session, began: began.at, by: began.by, web: began.web, tokens, ...how, ...came, ...(began.web ? { pages: pages.length } : {}) });
    }
  };

  /** Whether the run is over: its turn ended, and nothing it left goes on or begins another, or the person began one there. */
  const look = (): void => {
    const its = run;
    if (closed || its?.end === undefined || its.settling !== undefined || (!its.theirs && goesOn(its.opened.session, new Set()))) return;
    const { session } = its.opened;
    const { end, stopped } = its;
    // Ended by the program's closing: by the app, as the record has it.
    const last = session.lines().findLast((line) => line.kind === 'turn-end');
    const cutBy = last?.kind === 'turn-end' ? last.by : undefined;
    its.settling = (async () => {
      try {
        for (const one of [session, ...session.members().flatMap((member) => session.at(member.session) ?? [])]) for (const job of commandsIn(one, [])) one.stopJob(job.id);
        const ended = stopped !== undefined || end.reason === 'stopped' ? 'stopped' : end.reason === 'done' ? 'finished' : end.reason === 'budget' ? 'budget' : 'failed';
        await close({ kind: 'learning', at: its.at, session: session.id, web: its.web, by: its.by }, { ended, ...(ended === 'stopped' ? { stopped: stopped ?? (cutBy === 'app' ? 'lost' : 'person') } : {}) }, its);
      } finally {
        run = undefined;
        its.opened.done();
        setup.changed();
      }
    })();
    its.settling.catch(() => undefined);
  };
  const stop = (why: NonNullable<LearntLine['stopped']>): void => {
    if (run === undefined || run.settling !== undefined) return;
    run.stopped ??= why;
    run.opened.session.stop();
  };

  const isHere = (project: string): boolean => project !== '' && existsSync(project) && farAt(home, project) === undefined;
  /** The projects a thing came up in, the last first; none where that is not known. */
  const projectsOf = ({ project, seen }: Friction): string[] => (project !== undefined ? [project] : [...new Set(seen.toReversed().flatMap((one) => turnOf(home, one.session, one.turn)?.project ?? []))].filter((one) => one !== ''));
  /** What of the account can be learnt from here. What came up only on a server, or in a folder that is gone, can be neither read nor tried again. */
  const learnable = (account: readonly Friction[]): Friction[] => account.filter((one) => ((its) => its.length === 0 || its.some(isHere))(projectsOf(one)));
  /** Where it learns: the project of the newest thing that can be learnt from and nothing deals with yet, else the last one worked in; one that is there, on this computer. */
  const projectFor = (account: readonly Friction[]): string | undefined => {
    const its = learnable(account);
    if (account.length > 0 && its.length === 0) return undefined;
    return [...its.toSorted((a, b) => Number(a.drafted === true) - Number(b.drafted === true) || newFrom(b).localeCompare(newFrom(a))).flatMap(projectsOf), ...personTurns(home).toSorted((a, b) => b.at.localeCompare(a.at)).map((turn) => turn.project)].find(isHere);
  };

  const begin = async (by: LearningLine['by']): Promise<void> => {
    if (run !== undefined || beginning) return;
    beginning = true;
    const { on: wasOn } = learningSettings(home);
    try {
      await settled();
      await loose();
      await readTurns(home);
      // What is there now is a version: what a page changes is put back to it.
      await history.keep('changes found before a session to learn in began');
      const versions = versionsIn(await history.versions(true));
      const branches = await setup.branches();
      // The switches as they are by now. Turned off meanwhile, or something begun by the person: that goes first.
      const { on, web: wants, cap } = learningSettings(home);
      if (closed || (wasOn && !on) || (by === 'app' && busy())) return;
      const web = wants && history.why() === undefined;
      const left = cap - spent();
      if (left < LEAST_TOKENS) throw new Error('what learning may use today is spent');
      const account = friction(home, now(), zone);
      const project = projectFor(account);
      if (project === undefined) throw new Error('there is no project to learn from');
      const before = last();
      const since = before?.began ?? '';
      const turns = personTurns(home);
      const back = turns.filter((turn) => turn.at > (before?.began ?? new Date(now().getTime() - 30 * 86_400_000).toISOString()));
      const refused = new Set(readGrowth(home).flatMap((line) => (line.kind === 'found-answer' && !line.yes ? [line.found] : [])));
      const waiting = new Set(openFound(home).map((line) => line.id));
      const words = learnWords({
        by,
        now: now(),
        zone,
        ...(before === undefined ? {} : { last: before }),
        turns: back,
        account,
        since,
        grown: branches.filter(({ view }) => view.state !== 'cut' && (view.kind === 'skill' || view.kind === 'schedule')).map(({ view }) => view),
        cut: branches.flatMap((one) => ((cut) => (one.view.kind !== 'skill' || cut === undefined ? [] : [{ view: one.view, cut }]))(one.view.state === 'cut' ? one.more().cut : undefined)),
        found: readGrowth(home).flatMap((line) => (line.kind === 'found' && (refused.has(line.id) || waiting.has(line.id)) ? [{ line, refused: refused.has(line.id) }] : [])),
        project,
        skills: home.skills,
        web,
        commands: setup.commands,
        left,
      });
      const its: { run?: Run } = {};
      const pages = { opened: false };
      const opened = setup.open({ pages, project, by, title: writesChinese(turns) ? '自行学习' : 'Automatic learning', budget: left, web, wrote: async () => void (its.run !== undefined && (await wrote(its.run))), theirs: () => its.run?.theirs === true });
      if (opened === undefined) {
        if (by === 'person') throw new Error('sccode is closing');
        return;
      }
      const at = now().toISOString();
      const mine: Run = { opened, at, by, on, web, pages, versions, marks: marksNow(), wrote: new Set(), before: 0, theirs: false };
      its.run = mine;
      run = mine;
      opened.session.on((event) => {
        // In a member of its only once the run is over: until then that one works for the run.
        const heard = event.kind === 'member' && mine.settling !== undefined ? event.event : event;
        if (heard.kind === 'fact' && heard.line.kind === 'turn-start' && heard.line.by === 'person') mine.theirs = true;
      });
      keepGrowth(home, { kind: 'learning', at, session: opened.session.id, web, by });
      setup.changed();
      void opened.begin(words).then(
        (end) => ((mine.end = end), look()),
        (error: unknown) => ((mine.end = { reason: 'failed', error: String(error) }), look()),
      );
    } finally {
      beginning = false;
    }
  };

  const busy = (): boolean => sessions().some((session) => session !== run?.opened.session && goesOn(session, new Set()));
  /** Whether the person was at work a moment ago. */
  const near = (at: Date): boolean => {
    const ended = personTurns(home).reduce((latest, turn) => (turn.endedAt > latest ? turn.endedAt : latest), '');
    return at.getTime() - Math.max(heardAt, ended === '' ? 0 : Date.parse(ended)) < IDLE_MS;
  };
  /** Why it does not begin by itself now; the turns are read (`readTurns`). */
  const waits = async (at: Date): Promise<LearningView['waits']> => {
    if (!setup.model()) return 'model';
    if (learningSettings(home).cap - spent() < LEAST_TOKENS) return 'spent';
    const before = learnt().at(-1);
    // What broke it off then, a model service that does not answer say, is given until tomorrow.
    if (before?.ended === 'failed' && day(before.began) === day(at.toISOString())) return 'failed';
    const account = learnable(friction(home, at, zone));
    if (newSince(account, last()?.began ?? '').length === 0 || projectFor(account) === undefined) return 'nothing';
    if (busy()) return 'busy';
    if (near(at)) return 'recent';
    const on = await mains();
    return on === true ? undefined : on === false ? 'battery' : 'power';
  };

  return {
    async view() {
      await settled();
      await readTurns(home);
      const { on, web, cap } = learningSettings(home);
      const why = run !== undefined || beginning || !on ? undefined : await waits(now());
      return {
        on,
        web,
        cap,
        spent: spent(),
        least: LEAST_TOKENS,
        watch: newSince(learnable(friction(home, now(), zone)), '').map(({ id, why: how, words, times, seen, project }): WatchView => ({ id, why: how, words, times, sessions: [...new Set(seen.map((one) => one.session))], ...(project === undefined ? {} : { project }) })),
        runs: learnt()
          .toReversed()
          .slice(0, RUNS)
          .map(({ began, session, tokens, made, dropped, ended, pages }): LearntView => ({ at: began, session, tokens, made, dropped, ended, ...(pages === undefined ? {} : { pages }) })),
        ...(run === undefined ? {} : { running: run.opened.session.id }),
        ...(why === undefined ? {} : { waits: why }),
      };
    },
    begin() {
      looked = undefined;
      return begin('person');
    },
    stop: () => stop('person'),
    set() {
      if (run === undefined || run.settling !== undefined) return;
      const { on, web, cap } = learningSettings(home);
      // Turned off, it ends, whoever began it; so does one that is on the web when that is closed to it, and begins again without.
      const turnedOff = run.on && !on;
      run.on = on;
      if (turnedOff) return stop('off');
      if (!web && run.web) return stop('way');
      const { session } = run.opened;
      // What it spent is off the day's tokens also when it began the day before.
      const left = cap - spent() - (day(run.at) === day(now().toISOString()) ? 0 : spentIn(run));
      if (left <= 0) return stop('off');
      run.before = spentIn(run);
      session.setBudget(left);
    },
    async beat(at) {
      if (closed) return;
      await settled();
      if (run !== undefined) {
        look();
        if (run?.by === 'app' && (await mains()) === false) stop('battery');
        return;
      }
      if (beginning || !learningSettings(home).on || busy()) return;
      if (at.getTime() - heardAt < IDLE_MS) return;
      // Until then no beat reads a record, nor starts the program that tells of the mains.
      const settings = settingsNow();
      if (looked !== undefined && heardAt <= looked.at && settings === looked.settings && Math.abs(at.getTime() - looked.at) < AGAIN_MS) return;
      await readTurns(home);
      if (near(at)) return;
      const why = await waits(at);
      if (why === 'busy' || why === 'recent') return;
      looked = { at: at.getTime(), settings };
      if (why !== undefined) return;
      // Why it did not begin is seen where it is asked for (`waits`).
      await begin('app').catch(() => undefined);
    },
    heard(session, event) {
      const begins = event.kind === 'fact' && event.line.kind === 'turn-start' && event.line.by === 'person';
      // One a schedule, a goal or a command's end began says nothing of where the person is.
      if (begins || (event.kind === 'turn' && !event.running && session.lines().findLast((line) => line.kind === 'turn-start')?.by === 'person')) heardAt = now().getTime();
      const its = run?.opened.session.id === session.id ? run : undefined;
      if (its !== undefined) {
        if (event.kind === 'turn' && !event.running && its.end !== undefined && event.end !== undefined) its.end = event.end;
        return void setImmediate(look);
      }
      if (begins && run?.by === 'app') stop('way');
    },
    woke() {
      heardAt = now().getTime();
    },
    rest() {
      if (run?.by === 'app') stop('way');
    },
    async close() {
      closed = true;
      await run?.settling?.catch(() => undefined);
    },
  };
}
