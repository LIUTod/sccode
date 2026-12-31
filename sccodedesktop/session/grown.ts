/**
 * How it grew, as a face shows it: where drafting stands, the trial under way, and one line of steps, each with what
 * began it (the person's own words, and the turn they said them in), what changed, how the trial went and how it can be
 * taken back. Put together from the home's history (what changed), `growth.jsonl` (what began it and how it was judged)
 * and the notes and records they point to. Nothing here is kept: it is read anew each time.
 */

import { existsSync } from 'node:fs';
import { join } from 'node:path';

import type { Against, AsideLine, Change, ChangedFile, GrowthLine, History, Home, OfferLine, SeedLine, TrialLine, TurnCount, VerdictLine } from '@sccode/home/store';
import { BACK_IN_A_ROW, growthNow, readGrowth, readSchedules } from '@sccode/home/store';
import { readNotes } from '@sccode/ruler/memory';

import { FRESH_NOTES, freshNotes, SEED_EXPLAINED, toDraft, type GrowSetup, type Waits } from './grow.ts';
import { skillsOnTrial, turnIn, type SkillTrial } from './aside.ts';
import { RETIRED } from './notes.ts';
import { describeEvery } from './schedule.ts';
import { rowsIn, seedNow, TRIAL_TURNS, trialNow, type TrialNow } from './trial.ts';
import { judged, personTurns, readTurns, turnOf, type TurnMark } from './turns.ts';

/** What the person said, and where. */
export interface Words {
  readonly text: string;
  /** The note made of it: its kind and what it says. */
  readonly kind?: string;
  readonly note?: string;
  readonly session?: string;
  readonly turn?: number;
}

/** A turn that counted against it, with the words it began with. */
export interface AgainstView extends Against {
  readonly words?: string;
}
/** A turn a trial is judged by, with the words it began with when it went badly. */
export type MarkView = TurnMark & { readonly words?: string };

export interface TrialView {
  readonly id: string;
  readonly at: string;
  readonly by: 'agent' | 'program';
  readonly began: 'again' | 'gathered' | 'asked';
  readonly why: string;
  /** Lines taken out and put in; `notes`: which of `words` a line put in rests on. */
  readonly lines: readonly SeedLine[];
  readonly words: readonly Words[];
  readonly tokens?: number;
  /** How it ended; none while it runs. */
  readonly ended?: { readonly at: string; readonly to: VerdictLine['to']; readonly by: VerdictLine['by'] };
  readonly of: number;
  readonly before?: TurnCount;
  readonly after?: TurnCount;
  readonly against: readonly AgainstView[];
  /** While it runs: the turns of both sides one by one, and with how many things gone badly the old seed is back. */
  readonly sides?: { readonly before: readonly MarkView[]; readonly after: readonly MarkView[] };
  readonly most?: number;
}

/** A line of the seed as it is; `from`: the change that put it there, on trial or kept, with the words this line rests on. None: the person wrote it, or it came with it. */
export interface SeedRow {
  /** Which line it is, from the top without the note there. */
  readonly at: number;
  readonly text: string;
  readonly from?: Pick<TrialView, 'id' | 'at' | 'by' | 'began' | 'words' | 'ended' | 'of' | 'before' | 'after'>;
}

export interface OfferView {
  readonly id: string;
  readonly project: string;
  readonly task: string;
  readonly every: OfferLine['every'];
  readonly when: string;
  readonly budget: number;
  /** The times they asked, oldest first. */
  readonly seen: OfferLine['seen'];
}

