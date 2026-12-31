/**
 * A new seed drafted by itself. What begins it is what
 * the person said, never the model's own idea that it could be better: a correction said a second time, or three
 * corrections and decisions about the person or working together (no project's) since the seed last changed for good.
 * Then one request to the model, with no tools: the seed, those notes in the person's words, and what was tried before
 * and taken back. The program checks the answer line by line, and what stands goes on trial the way the agent's own
 * changes do (`trial.ts`).
 *
 * Small on purpose (`MOST_CHANGED`, `MOST_ADDED`): a trial judges the whole change at once, so a change of twenty lines
 * could not say which of them did good, and rewording at length pulls the seed back towards what the model would have
 * said anyway. Lines the person wrote are not the agent's to take out.
 *
 * At most one draft a day, none while anything runs or is on trial, and none before there are enough turns to judge a
 * change by: without something to compare with, a change would stay whatever it did.
 */

import { existsSync, readdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

import { growthNow, keepGrowth, readGrowth, skillKey, type FoundAfter, type History, type Home, type SeedLine } from '@sccode/home/store';
import type { Cost, Model } from '@sccode/kernel';
import { readNotes, repeatedCorrections, type Note } from '@sccode/ruler/memory';

import { dayIn } from './clock.ts';
import { askForDraft } from './draft.ts';
import { stripComments } from './prompt.ts';
import { findSkills, usable } from './skills.ts';
import { apart, foundWords, judgeTrial, personLines, seedHash, seedLines, seedNow, tooLong, TRIAL_TURNS, trialOf } from './trial.ts';
import { judged, personTurns, timesIn, turnOf } from './turns.ts';

/** Corrections and decisions about the person or working together that begin a draft, when none was said twice. */
export const FRESH_NOTES = 3;
/** The most lines a draft may change: put in and taken out, together. */
export const MOST_CHANGED = 6;
/** The most characters it may add. */
export const MOST_ADDED = 1_000;
/** The most notes one draft is given, the latest. */
const MOST_GIVEN = 20;
/** How often the same notes are drafted from, when nothing came of it. */
const MOST_TRIES = 2;

export interface GrowSetup {
  readonly home: Home;
  readonly history?: History;
  readonly now: () => Date;
  /** Where the person is: whose day it is. */
  readonly zone: string;
}

/** A line of the notes, where it is kept, read. */
export interface Given {
  readonly file: string;
  readonly line: string;
  readonly note: Note;
}

export interface Evidence {
  readonly began: 'again' | 'gathered';
  readonly notes: readonly Given[];
  /** Pairs of them where the second says again what the first said. */
  readonly again: readonly (readonly [number, number])[];
}

/** Why nothing is drafted now: paused or stopped, a trial under way, one drafted today, too little said, too few turns to judge by. */
export type Waits = 'paused' | 'stopped' | 'trial' | 'today' | 'notes' | 'tried' | 'turns';

function given(home: Home): Given[] {
  const files = ['person.md', 'self.md'];
  const projects = join(home.notes, 'projects');
  if (existsSync(projects)) files.push(...readdirSync(projects).filter((name) => name.endsWith('.md')).sort().map((name) => `projects/${name}`));
  return files.flatMap((file) => {
    const path = join(home.notes, ...file.split('/'));
    if (!existsSync(path)) return [];
    return readFileSync(path, 'utf8')
      .split('\n')
      .flatMap((row) => {
        const line = row.trim();
        const [note] = readNotes(line);
        return note === undefined ? [] : [{ file, line, note }];
      });
  });
}

/** The notes that count since the seed last changed for good: said after it; on the same day, in a turn that ended after it. */
export function freshNotes(setup: GrowSetup): { readonly fresh: readonly Given[]; readonly again: readonly (readonly [Given, Given])[]; readonly together: readonly Given[] } {
  const { settled } = growthNow(setup.home);
  const all = given(setup.home);
  const day = settled === '' ? '' : dayIn(settled, setup.zone);
  const since = (note: Note): boolean => {
    if (note.date !== day) return note.date > day;
    const turn = note.session === undefined || note.turn === undefined ? undefined : turnOf(setup.home, note.session, note.turn);
    return turn !== undefined && turn.endedAt > settled;
  };
  const fresh = all.filter((one) => since(one.note));
  const whole = new Map(all.map((one) => [one.note, one]));
  const again = repeatedCorrections(all.map((one) => one.note)).repeated.flatMap((pair): [Given, Given][] => {
    const [earlier, later] = [whole.get(pair.earlier)!, whole.get(pair.later)!];
    return fresh.includes(later) ? [[earlier, later]] : [];
  });
  return { fresh, again, together: fresh.filter((one) => !one.file.startsWith('projects/') && (one.note.kind === 'correction' || one.note.kind === 'decision')) };
}

/** What the seed is shown under. A model gives it back at the top of its answer now and then; it is no line of theirs. */
const SHOWN_UNDER = '## The seed now';
/** A line as an answer may name it: with its list mark or without. */
const unmarked = (line: string): string => line.trim().replace(/^[-*+]\s+/, '');

/** What a draft is to be made from now; or why none is to be. The cheap reasons are looked at first. */
export function toDraft(setup: GrowSetup): Evidence | { readonly waits: Waits } {
  const { home } = setup;
  const state = growthNow(home);
  if (state.drafting !== 'going') return { waits: state.drafting };
  if (trialOf(home) !== undefined) return { waits: 'trial' };
  const { again, together } = freshNotes(setup);
  if (again.length === 0 && together.length < FRESH_NOTES) return { waits: 'notes' };
  const notes = [...new Set([...again.flat(), ...together])].slice(-MOST_GIVEN);
  const lines = readGrowth(home);
  const drafts = lines.filter((line) => line.kind === 'refused' || (line.kind === 'trial' && line.by === 'program'));
  const today = dayIn(setup.now(), setup.zone);
  if (drafts.some((line) => dayIn(line.at, setup.zone) === today)) return { waits: 'today' };
  const settledAt = lines.findLastIndex((line) => line.kind === 'trial');
  const tries = lines.slice(settledAt + 1).filter((line) => line.kind === 'refused' && line.answered !== false && notes.every((one) => line.given.includes(one.line)));
  if (tries.length >= MOST_TRIES) return { waits: 'tried' };
  if (personTurns(home).filter(judged).length < TRIAL_TURNS) return { waits: 'turns' };
  return { began: again.length > 0 ? 'again' : 'gathered', notes, again: again.flatMap(([a, b]): [number, number][] => (notes.includes(a) && notes.includes(b) ? [[notes.indexOf(a), notes.indexOf(b)]] : [])) };
}

const ASK = [
  "An agent works with one person. Its seed is a short text it is shown at the start of every session, in every project: how it works and speaks with this person. You are given the seed as it is now, and notes of what the person corrected or decided, each with the person's own words.",
  'Write the seed as it should be now, so that what they said holds without their saying it again. A note about one project alone is kept with that project and does not belong in the seed.',
  `The program checks the answer, and uses all of it or none: at most ${String(MOST_CHANGED)} lines put in or taken out in all (a line reworded is one of each; blank lines do not count), at most ${MOST_ADDED.toLocaleString('en-US')} characters put in; the lines listed as the person's own are still there, word for word; every line put in, a heading too, names the notes it rests on.`,
  'Answer with JSON only: {"seed":"<the whole seed, as it will be>","lines":[{"line":"<a line put in, word for word>","notes":[<numbers of the notes it rests on>]}],"why":"<one sentence: what the agent will do differently, and what the person said that it comes from>"}. When nothing in the notes belongs in the seed: {"seed":null,"why":"<why not>"}. Write the seed and the why in the language the person writes in. The why is said to the person, as you, and they see neither the word seed nor the numbers of the notes: say it without them.',
].join('\n');

/** What was tried and taken back, with its lines and how it went. */
const takenBack = (home: Home): { readonly at: string; readonly why: string; readonly lines: readonly SeedLine[]; readonly how: string }[] => {
  const lines = readGrowth(home);
  const times = (count: { readonly bad: number; readonly turns: number } | undefined): string => (count === undefined || count.turns === 0 ? 'no turns' : timesIn(count));
  return lines.flatMap((line) => {
    if (line.kind !== 'verdict' || line.to !== 'back') return [];
    const trial = lines.find((one) => one.kind === 'trial' && one.id === line.trial);
    if (trial?.kind !== 'trial') return [];
    return [{ at: line.at.slice(0, 10), why: trial.why, lines: trial.lines ?? [], how: line.by === 'person' ? 'the person took it back' : `undone, stopped or corrected: ${times(line.before)} before, ${times(line.after)} on trial` }];
  });
};

/** The skills that came of learning (`learner.ts`) and are in use in every project: one thing learnt is not put in both. */
function learntSkills(home: Home): string[] {
  const lines = readGrowth(home);
  const yes = new Set(lines.flatMap((line) => (line.kind === 'found-answer' && line.yes ? [line.found] : [])));
  const wrote = new Set(lines.flatMap((line) => (line.kind === 'learnt' ? line.made.flatMap(({ id }) => id ?? []) : line.kind === 'found' && yes.has(line.id) ? [`skill:${line.skill}`] : [])));
  return usable(findSkills({ home, folders: [], user: undefined }))
    .filter((skill) => skill.named === undefined && wrote.has(skillKey(home, skill.folder).replace('skills/', 'skill:')))
    .slice(0, MOST_GIVEN)
    .map(({ name, description }) => `- ${name}: ${description.replace(/\s+/g, ' ').slice(0, 300)}`);
}

function material(home: Home, evidence: Evidence): string {
  const mine = personLines(home);
  const skills = learntSkills(home);
  const tried = takenBack(home).slice(-5);
  const { body } = apart(seedNow(home));
  return [
    `${SHOWN_UNDER}\n\n${body.trim() === '' ? '(empty)' : body.trim()}`,
    ...(mine.length === 0 ? [] : [`## Lines of it that are the person's own\n\n${mine.join('\n')}`]),
    `## Notes\n\n${evidence.notes.map((one, at) => `${String(at + 1)}. (${one.file}) ${one.line.replace(/^- /, '')}`).join('\n')}${evidence.again.map(([a, b]) => `\nSaid again: note ${String(b + 1)} says again what note ${String(a + 1)} said.`).join('')}`,
    ...(skills.length === 0 ? [] : [`## Skills in use that it wrote from how the work went\n\nIt is told of each in every session, and reads one when a task calls for it.\n${skills.join('\n')}`]),
    ...(tried.length === 0 ? [] : [`## Tried before and taken back\n\n${tried.map((one) => `- ${one.at}: ${one.why} (${one.how})${one.lines.map((line) => (line.put === undefined ? `\n  took out: ${line.take ?? ''}` : `\n  put in: ${line.put}`)).join('')}`).join('\n')}`]),
  ].join('\n\n');
}

export interface Draft {
  readonly text: string;
  /** The hash of the seed it was drafted from. */
  readonly was: string;
  readonly why: string;
  readonly lines: readonly SeedLine[];
  readonly tokens: number;
  readonly cost: Cost;
}
export interface NoDraft {
  readonly refused: string;
  readonly tokens: number;
  readonly cost: Cost;
  /** The model gave no answer: nothing was tried. */
  readonly answered?: false;
}

const shown = (line: string): string => `"${line.length > 80 ? `${line.slice(0, 80)}…` : line}"`;

/** What an answer holds; `seed` is null when the model finds nothing for it in the notes. */
interface Answered {
  readonly seed: string | null;
  readonly why: string;
  readonly lines: unknown;
}
const answeredIn = (json: unknown): Answered | undefined => {
  const { seed, why: reason, lines } = (json ?? {}) as { readonly seed?: unknown; readonly lines?: unknown; readonly why?: unknown };
  const why = typeof reason === 'string' ? reason.replace(/\s+/g, ' ').trim() : '';
  return seed === null || (typeof seed === 'string' && why !== '') ? { seed, why, lines } : undefined;
};

/** The answer checked: the seed as it will be, or why none of it is used. */
function checked(home: Home, evidence: Evidence, read: Answered): Omit<Draft, 'was' | 'tokens' | 'cost'> | string {
  const { why } = read;
  if (read.seed === null) return `nothing in the notes belongs in it${why === '' ? '' : `: ${why}`}`;
  const { head, body } = apart(seedNow(home));
  const answered = read.seed.replaceAll('\r\n', '\n').trim();
  const text = `${head}${(answered.startsWith(`${SHOWN_UNDER}\n`) && !body.includes(SHOWN_UNDER) ? answered.slice(SHOWN_UNDER.length) : answered).trim()}\n`;
  const changes = seedLines(body, apart(text).body);
  if (changes.length === 0) return 'it changes nothing';
  const takes = changes.flatMap((line) => (line.take === undefined ? [] : [line.take]));
  const mine = personLines(home);
  const gone = takes.find((line) => mine.includes(line));
  if (gone !== undefined) return `it takes out a line the person wrote: ${shown(gone)}`;
  const named = new Map<string, readonly unknown[]>();
  for (const one of Array.isArray(read.lines) ? (read.lines as { readonly line?: unknown; readonly notes?: unknown }[]) : []) if (typeof one?.line === 'string' && Array.isArray(one.notes)) named.set(unmarked(one.line), one.notes);
  const before = new Set(takenBack(home).flatMap((one) => one.lines.flatMap((line) => (line.put === undefined ? [] : [line.put.trim()]))));
  const lines: SeedLine[] = [];
  for (const change of changes) {
    if (change.put === undefined) {
      lines.push(change);
      continue;
    }
    if (before.has(change.put.trim())) return `it puts back a line taken back before: ${shown(change.put)}`;
    const notes = named.get(unmarked(change.put)) ?? [];
    if (notes.length === 0) return `a new line names no note: ${shown(change.put)}`;
    const wrong = notes.find((n) => typeof n !== 'number' || !Number.isInteger(n) || n < 1 || n > evidence.notes.length);
    if (wrong !== undefined) return `a new line names note ${String(wrong)}, which it was not given: ${shown(change.put)}`;
    lines.push({ put: change.put, notes: [...new Set(notes as readonly number[])].map((n) => n - 1) });
  }
  if (changes.length > MOST_CHANGED) return `it changes ${String(changes.length)} lines; at most ${String(MOST_CHANGED)}`;
  const added = lines.reduce((sum, line) => sum + (line.put?.length ?? 0), 0);
  if (added > MOST_ADDED) return `it adds ${String(added)} characters; at most ${String(MOST_ADDED)}`;
  return tooLong(seedNow(home), text) ?? { text, why, lines };
}

export const SEED_CHANGED = 'the seed changed while the draft was made';

/** Asks the model for a new seed from what the person said, and checks it. Changes nothing. */
export async function draftSeed(setup: GrowSetup, evidence: Evidence, model: Model, signal: AbortSignal = new AbortController().signal): Promise<Draft | NoDraft> {
  const was = seedHash(seedNow(setup.home));
  const { draft, failed, cost, tokens } = await askForDraft(model, { system: ASK, text: material(setup.home, evidence), source: 'growth' }, signal, answeredIn);
  if (signal.aborted) return { refused: 'stopped before the draft was done', tokens, cost, answered: false };
  if (failed !== undefined) return { refused: `the model did not answer: ${failed}`, tokens, cost, answered: false };
  if (seedHash(seedNow(setup.home)) !== was) return { refused: SEED_CHANGED, tokens, cost, answered: false };
  const found = draft === undefined ? 'no draft could be read from the answer' : checked(setup.home, evidence, draft);
  return typeof found === 'string' ? { refused: found, tokens, cost } : { ...found, was, tokens, cost };
}

/**
 * What earlier versions had a seed say of itself, between comment marks at its beginning, by digest: 1.0.0 to 1.0.5, and
 * the trial builds of 1.0.6. The person alone reads it.
 */
const EXPLAINED_BEFORE: ReadonlySet<string> = new Set([
  '9768b6a4df6c12d05e6ea736c0f791e7ebda14e649b59bb3f45d4b3ec4e21bcc',
  '2b0c59ecdb700573d86c2ed885199fd0f581bae6c873a55ab9e85a71f09c7650',
  'd2920d13815725778e37fa684b294264869f3f2eb2b53e6529afc4c765e452c5',
]);
export const SEED_EXPLAINED = 'the seed explains itself in the words of this version';

/**
 * A seed that an earlier version gave says how it works in the words of then, and names pages that go by other names
 * now: those words, while they are as they were given, are put as `came` has them. The lines below stay as they are,
 * so the agent is told nothing. Not while a trial runs, whose file is known by its digest, nor before what else changed
 * in it was looked at (`noticeSeed`). Whether it was done.
 */
export async function explainSeed(setup: Pick<GrowSetup, 'home' | 'history' | 'now'>, came: string): Promise<boolean> {
  const { home } = setup;
  const seed = seedNow(home);
  const { head, body } = apart(seed);
  if (!EXPLAINED_BEFORE.has(seedHash(head.trim())) || trialOf(home) !== undefined || growthNow(home).seed !== seedHash(seed)) return false;
  const text = `${apart(came).head}${body}`;
  const next = seed.includes('\r\n') ? text.replaceAll('\n', '\r\n') : text;
  const make = (): boolean => {
    // Begun or edited in that moment: the next look is for that.
    if (trialOf(home) !== undefined || seedNow(home) !== seed) return false;
    writeFileSync(home.seed, next);
    return true;
  };
  const kept = setup.history === undefined ? { made: make() } : await setup.history.own('changes found at the first look', make, (made) => (made ? SEED_EXPLAINED : undefined));
  if (!kept.made) return false;
  const at = setup.now().toISOString();
  keepGrowth(home, { kind: 'seed', at, by: 'app', hash: seedHash(next), changed: at, ...('change' in kept && kept.change !== undefined ? { change: kept.change } : {}) });
  return true;
}

/**
 * Looks whether the seed is as the program left it. It is not: the person changed it, and theirs stands. Kept in the
 * history and noted, so what was said before it counts as settled and trials taken back are counted from the start
 * again. The first time ever it is looked at, `came` is the seed as the app gives it: what that explains between
 * comment marks is worded differently from version to version, and is no difference. `found`: a turn just ended whose
 * commands nothing shut in, and which may have changed it: that is what is noted then, and nothing is settled by it.
 */
export async function noticeSeed(setup: Pick<GrowSetup, 'home' | 'history' | 'now'>, came: string, found?: FoundAfter): Promise<boolean> {
  const { home } = setup;
  const seed = seedNow(home);
  const hash = seedHash(seed);
  const known = growthNow(home).seed;
  if (known === hash) return false;
  if (trialOf(home) !== undefined) {
    // Ends the trial, when it is not the one on trial that is there; begun before this file was kept, it is known now.
    if ((await judgeTrial(home, setup.history, setup.now, found)).kind !== 'running') return true;
    return false;
  }
  const changed = existsSync(home.seed) ? statSync(home.seed).mtime.toISOString() : setup.now().toISOString();
  const by = known === undefined && stripComments(seed) === stripComments(came) ? 'app' : found === undefined ? 'person' : 'unknown';
  // Looked at for the first time: what is there now is kept as it is, so what comes after can be told from it.
  const kept = await setup.history?.keep(known === undefined ? 'changes found at the first look' : by === 'unknown' ? `the seed was ${foundWords(found!)}` : 'the person changed the seed');
  // Put there by a trial that was just ending, which has said so by now.
  if (growthNow(home).seed === hash) return true;
  const change = known === undefined ? undefined : kept;
  keepGrowth(home, { kind: 'seed', at: setup.now().toISOString(), by, ...(by === 'unknown' ? { found: found! } : {}), hash, changed, ...(change === undefined ? {} : { change }) });
  return true;
}
