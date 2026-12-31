/**
 * The account: what went wrong again and again and what came back, as the records and the notes have it. A step that
 * fails the same way in several turns, a correction, a turn undone or stopped, a task asked for on several days; each
 * with the sessions and turns, so that whoever reads it can open them (`recall`). It counts and says; what to make of
 * it is for who reads it: a session that learns, any other that asks for it (`growth.account`), and the person.
 */

import { createHash } from 'node:crypto';

import { readGrowth, readSchedules, type Home } from '@sccode/home/store';
import type { Hand } from '@sccode/kernel';
import { notesIn, repeatedCorrections, type Note } from '@sccode/ruler/memory';
import { badly } from '@sccode/ruler/outcomes';

import { dayIn } from './clock.ts';
import { openOffers } from './grown.ts';
import { same, sameTask, saysSomething, taskWords } from './habits.ts';
import { holdsKey, squash } from './notes.ts';
import { personTurns, readTurns, stepsFailed, turnOf, type PersonTurn } from './turns.ts';

export type FrictionWhy = 'failed' | 'corrected' | 'undone' | 'stopped' | 'repeated';

export interface Seen {
  readonly session: string;
  readonly turn: number;
  readonly at: string;
}

export interface Friction {
  /** The same each time it is found. */
  readonly id: string;
  readonly why: FrictionWhy;
  /** The step and what it printed; the correction as noted; what was asked. */
  readonly words: string;
  /** In how many turns; of what is asked for again, how many times. */
  readonly times: number;
  /** The turns, oldest first. */
  readonly seen: readonly Seen[];
  readonly last: string;
  /** The project, when it is only in one. */
  readonly project?: string;
  /** A correction a new line of the standing instructions rests on (`grow.ts`), which is on trial or has stayed: it is being dealt with. */
  readonly drafted?: true;
  /** That line was taken back, and when: from then on nothing deals with it. */
  readonly reopened?: string;
}

/** How far back it goes: what has not come back for a month is no trouble now. */
export const BACK_DAYS = 30;
/** Turns of one session a step has to fail in; of two sessions, one in each is enough. */
const LEAST_TURNS = 3;
/** Different days a task is asked for on. */
const LEAST_DAYS = 3;
/** The most it holds, the most frequent of each kind first. */
const MOST = 40;
const WORDS = 160;

const idOf = (why: FrictionWhy, key: string): string => `w-${createHash('sha256').update(`${why} ${key}`).digest('hex').slice(0, 12)}`;
const cut = (words: string): string => ((said) => (said.length <= WORDS ? said : `${said.slice(0, WORDS - 1)}…`))(squash(words));
const day = (at: string): string => at.slice(0, 10);

type Found = Omit<Friction, 'id' | 'last' | 'project'> & { readonly key: string; readonly projects: readonly string[] };

/** The turns something was seen in, each once. */
const once = (all: readonly Seen[]): Seen[] => [...new Map(all.map(({ session, turn, at }) => [`${session}#${String(turn)}`, { session, turn, at }])).values()];

function failed(home: Home, since: string, except: ReadonlySet<string>): Found[] {
  const steps = new Map<string, ReturnType<typeof stepsFailed>>();
  for (const step of stepsFailed(home, since, except)) steps.set(step.same, [...(steps.get(step.same) ?? []), step]);
  return [...steps].flatMap(([key, all]) => {
    const seen = once(all);
    if (seen.length < LEAST_TURNS && new Set(seen.map((one) => one.session)).size < 2) return [];
    const { step, said } = all.at(-1)!;
    return [{ why: 'failed' as const, key, words: `${step}: ${said}`, times: seen.length, seen, projects: all.map((one) => one.project) }];
  });
}

/**
 * The drafts that went on trial: the notes each was given, those its new lines rest on, and when it was taken back, if
 * it was. An edit of the person's ends a trial too, and leaves what they did not take out. A draft that was refused, or
 * that no answer came to, changed nothing.
 */
function drafts(home: Home): { readonly given: readonly string[]; readonly on: readonly string[]; readonly back?: string }[] {
  const lines = readGrowth(home);
  const back = new Map(lines.flatMap((line) => (line.kind === 'verdict' && line.to === 'back' ? [[line.trial, line.at] as const] : [])));
  return lines.flatMap((line) => {
    if (line.kind !== 'trial') return [];
    const given = (line.given ?? []).map(squash);
    const on = (line.lines ?? []).flatMap((one) => (one.put === undefined ? [] : (one.notes ?? []).flatMap((n) => given[n] ?? [])));
    const at = back.get(line.id);
    return [{ given, on, ...(at === undefined ? {} : { back: at }) }];
  });
}