export interface GrowthView {
  readonly drafting: {
    readonly state: 'going' | 'paused' | 'stopped';
    readonly since?: string;
    /** A draft is being made now. */
    readonly now?: true;
    /** Why none is due now; none when one is. */
    readonly waits?: Waits;
    /** Corrections and decisions about working together since the seed last changed for good, of how many begin one. */
    readonly notes: number;
    readonly of: number;
    /** What the person said that they were made of, the latest last. */
    readonly said: readonly Words[];
    /** Turns there are to judge a change by, and how many it takes. */
    readonly turns: number;
    readonly turnsOf: number;
    /** Something was on trial before, whoever wrote it: how far the first one is no longer says anything new. */
    readonly tried?: true;
    /** The last time one was drafted: what it cost, and why it was not used, when it was not. */
    readonly last?: { readonly at: string; readonly tokens: number; readonly refused?: string };
  };
  readonly seed: { readonly path: string; readonly text: string; readonly rows: readonly SeedRow[] };
  readonly trial?: TrialView;
  /** None is running: the last there was, with how it ended. */
  readonly ended?: TrialView;
  /** Stopped: the trials taken back in a row. */
  readonly back: readonly TrialView[];
  readonly offers: readonly OfferView[];
  /** Skills of the agent's own taken out of use: set aside, or back as they were before (`former`). */
  readonly aside: readonly AsideView[];
  /** Those it wrote that are in use, with what they are judged by so far; none while the person has it paused. */
  readonly skills: readonly SkillTrialView[];
}

/** `path`: its SKILL.md, while the skill is there. */
export type AsideView = Omit<AsideLine, 'kind' | 'against'> & { readonly against: readonly AgainstView[]; readonly path?: string };
export type SkillTrialView = Omit<SkillTrial, 'against'> & { readonly against: readonly AgainstView[] };

export interface GrowthStep {
  readonly id: string;
  readonly at: string;
  readonly kind: 'began' | 'note' | 'seed' | 'skill' | 'tidy' | 'import' | 'aside' | 'schedule' | 'stopped' | 'other';
  /** Whose doing it was, when that is known. */
  readonly by?: 'person' | 'agent' | 'app';
  /** What the history says of it, as it was written. */
  readonly message: string;
  /** For notes: the notes put in (or taken out, when none was). */
  readonly notes?: readonly { readonly kind: string; readonly text: string }[];
  readonly skill?: string;
  /** For a skill, what was done with it other than writing its files; `back`: a version, or a removed one, was put back. */
  readonly did?: 'installed' | 'on' | 'off' | 'removed' | 'back';
  readonly words: readonly Words[];
  readonly files: readonly ChangedFile[];
  readonly trial?: TrialView;
  readonly aside?: AsideView;
  readonly offer?: OfferView;
  /** The schedule its offer became, while it stands. */
  readonly schedule?: string;
  /** Taken back: when, and the change that did it (taking that one back restores this one). */
  readonly back?: { readonly at: string; readonly change?: string };
  /** How it can be taken back now; none when it cannot. */
  readonly can?: 'revert' | 'trial' | 'skill' | 'schedule';
}

/** What a trial took before its verdict said how many. */
const TURNS_THEN = 20;
const WENT_ALONG = 'notes went along with their project: ';

const SHORT = 120;
const short = (text: string): string => {
  const line = text.replace(/\s+/g, ' ').trim();
  return line.length > SHORT ? `${line.slice(0, SHORT - 1)}…` : line;
};

/** What a line of the notes says, and the words it rests on. */
function wordsOf(row: string): Words | undefined {
  const [note] = readNotes(row);
  if (note === undefined) return undefined;
  return { text: note.quote ?? '', kind: note.kind, note: note.text, ...(note.session === undefined ? {} : { session: note.session }), ...(note.turn === undefined ? {} : { turn: note.turn }) };
}

/** The person's words that began a turn of theirs. */
export function turnWords(home: Home, session: string, turn: number): Words[] {
  const found = turnOf(home, session, turn);
  return found === undefined || found.words.trim() === '' ? [] : [{ text: short(found.words), session, turn }];
}

const beginning = (home: Home, one: Pick<Against, 'session' | 'turn'>): { readonly words?: string } => {
  const words = turnOf(home, one.session, one.turn)?.words ?? '';
  return words === '' ? {} : { words: short(words) };
};
const againstView = (home: Home, against: readonly Against[]): AgainstView[] => against.map((one) => ({ ...one, ...beginning(home, one) }));
const sidesView = (home: Home, now: TrialNow): Pick<TrialView, 'sides' | 'most'> => {
  const marks = (turns: readonly TurnMark[]): MarkView[] => turns.map((one) => (one.why === undefined ? one : { ...one, ...beginning(home, one) }));
  return { sides: { before: marks(now.sides.before), after: marks(now.sides.after) }, ...(now.most === undefined ? {} : { most: now.most }) };
};

