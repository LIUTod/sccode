/**
 * The steps of a record that failed, each with the turn it was in and the line that says what went wrong: what fails
 * again and again is told from these (`friction.ts`).
 *
 * Not every bad end is a failure. Tests that fail and a check that names places in the files have done their work; a
 * file that is not there is the answer to looking for it; what the person stopped or refused did not fail. Of a script
 * that calls the library it is the call within that failed, and the script around it is not told a second time. A step
 * that says nothing about what went wrong is left out: there is nothing to recognize it by.
 */

import type { Line, ResultFact } from '@sccode/home/format';
import { looksOnly } from '@sccode/hands';
import { TESTS } from '@sccode/ruler/outcomes';

import { RUNNER, TELLS } from './exportwords.ts';
import { holdsKey, squash } from './notes.ts';
import { ELSEWHERE, REPORTS } from './skillruns.ts';

export interface FailedStep {
  readonly turn: number;
  readonly at: string;
  /** What was done, on one line; its tool alone when the rest held a key. */
  readonly step: string;
  /** The line that says what went wrong, as it was printed. */
  readonly said: string;
  /** What is the same each time it fails like this: the tool and the line, without numbers and folders. */
  readonly same: string;
}

const STEP = 80;
const SAID = 200;
/** Reading and looking things up: that something is not there is what they were asked. */
const ANSWERS: ReadonlySet<string> = new Set(['read', 'recall', 'ask', 'todo']);
const NOT_THERE = /no such file|not a directory|does not exist|cannot find the (?:file|path)/i;

const shortened = (text: string, most: number): string => (text.length <= most ? text : `${text.slice(0, most - 1)}…`);

/** The step in a few words: the command, the code's first line, the file, the address. */
function stepOf(tool: string, args: unknown): string {
  const { command, code, path, url, query } = (args ?? {}) as Readonly<Record<string, unknown>>;
  const given = [command, typeof code === 'string' ? code.split('\n').find((row) => row.trim() !== '' && !/^\s*(?:#|import\b|from\b)/.test(row)) : undefined, path, url, query].find((one): one is string => typeof one === 'string');
  const words = given === undefined ? '' : squash(given);
  return words === '' || holdsKey(words) ? tool : shortened(tool === 'shell' ? words : `${tool} ${words}`, STEP);
}

/** The line of a result that says what went wrong. */
function saidIn(tool: string, result: ResultFact): string | undefined {
  const text = result.text ?? (result.parts ?? []).flatMap((part) => (part.type === 'text' ? [part.text] : [])).join('\n');
  if (result.stopped !== undefined || result.lost === true || /^Not (?:run|called)\b|\((?:stopped|interrupted|the person moved it|still running)\b/.test(text)) return undefined;
  const rows = text.split('\n').flatMap((row) => (row.trim() === '' || /^\((?:exit code|ended by) \w+\)$/.test(row.trim()) ? [] : [row.trim()]));
  if (tool !== 'shell' && tool !== 'python') return rows[0];
  if (REPORTS.test(text)) return undefined;
  const row = rows.findLast((one) => TELLS.test(one) && !RUNNER.test(one));
  return row === undefined || ELSEWHERE.test(row) ? undefined : row;
}

/** Without what differs each time: numbers, and the folders of a path. */
const without = (said: string): string =>
  said
    .toLowerCase()
    .replace(/(?:[a-z]:)?(?:[\w.@~+-]*[\\/])+/g, '')
    .replace(/\b[0-9a-f]{7,}\b|\d+/g, '0')
    .replace(/\s+/g, ' ');

/** Whether the record says the lock or the person did not let it run. */
const refused = (gates: ReadonlySet<string>, call: string): boolean => gates.has(call);

export function failedSteps(lines: readonly Line[]): FailedStep[] {
  const found: FailedStep[] = [];
  const calls = new Map<string, { readonly tool: string; readonly args: unknown; readonly at: string; readonly turn: number; readonly parent?: string }>();
  const no = new Set<string>();
  /** Calls something within which failed. */
  const within = new Set<string>();
  let turn = 0;
  for (const line of lines) {
    if (line.kind === 'turn-start') turn = line.n;
    else if (line.kind === 'gate' && !line.allow) no.add(line.call);
    else if (line.kind === 'call') calls.set(line.id, { tool: line.tool, args: line.args, at: line.at, turn, ...(line.parent === undefined ? {} : { parent: line.parent }) });
    else if (line.kind === 'result') {
      const call = calls.get(line.call);
      calls.delete(line.call);
      if (call === undefined || line.ok || ANSWERS.has(call.tool)) continue;
      if (call.parent !== undefined) within.add(call.parent);
      if (within.has(line.call) || refused(no, line.call)) continue;
      const { command } = (call.args ?? {}) as { readonly command?: unknown };
      if (call.tool === 'shell' && typeof command === 'string' && TESTS.test(command)) continue;
      const said = saidIn(call.tool, line);
      if (said === undefined || holdsKey(said)) continue;
      if (call.tool === 'shell' && typeof command === 'string' && NOT_THERE.test(said) && looksOnly(command, { cwd: '/', dialect: 'posix' }) !== undefined) continue;
      found.push({ turn: call.turn, at: call.at, step: stepOf(call.tool, call.args), said: shortened(said, SAID), same: `${call.tool} ${without(said)}` });
    }
  }
  return found;
}