/** The corrections, one given again with the one it says again. */
function corrected(home: Home, since: string): Found[] {
  const notes = notesIn(home.notes).filter((note) => note.kind === 'correction' && note.session !== undefined && note.turn !== undefined);
  const first = new Map<Note, Note>();
  const root = (note: Note): Note => ((earlier) => (earlier === undefined || earlier === note ? note : root(earlier)))(first.get(note));
  for (const { earlier, later } of repeatedCorrections(notes).repeated) first.set(later, earlier);
  const chains = new Map<Note, Note[]>();
  for (const note of [...notes].sort((a, b) => a.date.localeCompare(b.date))) chains.set(root(note), [...(chains.get(root(note)) ?? []), note]);
  const drafted = drafts(home);
  const isOf = (row: string, note: Note): boolean => row.includes(squash(note.text)) && row.includes(`${note.session!}#${String(note.turn!)}`);
  return [...chains.values()].flatMap((chain) => {
    const all = chain.map((note) => {
      const turn = turnOf(home, note.session!, note.turn!);
      return { session: note.session!, turn: note.turn!, at: turn?.at ?? `${note.date}T00:00:00.000Z`, project: turn?.project ?? '' };
    });
    const last = chain.at(-1)!;
    if (all.at(-1)!.at < since) return [];
    // Said again since, it was not in that draft.
    const its = drafted.filter(({ given, on }) => given.some((row) => isOf(row, last)) && on.some((row) => chain.some((note) => isOf(row, note))));
    const reopened = its.flatMap(({ back = [] }) => back).sort().at(-1);
    const stands = its.some(({ back }) => back === undefined);
    return [{ why: 'corrected' as const, key: `${chain[0]!.session!}#${String(chain[0]!.turn!)} ${chain[0]!.text}`, words: cut(last.text), times: chain.length, seen: once(all), projects: all.map((one) => one.project), ...(stands ? { drafted: true as const } : reopened === undefined ? {} : { reopened }) }];
  });
}

/** The turns undone or stopped, by what was asked in them; one that was corrected is told by the correction. */
function takenBack(turns: readonly PersonTurn[]): Found[] {
  const things = new Map<string, PersonTurn[]>();
  /**
   * The words it was last asked in, not where: what is a month old goes, and what is left keeps its name. What says too
   * little to be compared (「继续」), or is in letters that are not, is known as it stands but for the marks at its end.
   */
  const keyOf = ({ project, words }: PersonTurn): string => {
    const compared = saysSomething(words) ? [...taskWords(words)].join(' ') : '';
    const stands = squash(words).toLowerCase();
    return `${project} ${compared || stands.replace(/[\p{P}\s]+$/u, '') || stands}`;
  };
  for (const turn of turns) if (turn.thing !== undefined) things.set(`${turn.session}#${String(turn.thing)}`, [...(things.get(`${turn.session}#${String(turn.thing)}`) ?? []), turn]);
  const found: (Found & { readonly said: ReadonlySet<string> })[] = [];
  for (const its of things.values()) {
    const ways = new Set(its.flatMap(badly));
    const [first] = its as [PersonTurn];
    if (ways.has('corrected') || first.words.trim() === '' || holdsKey(first.words)) continue;
    const why = ways.has('undone') ? ('undone' as const) : ('stopped' as const);
    const said = taskWords(first.words);
    const key = keyOf(first);
    const at = found.findIndex((one) => one.why === why && one.projects[0] === first.project && (one.key === key || (saysSomething(first.words) && same(one.said, said))));
    const seen = [{ session: first.session, turn: first.turn, at: first.at }];
    if (at < 0) found.push({ why, key, words: cut(first.words), times: 1, seen, projects: [first.project], said });
    else found[at] = { ...found[at]!, key, words: cut(first.words), times: found[at]!.times + 1, seen: once([...found[at]!.seen, ...seen]) };
  }
  return found.map(({ said: _said, ...one }) => one);
}

/** The tasks the person asked for on several days; not one a schedule does, or one is offered for (`habits.ts`). */
function repeated(home: Home, turns: readonly PersonTurn[], zone: string): Found[] {
  const known = [...openOffers(home), ...readSchedules(home)];
  const found: { readonly words: ReadonlySet<string>; readonly project: string; readonly all: PersonTurn[] }[] = [];
  // From the latest back: each by the words it was last asked in.
  for (const turn of turns.toReversed()) {
    if (!turn.opening || !turn.plain || turn.undone || !saysSomething(turn.words) || holdsKey(turn.words)) continue;
    const words = taskWords(turn.words);
    const had = found.find((one) => one.project === turn.project && same(one.words, words));
    if (had === undefined) found.push({ words, project: turn.project, all: [turn] });
    else had.all.unshift(turn);
  }
  return found.flatMap(({ project, all }) => {
    const last = all.at(-1)!;
    if (new Set(all.map((one) => dayIn(one.at, zone))).size < LEAST_DAYS || known.some((one) => one.project === project && sameTask(one.task, last.words))) return [];
    return [{ why: 'repeated' as const, key: `${project} ${[...taskWords(last.words)].join(' ')}`, words: cut(last.words), times: all.length, seen: once(all), projects: [project] }];
  });
}

