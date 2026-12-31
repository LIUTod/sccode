/**
 * How each turn went, computed from the record alone. The selection that self-change is
 * judged by has to come from outside what is being changed: this reads facts the agent cannot write, and imports
 * nothing of the kernel or the session.
 *
 * - undone: after it, the person carried on from a turn that leaves it out;
 * - stopped, interjected: the person stopped it, or added words while it ran;
 * - tests: whether a command that runs tests ran in it, and whether the last one passed. Which commands run tests is
 * read from their text: a measurement, so it lives here, and it can be wrong. When something after the tests decides
 * the command's exit code (a pipe into `tail`, `; echo`, `|| true`), what the runner's own summary says counts, and
 * without one the result is unknown, not passed;
 * - corrected: from the person's corrections in the notes, which cite the turn they came from;
 * - what went badly, and how many things that was, however many turns each took in (`badThings`);
 * - what it cost: tokens, time, calls, refusals, calls that failed.
 */

import { paidFor, tokensOf, type Line, type TurnBy, type TurnReason } from '@sccode/home/format';

export interface Outcome {
  readonly turn: number;
  readonly after: number;
  readonly by: TurnBy;
  readonly ended: TurnReason | 'running';
  readonly undone: boolean;
  /**
   * Which going back took it away, counted from 1. One can take several turns, and those with no turn begun between
   * them, a step at a time, are one.
   */
  readonly undoneBy?: number;
  /** It is the first turn after this going back. */
  readonly afterUndo?: number;
  readonly stopped: boolean;
  readonly interjected: number;
  readonly tests: 'passed' | 'failed' | 'unknown' | 'none';
  readonly tokens: number;
  /** Tokens sent to the model (fresh, read from its cache, written to it), and of those, read from its cache. */
  readonly input: number;
  readonly cached: number;
  readonly ms: number;
  readonly calls: number;
  readonly refused: number;
  readonly failedCalls: number;
  /** The person said a correction in it, as the notes have it (`ruler/memory.ts`). */
  readonly corrected: boolean;
}

