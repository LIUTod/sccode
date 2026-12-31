/**
 * Skills the agent wrote or changed are on trial for as long as they are used. One is taken out of use when it does harm:
 * its scripts no longer work, or the turns that used it go clearly worse than the person's others (`ruler/skills.ts`).
 * One it changed is put back as it was before, when the history has that; a new one is set aside: no longer told to the
 * model (`skills.ts`, `usable`), its files where they were. The person can put it back, and anyone can write it anew;
 * from then on it is counted from the beginning.
 *
 * Whose a version is, is read from the history: what a turn's calls wrote is kept as that turn's (`session.ts`), and
 * what was found changed otherwise is the person's, unless a turn's calls say they wrote it. A version of the person's is
 * theirs and is not judged, nor is a skill of the agent's once they changed it by hand. Where there is no history, the
 * calls alone say so.
 *
 * What was set aside is read from `growth.jsonl`, where the agent cannot write: `skills/` itself is its own wall, so a
 * mark kept there would be the judged keeping its own verdict. Nothing is counted there: how the uses went is worked out
 * from the records each time, so a session at work beside this one, or one that ended in the middle, is in it.
 */

import { randomBytes } from 'node:crypto';
import { existsSync, readdirSync } from 'node:fs';
import { join } from 'node:path';

import type { Line } from '@sccode/home/format';
import { AS_IT_IS, growthNow, keepGrowth, localZone, readGrowth, type Against, type AsideLine, type History, type Home, type TurnCount, type Version } from '@sccode/home/store';
import { brokenSince, clearlyWorse, LEAST_USES, MOST_OTHERS, noLongerWorks } from '@sccode/ruler/skills';

import { proofOf, type ProofOf } from './proof.ts';
import { programSaid, standingTurns } from './undo.ts';
import { dayIn } from './clock.ts';
import { holdsKey } from './notes.ts';
import { against, countOf, judged, personTurns, readTurns, skillsRan, skillsWritten, type Ran, type Wrote } from './turns.ts';

/** The words what a turn's calls wrote in the home is kept with. */
export const writtenIn = (turn: number | string, session: string): string => `changes made in turn ${String(turn)} of session ${session}`;
/** The turn a change of the history belongs to; `by`: its calls made it, or it was found when it ended. */
export function turnIn(message: string): { readonly by: 'made' | 'found'; readonly turn: number; readonly session: string } | undefined {
  const named = /^changes (made in|found after) turn (\d+) of session (\S+)$/.exec(message);
  return named === null ? undefined : { by: named[1] === 'made in' ? 'made' : 'found', turn: Number(named[2]), session: named[3]! };
}

export interface SkillTrial {
  readonly skill: string;
  /** The uses it takes before anything is said by how the turns went. */
  readonly of: number;
  readonly used: TurnCount;
  readonly others: TurnCount;
  /** Turns in a row up to now in which its scripts did not work. */
  readonly broke: number;
  readonly against: readonly Against[];
}

interface Own {
  readonly skill: string;
  /** Whether a turn or a run there is counted: it was after this version came, and after the person last put it back. */
  readonly counts: (one: { readonly session: string; readonly turn: number; readonly at: string }) => boolean;
  /** The turn that wrote it. */
  readonly made?: { readonly session: string; readonly turn: number };
  /** The skill's versions, this one first; none without a history. */
  readonly versions: readonly Version[];
}

/** Whether the agent wrote the version at `at`; one put back is whoever's it was. `wrote`: the turns whose calls say so. */
function agents(versions: readonly Version[], at: number, wrote: readonly Wrote[]): boolean {
  const version = versions[at];
  if (version === undefined || version.gone === true) return false;
  const again = version.brings ?? version.takesBack;
  if (again !== undefined) {
    const from = versions.findIndex((one, place) => place > at && one.id === again);
    // Taken back: what stands is what was there before that change.
    return from > 0 && agents(versions, version.brings === undefined ? from + 1 : from, wrote);
  }
  if (turnIn(version.message)?.by === 'made') return true;
  if (!version.message.startsWith('changes found ')) return false;
  // Written since the version before it, by a turn none of those before it is of. The history's moments are whole seconds.
  const before = versions.slice(at + 1);
  const known = new Set(before.flatMap((one) => turnIn(one.message) ?? []).map(({ session, turn }) => `${session}#${String(turn)}`));
  return wrote.some((one) => one.at > (before[0]?.at ?? '') && one.at <= version.at.replace(/\d{3}Z$/, '999Z') && !known.has(`${one.session}#${String(one.turn)}`));
}