/** What the account holds now, the most frequent first. The records are read as they stand: whoever may wait has them read first (`readTurns`). */
export function friction(home: Home, now: Date, zone: string): Friction[] {
  const since = new Date(now.getTime() - BACK_DAYS * 86_400_000).toISOString();
  const lines = readGrowth(home);
  const learnt = new Set(lines.flatMap((line) => (line.kind === 'learning' ? [line.session] : [])));
  const dropped = new Map(lines.flatMap((line) => (line.kind === 'watch-dropped' ? [[line.watch, line.at] as const] : [])));
  const turns = personTurns(home).filter((turn) => turn.at >= since);
  return [...failed(home, since, learnt), ...corrected(home, since), ...takenBack(turns), ...repeated(home, turns, zone)]
    .map(({ key, projects, ...one }): Friction => {
      const its = new Set(projects);
      return { id: idOf(one.why, key), ...one, last: one.seen.at(-1)!.at, ...(its.size === 1 && !its.has('') ? { project: projects[0]! } : {}) };
    })
    .filter((one) => !holdsKey(one.words) && !((at) => at !== undefined && one.last <= at)(dropped.get(one.id)))
    .sort((a, b) => b.times - a.times || b.last.localeCompare(a.last))
    .slice(0, MOST);
}

/** From when on it is new: since it last happened, or since nothing deals with it any more. While something did, whoever learnt passed it by. */
export const newFrom = ({ last, reopened = '' }: Friction): string => (reopened > last ? reopened : last);
/** What is new since a moment, and is not being dealt with by a change of the standing instructions. */
export const newSince = (all: readonly Friction[], since: string): Friction[] => all.filter((one) => newFrom(one) > since && one.drafted !== true);

const many = (n: number, one: string): string => `${String(n)} ${one}${n === 1 ? '' : 's'}`;
/** The most turns named of one thing: the latest. */
const NAMED = 8;
function howOften({ why, times, seen }: Friction): string {
  const again = times === 1 ? '' : ` ${many(times, 'time')}`;
  if (why === 'failed') return `failed in ${many(times, 'turn')}`;
  if (why === 'corrected') return `corrected by the person${again}`;
  if (why === 'repeated') return `asked for ${many(times, 'time')} since ${day(seen[0]!.at)}`;
  return `${why} by the person${again}`;
}

/** A line for each; `since`: which are new is marked. `project`: its own first. */
export function accountText(all: readonly Friction[], { project, since }: { readonly project?: string; readonly since?: string } = {}): string {
  const mine = (one: Friction): number => Number(project !== undefined && one.project === project);
  const isNew = new Set(since === undefined ? [] : newSince(all, since));
  return all
    .toSorted((a, b) => Number(isNew.has(b)) - Number(isNew.has(a)) || mine(b) - mine(a))
    .map((one) => {
      const turns = one.seen.slice(-NAMED).map(({ session, turn }) => `${session}#${String(turn)}`).join(', ');
      const draft = one.drafted !== true && one.reopened === undefined ? '' : ` · a change of the standing instructions was drafted from it${one.drafted === true ? '' : ', and taken back'}`;
      return `- ${isNew.has(one) ? 'new · ' : ''}${howOften(one)}: ${one.words}${one.project === undefined ? '' : ` · ${one.project}`} · ${turns}${draft}`;
    })
    .join('\n');
}

export interface AccountSetup {
  readonly home: Home;
  readonly project: string;
  readonly now: () => Date;
  readonly zone: string;
}

export function accountHand({ home, project, now, zone }: AccountSetup): Hand {
  return {
    name: 'growth.account',
    description: 'What failed, was corrected or asked for again and again lately, with the sessions.',
    parameters: { type: 'object', properties: {}, additionalProperties: false },
    concurrent: true,
    async run() {
      await readTurns(home);
      const all = friction(home, now(), zone);
      if (all.length === 0) return { ok: true, text: `In the last ${String(BACK_DAYS)} days nothing failed again and again, was corrected, undone or stopped, or was asked for on several days.` };
      return { ok: true, text: `The last ${String(BACK_DAYS)} days, from the records. With a session and a turn, recall reads the turn.\n${accountText(all, { project })}` };
    },
  };
}
