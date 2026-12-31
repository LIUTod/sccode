/**
 * A goal: a task the person hands over, worked on
 * turn after turn while it is open and its budget, where it has one, lasts. Whether it is done is the model's to say
 * (`goal.done`, `goal.blocked`), and where a check was set with it, a command, for that to pass; the program only runs
 * the check, keeps to the budget, and pauses when the person stops a turn or a turn fails.
 */

import { along, mends, tokensOf, upTo, type Line } from '@sccode/home/format';
import type { Decision, Lock } from '@sccode/hands';
import type { Hand, HandContext, HandResult } from '@sccode/kernel';

import { lastTold, programSaid, standingTurns } from './undo.ts';

/** Each part a limit of its own; one that is not there, or 0, is none. Minutes count the time turns of the goal ran, not the time between them nor what a model service was out of reach. */
export interface GoalBudget {
  readonly tokens?: number;
  readonly turns?: number;
  readonly minutes?: number;
}
const PARTS = ['tokens', 'turns', 'minutes'] as const;
/** Why a model service is waited for, not asked and answering: time that is not of the goal's. */
const WAITED_FOR: ReadonlySet<string> = new Set(['unreachable', 'proxy', 'overloaded', 'rate']);

export type GoalState = 'active' | 'paused' | 'done' | 'blocked' | 'out' | 'ended';

export interface Goal {
  readonly text: string;
  readonly budget: GoalBudget;
  readonly state: GoalState;
  /** The line it was set after: its turns are among those that follow (`used`). */
  readonly from: number;
  /** The model's summary (done), what it needs (blocked), or why it stopped (paused, out). */
  readonly why?: string;
  /** Paused because the model service could not be reached for now: when it goes on by itself. */
  readonly resumeAt?: string;
  /** How many times running it has waited for the model service (at most `MOST_WAITS`). */
  readonly waits?: number;
  /**
   * The person let it work in `ask` (within the project, nothing is asked) where they themselves are asked each time:
   * the mode the session goes back to whenever the goal is not being worked on.
   */
  readonly before?: 'careful';
  /** The command that passes when it is reached, run when the model says it is; none: the model's word is enough. */
  readonly check?: string;
  /** What came of that when it was last run; none while it never was. */
  readonly checked?: Checked;
}

export interface Checked {
  /** `not-run`: it was refused, or stopped before its end, and says nothing of the goal. */
  readonly how: 'passed' | 'failed' | 'not-run';
  /** How often it has run to its end, or past its time. */
  readonly times: number;
  readonly at: string;
}

/** A goal set while a turn runs: it begins when that ends, in the place of the one there is. `held`: paused before it began; `why`: by what, where it was not by a word on the goal itself. */
export interface NextGoal {
  readonly text: string;
  readonly budget: GoalBudget;
  readonly auto?: boolean;
  readonly held?: true;
  readonly why?: string;
  /** Set from the conversation, by the model. */
  readonly asked?: true;
  readonly check?: string;
  readonly checked?: Checked;
}

/** A goal as a word on it goes by, begun or not yet: its budget, which makes it that one, and its check. */
export type GoalMeant = Pick<NextGoal, 'budget' | 'check'>;

/** Whether these are one goal, however it stands: it keeps the budget it was set with. */
export const sameGoal = <G extends GoalMeant>(one: G | undefined, other: GoalMeant): one is G => one?.budget === other.budget;

/** Whether its next turn begins by itself: worked on, or paused until the model service is asked again. */
export const goesByItself = (goal: Goal | undefined): goal is Goal => goal?.state === 'active' || (goal?.state === 'paused' && goal.resumeAt !== undefined);

/** Whether a session's does: one that waits for the turn at work takes the place of the one there is. */
export const goalGoesOn = (session: { goal(): Goal | undefined; goalNext(): NextGoal | undefined }): boolean => {
  const next = session.goalNext();
  return next === undefined ? goesByItself(session.goal()) : next.held !== true;
};

/** How many times running a goal waits for a model service out of reach, before it waits for the person. */
export const MOST_WAITS = 12;

/** How long its check may run, in seconds: the tests of a large project, and one that hangs does not hold it up for good. */
export const CHECK_SECONDS = 600;

/** How long at most a goal waits for a job or a member that is to wake it: one that never ends does not hold it up for good. */
export const MOST_REST_MS = 30 * 60_000;

/** The same for a command that went to the background by its time or by the person's hand, and may be a server: longer each time in a row, of which this is the `times`th. */
export const restBeside = (times: number): number => ([5, 15][times - 1] ?? 30) * 60_000;

