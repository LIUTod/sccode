/**
 * How a task given to a member stands, for its branch in the conversation (`crewtree.tsx`): from the member as the host
 * tells of it while that task is its last one, and afterwards from what the call itself came back with. Pure.
 */

import { LEFT_SAID } from '@sccode/session/cutoff';
import type { MemberView } from '@sccode/session/protocol';
import type { CallView } from '@sccode/session/transcript';

import type { TurnLeft } from './endwords.ts';
import { phrase } from './i18n.ts';
import { refusalWords, resultWords } from './resultwords.ts';
import { textOfResult } from './stepview.ts';

export type BranchState = 'running' | 'line' | 'waiting' | 'done' | 'stopped' | 'budget' | 'failed' | 'refused' | 'lost' | 'given';

/** Why a member waits in line (`line`). */
export const IN_LINE = phrase('同时运行的成员已达到本机上限，有成员结束后继续');

export interface Branch {
  readonly name: string;
  readonly task: string;
  readonly state: BranchState;
  /** Its latest steps, while it works. */
  readonly lately: readonly CallView[];
  readonly steps?: number;
  readonly edited?: number;
  /** What it came to, in one line; why, when it could not go on. */
  readonly said?: string;
  /** Done, and what its last answer left undone; `limit`: its answers reached the output limit. */
  readonly left?: TurnLeft | 'limit';
  /** The model could not answer: why, for which the window has its own words. */
  readonly failure?: MemberView['failure'];
  /** When it began, while it works; how long it took, once it has ended. */
  readonly began?: string;
  readonly took?: number;
  /** Its session, once there is one. */
  readonly session?: string;
}

const argsOf = (call: CallView): { readonly name?: unknown; readonly to?: unknown; readonly task?: unknown } => (typeof call.args === 'object' && call.args !== null ? call.args : {});

/** The member a step gave a task to, as it stands now. */
export const memberOf = (members: readonly MemberView[] | undefined, call: CallView): MemberView | undefined => {
  const { name, to } = argsOf(call);
  return members?.find((one) => one.session === call.result?.session || one.call === call.id) ?? members?.find((one) => (typeof name === 'string' || typeof to === 'string') && (one.name === name || one.name === to));
};

/** The same from that report: it says so after the line above. */
const leftIn = (report: string, state: string): Pick<Branch, 'left'> => {
  const first = report.split('\n')[0]!;
  const left = first.includes('. It wrote no last answer') ? 'empty' : (Object.keys(LEFT_SAID) as TurnLeft[]).find((one) => first.includes(`. Its last answer ${LEFT_SAID[one]}.`));
  return state === 'cut' ? { left: 'limit' } : left === undefined ? {} : { left };
};

const ENDED: Readonly<Record<string, BranchState>> = { done: 'done', cut: 'done', stopped: 'stopped', budget: 'budget', failed: 'failed', lost: 'lost' };
/** The first line of a member's report, as `session/crew.ts` words it for the lead. */
const REPORT = /^Member .+?: (\w+)(?: \((.*)\))?, (\d+) steps?\./;