/** The skills in the home whose version now is the agent's. */
async function ownSkills(home: Home, history: History | undefined): Promise<Own[]> {
  const here = readdirSync(home.skills, { withFileTypes: true }).filter((entry) => entry.isDirectory() && existsSync(join(home.skills, entry.name, 'SKILL.md')));
  if (here.length === 0) return [];
  await readTurns(home);
  const wrote = skillsWritten(home);
  const kept = await history?.versions();
  const lines = readGrowth(home);
  return here.flatMap(({ name: skill }): Own[] => {
    const versions = kept?.get(`skills/${skill}`) ?? [];
    const turns = wrote.get(skill) ?? [];
    const begun = lines.findLast((line) => (line.kind === 'aside' || line.kind === 'put-back') && line.skill === skill)?.at ?? '';
    const now = versions[0];
    if (now === undefined || now.gone === true) {
      const last = turns.at(-1)?.at;
      return last === undefined ? [] : [{ skill, versions: [], counts: ({ at }) => at > begun && at > last }];
    }
    if (!agents(versions, 0, turns)) return [];
    const made = turnIn(now.message);
    return [{ skill, versions, ...(made === undefined ? {} : { made }), counts: ({ session, turn, at }) => at > begun && (session === made?.session ? turn > made.turn : at >= now.at) }];
  });
}

interface RanIn extends Ran {
  readonly day: string;
}
/** How a skill's scripts ended, turn by turn: the last run in each decides, as an agent that sees one fail tries again. */
function byTurn(runs: readonly Ran[]): RanIn[] {
  const zone = localZone();
  const last = new Map<string, RanIn>();
  for (const run of runs) {
    const turn = `${run.under.session}#${String(run.under.turn)}`;
    last.delete(turn);
    last.set(turn, { ...run, day: dayIn(run.at, zone) });
  }
  return [...last.values()];
}

interface Counted extends SkillTrial {
  readonly own: Own;
  /** Every run of its scripts, those of other versions too. */
  readonly runs: readonly Ran[];
  readonly why?: 'broke' | 'redone' | 'worse';
}

/** The skills on trial, how the turns that used each went and how its scripts ran, and which are to go. */
async function counted(home: Home, history: History | undefined, proof: ProofOf): Promise<Counted[]> {
  const { aside } = growthNow(home);
  const own = (await ownSkills(home, history)).filter(({ skill }) => aside.get(skill)?.former !== undefined || !aside.has(skill));
  if (own.length === 0) return [];
  const turns = personTurns(home).filter(judged);
  const ran = skillsRan(home);
  const lines = readGrowth(home);
  /** Earlier tasks went worse with exactly this version. One the person put back since is theirs to keep, until a task goes worse with it anew. */
  const worseRedone = (skill: string): boolean => {
    const its = proof(home, join(home.skills, skill));
    if (its?.came !== 'worse') return false;
    const since = its.worse ?? its.at;
    // Written otherwise and then as it was again, it was put back by no one.
    return !lines.some((line) => line.kind === 'put-back' && line.changed !== true && line.skill === skill && line.at > since);
  };
  return own
    .sort((a, b) => a.skill.localeCompare(b.skill))
    .map((one): Counted => {
      const { skill, counts, made } = one;
      const used = turns.filter((turn) => turn.used.includes(skill) && counts(turn));
      const others = turns.filter((turn) => !turn.used.includes(skill)).slice(-MOST_OTHERS);
      const its = ran.filter((run) => run.skill === skill);
      // Tried in the turn that wrote it, and it worked: a version that has worked.
      const tried = made === undefined ? [] : byTurn(its.filter((run) => run.session === made.session && run.turn === made.turn)).filter((run) => run.went === 'worked');
      const runs = [...tried, ...byTurn(its.filter(counts))];
      const broken = brokenSince(runs);
      const [count, rest] = [countOf(used), countOf(others)];
      const why = noLongerWorks(runs) ? 'broke' : worseRedone(skill) ? 'redone' : clearlyWorse(count, rest) ? 'worse' : undefined;
      const badly = against(used);
      const errors = broken.map((run): Against => ({ ...run.under, why: ['broke'], ...(run.said === undefined || holdsKey(run.said) ? {} : { said: run.said }) }));
      return { skill, of: LEAST_USES, used: count, others: rest, broke: broken.length, against: why === 'broke' ? errors : why === 'worse' ? badly : [...badly, ...errors], own: one, runs: its, ...(why === undefined ? {} : { why }) };
    });
}