/** How long a goal waits before trying a model service again: 5, 15, 30 minutes, then each hour. */
export const waitBeforeRetry = (tries: number): number => ([5, 15, 30][tries - 1] ?? 60) * 60_000;

/** The limits there are in a budget: its parts, but for those at 0. */
export const limitsOf = (budget: GoalBudget): GoalBudget => Object.fromEntries(PARTS.flatMap((part) => (budget[part] === undefined || budget[part] === 0 ? [] : [[part, budget[part]]])));

/** Those with a part at 0, as they are read: the same one each time. */
const unlimited = new WeakMap<object, Goal>();
/** The goal a `set goal` holds, or undefined when there is none or it cannot be read. */
export function goalOf(value: unknown): Goal | undefined {
  if (typeof value !== 'object' || value === null) return undefined;
  const goal = value as Partial<Goal>;
  if (typeof goal.text !== 'string' || typeof goal.state !== 'string' || typeof goal.from !== 'number' || typeof goal.budget !== 'object' || goal.budget === null) return undefined;
  const { budget } = goal;
  if (!PARTS.some((part) => budget[part] === 0)) return goal as Goal;
  const read = unlimited.get(value) ?? { ...(goal as Goal), budget: limitsOf(budget) };
  unlimited.set(value, read);
  return read;
}

/** Why a budget cannot be used, or undefined when it can: whole numbers, 0 for no limit, as a part left out is. */
export function badBudget(budget: GoalBudget): string | undefined {
  const bad = PARTS.find((part) => budget[part] !== undefined && (!Number.isInteger(budget[part]) || budget[part]! < 0));
  return bad === undefined ? undefined : `${bad} is a whole number, or 0 for no limit`;
}

/** What a goal has used of its budget. */
export interface GoalUse {
  readonly turns: number;
  readonly minutes: number;
  readonly tokens: number;
}

/** How the program's words begin a turn begun for a goal (`goalNews`). */
const GOAL_WORDS = 'The goal the person set: ';

/**
 * What a goal has used, and which turns of the session are its own (`its`, the first of them first). They are those that
 * began while it was worked on, whoever began them, from the first begun for it: not one before that, nor one while it
 * was paused, nor one after its end. A turn taken back is not among them any more; the minutes and tokens it took are
 * spent all the same. `beside`: what its members spent from one moment to another, or on. `now`, in milliseconds: while a
 * turn is at work, which counts up to then.
 */
export function used(goal: Goal, lines: readonly Line[], beside: (from: string, to?: string) => number, now?: number): GoalUse & { readonly its: readonly number[] } {
  const turns: { readonly n: number; readonly own: boolean }[] = [];
  /** From when it was worked on, as long as it is. */
  let since: string | undefined;
  let works = true;
  let ms = 0;
  let tokens = 0;
  let turn: { readonly n: number; readonly at: string; its: boolean } | undefined;
  /** When it was last at work: a turn cut off by a crash was over then, not when its record was mended. */
  let seen = '';
  for (let i = upTo(lines, goal.from); i < lines.length; i += 1) {
    const line = lines[i]!;
    if (!mends(line)) seen = line.at;
    if (line.kind === 'set' && line.what === 'goal') {
      works = goalOf(line.to)?.state === 'active';
      if (works || since === undefined) continue;
      tokens += beside(since, line.at);
      since = undefined;
    } else if (line.kind === 'turn-start') {
      turn = { n: line.n, at: line.at, its: works && turns.length > 0 };
      if (!turn.its) continue;
      since ??= line.at;
      turns.push({ n: line.n, own: false });
    } else if (turn === undefined) continue;
    else if (line.kind === 'said' && line.who === 'app' && works && line.text?.startsWith(GOAL_WORDS) === true) {
      if (turn.its) turns.pop();
      turn.its = true;
      since ??= turn.at;
      turns.push({ n: turn.n, own: true });
    } else if (line.kind === 'model' && turn.its) {
      tokens += tokensOf(line);
      if (line.before?.why !== undefined && WAITED_FOR.has(line.before.why)) ms -= line.before.ms;
    } else if (line.kind === 'turn-end') {
      if (turn.its) ms += Math.max(0, Date.parse(seen) - Date.parse(turn.at));
      turn = undefined;
    }
  }
  if (turn?.its === true && now !== undefined) ms += Math.max(0, now - Date.parse(turn.at));
  if (since !== undefined) tokens += beside(since);
  const stand = standingTurns(lines);
  const there = turns.filter(({ n }) => stand.has(n));
  const first = there.findIndex(({ own }) => own);
  const its = first < 0 ? [] : there.slice(first).map(({ n }) => n);
  return { turns: its.length, minutes: Math.max(0, ms) / 60_000, tokens, its };
}

