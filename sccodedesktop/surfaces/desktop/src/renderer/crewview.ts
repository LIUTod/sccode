/**
 * How a task given to a member stands, for its branch in the conversation (`crewtree.tsx`): from the member as the host
 * tells of it while that task is its last one, and afterwards from what the call itself came back with, or, not waited
 * for, from its report as the session's record has it. Pure.
 */

import { LEFT_SAID } from '@sccode/session/cutoff';
import type { MemberView } from '@sccode/session/protocol';
import type { CallView, TurnView } from '@sccode/session/transcript';
import { joined } from '@sccode/session/words';

import { endWord, type TurnLeft } from './endwords.ts';
import { phrase, t } from './i18n.ts';
import { refusalWords, resultWords } from './resultwords.ts';
import { ofTurn } from './steady.ts';
import { textOfResult } from './stepview.ts';

export type BranchState = 'running' | 'line' | 'waiting' | 'done' | 'stopped' | 'budget' | 'failed' | 'refused' | 'lost' | 'given';

/** Why a member waits in line (`line`). */
export const IN_LINE = phrase('同时运行的成员已达到本机上限，有成员结束后继续');

export interface Branch {
  readonly name: string;
  readonly task: string;
  /** Not its first: words that joined what it was at, or a turn begun with them. */
  readonly again?: 'joins' | 'goesOn';
  readonly state: BranchState;
  /** At work, and not waited for: the call that gave the task came back before it had ended, and no later one waits for it. */
  readonly behind?: true;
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
/** How one stands, wherever it is told: its branch in the conversation, its line on the workbench (`stagerows.ts`). */
export type Stands = Pick<Branch, 'state' | 'left' | 'behind'>;

/** At work, or waiting to be. */
export const isGoing = ({ state }: Stands): boolean => state === 'running' || state === 'line' || state === 'waiting';
const DOTS: Readonly<Record<BranchState, string>> = { running: 'running', line: 'unread', waiting: 'waiting', done: 'ok', given: 'unread', stopped: 'unread', budget: 'unread', failed: 'bad', refused: 'unread', lost: 'unread' };
/** Its dot; one that has ended and left something undone is not told as done. */
export const dotOf = ({ state, left }: Stands): string => (left === undefined ? DOTS[state] : 'unread');
const WORDS: Readonly<Partial<Record<BranchState, string>>> = { stopped: phrase('已停止'), budget: phrase('已达到上限'), failed: phrase('未完成'), refused: phrase('未获批准'), lost: phrase('已中断'), given: phrase('在后台运行'), line: phrase('排队中') };
/** The word for what its dot, its steps and the time beside them do not say. */
export function wordOf({ state, left, behind }: Stands): string | undefined {
  if (left !== undefined) return endWord(left === 'limit' ? { state: 'cut' } : { left });
  const word = WORDS[state === 'running' && behind === true ? 'given' : state];
  return word === undefined ? undefined : t(word);
}

const argsOf = (call: CallView): { readonly name?: unknown; readonly to?: unknown; readonly task?: unknown } => (typeof call.args === 'object' && call.args !== null ? call.args : {});

/** The member a step gave a task to, as it stands now. */
export const memberOf = (members: readonly MemberView[] | undefined, call: CallView): MemberView | undefined => {
  const { name, to } = argsOf(call);
  return members?.find((one) => one.session === call.result?.session || one.call === call.id) ?? members?.find((one) => (typeof name === 'string' || typeof to === 'string') && (one.name === name || one.name === to));
};

const same = (a: string | undefined, b: unknown): boolean => a !== undefined && typeof b === 'string' && a.trim() === b.trim();
/** Whether what it was given there is what it is at, or was at last. */
export const isAt = (member: MemberView, task: unknown): boolean => same(member.task, task) || (member.latest?.joins === true && same(member.latest.text, task));

/** The same from that report: it says so after the line above. */
const leftIn = (report: string, state: string): Pick<Branch, 'left'> => {
  const first = report.split('\n')[0]!;
  const left = first.includes('. It wrote no last answer') ? 'empty' : (Object.keys(LEFT_SAID) as TurnLeft[]).find((one) => first.includes(`. Its last answer ${LEFT_SAID[one]}.`));
  return state === 'cut' ? { left: 'limit' } : left === undefined ? {} : { left };
};

const ENDED: Readonly<Record<string, BranchState>> = { done: 'done', cut: 'done', stopped: 'stopped', budget: 'budget', failed: 'failed', lost: 'lost' };
/** How a member itself stands, by what it was given last; `asking`: it waits for the person. */
export const standsOf = (member: MemberView, asking: boolean): Stands =>
  member.working
    ? { state: asking ? 'waiting' : member.inLine === true ? 'line' : 'running' }
    : { state: ENDED[member.ended ?? ''] ?? 'failed', ...(member.ended === 'cut' ? { left: 'limit' as const } : member.left === undefined ? {} : { left: member.left }) };
/** The first line of a member's report, as `session/crew.ts` words it for the lead. */
const REPORT = /^Member .+?: (\w+)(?: \((.*)\))?, ([\d,]+) steps?\./;

/** What a member that was not waited for reported; `since`: it was given something else after that. */
export interface Report {
  readonly text: string;
  readonly since: boolean;
}
/** By the call that gave the task. */
export type Reports = ReadonlyMap<string, Report>;

/** `asking`: the member waits for the person; `live`: the turn that gave the task is under way; `report`: what came of it, where it was not waited for. */
export function branchOf(call: CallView, member: MemberView | undefined, asking: boolean, live: boolean, report?: Report): Branch {
  const { name, to, task } = argsOf(call);
  const { result, gate } = call;
  const text = report?.text ?? textOfResult(result);
  const session = member?.session ?? result?.session;
  const base = {
    name: member?.name ?? (typeof name === 'string' ? name : typeof to === 'string' ? to : ''),
    task: typeof task === 'string' ? (task.trim().split('\n')[0] ?? '') : '',
    ...(typeof to !== 'string' || to === '' ? {} : { again: joined(call) ? ('joins' as const) : ('goesOn' as const) }),
    lately: [],
    ...(session === undefined ? {} : { session }),
  };
  if (gate?.allow === false) return { ...base, state: 'refused', ...(gate.note === undefined ? {} : { said: refusalWords(gate.note) }) };
  // Its last task is this one: the member itself says how it stands. Told more since, this task has its own end.
  if (report?.since !== true && member !== undefined && isAt(member, task) && (member.working || member.ended !== undefined)) {
    const counts = { steps: member.steps, edited: member.edited.length };
    if (member.working) return { ...base, ...counts, ...standsOf(member, asking), ...(result?.ok === true && !REPORT.test(textOfResult(result)) && member.awaited !== true ? { behind: true as const } : {}), lately: member.lately, ...(member.began === undefined || member.inLine === true ? {} : { began: member.began }) };
    const took = member.began === undefined || member.over === undefined ? result?.ms : Date.parse(member.over) - Date.parse(member.began);
    return { ...base, ...counts, ...standsOf(member, false), ...(member.last === undefined ? {} : { said: member.last }), ...(member.failure === undefined ? {} : { failure: member.failure }), ...(took === undefined ? {} : { took }) };
  }
  if (result === undefined) return { ...base, state: live ? 'running' : 'lost', ...(call.began === undefined ? {} : { began: call.began }) };
  // Of one not waited for it is how long giving it the task took.
  const took = result.ms === undefined || report !== undefined ? {} : { took: result.ms };
  const told = REPORT.exec(text);
  if (told !== null) {
    const said = text.slice(text.indexOf('\n\n') + 2).trim().split('\n')[0] ?? '';
    const words = text.includes('\n\n') ? said : (told[2] ?? '');
    return { ...base, ...took, state: ENDED[told[1]!] ?? 'failed', ...leftIn(text, told[1]!), steps: Number(told[3]!.replaceAll(',', '')), ...(words === '' ? {} : { said: words }) };
  }
  // Not waited for: it was given, and what came of it is told apart.
  if (result.ok) return { ...base, state: 'given' };
  return { ...base, state: result.stopped === true ? 'stopped' : result.lost === true ? 'lost' : 'failed', ...(text === '' ? {} : { said: resultWords(text).split('\n')[0]! }) };
}

/** What a member answered, from the call it was given its task by: without the report's own first line; or why it was not given it. */
export const answerIn = (text: string): string => (REPORT.test(text) ? (text.includes('\n\n') ? text.slice(text.indexOf('\n\n') + 2).trim() : '') : text.startsWith('Member ') ? '' : resultWords(text.trim()));

/** What the members at work are at, as one string: the same until one begins or ends. */
const atWork = new WeakMap<readonly MemberView[], string>();
const taskOf = (session: string | undefined, task: unknown): string => `${session ?? ''}\n${String(task).trim()}`;
export function tasksAtWork(members: readonly MemberView[] | undefined): string {
  if (members === undefined) return '';
  const known = atWork.get(members) ?? members.flatMap((one) => (one.working ? [one.task, ...(one.latest?.joins === true ? [one.latest.text] : [])].map((task) => taskOf(one.session, task)) : [])).join('\0');
  atWork.set(members, known);
  return known;
}
/** Members given tasks together, not all of them waited for: some may go on after the step, and after the turn. */
export const goesOn = (crew: readonly CallView[]): boolean => crew.some((call) => branchOf(call, undefined, false, false).state === 'given');
/** Whether one of them is still at what it was given there. `tasks`: `tasksAtWork`. */
export const stillAt = (crew: readonly CallView[], tasks: string): boolean => tasks !== '' && crew.some((call) => tasks.split('\0').includes(taskOf(call.result?.session, argsOf(call).task)));

/** Tasks given to members that were not waited for. */
export const notWaitedFor = (calls: readonly CallView[]): readonly CallView[] => calls.filter((call) => call.tool === 'member' && branchOf(call, undefined, false, false).state === 'given');

/** What a call that gave a task and did not wait comes back with (`session/crew.ts`). */
const GIVEN = /^Member (.+?) (?:is working on it|goes on with it|is told: it sees it before its next question); you are told when it ends\./;
/** In a turn, in order: a task given to a member, or its report, told by the program or as what another call came back with. */
const tellingsIn = ofTurn((turn): readonly { readonly of: string; readonly call?: string; readonly own?: boolean; readonly text: string }[] =>
  turn.items.flatMap((item) => {
    const texts = item.kind === 'work' ? item.calls.filter(({ tool }) => tool === 'member').map((call) => ({ call: call.id, own: !joined(call), text: textOfResult(call.result) })) : item.kind === 'words' && item.who === 'app' ? [{ text: item.parts.map((part) => (part.type === 'text' ? part.text : '')).join('') }] : [];
    return texts.flatMap(({ text, ...rest }) => {
      const given = 'call' in rest ? GIVEN.exec(text)?.[1] : undefined;
      if (given !== undefined) return [{ of: given, text, ...rest }];
      return REPORT.test(text) ? [{ of: /^Member (.+?): /.exec(text)![1]!, text, ...('own' in rest && rest.own ? { own: true } : {}) }] : [];
    });
  }),
);
const reports = new WeakMap<readonly TurnView[], Reports>();
/** The reports of members that were not waited for. Given more while it worked, one report is of all it was given; one that goes on by itself after a report has the last. */
export function reportsIn(turns: readonly TurnView[]): Reports {
  const known = reports.get(turns);
  if (known !== undefined) return known;
  const found = new Map<string, Report>();
  /** What each is at: the calls its next report is of. */
  const at = new Map<string, readonly string[]>();
  for (const { of, call, own, text } of turns.flatMap((turn) => tellingsIn(turn))) {
    const its = at.get(of) ?? [];
    if (call === undefined) {
      // Of a turn begun by a later call: those that have their own report keep it.
      const had = own === true ? its.filter((one) => found.has(one)) : [];
      for (const one of its) found.set(one, had.includes(one) ? { ...found.get(one)!, since: true } : { text, since: false });
      if (had.length > 0) at.set(of, its.filter((one) => !had.includes(one)));
      continue;
    }
    const over = its.filter((one) => found.has(one));
    for (const one of over) found.set(one, { ...found.get(one)!, since: true });
    at.set(of, [...its.filter((one) => !found.has(one)), call]);
  }
  reports.set(turns, found);
  return found;
}
/** How a member ended, by its report. */
export const endIn = ({ text }: Pick<Report, 'text'>): Pick<MemberView, 'ended' | 'left'> => {
  const ended = REPORT.exec(text)![1]! as NonNullable<MemberView['ended']>;
  const { left } = leftIn(text, ended);
  return { ended, ...(left === undefined || left === 'limit' ? {} : { left }) };
};

/** How a task stands where it was given: the member as it is while it is at that, and how that task ended once the member is at another. */
export const taskStands = (call: CallView, member: MemberView | undefined, told: Report | undefined): Partial<MemberView> | undefined => {
  if (told !== undefined && (member === undefined || told.since)) return endIn(told);
  const text = told?.text ?? textOfResult(call.result);
  return member !== undefined && !isAt(member, argsOf(call).task) && REPORT.test(text) ? endIn({ text }) : member;
};

/** How those of them that were not waited for ended since, by the call that gave the task; as one string, the same until another ends. */
export const endedSince = (members: readonly MemberView[] | undefined, given: readonly CallView[], told: Reports): string =>
  given
    .flatMap((call) => {
      const { state } = branchOf(call, memberOf(members, call), false, false, told.get(call.id));
      return state === 'failed' || state === 'stopped' || state === 'budget' || state === 'lost' ? [`${call.id}\n${state}`] : [];
    })
    .join('\0');
/** The same, to be looked up in. */
export type Ended = ReadonlyMap<string, BranchState>;
export const endedFrom = (since: string): Ended => new Map(since === '' ? [] : since.split('\0').map((one) => one.split('\n') as [string, BranchState]));

const isBack = (call: CallView): boolean => typeof argsOf(call).to === 'string' && argsOf(call).to !== '';
const crews = new WeakMap<readonly CallView[], ReadonlyMap<CallView, readonly CallView[]>>();
/** Tasks given one after another in a stretch of steps, by the first of each: they are drawn as branches. One sent back is not in the tree it was made in, or it would be counted twice. Words that join what a member is at are a step: its branch is where it was given that. */
export function crewsIn(calls: readonly CallView[]): ReadonlyMap<CallView, readonly CallView[]> {
  const known = crews.get(calls);
  if (known !== undefined) return known;
  const found = new Map<CallView, readonly CallView[]>();
  let run: CallView[] = [];
  const end = (): void => {
    if (run.length > 0) found.set(run[0]!, run);
    run = [];
  };
  for (const call of calls) {
    // Before the gate it is not known which it is.
    const given = call.tool === 'member' && !(isBack(call) && (call.gate === undefined || joined(call)));
    if (!given || (isBack(call) && run.some((one) => !isBack(one) || argsOf(one).to === argsOf(call).to))) end();
    if (given) run.push(call);
  }
  end();
  crews.set(calls, found);
  return found;
}