function trialView(home: Home, trial: TrialLine, verdict: VerdictLine | undefined): TrialView {
  const words = trial.from === undefined ? (trial.given ?? []).map((row) => wordsOf(row) ?? { text: row }) : turnWords(home, trial.from.session, trial.from.turn);
  // Of the notes it was given, only those its lines rest on: the others began nothing.
  const cited = [...new Set((trial.lines ?? []).flatMap((line) => line.notes ?? []))].sort((a, b) => a - b);
  const now = verdict === undefined ? trialNow(home) : undefined;
  const counts = verdict ?? now;
  return {
    id: trial.id,
    at: trial.at,
    by: trial.by,
    began: trial.began,
    why: trial.why,
    lines: (trial.lines ?? []).map((line) => (line.notes === undefined ? line : { ...line, notes: line.notes.map((note) => cited.indexOf(note)) })),
    words: trial.given === undefined ? words : cited.flatMap((at) => (words[at] === undefined ? [] : [words[at]])),
    ...(trial.tokens === undefined ? {} : { tokens: trial.tokens }),
    ...(verdict === undefined ? {} : { ended: { at: verdict.at, to: verdict.to, by: verdict.by } }),
    of: verdict === undefined ? TRIAL_TURNS : (verdict.of ?? TURNS_THEN),
    ...(counts?.before === undefined ? {} : { before: counts.before }),
    ...(counts?.after === undefined ? {} : { after: counts.after }),
    against: againstView(home, counts?.against ?? []),
    ...(now === undefined ? {} : sidesView(home, now)),
  };
}

/** The seed line by line, each with the last change that put it there and stands. */
function seedRows(home: Home, all: ReturnType<typeof trials>): SeedRow[] {
  const put = new Map<string, { readonly trial: (typeof all)[number]; readonly line: SeedLine }>();
  for (const trial of all) if (trial.verdict?.to !== 'back') for (const line of trial.line.lines ?? []) if (line.put !== undefined) put.set(line.put.trimEnd(), { trial, line });
  return rowsIn(seedNow(home)).map((text, at): SeedRow => {
    const found = put.get(text.trimEnd());
    if (found === undefined || text.trim() === '') return { at, text };
    const { line, verdict } = found.trial;
    const given = line.from === undefined ? (found.line.notes ?? []).flatMap((n) => (line.given?.[n] === undefined ? [] : [wordsOf(line.given[n]) ?? { text: line.given[n] }])) : turnWords(home, line.from.session, line.from.turn);
    return {
      at,
      text,
      from: {
        id: line.id,
        at: line.at,
        by: line.by,
        began: line.began,
        words: given,
        ...(verdict === undefined ? {} : { ended: { at: verdict.at, to: verdict.to, by: verdict.by } }),
        of: verdict === undefined ? TRIAL_TURNS : (verdict.of ?? TURNS_THEN),
        ...(verdict?.before === undefined ? {} : { before: verdict.before }),
        ...(verdict?.after === undefined ? {} : { after: verdict.after }),
      },
    };
  });
}

/** Every trial, with how it ended, in order. */
function trials(home: Home, lines: readonly GrowthLine[]): { readonly line: TrialLine; readonly verdict: VerdictLine | undefined }[] {
  return lines.flatMap((line) => (line.kind === 'trial' ? [{ line, verdict: lines.find((one): one is VerdictLine => one.kind === 'verdict' && one.trial === line.id) }] : []));
}

const offerView = ({ id, project, task, every, budget, seen }: OfferLine): OfferView => ({ id, project, task, every, when: describeEvery(every), budget, seen });
const asideView = (home: Home, { kind: _kind, against, ...line }: AsideLine): AsideView => ({ ...line, against: againstView(home, against ?? []) });

/** The skills taken out of use that are still there, and those on trial. */
export async function skillsView(home: Home, history: History | undefined): Promise<Pick<GrowthView, 'aside' | 'skills'>> {
  return {
    aside: [...growthNow(home).aside.values()].flatMap((line) => {
      const path = join(home.skills, line.skill, 'SKILL.md');
      return existsSync(path) ? [{ ...asideView(home, line), path }] : [];
    }),
    skills: (await skillsOnTrial(home, history)).map((trial) => ({ ...trial, against: againstView(home, trial.against) })),
  };
}