/** Which part of the budget has run out, in words; undefined while it all lasts. */
export function runOut(goal: Goal, use: GoalUse): string | undefined {
  if (goal.budget.tokens !== undefined && use.tokens >= goal.budget.tokens) return `its ${goal.budget.tokens.toLocaleString('en-US')} tokens are spent`;
  if (goal.budget.turns !== undefined && use.turns >= goal.budget.turns) return `its ${String(goal.budget.turns)} turns are used`;
  if (goal.budget.minutes !== undefined && use.minutes >= goal.budget.minutes) return `its ${String(goal.budget.minutes)} minutes are used`;
  return undefined;
}

/** So many turns in a row without a step, and the goal waits for the person: `NO_STEP` is why (`goalview.ts` has the window's words for it). */
export const MOST_IDLE = 3;
export const NO_STEP = 'three turns in a row took no step, now waiting for the person';

/**
 * How many turns in a row have taken no step by now, since the goal was last set going: turns the program began that
 * ended by themselves, without a single call; what they say is not looked at. One of the person's begins the count anew,
 * and so does one with something at work in the background meanwhile, which had that to wait for (`beside`, from one
 * moment to another).
 */
export function idleTurns(goal: Goal, lines: readonly Line[], beside: (from: string, to: string) => boolean): number {
  let idle = 0;
  let works = true;
  let turn: { readonly at: string; readonly by: string; steps: number } | undefined;
  for (let i = upTo(lines, goal.from); i < lines.length; i += 1) {
    const line = lines[i]!;
    if (line.kind === 'set' && line.what === 'goal') {
      const now = goalOf(line.to)?.state === 'active';
      if (now && !works) idle = 0;
      works = now;
    } else if (line.kind === 'turn-start') turn = { at: line.at, by: line.by, steps: 0 };
    else if (line.kind === 'call' && turn !== undefined) turn.steps += 1;
    else if (line.kind === 'turn-end' && turn !== undefined) {
      idle = turn.by === 'app' && turn.steps === 0 && (line.reason === 'done' || line.reason === 'cut') && !beside(turn.at, line.at) ? idle + 1 : 0;
      turn = undefined;
    }
  }
  return idle;
}

/** What the model is told as a turn of the goal begins: the goal, which turn, what is left of its budget. Facts only. */
export function goalNews(goal: Goal, use: GoalUse): string {
  const left: string[] = [];
  if (goal.budget.tokens !== undefined) left.push(`${Math.max(0, goal.budget.tokens - use.tokens).toLocaleString('en-US')} tokens`);
  if (goal.budget.turns !== undefined) left.push(`${String(Math.max(0, goal.budget.turns - use.turns - 1))} turns after this one`);
  if (goal.budget.minutes !== undefined) left.push(`${String(Math.max(0, Math.floor(goal.budget.minutes - use.minutes)))} minutes`);
  const limited = left.length > 0;
  const checked = goal.check === undefined ? '' : ` goal.done runs its check, and it is done once that passes: ${goal.check}`;
  return `${GOAL_WORDS}${goal.text}\nTurn ${String(use.turns + 1)} of it. ${limited ? `Left: ${left.join(', ')}` : 'It has no limit'}. It ends when you say it is done (goal.done) or that it needs the person (goal.blocked)${limited ? ', or when the budget runs out' : ''}.${checked}`;
}

/** Which turn of the goal the program's words began, read back from `goalNews`; undefined for other words. */
export function goalTurnOf(text: string): number | undefined {
  const found = /^The goal the person set: [\s\S]*?\nTurn (\d+) of it\./.exec(text);
  return found === null ? undefined : Number(found[1]);
}