/** The skills whose version now is the agent's, whether they are judged now or not. */
export const agentsOwn = async (home: Home, history: History | undefined): Promise<ReadonlySet<string>> => new Set((await ownSkills(home, history)).map((one) => one.skill));

/** The skills on trial, as a face shows them. */
export const skillsOnTrial = async (home: Home, history?: History, proof: ProofOf = proofOf): Promise<SkillTrial[]> => (await counted(home, history, proof)).map(({ own: _own, runs: _runs, why: _why, ...trial }) => trial);

/**
 * The version to put back in place of the one that did harm: the nearest before it that did none itself, and whose
 * scripts, if they ran, worked once. What one turn wrote is one version, its last; before the skill was last removed
 * there is none.
 */
function formerOf({ versions, made }: Own, runs: readonly Ran[], harmful: ReadonlySet<string>): Version | undefined {
  const now = versions[0]!;
  for (const [at, version] of versions.entries()) {
    if (at === 0) continue;
    if (version.gone === true) return undefined;
    const its = turnIn(version.message);
    if (made !== undefined && its?.session === made.session && its.turn === made.turn) continue;
    if ([version.id, version.brings ?? ''].some((id) => harmful.has(id) || id === now.brings)) continue;
    const ran = runs.filter((run) => run.at >= version.at && run.at < versions[at - 1]!.at);
    if (ran.length === 0 || ran.some((run) => run.went === 'worked')) return version;
  }
  return undefined;
}

/** Why, in the words of the history and the model. */
export function whyOf({ used, against: turns, why }: Pick<AsideLine, 'used' | 'against' | 'why'>): string {
  if (why === 'broke') {
    const said = turns?.findLast((turn) => turn.said !== undefined)?.said;
    return `its scripts did not work in ${String(turns?.length ?? 0)} turns in a row${said === undefined ? '' : ` (${said})`}`;
  }
  if (why === 'redone') return 'earlier tasks done again with it went worse than without it';
  return `of ${String(used.turns)} turns that used it, ${String(used.bad)} were undone, stopped or corrected`;
}

/** One at a time for each home: two sessions whose turns end together see each other's verdict. */
const working = new Map<string, Promise<unknown>>();
function alone<T>(home: Home, work: () => Promise<T>): Promise<T> {
  const done = (working.get(home.root) ?? Promise.resolve()).then(work, work);
  working.set(home.root, done);
  return done;
}

/**
 * A skill set aside that is no longer what was set aside was written anew: it is in use again, as what it is now. Set
 * aside while nothing could be kept of it, its line names no version: then a turn that wrote it since tells, or a version
 * after another. The first one there is says only when the history came to have it, which may be long after it was written.
 */
async function noticeChanged(home: Home, history: History | undefined, now: () => Date): Promise<void> {
  const { aside } = growthNow(home);
  if (aside.size === 0) return;
  const versions = await history?.versions();
  await readTurns(home);
  const wrote = skillsWritten(home);
  for (const [skill, line] of aside) {
    const [last, earlier] = versions?.get(`skills/${skill}`) ?? [];
    if (last?.gone === true) continue;
    const was = line.former === undefined ? line.version : line.change;
    const written = (wrote.get(skill)?.at(-1)?.at ?? '') > line.at || (last !== undefined && earlier !== undefined && last.at > line.at);
    if (last !== undefined && was !== undefined ? last.id !== was : written) keepGrowth(home, { kind: 'put-back', at: now().toISOString(), skill, changed: true });
  }
}
export const noticeSkills = (home: Home, history: History | undefined, now: () => Date): Promise<void> => alone(home, () => noticeChanged(home, history, now));