/** Commands that run a project's tests, by their text. */
export const TESTS =
  /(?:^|[\s;&|(])(?:(?:npm|pnpm|yarn|bun)\s+(?:run\s+)?test\b|npx\s+(?:vitest|jest|mocha|playwright\s+test)\b|vitest\b|jest\b|pytest\b|python3?\s+-m\s+(?:pytest|unittest)\b|cargo\s+(?:test|nextest)\b|go\s+test\b|mvn\b[^;&|]*\btest\b|gradle\w*\s+test\b|\.\/gradlew\s+test\b|dotnet\s+test\b|swift\s+test\b|ctest\b|rspec\b|phpunit\b|mix\s+test\b|deno\s+test\b)/;

/**
 * Whether a command's exit code is its tests' own: nothing after them may run once they end (a pipe, `;`, `&&`, `||`,
 * `&`, another line). Redirections (`2>&1`, `&> out`) are not commands.
 */
function testsDecide(command: string): boolean {
  const found = TESTS.exec(command);
  if (found === null) return false;
  const after = command.slice(found.index + found[0].length).replace(/\d*[<>]&\d*-?/g, ' ').replace(/&>>?/g, '>');
  return !/[|;&\n]/.test(after);
}

/** The last lines of the common test runners, as they say how many failed, or that all went well. Nothing with a time or a count in it that a program under test would print. */
const FAILED_SAID =
  /^\W*(?:fail [1-9]|(?:Tests?|Test Files|Test Suites):? .*\b[1-9]\d* failed\b|(?:\d+ \w+, )*[1-9]\d* (?:failed|errors?)\b.* in [\d.]+ ?m?s|[1-9]\d* failed$|[1-9]\d* failing\b|FAILED \((?:failures|errors)=|test result: FAILED|FAIL\t|Tests run:.*(?:Failures|Errors): [1-9]|BUILD FAIL(?:ED|URE)\b|Failed! +- |Executed \d+ tests?, with [1-9]|\d+% tests passed, [1-9]|\d+ (?:examples?|tests?), [1-9]\d* failures?\b|FAILURES!|FAILED \| )/m;
const PASSED_SAID =
  /^\W*(?:pass [1-9]|Tests?:? .*\b[1-9]\d* passed\b|(?:\d+ \w+, )*[1-9]\d* passed\b.* in [\d.]+ ?m?s|[1-9]\d* passed \([\d.]+m?s\)|[1-9]\d* passing \(|Ran [1-9]\d* tests? in .*\s+OK\b|test result: ok\b|ok +\t|Tests run: [1-9]|BUILD SUCCESS|Passed! +- |Executed [1-9]\d* tests?, with 0|100% tests passed|[1-9]\d* (?:examples?|tests?), 0 failures\b|OK \(\d+ tests?|ok \| [1-9])/m;
// Colours, as a runner writes them where it takes the output for a terminal.
const saidBy = (text: string): 'passed' | 'failed' | undefined => ((plain) => (FAILED_SAID.test(plain) ? 'failed' : PASSED_SAID.test(plain) ? 'passed' : undefined))(text.replace(/\u001b\[[\d;]*m/g, ''));
/** Only begun, or gone on without the turn: its exit code is not known yet. */
const GOES_ON = /^Running in the background as job |^\((?:still running after|the person moved it to the background)/m;
/** What is told of a command that had gone on in the background, once it has ended. */
const ENDED = /Background job (\S+) ended(?: with exit code (\d+))?/g;

type Tests = Outcome['tests'];
/** How the tests of a command came out: by its exit code (`ok`) where that is theirs, else by what is printed. */
const cameOut = (command: string, ok: boolean | undefined, text: string): Tests => (ok !== undefined && testsDecide(command) ? (ok ? 'passed' : 'failed') : (saidBy(text) ?? 'unknown'));

/** The turns from `n` back to the start, along `after`. */
function chain(after: ReadonlyMap<number, number>, n: number): Set<number> {
  const found = new Set<number>();
  for (let at: number | undefined = n; at !== undefined && at !== 0 && !found.has(at); at = after.get(at)) found.add(at);
  return found;
}

export function outcomes(lines: readonly Line[], corrected: ReadonlySet<number> = new Set()): Outcome[] {
  const after = new Map<number, number>();
  for (const line of lines) if (line.kind === 'turn-start') after.set(line.n, line.after);

  const found: Outcome[] = [];
  let current: { -readonly [K in keyof Outcome]: Outcome[K] } | undefined;
  let began = 0;
  let undos = 0;
  /** Gone back, and no turn begun since. */
  let back = false;
  /** Shell commands by call, to tell which ran tests. */
  const calls = new Map<string, string>();
  /** Calls a script made through `sccode`: part of the call they came from. */
  const nested = new Set<string>();
  const finish = (end: string | undefined): void => {
    if (current === undefined) return;
    if (end !== undefined) current.ms = Math.max(0, Date.parse(end) - began);
    found.push(current);
    current = undefined;
  };

  for (const line of lines) {
    switch (line.kind) {
      case 'turn-start':
        finish(undefined);
        began = Date.parse(line.at);
        current = { turn: line.n, after: line.after, by: line.by, ended: 'running', undone: false, stopped: false, interjected: 0, tests: 'none', tokens: 0, input: 0, cached: 0, corrected: corrected.has(line.n), ms: 0, calls: 0, refused: 0, failedCalls: 0, ...(back ? { afterUndo: undos } : {}) };
        back = false;
        break;
      case 'turn-end':
        if (current !== undefined) {
          current.ended = line.reason;
          current.stopped = line.reason === 'stopped' && line.by !== 'app';
        }
        finish(line.at);
        break;
      case 'said':
        // The person's words after the turn's opening ones: added while it ran.
        if (current !== undefined && line.who === 'person' && line.typedAt !== undefined) current.interjected += 1;
        if (current !== undefined && line.who === 'app') {
          for (const [, id, code] of (line.text ?? '').matchAll(ENDED)) {
            const command = calls.get(id!);
            if (command !== undefined && TESTS.test(command)) current.tests = cameOut(command, code === undefined ? undefined : code === '0', line.text!.slice(line.text!.indexOf(`Background job ${id!} `)));
          }
        }
        break;
      case 'model':
        if (current !== undefined) {
          const { out = 0, cacheRead = 0 } = paidFor(line);
          current.tokens += tokensOf(line);
          current.input += tokensOf(line) - out;
          current.cached += cacheRead;
        }
        break;
      case 'call':
        if (line.parent !== undefined) nested.add(line.id);
        else if (current !== undefined) {
          current.calls += 1;
          if (line.tool === 'shell') calls.set(line.id, typeof (line.args as { command?: unknown } | undefined)?.command === 'string' ? (line.args as { command: string }).command : '');
        }
        break;
      case 'gate':
        if (current !== undefined && !line.allow) current.refused += 1;
        break;
      case 'result': {
        if (current === undefined) break;
        if (!line.ok && !nested.has(line.call)) current.failedCalls += 1;
        const command = calls.get(line.call);
        if (command !== undefined && TESTS.test(command)) {
          const text = line.text ?? '';
          current.tests = cameOut(command, line.ok && GOES_ON.test(text) ? undefined : line.ok, text);
        }
        break;
      }
      case 'undo':
        // Every turn already ended that the turn undone to does not lead through is undone.
        if (!back) undos += 1;
        back = true;
        for (const turn of found) if (!turn.undone && !chain(after, line.to).has(turn.turn)) Object.assign(turn, { undone: true, undoneBy: undos });
        break;
      default:
        break;
    }
  }
  finish(undefined);
  return found;
}

/** The ways a turn went badly for the person. */
export type Badly = 'undone' | 'stopped' | 'corrected';
export const badly = (turn: Outcome): Badly[] => [...(turn.undone ? (['undone'] as const) : []), ...(turn.stopped ? (['stopped'] as const) : []), ...(turn.corrected ? (['corrected'] as const) : [])];

/**
 * The things that went badly in one record, for the turns they took in: by turn, the turn its thing is called by. What
 * a change to the agent is judged by is how many things went badly, not how many turns they took in: a person who goes
 * back once over three turns was displeased once.
 *
 * A thing is called by the turn the person met with one of three acts: they stopped it; they went back from it (the
 * last of the turns taken away; going back a step at a time is one act); or, out of nothing of the kind, their next
 * words were a correction. What follows an act directly is about the same thing:
 *
 * - the other turns a going back took away are its;
 * - a correction said in the turn right after a stop, or right after going back, is that one's.
 *
 * With a turn between, it is another thing: a stop, two more turns and then going back over all three are two.
 *
 * Whatever comes later (another turn, a going back, a correction noted late), there are never fewer things than
 * before, in the whole record and in the turns since any one of them: a trial that ends early counts on it. `turns`: the person's, in the order they ran.
 */
export function badThings(turns: readonly Outcome[]): Map<number, number> {
  /** The last turn each going back took away: the one it was from. */
  const from = new Map<number, number>();
  for (const { turn, undoneBy } of turns) if (undoneBy !== undefined) from.set(undoneBy, turn);
  const things = new Map<number, number>();
  for (const [at, { turn, stopped, corrected, undoneBy, afterUndo }] of turns.entries()) {
    const before = turns[at - 1];
    const answered = before?.stopped === true ? before.turn : afterUndo === undefined ? undefined : from.get(afterUndo);
    if (stopped || (undoneBy !== undefined && from.get(undoneBy) === turn) || (corrected && answered === undefined)) things.set(turn, turn);
    else if (corrected) things.set(turn, things.get(answered!)!);
    else if (undoneBy !== undefined) things.set(turn, from.get(undoneBy)!);
  }
  return things;
}

export interface Summary {
  readonly turns: number;
  readonly undone: number;
  readonly stopped: number;
  readonly interjected: number;
  readonly failed: number;
  readonly testsRan: number;
  readonly testsPassed: number;
  readonly tokens: number;
  /** Tokens sent, and of those read from the model service's cache: how well the head of the requests held. */
  readonly input: number;
  readonly cached: number;
  /** Turns the person said a correction in. */
  readonly corrected: number;
}

/** Totals over turns: what share were undone, stopped, failed; how often tests ran and passed. */
export function summary(turns: readonly Outcome[]): Summary {
  return {
    turns: turns.length,
    undone: turns.filter((turn) => turn.undone).length,
    stopped: turns.filter((turn) => turn.stopped).length,
    interjected: turns.filter((turn) => turn.interjected > 0).length,
    failed: turns.filter((turn) => turn.ended === 'failed').length,
    testsRan: turns.filter((turn) => turn.tests !== 'none').length,
    testsPassed: turns.filter((turn) => turn.tests === 'passed').length,
    tokens: turns.reduce((total, turn) => total + turn.tokens, 0),
    input: turns.reduce((total, turn) => total + turn.input, 0),
    cached: turns.reduce((total, turn) => total + turn.cached, 0),
    corrected: turns.filter((turn) => turn.corrected).length,
  };
}