/** How a goal that stands still is told; undefined for one that goes on by itself or is done, and for one put away after that. */
function standsStill(goal: Goal | undefined, was: Goal | undefined): string | undefined {
  if (goal === undefined) return undefined;
  const { state } = goal;
  const why = goal.why === undefined ? '' : ` (${goal.why})`;
  if (goesByItself(goal)) return undefined;
  if (state === 'out') return `The goal has reached a limit${why}: no turn of it begins.`;
  if (state === 'blocked') return `The goal waits for the person${why}: no turn of it begins until they have it go on.`;
  if (state === 'ended') return was?.state === 'done' ? undefined : 'The person ended the goal: no turn of it begins.';
  // The person's own word has no reason with it (`Session.goalState`).
  return state !== 'paused' ? undefined : why === '' ? 'The person paused the goal: no turn of it begins until they have it go on.' : `The goal is paused${why}: no turn of it begins until the person has it go on.`;
}
/** Since when the goal of a record stands still, in the words it is told in, and whether the model was asked anything since. */
const standsSince = along<{ goal?: Goal | undefined; still?: { readonly line: number; readonly words: string } | undefined; asked: boolean }>(
  () => ({ asked: false }),
  (seen, line) => {
    if (line.kind === 'model' && line.handoff !== true) seen.asked = true;
    if (line.kind !== 'set' || line.what !== 'goal') return;
    const [goal, was] = [goalOf(line.to), seen.goal];
    const words = standsStill(goal, was);
    seen.goal = goal;
    if (words === seen.still?.words) return;
    [seen.still, seen.asked] = [words === undefined ? undefined : { line: line.line, words }, false];
  },
);
/** What the model is told before its next question, once for each time the goal came to stand still. Asked since and never told, the record is from before this was. */
export function goalStandsNews(lines: readonly Line[]): string | undefined {
  const { still, asked } = standsSince(lines);
  if (still === undefined || (lastTold(lines, still.words) ?? -1) > still.line) return undefined;
  return asked && !programSaid(lines).said.some((one) => one.line > still.line && one.text.includes(still.words)) ? undefined : still.words;
}

/** What a call said, whether or not a picture came with it. */
export const textIn = ({ text, parts }: HandResult): string => text ?? (parts ?? []).flatMap((part) => (part.type === 'text' ? [part.text] : [])).join('\n');

/** How the command that was a goal's check ended, by its result: what says so stands after its output (`hands/shell.ts`). Run to its end, or past its time, and not well, it did not pass; refused or stopped, it was not run. */
export function checkCame(result: HandResult): Checked['how'] {
  if (result.stopped !== undefined) return 'not-run';
  if (result.ok) return 'passed';
  const ends = [...textIn(result).matchAll(/^\((?:(exit code -?\d+|ended by \S+|stopped after [\d.]+ s: it ran past its time)|stopped(?:: .*)?|could not run: .*)\)$/gm)];
  return ends.at(-1)?.[1] === undefined ? 'not-run' : 'failed';
}

export interface GoalSetup {
  readonly lock: Lock;
  readonly project: string;
  /** The goal a word of the model's is about, if any: the one it set in the turn at work, or the one being worked on. */
  readonly current: () => GoalMeant | undefined;
  /** Sets a goal: begun once the turn running now ends. */
  readonly set: (text: string, budget: GoalBudget, check: string | undefined) => void;
  /** Runs its check inside the call that asks for it, and keeps what came of that; or the call it runs in already. */
  readonly check: (goal: GoalMeant, ctx: HandContext) => Promise<{ readonly how: Checked['how']; readonly text: string } | string>;
  /** The model's word on it: written as the turn at work ends (`later`), or at once where none is; not at all where it is no longer worked on. */
  readonly verdict: (goal: GoalMeant, state: 'done' | 'blocked', why: string) => 'later' | 'now' | undefined;
}

const recordGate = async (ctx: HandContext, decision: Decision): Promise<void> =>
  ctx.gate({ allow: decision.allow, by: decision.by, ...(decision.rule === undefined ? {} : { rule: decision.rule }), ...(decision.note === undefined ? {} : { note: decision.note }) });

/** The limits in words; undefined where there is none. */
function describe(budget: GoalBudget): string | undefined {
  const limits = [budget.tokens === undefined ? '' : `${budget.tokens.toLocaleString('en-US')} tokens`, budget.turns === undefined ? '' : `${String(budget.turns)} turns`, budget.minutes === undefined ? '' : `${String(budget.minutes)} minutes`].filter((part) => part !== '');
  return limits.length === 0 ? undefined : limits.join(', ');
}

/** A goal's check as it was given; an empty one is none. */
export const checkIn = (given: unknown): string | undefined => (typeof given === 'string' && given.trim() !== '' ? given.trim() : undefined);