/** `asking`: the member waits for the person; `live`: the turn that gave the task is under way. */
export function branchOf(call: CallView, member: MemberView | undefined, asking: boolean, live: boolean): Branch {
  const { name, to, task } = argsOf(call);
  const { result, gate } = call;
  const text = textOfResult(result);
  const session = member?.session ?? result?.session;
  const base = {
    name: member?.name ?? (typeof name === 'string' ? name : typeof to === 'string' ? to : ''),
    task: typeof task === 'string' ? (task.trim().split('\n')[0] ?? '') : '',
    lately: [],
    ...(session === undefined ? {} : { session }),
  };
  if (gate?.allow === false) return { ...base, state: 'refused', ...(gate.note === undefined ? {} : { said: refusalWords(gate.note) }) };
  // Its last task is this one: the member itself says how it stands. Told more since, this task has its own end.
  if (member !== undefined && member.task === task && (member.working || member.ended !== undefined)) {
    const counts = { steps: member.steps, edited: member.edited.length };
    if (member.working) return { ...base, ...counts, state: asking ? 'waiting' : member.inLine === true ? 'line' : 'running', lately: member.lately, ...(member.began === undefined || member.inLine === true ? {} : { began: member.began }) };
    const took = member.began === undefined || member.over === undefined ? result?.ms : Date.parse(member.over) - Date.parse(member.began);
    return { ...base, ...counts, state: ENDED[member.ended!] ?? 'failed', ...(member.ended === 'cut' ? { left: 'limit' as const } : member.left === undefined ? {} : { left: member.left }), ...(member.last === undefined ? {} : { said: member.last }), ...(member.failure === undefined ? {} : { failure: member.failure }), ...(took === undefined ? {} : { took }) };
  }
  if (result === undefined) return { ...base, state: live ? 'running' : 'lost', ...(call.began === undefined ? {} : { began: call.began }) };
  const took = result.ms === undefined ? {} : { took: result.ms };
  const report = REPORT.exec(text);
  if (report !== null) {
    const said = text.slice(text.indexOf('\n\n') + 2).trim().split('\n')[0] ?? '';
    const words = text.includes('\n\n') ? said : (report[2] ?? '');
    return { ...base, ...took, state: ENDED[report[1]!] ?? 'failed', ...leftIn(text, report[1]!), steps: Number(report[3]), ...(words === '' ? {} : { said: words }) };
  }
  // Not waited for: it was given, and what came of it is told apart.
  if (result.ok) return { ...base, state: 'given' };
  return { ...base, state: result.stopped === true ? 'stopped' : result.lost === true ? 'lost' : 'failed', ...(text === '' ? {} : { said: resultWords(text).split('\n')[0]! }) };
}

/** What a member answered, from the call it was given its task by: without the report's own first line; or why it was not given it. */
export const answerIn = (text: string): string => (REPORT.test(text) ? (text.includes('\n\n') ? text.slice(text.indexOf('\n\n') + 2).trim() : '') : text.startsWith('Member ') ? '' : resultWords(text.trim()));

/** What the members at work are at, as one string: the same until one begins or ends. */
const atWork = new WeakMap<readonly MemberView[], string>();
const taskOf = (session: string | undefined, task: unknown): string => `${session ?? ''}\n${String(task)}`;
export function tasksAtWork(members: readonly MemberView[] | undefined): string {
  if (members === undefined) return '';
  const known = atWork.get(members) ?? members.flatMap((one) => (one.working ? [taskOf(one.session, one.task)] : [])).join('\0');
  atWork.set(members, known);
  return known;
}
/** Members given tasks together, not all of them waited for: some may go on after the step, and after the turn. */
export const goesOn = (crew: readonly CallView[]): boolean => crew.some((call) => branchOf(call, undefined, false, false).state === 'given');
/** Whether one of them is still at what it was given there. `tasks`: `tasksAtWork`. */
export const stillAt = (crew: readonly CallView[], tasks: string): boolean => tasks !== '' && crew.some((call) => tasks.split('\0').includes(taskOf(call.result?.session, argsOf(call).task)));

/** How those of them that were not waited for ended since, by the call that gave the task; as one string, the same until another ends. */
export const endedSince = (members: readonly MemberView[] | undefined, given: readonly CallView[]): string =>
  members === undefined
    ? ''
    : given
        .flatMap((call) => {
          const { state } = branchOf(call, memberOf(members, call), false, false);
          return state === 'failed' || state === 'stopped' || state === 'budget' || state === 'lost' ? [`${call.id}\n${state}`] : [];
        })
        .join('\0');
/** The same, to be looked up in. */
export type Ended = ReadonlyMap<string, BranchState>;
export const endedFrom = (since: string): Ended => new Map(since === '' ? [] : since.split('\0').map((one) => one.split('\n') as [string, BranchState]));

const crews = new WeakMap<readonly CallView[], ReadonlyMap<CallView, readonly CallView[]>>();
/** Two or more tasks given one after another in a stretch of steps, by the first of each: they are drawn as branches. */
export function crewsIn(calls: readonly CallView[]): ReadonlyMap<CallView, readonly CallView[]> {
  const known = crews.get(calls);
  if (known !== undefined) return known;
  const found = new Map<CallView, readonly CallView[]>();
  let run: CallView[] = [];
  const end = (): void => {
    if (run.length > 1) found.set(run[0]!, run);
    run = [];
  };
  for (const call of calls) {
    if (call.tool === 'member') run.push(call);
    else end();
  }
  end();
  crews.set(calls, found);
  return found;
}