/** The offers the person has not answered, the latest first; none for a folder that is gone: its schedule could not run. */
export function openOffers(home: Home): OfferLine[] {
  const lines = readGrowth(home);
  const answered = new Set(lines.flatMap((line) => (line.kind === 'answer' ? [line.offer] : [])));
  return lines.filter((line): line is OfferLine => line.kind === 'offer' && !answered.has(line.id) && existsSync(line.project)).reverse();
}

export async function growthView(setup: GrowSetup, drafting: boolean): Promise<GrowthView> {
  const { home } = setup;
  await readTurns(home);
  const skills = await skillsView(home, setup.history);
  const lines = readGrowth(home);
  const state = growthNow(home);
  const due = toDraft(setup);
  const all = trials(home, lines);
  const running = trialNow(home);
  const trial = running === undefined ? undefined : all.find(({ line, verdict }) => verdict === undefined && line.id === running.id);
  const over = all.at(-1);
  const { together } = freshNotes(setup);
  const last = lines.findLast((line) => line.kind === 'refused' || (line.kind === 'trial' && line.by === 'program'));
  return {
    drafting: {
      state: state.drafting,
      ...(state.since === undefined ? {} : { since: state.since }),
      ...(drafting ? { now: true as const } : {}),
      ...('waits' in due ? { waits: due.waits } : {}),
      notes: together.length,
      of: FRESH_NOTES,
      said: together.slice(-FRESH_NOTES).flatMap(({ line }) => wordsOf(line) ?? []),
      turns: Math.min(TRIAL_TURNS, personTurns(home).filter(judged).length),
      turnsOf: TRIAL_TURNS,
      ...(lines.some((line) => line.kind === 'trial') ? { tried: true as const } : {}),
      ...(last?.kind === 'refused' ? { last: { at: last.at, tokens: last.tokens, refused: last.why } } : last?.kind === 'trial' ? { last: { at: last.at, tokens: last.tokens ?? 0 } } : {}),
    },
    seed: { path: home.seed, text: seedNow(home), rows: seedRows(home, all) },
    // One begun before its beginning was kept in `growth.jsonl` still shows, with what `trial.json` says.
    ...(trial !== undefined
      ? { trial: trialView(home, trial.line, undefined) }
      : running !== undefined
        ? { trial: { id: running.id ?? '', at: running.started, by: 'agent' as const, began: 'asked' as const, why: running.why, lines: [], words: [], of: running.of, before: running.before, after: running.after, against: againstView(home, running.against), ...sidesView(home, running) } }
        : over?.verdict === undefined
          ? {}
          : { ended: trialView(home, over.line, over.verdict) }),
    back: state.drafting === 'stopped' ? all.filter(({ verdict }) => verdict?.to === 'back' && verdict.at <= (state.since ?? '')).slice(-BACK_IN_A_ROW).map(({ line, verdict }) => trialView(home, line, verdict)) : [],
    offers: openOffers(home).map(offerView),
    ...skills,
  };
}

/** The changes that took one back, by the one they took back: only those that still stand. */
function takenBack(changes: readonly Change[]): Map<string, Change> {
  const by = new Map<string, Change>();
  // Newest first: a change is looked at after the one that may have taken it back itself.
  const undone = new Set<string>();
  for (const change of changes) {
    if (change.takesBack === undefined || undone.has(change.id)) continue;
    undone.add(change.takesBack);
    if (!by.has(change.takesBack)) by.set(change.takesBack, change);
  }
  return by;
}