/** The library's entries for a goal: setting one (with the person's yes: it runs when no one is watching), and saying how it stands. */
export function goalHands(setup: GoalSetup): Hand[] {
  const set: Hand = {
    name: 'goal.set',
    description:
      'Set a goal for this session: a task worked on turn after turn, with no one needing to be there, until you say it is done (goal.done) or needs the person (goal.blocked), or it reaches a limit given here; without one it has none. Begins when this turn ends. Needs the person\'s yes.',
    parameters: {
      type: 'object',
      properties: {
        goal: { type: 'string', description: 'The goal, with everything the turns of it need to know.' },
        tokens: { type: 'number', description: 'Tokens it may spend in all.' },
        turns: { type: 'number', description: 'Turns it may take.' },
        minutes: { type: 'number', description: 'Minutes its turns may run in all.' },
        check: { type: 'string', description: 'A command that passes when the goal is reached: goal.done runs it.' },
      },
      required: ['goal'],
      additionalProperties: false,
    },
    concurrent: false,
    async run(raw, ctx): Promise<HandResult> {
      const args = raw as { goal?: unknown; tokens?: unknown; turns?: unknown; minutes?: unknown; check?: unknown };
      if (typeof args.goal !== 'string' || args.goal.trim() === '') return { ok: false, text: 'No goal set: say what it is.' };
      const given: GoalBudget = {
        ...(typeof args.tokens === 'number' ? { tokens: args.tokens } : {}),
        ...(typeof args.turns === 'number' ? { turns: args.turns } : {}),
        ...(typeof args.minutes === 'number' ? { minutes: args.minutes } : {}),
      };
      const bad = badBudget(given);
      if (bad !== undefined) return { ok: false, text: `No goal set: ${bad}.` };
      const budget = limitsOf(given);
      const limits = describe(budget);
      const check = checkIn(args.check);
      const decision = await setup.lock.check({ kind: 'unattended', what: `a goal in ${setup.project}, worked on until it is done${limits === undefined ? ', with no limit' : ` or ${limits} are used`}: ${args.goal.trim()}${check === undefined ? '' : `\nIts check, run when it is said to be done: ${check}`}` }, ctx.signal);
      if (ctx.signal.aborted) return { ok: false, text: 'No goal set: stopped.' };
      await recordGate(ctx, decision);
      if (!decision.allow) return { ok: false, text: `No goal set. ${decision.note ?? 'The lock said no.'}` };
      setup.set(args.goal.trim(), budget, check);
      return { ok: true, text: `Goal set (${limits ?? 'no limit'}): it begins when this turn ends.` };
    },
  };
  const word = (state: 'done' | 'blocked', name: string, field: string, description: string): Hand => ({
    name,
    description,
    parameters: { type: 'object', properties: { [field]: { type: 'string', description: state === 'done' ? 'What was done.' : 'What you need from the person.' } }, required: [field], additionalProperties: false },
    concurrent: false,
    async run(raw, ctx): Promise<HandResult> {
      const text = (raw as Record<string, unknown>)[field];
      if (typeof text !== 'string' || text.trim() === '') return { ok: false, text: `Say ${state === 'done' ? 'what was done' : 'what you need from the person'}.` };
      const goal = setup.current();
      if (goal === undefined) return { ok: false, text: 'There is no goal being worked on now.' };
      let ran = '';
      if (state === 'done' && goal.check !== undefined) {
        const came = await setup.check(goal, ctx);
        if (typeof came === 'string') return { ok: false, text: `Not done yet: its check is running already, in ${came}.` };
        ran = `\n${goal.check}\n${came.text}`;
        if (came.how !== 'passed') return { ok: false, text: `Not done yet: its check ${came.how === 'failed' ? 'did not pass' : 'could not be run'}.${ran}` };
      }
      // Stopped, or its turn taken back, by the time that passed: what was said goes with it.
      const when = ctx.signal.aborted ? undefined : setup.verdict(goal, state, text.trim());
      if (when === undefined) return { ok: false, text: ran === '' ? 'There is no goal being worked on now.' : `Its check passed, but there is no such goal being worked on now.${ran}` };
      return { ok: true, text: `Noted: the goal ${state === 'done' ? 'is done' : 'waits for the person'}${when === 'later' ? ', as this turn ends' : ''}.${ran === '' ? '' : ` Its check passed.${ran}`}` };
    },
  });
  return [
    set,
    word('done', 'goal.done', 'summary', 'Say the goal is done, with what was done. It ends as this turn ends.'),
    word('blocked', 'goal.blocked', 'need', 'Say the goal cannot go on without the person, and what you need from them. It waits as this turn ends.'),
  ];
}
