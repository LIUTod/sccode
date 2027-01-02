/**
 * The seed grows on trial: the person's own edits apply at once; the agent's, and the
 * ones the program had drafted (`grow.ts`), go on trial, and the ruler decides whether they stay. One trial at a time,
 * kept in the home's `trial.json`; what began it, its numbers and how it ended stay in `growth.jsonl` (both a wall:
 * only this hand and the judgement write them); every step is in the history.
 *
 * The judgement: once enough turns have run under the new seed, how often something went badly in them (the person went
 * back, stopped it, or said a correction) is compared with the same number of turns just before the trial began. One
 * thing counts once however many turns it took in (`ruler/outcomes`, `badThings`). More than one in ten turns over it,
 * and the old seed comes back; otherwise the new one stays. As soon as so much has gone badly that it could not stay
 * however the rest go, it ends there.
 *
 * What that can tell, and what it cannot (`takenBackByLuck`, computed, not measured): with thirty turns on each side
 * and something going badly once in ten turns, a change that makes nothing worse is still taken back about once in
 * sixteen; one that makes it three times in ten is caught four times in five, twice, less than half the time. So it
 * catches a clearly bad change and says nothing of a small difference: "kept" means no clear harm was seen, not that it helped.
 * That is enough for what it is for: a wrong take-back costs little (the notes that began the change are still there),
 * and a change that did stay is never final.
 */