/** Takes the skills that did harm out of use; which. */
export function judgeSkills(home: Home, history: History | undefined, now: () => Date, proof: ProofOf = proofOf): Promise<string[]> {
  return alone(home, async () => {
    await noticeChanged(home, history, now);
    // Paused by the person, nothing is judged by how the turns went. Earlier tasks are done again only where the person
    // or learning, which has a switch of its own, had it done: what that found holds.
    const paused = growthNow(home).drafting === 'paused';
    const worse = (await counted(home, history, proof)).filter((one) => one.why === 'redone' || (one.why !== undefined && !paused));
    const harmful = new Set(readGrowth(home).flatMap((line) => (line.kind === 'aside' && line.version !== undefined ? [line.version] : [])));
    for (const { skill, used, others, against: turns, why, own, runs } of worse) {
      const line = { kind: 'aside' as const, id: `a-${randomBytes(4).toString('hex')}`, skill, used, others, against: turns, ...(why === 'worse' || why === undefined ? {} : { why }), ...(own.versions[0] === undefined ? {} : { version: own.versions[0].id }) };
      const former = own.versions.length === 0 ? undefined : formerOf(own, runs, harmful);
      const brought = former === undefined ? undefined : await history!.bring(`skills/${skill}`, former.id, `the skill ${skill} is back as it was before: ${whyOf(line)}`);
      keepGrowth(home, { ...line, at: now().toISOString(), ...(brought !== undefined && 'id' in brought ? { former: former!.id, change: brought.id } : {}) });
    }
    return worse.map((one) => one.skill);
  });
}

/** The person puts one back as it was when it was taken out of use; false when none was. */
export function putBack(home: Home, history: History | undefined, skill: string, now: () => Date): Promise<boolean> {
  return alone(home, async () => {
    const line = growthNow(home).aside.get(skill);
    if (line === undefined) return false;
    if (line.former !== undefined && line.version !== undefined) await bring(history, skill, line.version);
    keepGrowth(home, { kind: 'put-back', at: now().toISOString(), skill });
    return true;
  });
}

/**
 * Puts a skill back as a version left it, for what held back the ones after it (`learner.ts`). `was`: it was out of use
 * then, and is again: that line is kept anew for the version it is now, in one step with it for whoever looks at what changed.
 */
export function bringBack(home: Home, history: History, skill: string, version: string, words: string, was: AsideLine | undefined, now: () => Date): ReturnType<History['bring']> {
  return alone(home, async () => {
    const brought = await history.bring(`skills/${skill}`, version, words);
    const is = 'id' in brought ? brought.id : brought.error === AS_IT_IS ? (await history.versions()).get(`skills/${skill}`)?.[0]?.id : undefined;
    if (was !== undefined && is !== undefined) keepGrowth(home, { ...was, ...(was.former === undefined ? { version: is } : { change: is }), at: now().toISOString() });
    return brought;
  });
}

async function bring(history: History | undefined, skill: string, version: string): Promise<void> {
  const brought = (await history?.bring(`skills/${skill}`, version, `the person put back the skill ${skill}`)) ?? { error: 'there is no history' };
  if ('error' in brought) throw new Error(brought.error);
}

/** The person puts a version of a skill in place of what it is now, or a skill that was removed back. */
export function putBackVersion(home: Home, history: History | undefined, skill: string, version: string, now: () => Date): Promise<void> {
  return alone(home, async () => {
    await bring(history, skill, version);
    if (growthNow(home).aside.has(skill)) keepGrowth(home, { kind: 'put-back', at: now().toISOString(), skill });
  });
}

/** What the model is told of its skills taken out of use since this session began, once: which, why, and where the text is. */
export function asideNews(home: Home, lines: readonly Line[]): string | undefined {
  const { aside } = growthNow(home);
  if (aside.size === 0) return undefined;
  const began = lines[0]?.at ?? '';
  const branch = standingTurns(lines);
  const told = programSaid(lines).said.flatMap((one) => (branch.has(one.turn) ? [one.text] : []));
  const news = [...aside.values()].flatMap((line) => {
    if (line.at <= began) return [];
    const at = `${line.at.slice(0, 16).replace('T', ' ')} UTC`;
    const folder = join(home.skills, line.skill);
    const words =
      line.former === undefined
        ? `Your skill "${line.skill}" was set aside at ${at} and is no longer offered: ${whyOf(line)}. Its files are still in ${folder}; changed, it is in use again.`
        : `Your skill "${line.skill}" is back as it was before its last change, since ${at}: ${whyOf(line)}. What was taken back: git --git-dir="${home.history}" show ${line.version!.slice(0, 12)}:skills/${line.skill}/SKILL.md`;
    return told.some((text) => text.includes(words)) ? [] : [words];
  });
  return news.length === 0 ? undefined : news.join('\n');
}