const skillIn = (files: readonly ChangedFile[]): string | undefined => files.map((file) => /^skills\/([^/]+)\//.exec(file.path)?.[1]).find((name) => name !== undefined);

/** One change of the history, as a step; undefined when another step says it already (how a trial ended, a taking back). `shutIn`: commands cannot write the seed and the notes. */
function stepOf(home: Home, shutIn: boolean, change: Change, trial: (change: string) => TrialView | undefined, ends: ReadonlyMap<string, VerdictLine>): Omit<GrowthStep, 'back' | 'can'> | undefined {
  const { id, at, message, files } = change;
  const within = (folder: string): ChangedFile[] => files.filter((file) => file.path.startsWith(folder));
  const notesIn = (kind: 'add' | 'del'): Words[] => within('notes/').flatMap((file) => file.lines.flatMap((line) => (line.kind === kind ? [wordsOf(line.text)] : []))).filter((words) => words !== undefined);
  const noteStep = (by?: GrowthStep['by']): Omit<GrowthStep, 'back' | 'can'> => {
    const [put, gone] = [notesIn('add'), notesIn('del')];
    const said = put.length > 0 ? put : gone;
    return { id, at, kind: 'note', ...(by === undefined ? {} : { by }), message, notes: said.map((one) => ({ kind: one.kind ?? '', text: one.note ?? '' })), words: said.filter((one) => one.text !== ''), files: within('notes/').filter((file) => !(message.startsWith('the person ') && file.path === `notes/${RETIRED}`)) };
  };
  if (change.takesBack !== undefined) return undefined;
  if (message === 'the home as it began') return { id, at, kind: 'began', by: 'app', message, words: [], files: [] };
  if (message.startsWith('remember (') || message.startsWith('note.drop (')) return noteStep('agent');
  // Kept by itself once a session had gone quiet (`reflect.ts`).
  if (message.startsWith('kept by review (')) return noteStep('app');
  if (message.startsWith('notes tidied: ')) return { id, at, kind: 'tidy', by: 'app', message, words: [], files };
  if (message.startsWith('brought in from ')) return { id, at, kind: 'import', by: 'person', message, words: [], files };
  if (message.startsWith(WENT_ALONG) || message === SEED_EXPLAINED) return { id, at, kind: 'other', by: 'app', message, words: [], files: [] };
  const its = trial(id);
  if (its !== undefined) return { id, at, kind: 'seed', by: its.by === 'agent' ? 'agent' : 'app', message, words: its.words, files: within('seed.md'), trial: its };
  const ended = ends.get(id);
  if (ended !== undefined && ended.to !== 'person' && ended.to !== 'changed') return undefined;
  // Found with what a turn did, where its commands could have done it: whose doing it was is not known.
  const unknown = !shutIn && /^changes (?:found (?:during|after)|made in) turn |^(?:seed trial ended: )?the seed was found changed /.test(message);
  if (within('seed.md').length > 0) {
    // Only the person changes the seed without a trial; how one ended before that was kept says so in its message.
    const back = message.startsWith('seed trial ended: the old seed is back');
    const by = back ? 'app' : message.startsWith('seed on trial: ') ? 'agent' : 'person';
    return { id, at, kind: 'seed', ...(unknown ? {} : { by }), message, words: [], files: within('seed.md') };
  }
  // One put back by the program itself is told with why (`aside`).
  if (change.brings !== undefined && message.startsWith('the skill ')) return undefined;
  const did = /^the person (installed|turned on|turned off|removed|put back) the skill (.*)$/.exec(message);
  if (did !== null) {
    const what = did[1]!.replace('turned ', '').replace('put ', '') as NonNullable<GrowthStep['did']>;
    return { id, at, kind: 'skill', by: 'person', message, did: what, skill: what === 'installed' ? did[2]!.replace(/ \(from .*\)$/, '') : did[2]!, words: [], files: within('skills/') };
  }
  const skill = skillIn(files);
  if (skill !== undefined) {
    const found = turnIn(message);
    const gone = files.some((file) => file.gone === true && file.path === `skills/${skill}/SKILL.md`);
    return { id, at, kind: 'skill', message, ...(gone ? { did: 'removed' as const } : {}), skill, words: found === undefined ? [] : turnWords(home, found.session, found.turn), files: within('skills/') };
  }
  if (within('notes/').length > 0) return noteStep(unknown ? undefined : message.startsWith('the person ') || message.startsWith('changes found ') ? 'person' : undefined);
  return { id, at, kind: 'other', message, words: [], files };
}

/** The steps, newest first, and whether there are more before them. */
export async function growthSteps(home: Home, history: History, limit: number, shutIn: boolean): Promise<{ readonly steps: readonly GrowthStep[]; readonly more: boolean; readonly problem?: string }> {
  const changes = await history.changes(limit + 1);
  const lines = readGrowth(home);
  const all = trials(home, lines);
  const back = takenBack(changes);
  const running = trialNow(home)?.id;
  const ends = new Map(lines.flatMap((line) => (line.kind === 'verdict' && line.change !== undefined ? [[line.change, line] as const] : [])));
  const trialBy = (change: string): TrialView | undefined => {
    const found = all.find(({ line }) => line.change === change);
    return found === undefined ? undefined : trialView(home, found.line, found.verdict);
  };
  const steps: GrowthStep[] = changes.slice(0, limit).flatMap((change): GrowthStep[] => {
    const step = stepOf(home, shutIn, change, trialBy, ends);
    if (step === undefined) return [];
    const by = back.get(change.id);
    // A trial that ended with the old seed back was taken back there; nothing is left of it to take back.
    if (step.trial?.ended?.to === 'back') return [{ ...step, back: { at: step.trial.ended.at } }];
    if (by !== undefined) return [{ ...step, back: { at: by.at, change: by.id } }];
    // Notes that went along with their project's folder: back by its old path no session would find them. What the seed says of itself is put anew at the next start.
    if (step.kind === 'began' || step.message.startsWith(WENT_ALONG) || step.message === SEED_EXPLAINED) return [step];
    return [{ ...step, can: step.trial !== undefined && step.trial.id === running ? 'trial' : 'revert' }];
  });
  const kept = new Set(changes.map((change) => change.id));
  const more = changes.length > limit;
  // What the history does not hold: from the log alone, as far back as the steps go.
  const oldest = more ? changes[limit - 1]!.at : '';
  const schedules = new Set(readSchedules(home).map((schedule) => schedule.id));
  let row = 0;
  for (const line of lines) {
    if (line.kind === 'verdict') row = line.to === 'back' ? row + 1 : 0;
    if (line.kind === 'going' || (line.kind === 'seed' && line.by === 'person')) row = 0;
    // Moments are compared as moments: the history writes them with the offset of where it was written.
    if (Date.parse(line.at) < (oldest === '' ? 0 : Date.parse(oldest))) continue;
    if (line.kind === 'verdict' && row === BACK_IN_A_ROW) steps.push({ id: `stopped-${line.at}`, at: line.at, kind: 'stopped', by: 'app', message: '', words: [], files: [] });
    if (line.kind === 'aside') {
      const now = growthNow(home).aside.get(line.skill)?.id === line.id && existsSync(join(home.skills, line.skill, 'SKILL.md'));
      const put = lines.find((one) => one.kind === 'put-back' && one.skill === line.skill && one.at >= line.at);
      steps.push({ id: line.id, at: line.at, kind: 'aside', by: 'app', message: '', skill: line.skill, words: [], files: [], aside: asideView(home, line), ...(now ? { can: 'skill' as const } : put === undefined ? {} : { back: { at: put.at } }) });
    }
    if (line.kind === 'answer' && line.yes) {
      const offer = lines.find((one): one is OfferLine => one.kind === 'offer' && one.id === line.offer);
      if (offer === undefined) continue;
      const standing = line.schedule !== undefined && schedules.has(line.schedule);
      steps.push({ id: offer.id, at: line.at, kind: 'schedule', by: 'person', message: '', words: offer.seen.flatMap((one) => turnWords(home, one.session, one.turn)), files: [], offer: offerView(offer), ...(standing ? { can: 'schedule' as const, schedule: line.schedule } : {}) });
    }
    // No git on this computer: the seed's changes are still told from the log.
    if (line.kind === 'trial' && (line.change === undefined || (!kept.has(line.change) && !more))) {
      const trial = trialView(home, line, all.find((one) => one.line === line)?.verdict);
      steps.push({ id: line.id, at: line.at, kind: 'seed', by: line.by === 'agent' ? 'agent' : 'app', message: '', words: trial.words, files: [], trial, ...(trial.ended?.to === 'back' ? { back: { at: trial.ended.at } } : line.id === running ? { can: 'trial' as const } : {}) });
    }
  }
  steps.sort((a, b) => Date.parse(b.at) - Date.parse(a.at));
  const problem = history.why();
  return { steps, more, ...(problem === undefined ? {} : { problem }) };
}