import { createHash, randomBytes } from 'node:crypto';
import { existsSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

import { growthOf, keepGrowth, ownChange, readGrowth, renameOver, type Against, type FoundAfter, type History, type Home, type SeedLine, type TrialLine, type TurnCount } from '@sccode/home/store';
import type { Line } from '@sccode/home/format';
import { toGate, type Lock } from '@sccode/hands';
import type { Hand, HandResult } from '@sccode/kernel';
import { readNotes } from '@sccode/ruler/memory';

import { FLOOR } from './floor.ts';
import { holdsKey, lineMark, saidByThem } from './notes.ts';
import { against, countOf, judged, marksOf, ofTheirOwn, personTurns, readTurns, timesIn, type PersonTurn, type TurnMark } from './turns.ts';

/**
 * Turns under the new seed before it is judged, and before it, to compare them with. More would tell a little better,
 * and leave a bad change in use longer.
 */
export const TRIAL_TURNS = 30;
/** How much worse counts as clearly worse: things that went badly (`ruler/outcomes`, `badThings`), to a turn. */
export const WORSE_BY = 0.1;
export const SEED_CHARACTERS = 8_000;

export interface Trial {
  /** Its line in `growth.jsonl`; a trial begun before that file was kept has none. */
  readonly id?: string;
  readonly started: string;
  /** The seed it replaced, to bring back. */
  readonly previous: string;
  /** The hash of the seed on trial: if the seed is no longer this, the person changed it. */
  readonly seed: string;
  readonly why: string;
}

/** The program's own lines: told before the seed, the same in every home. Not its headings: a seed may be headed with the same words. */
const FIXED: ReadonlySet<string> = new Set(FLOOR.split('\n').filter((row) => row !== '' && !row.startsWith('# ')));

export const seedHash = (text: string): string => createHash('sha256').update(text).digest('hex');
export const seedNow = (home: Home): string => (existsSync(home.seed) ? readFileSync(home.seed, 'utf8') : '');
const trialFile = (home: Home): string => join(home.root, 'trial.json');

/** The trial running. A file that cannot be read as one is none, and is set aside: a turn's end and the page go on without it. */
export function trialOf(home: Home): Trial | undefined {
  const file = trialFile(home);
  if (!existsSync(file)) return undefined;
  try {
    const trial = JSON.parse(readFileSync(file, 'utf8')) as Partial<Trial> | null;
    if ([trial?.started, trial?.previous, trial?.seed, trial?.why].every((one) => typeof one === 'string')) return trial as Trial;
  } catch (error) {
    // Not to be read just now (rights, a lock) is not a file gone bad: it stays where it is.
    if (!(error instanceof SyntaxError)) return undefined;
  }
  try {
    renameSync(file, `${file}.unreadable`);
  } catch {
    // It stays, and is none.
  }
  return undefined;
}

/** The text in comment marks a seed begins with is for the person, not for the agent: put aside, and put back as it was. */
export function apart(seed: string): { readonly head: string; readonly body: string } {
  const text = seed.replaceAll('\r\n', '\n');
  const head = /^(?:\s*<!--[\s\S]*?-->[^\S\n]*\n?)+/.exec(text)?.[0] ?? '';
  return { head: head === '' || head.endsWith('\n') ? head : `${head}\n`, body: text.slice(head.length) };
}

const rowsOf = (text: string): string[] => text.split('\n').map((row) => row.trimEnd()).filter((row) => row !== '');

/** The lines of the seed the person wrote (or that came with it): all but those a trial put there that was not taken back. */
export function personLines(home: Home): string[] {
  const lines = readGrowth(home);
  const back = new Set(lines.flatMap((line) => (line.kind === 'verdict' && line.to === 'back' ? [line.trial] : [])));
  const its = new Set(lines.flatMap((line) => (line.kind === 'trial' && !back.has(line.id) ? (line.lines ?? []).flatMap((one) => (one.put === undefined ? [] : [one.put.trimEnd()])) : [])));
  return rowsOf(apart(seedNow(home)).body).filter((row) => !its.has(row));
}

/** The lines two seeds do not share, blank ones aside: those taken out, then those put in, each in its own order. */
export function seedLines(before: string, after: string): SeedLine[] {
  const left = (from: readonly string[], other: readonly string[]): string[] => {
    const there = [...other];
    return from.filter((row) => {
      const at = there.indexOf(row);
      if (at >= 0) there.splice(at, 1);
      return at < 0;
    });
  };
  const [was, now] = [rowsOf(before), rowsOf(after)];
  return [...left(was, now).map((take) => ({ take })), ...left(now, was).map((put) => ({ put }))];
}

const CHANGED_MEANWHILE = 'the seed changed in that moment';

export interface SeedSetup {
  readonly home: Home;
  readonly history?: History;
  readonly now: () => Date;
}

export interface SeedHandSetup extends SeedSetup {
  /** The session its hand is in: which turn changed the seed is kept with the change. */
  readonly session: string;
  /** This session's record, as it stands: what the person said is looked for there. */
  readonly lines: () => readonly Line[];
  readonly lock: Pick<Lock, 'check'>;
}

/** What a reason quotes: what stands between quotation marks in it; all of it, when it is the words themselves. */
const quotesIn = (why: string): string[] => [...[...why.matchAll(/"([^"]+)"|“([^”]+)”|「([^」]+)」|『([^』]+)』/g)].map((match) => match.slice(1).find((words) => words !== undefined)!), why];

/** A new seed as its file will hold it. The person's editor may end lines the Windows way: the file stays as it is in that. */
function asWritten(previous: string, text: string): string {
  const rows = `${text.replaceAll('\r\n', '\n').replace(/\n+$/, '')}\n`;
  return previous.includes('\r\n') ? rows.replaceAll('\n', '\r\n') : rows;
}

const onTrial = (home: Home): string | undefined => {
  const running = trialOf(home);
  return running === undefined ? undefined : `a change is already on trial since ${running.started.slice(0, 10)} (${running.why}). One at a time`;
};

/** Why a seed may not be this long. One already past the limit, by hand in its file, may be made shorter, however far that goes. */
export const tooLong = (before: string, text: string): string | undefined =>
  text.length > Math.max(SEED_CHARACTERS, before.length) ? `the seed would be ${String(text.length)} characters; at most ${String(SEED_CHARACTERS)}` : undefined;
/** Why this text cannot be the seed, whoever wrote it; undefined when it can. */
function unfit(before: string, text: string): string | undefined {
  const long = tooLong(before, text);
  if (long !== undefined) return long;
  const put = seedLines(before, text).flatMap((line) => (line.put === undefined ? [] : [line.put]));
  const fixed = put.find((row) => FIXED.has(row));
  if (fixed !== undefined) return `"${fixed}" is one of sccode's own lines, told before the seed and not part of it`;
  // Like the notes, it goes to the model with every session.
  return put.some(holdsKey) ? 'it holds what looks like a key or a password, and the seed goes to the model with every session' : undefined;
}
/** Why this seed cannot go on trial; undefined when it can. */
function whyNot(home: Home, text: string): string | undefined {
  const not = unfit(seedNow(home), text);
  if (not !== undefined) return not;
  return onTrial(home) ?? (asWritten(seedNow(home), text) === seedNow(home) ? 'that is the seed as it is' : undefined);
}

/**
 * Puts a new seed on trial: in use at once, the old one kept to come back. Why not, when it does not begin; nothing is
 * changed then. The way for the agent's hand and for the program's drafts alike.
 */
export async function beginTrial(setup: SeedSetup, text: string, begun: Pick<TrialLine, 'by' | 'began' | 'why' | 'given' | 'lines' | 'from' | 'tokens'>): Promise<string | undefined> {
  const { home } = setup;
  const not = whyNot(home, text);
  if (not !== undefined) return not;
  const previous = seedNow(home);
  const next = asWritten(previous, text);
  const id = `t-${randomBytes(4).toString('hex')}`;
  const at = setup.now().toISOString();
  const trial: Trial = { id, started: at, previous, seed: seedHash(next), why: begun.why };
  const make = (): string | undefined => {
    // Another session's change begun in that moment, or the person's own edit: this one was written without it.
    const meanwhile = onTrial(home) ?? (seedNow(home) === previous ? undefined : CHANGED_MEANWHILE);
    if (meanwhile !== undefined) return meanwhile;
    // The old one is kept before the new one is in use: at no moment is there a change that cannot come back.
    const partial = `${trialFile(home)}.${String(process.pid)}.partial`;
    writeFileSync(partial, `${JSON.stringify(trial, null, 2)}\n`, { flush: true });
    renameOver(partial, trialFile(home));
    try {
      writeFileSync(home.seed, next);
    } catch (error) {
      rmSync(trialFile(home), { force: true });
      throw error;
    }
    return undefined;
  };
  // What was changed by hand and not kept yet is a change of its own: taking the trial back leaves it.
  const { made: meanwhile, change } = await ownChange(setup.history, 'changes found before a seed trial', make, (no) => (no === undefined ? `seed on trial: ${begun.why}` : undefined));
  if (meanwhile !== undefined) return meanwhile;
  keepGrowth(home, { kind: 'trial', at, id, ...begun, lines: begun.lines ?? seedLines(previous, next), hash: trial.seed, ...(change === undefined ? {} : { change }) });
  return undefined;
}

export function seedHand(setup: SeedHandSetup): Hand {
  return {
    name: 'seed',
    description:
      'Change your seed: how you work and speak with this person, told to you in every session under "How you work" (not there while it is empty). ' +
      `It goes on trial, one at a time: after ${String(TRIAL_TURNS)} turns it stays if they went no worse than the ones before (undone, stopped or corrected), or the old one comes back. The person sees every change and can take it back.`,
    parameters: {
      type: 'object',
      properties: {
        text: { type: 'string', description: `The whole seed as it will be, at most ${String(SEED_CHARACTERS)} characters.` },
        why: { type: 'string', description: 'Why, quoting their own words from this session.' },
      },
      required: ['text', 'why'],
      additionalProperties: false,
    },
    concurrent: false,
    async run(raw, ctx): Promise<HandResult> {
      const args = raw as { text?: unknown; why?: unknown };
      if (typeof args.text !== 'string' || args.text.trim() === '') return { ok: false, text: 'Not changed: give the whole new seed.' };
      if (typeof args.why !== 'string' || args.why.trim() === '') return { ok: false, text: 'Not changed: say why.' };
      const { home } = setup;
      const why = args.why.trim();
      const before = seedNow(home);
      const text = `${apart(before).head}${apart(args.text).body}`;
      const changes = seedLines(before, text);
      const quotes = quotesIn(why).map((words) => saidByThem(words, changes.map((line) => line.put ?? '').join('\n'), setup.lines()));
      if (quotes.every((found) => typeof found === 'string')) return { ok: false, text: `Not changed: ${quotes.length === 1 ? "why quotes the person's own words from this session." : String(quotes[0])}` };
      // An empty seed is not in what the model is told, so it cannot know.
      const not = (words: string): HandResult => ({ ok: false, text: `Not changed: ${words}.${apart(seedNow(home)).body.trim() === '' ? ' The seed is empty now.' : ''}` });
      const cannot = whyNot(home, text);
      if (cannot !== undefined) return not(cannot);
      const mine = personLines(home);
      const decision = await setup.lock.check({ kind: 'seed', path: home.seed, theirs: changes.some((line) => line.take !== undefined && mine.includes(line.take)), proposed: () => ({ before, after: asWritten(before, text) }) }, ctx.signal);
      await ctx.gate(toGate(decision));
      if (!decision.allow) return { ok: false, text: `Not changed: ${decision.note ?? 'The lock said no.'}` };
      if (seedNow(home) !== before) return not(CHANGED_MEANWHILE);
      const turn = Number(/^c(\d+)\./.exec(ctx.call)?.[1]);
      const failed = await beginTrial(setup, text, { by: 'agent', began: 'asked', why, ...(Number.isNaN(turn) ? {} : { from: { session: setup.session, turn } }) });
      if (failed !== undefined) return not(failed);
      return { ok: true, text: `The new seed is on trial from now: after ${String(TRIAL_TURNS)} turns it stays or the old one comes back.` };
    },
  };
}

export const foundWords = (found: FoundAfter): string => `found changed after turn ${String(found.turn)} of session ${found.session}`;

export type Verdict =
  | { readonly kind: 'none' }
  | { readonly kind: 'running'; readonly turns: number }
  /** The seed is not the one on trial any more: changed by the person, or found changed. */
  | { readonly kind: 'person'; readonly why: string }
  | { readonly kind: 'kept' | 'reverted'; readonly before: number; readonly after: number; readonly turns: number };

/**
 * The turns under the seed on trial, the first ones it is judged by; and as many just before it began, as they stood
 * then, under the seed it replaced. Two kinds are left out of those before, since counted in they would make anything
 * after them look better: the turns its notes come from, which began it because they went badly, and the turns that ran
 * under a seed taken back. Turns that used a skill before it was taken out of use are left out of both: they went badly
 * for a reason of its own. A correction of what was stopped or taken back just before the trial is not the new seed's either.
 */
function sides(home: Home, trial: Trial): { readonly before: readonly PersonTurn[]; readonly after: readonly PersonTurn[] } {
  const lines = readGrowth(home);
  const line = lines.find((one) => one.kind === 'trial' && one.id === trial.id);
  const began = new Set((line?.kind === 'trial' ? (line.given ?? []) : []).flatMap((row) => readNotes(row).map((note) => `${note.session ?? ''}#${String(note.turn ?? 0)}`)));
  const back = lines.flatMap((one) => (one.kind === 'verdict' && one.to === 'back' ? lines.flatMap((it) => (it.kind === 'trial' && it.id === one.trial ? [{ from: it.at, to: one.at }] : [])) : []));
  const under = (at: string): boolean => back.some(({ from, to }) => at >= from && at < to);
  const aside = growthOf(lines).aside;
  const counts = (turn: PersonTurn): boolean => judged(turn) && !turn.used.some((skill) => turn.at < (aside.get(skill)?.at ?? ''));
  const all = personTurns(home);
  return {
    after: ofTheirOwn(all.filter((turn) => counts(turn) && turn.at >= trial.started).slice(0, TRIAL_TURNS), all, trial.started),
    before: personTurns(home, trial.started)
      .filter((turn) => counts(turn) && !began.has(`${turn.session}#${String(turn.turn)}`) && !under(turn.at))
      .slice(-TRIAL_TURNS),
  };
}

const share = (count: TurnCount): number => (count.turns === 0 ? 0 : count.bad / count.turns);
/** Over the share before by more than the mark; a hair allowed for, as 0.45 is a little more than 0.35 + 0.1 in binary. */
const overTheMark = (before: number, bad: number): boolean => bad / TRIAL_TURNS - before > WORSE_BY + 1e-9;

/** The trial under way, for a face to show: why, since when, and how many of its turns have run. Judges nothing. */
export function trialProgress(home: Home): { readonly started: string; readonly why: string; readonly turns: number; readonly of: number } | undefined {
  const now = trialNow(home);
  return now === undefined ? undefined : { started: now.started, why: now.why, turns: now.turns, of: now.of };
}

export interface TrialNow {
  readonly id?: string;
  readonly started: string;
  readonly why: string;
  readonly turns: number;
  readonly of: number;
  readonly before: TurnCount;
  readonly after: TurnCount;
  readonly against: readonly Against[];
  /** The turns of both sides one by one, in order. */
  readonly sides: { readonly before: readonly TurnMark[]; readonly after: readonly TurnMark[] };
  /** With so many things gone badly the old seed is back, however the other turns go; none when no number is enough. */
  readonly most?: number;
}

const mostOf = (before: number): number | undefined => Array.from({ length: TRIAL_TURNS + 1 }, (_, bad) => bad).find((bad) => overTheMark(before, bad));

/** The same with its numbers so far on both sides, and the turns that count against it. */
export function trialNow(home: Home): TrialNow | undefined {
  const trial = trialOf(home);
  if (trial === undefined) return undefined;
  const { before, after } = sides(home, trial);
  const most = mostOf(share(countOf(before)));
  return { ...(trial.id === undefined ? {} : { id: trial.id }), started: trial.started, why: trial.why, turns: after.length, of: TRIAL_TURNS, before: countOf(before), after: countOf(after), against: against(after), sides: { before: marksOf(before), after: marksOf(after) }, ...(most === undefined ? {} : { most }) };
}

/** A line of the seed other than it was: which one, from its top without the note there; `was` alone: out; `now` alone: a new one before it. */
export interface LineChange {
  readonly at: number;
  readonly was?: string;
  readonly now?: string;
}

/** The lines of a seed, blank ones too, without the note at its top. */
export function rowsIn(seed: string): string[] {
  const body = apart(seed).body.replace(/\n+$/, '');
  return body === '' ? [] : body.split('\n');
}
const withRows = (seed: string, rows: readonly string[]): string => asWritten(seed, `${apart(seed).head}${rows.join('\n')}`);

/** The seed with the line changed; undefined when that line is not there. */
function changed(seed: string, { at, was, now }: LineChange): string | undefined {
  const rows = rowsIn(seed);
  if (was === undefined ? at > rows.length : rows[at] !== was) return undefined;
  return withRows(seed, rows.toSpliced(at, was === undefined ? 0 : 1, ...(now === undefined ? [] : [now])));
}

/** What the person did to a line, so that it is known as the same one with other words, and can be put back once it is out. */
function keepChanged(home: Home, { at: row, was, now }: LineChange, at: string): void {
  if (was !== undefined && now !== undefined) keepGrowth(home, { kind: 'reworded', at, of: 'rule', was: lineMark(was), now: lineMark(now) });
  else if (was !== undefined && !holdsKey(was)) {
    const before = rowsIn(seedNow(home))[row];
    keepGrowth(home, { kind: 'cut', at, of: 'rule', by: 'person', line: was, ...(before === undefined || before.trim() === '' || holdsKey(before) ? {} : { before }) });
  } else if (now !== undefined && !holdsKey(now) && readGrowth(home).some((line) => line.kind === 'cut' && line.of === 'rule' && line.line === now)) keepGrowth(home, { kind: 'cut-back', at, of: 'rule', line: now });
}

/**
 * The person changes one line of the seed: in use at once. Why not, when it cannot be; nothing is changed then. A trial
 * compares turns under one seed with those before it; with one more line they differ by more than what is on trial, and
 * how they go says nothing about it. So it ends here, as with any edit of theirs: the seed stays as they left it.
 */
export async function changeLine({ home, history, now }: SeedSetup, { at, was, now: put }: LineChange): Promise<string | undefined> {
  const words = put?.replace(/\s*\n\s*/g, ' ').trimEnd();
  if (words === undefined ? was === undefined : words.trim() === '') return 'a line needs words';
  if (words === was) return undefined;
  const make = (): string | undefined => {
    const before = seedNow(home);
    const next = changed(before, { at, ...(was === undefined ? {} : { was }), ...(words === undefined ? {} : { now: words }) });
    if (next === undefined) return 'that line is not there any more';
    const not = unfit(before, next);
    if (not === undefined) writeFileSync(home.seed, next);
    return not;
  };
  const { made: not, change } = await ownChange(history, 'changes found before the person changed a line of the seed', make, (no) => (no === undefined ? 'the person changed the seed' : undefined));
  if (not !== undefined) return not;
  keepChanged(home, { at, ...(was === undefined ? {} : { was }), ...(words === undefined ? {} : { now: words }) }, now().toISOString());
  if ((await judgeTrial(home, history, now)).kind !== 'none') return undefined;
  const when = now().toISOString();
  keepGrowth(home, { kind: 'seed', at: when, by: 'person', hash: seedHash(seedNow(home)), changed: when, ...(change === undefined ? {} : { change }) });
  return undefined;
}

const BEFORE_END = 'changes found before a seed trial ended';
/** Ends the trial, with the old seed back or not; false, and nothing done, when it is not the one that stands any more. */
function over(home: Home, trial: Trial, back: boolean): boolean {
  if (trialOf(home)?.started !== trial.started || seedHash(seedNow(home)) !== trial.seed) return false;
  // Back first, and only then over: the trial is all that knows the old seed.
  if (back) writeFileSync(home.seed, trial.previous);
  rmSync(trialFile(home), { force: true });
  return true;
}

/** Judges the trial, if there is one and it can be judged by now; ends it, and keeps why. `found`: as `noticeSeed` (`grow.ts`) has it. */
export async function judgeTrial(home: Home, history?: History, now: () => Date = () => new Date(), found?: FoundAfter): Promise<Verdict> {
  if (trialOf(home) === undefined) return { kind: 'none' };
  await readTurns(home);
  // As it is now: it may have ended while they were read, and another begun.
  const trial = trialOf(home);
  if (trial === undefined) return { kind: 'none' };
  const line = { kind: 'verdict' as const, at: now().toISOString(), ...(trial.id === undefined ? {} : { trial: trial.id }) };
  const seed = seedNow(home);
  if (seedHash(seed) !== trial.seed) {
    rmSync(trialFile(home), { force: true });
    // The old seed is there again: they took the change back (through the history). Anything else is their own edit.
    const back = seed === trial.previous;
    const unknown = found !== undefined && !back;
    const change = await history?.keep(unknown ? `seed trial ended: the seed was ${foundWords(found)}, and stands (${trial.why})` : `seed trial ended: the person changed the seed, which stands (${trial.why})`);
    const { before, after } = sides(home, trial);
    keepGrowth(home, { ...line, ...(unknown ? { to: 'changed', by: 'unknown', found } : { to: back ? 'back' : 'person', by: 'person' }), hash: seedHash(seed), of: TRIAL_TURNS, before: countOf(before), after: countOf(after), against: against(after), ...(change === undefined ? {} : { change }) });
    return { kind: 'person', why: trial.why };
  }
  const { before, after } = sides(home, trial);
  const [was, is] = [countOf(before), countOf(after)];
  // Things that went badly are only ever added: over the mark already, it is over it at the end too.
  const worse = overTheMark(share(was), is.bad);
  if (after.length < TRIAL_TURNS && !worse) return { kind: 'running', turns: after.length };
  const shares = `undone, stopped or corrected ${timesIn(was)} before, ${timesIn(is)} on trial`;
  const ended = { ...line, by: 'ruler' as const, of: TRIAL_TURNS, before: was, after: is, against: against(after) };
  const words = worse ? `seed trial ended: the old seed is back (${shares}): ${trial.why}` : `seed trial ended: the new seed stays (${shares}): ${trial.why}`;
  const { made: ends, change } = await ownChange(history, BEFORE_END, () => over(home, trial, worse), (done) => (done ? words : undefined));
  // Changed or ended in that moment: judged as it stands now.
  if (!ends) return judgeTrial(home, history, now, found);
  if (worse) {
    keepGrowth(home, { ...ended, to: 'back', hash: seedHash(trial.previous), ...(change === undefined ? {} : { change }) });
    return { kind: 'reverted', before: share(was), after: share(is), turns: after.length };
  }
  keepGrowth(home, { ...ended, to: 'kept', hash: trial.seed });
  return { kind: 'kept', before: share(was), after: share(is), turns: after.length };
}

/** The person ends the trial: the old seed is back at once. False when there is none, or their own edit already ended it. */
export async function takeBackTrial(home: Home, history: History | undefined, now: () => Date): Promise<boolean> {
  const trial = trialOf(home);
  if (trial === undefined) return false;
  if (seedHash(seedNow(home)) !== trial.seed) {
    await judgeTrial(home, history, now);
    return false;
  }
  const { before, after } = sides(home, trial);
  const { made: ended, change } = await ownChange(history, BEFORE_END, () => over(home, trial, true), (done) => (done ? `the person ended the seed trial, the old seed is back: ${trial.why}` : undefined));
  if (!ended) {
    await judgeTrial(home, history, now);
    return false;
  }
  keepGrowth(home, { kind: 'verdict', at: now().toISOString(), ...(trial.id === undefined ? {} : { trial: trial.id }), to: 'back', by: 'person', hash: seedHash(trial.previous), of: TRIAL_TURNS, before: countOf(before), after: countOf(after), against: against(after), ...(change === undefined ? {} : { change }) });
  return true;
}

/**
 * How often a seed under which turns go badly with the chance `after` is taken back, when they did with the chance
 * `before`: counted over every way the turns on each side can come out.
 */
export function takenBackByLuck(before: number, after: number): number {
  const ways = (share: number): number[] => {
    const found = [(1 - share) ** TRIAL_TURNS];
    for (let k = 0; k < TRIAL_TURNS; k += 1) found.push(found[k]! * ((TRIAL_TURNS - k) / (k + 1)) * (share / (1 - share)));
    return found;
  };
  const [was, is] = [ways(before), ways(after)];
  let chance = 0;
  for (const [i, a] of was.entries()) for (const [j, b] of is.entries()) if (overTheMark(i / TRIAL_TURNS, j)) chance += a * b;
  return chance;
}
