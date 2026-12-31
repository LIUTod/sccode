/**
 * A session's members: agents its model makes for a task as the work
 * calls for them. There are no kinds of member: what it is for is the task it is given. A member is a session of its
 * own with the lead's hands (all but giving tasks), the lead's mode, stop and purse. What it did stays in its record,
 * so the lead can send it back to its work at any time, by its name: later in the turn, in a later one, or after
 * sccode has started again.
 */

import { existsSync, statSync } from 'node:fs';
import { isAbsolute, join, relative, resolve, sep } from 'node:path';

import { Allowed, endOf, inside, real, waitedFor } from '@sccode/hands';
import { telling, tellingLine } from '@sccode/hands/telling';
import { mends, type FailureKind, type Line, type Part, type TurnLeft, type TurnReason } from '@sccode/home/format';
import { listSessions, readRecord, sessionFolder, type Home } from '@sccode/home/store';
import type { Front, JobView, LetGo, Mover } from '@sccode/hands';
import type { Hand, HandResult, TurnEnd } from '@sccode/kernel';

import { LEFT_SAID } from './cutoff.ts';
import type { Session, SessionEvent } from './session.ts';
import type { Spoken } from './spoken.ts';
import { AT_WORK } from './words.ts';
import { cameOf, wordsOfResult, type Came } from './stepcounts.ts';
import { transcript, type CallView } from './transcript.ts';

/** What a member's session is opened with: a new one's, or (`id`) one that is there already. */
export interface MemberOpening {
  readonly id?: string;
  readonly project: string;
  readonly member: MemberOf;
  /** One of the models set up, by its name; the lead's when absent. */
  readonly model?: string;
  /** The lead's conversation up to a step of the turn running now. */
  readonly from?: { readonly session: string; readonly turn: number; readonly line: number };
}

/** Whose member a session is, and what it is told of the others. */
export interface MemberOf {
  readonly session: string;
  readonly call: string;
  readonly name: string;
  /** The members at work now besides this one: read once, as it begins. */
  readonly others?: () => readonly { readonly name: string; readonly task: string }[];
}

/** A step told in brief. */
export type BriefCall = CallView & { readonly came?: Came };

/** A member as a face shows it. */
export interface MemberView {
  readonly session: string;
  readonly name: string;
  /** The call that made it: one not named in it is known by this. */
  readonly call: string;
  /** What its last turn began with. */
  readonly task: string;
  /** What it was made for, where its last turn began with something else. */
  readonly first?: string;
  /** What was said to it last, after that: by whom, and whether it joined the turn it was at or began one. */
  readonly latest?: { readonly who: 'person' | 'lead'; readonly text: string; readonly joins: boolean };
  readonly working: boolean;
  /** Working, and waiting to begin: as many as this computer has room for are at work (`atonce.ts`). */
  readonly inLine?: true;
  /** A call of its lead's waits for it: the turn, which can be let go of (`background-step`), or a script. */
  readonly awaited?: true;
  /** How its last turn ended; absent while its first runs. */
  readonly ended?: TurnReason;
  /** With `ended: done`: what its last answer left undone. */
  readonly left?: TurnLeft;
  readonly steps: number;
  readonly tokens: number;
  /** Of those, what the service read again from its cache: the conversation so far, at each step. */
  readonly cached: number;
  /** Files its file tools changed, over all it did. */
  readonly edited: readonly string[];
  /** The model it works with, by its name in the settings. */
  readonly model?: string;
  /** The folder of the project it works in, when not the whole of it; by its whole path, one beside the project. */
  readonly folder?: string;
  /** When its last turn began, and when it ended: absent while it works. */
  readonly began?: string;
  readonly over?: string;
  /** The latest steps of its last turn, the newest last, in brief: what each was given cut short, and of its result no more than the numbers it comes to. */
  readonly lately: readonly BriefCall[];
  /** The first line of what it said at the end of its last turn; when it could not go on, why. */
  readonly last?: string;
  /** With `ended: failed`, when it was the model that could not answer: why. */
  readonly failure?: FailureKind;
}

export interface CrewSetup {
  readonly home: Home;
  /** The lead's session, project and record. */
  readonly id: string;
  readonly project: string;
  /** The folders beside it the lead works in now. */
  readonly folders?: () => readonly string[];
  /** The project lies on a server: what stands here for a folder the model names there, when there is one in the project; else why not. */
  readonly far?: (folder: string) => Promise<{ readonly path: string } | string>;
  readonly lines: () => readonly Line[];
  readonly now: () => Date;
  /** The models a member can be given. */
  readonly models: () => readonly { readonly name: string }[];
  readonly open: (opening: MemberOpening) => Session;
  /** `<connection> (<model>)` of a model set up, or of the one the lead uses now. */
  readonly label: (model?: string) => string | undefined;
  /** The end of a member's work that no call waits for: news for the lead. `call`: the one that last gave it work. */
  readonly tell: (news: string, wake: boolean, call: string) => void;
  /** Everything a member's session says as it works, for the faces. */
  readonly heard?: (member: string, event: SessionEvent) => void;
  /** How long a call waits for a member before it can be let go of for that alone. */
  readonly front: Front;
}

/** A member's record as it stands, and how it is with it now: whether it works, what was said to it and is not in its record yet, and why its record could not be written, when something is missing in it. */
export interface MemberNow {
  readonly lines: readonly Line[];
  readonly working: boolean;
  readonly model?: string;
  readonly spoken?: readonly Spoken[];
  readonly unsaved?: string;
}

export interface Crew {
  /** The model's hand: a task for a new member, or more for one it has. */
  readonly hand: Hand;
  /** From code: stop one, list them. */
  readonly library: readonly Hand[];
  /** The members' sessions open now. */
  sessions(): readonly Session[];
  /** Tokens members spent from a moment on (an ISO time; empty: ever), `to` another, both among them. */
  spentSince(at: string, to?: string): number;
  /** The same, by the member's session: those that spent any. */
  spentBy(at: string, to?: string): Readonly<Record<string, number>>;
  views(): readonly MemberView[];
  /** Every member's record, with the background commands of those open now. */
  records(): readonly { readonly session: string; readonly lines: readonly Line[]; readonly jobs?: readonly JobView[] }[];
  /** Undefined when it is not this session's. */
  look(member: string): MemberNow | undefined;
  /** The person speaks to a member: into the turn it is at, or a new one. The lead is told when it ends. */
  say(member: string, text: string, parts?: readonly Part[]): void | Promise<void>;
  /** They take words of theirs back that it has not read (`Session.unsay`). */
  unsay(member: string, at: string): ReturnType<Session['unsay']>;
  /** The wait of this call for a member, which goes on when it is let go of; undefined when it waits for none. */
  letGo(call: string): LetGo | undefined;
  /** The person lets go of it: the call comes back, the member goes on. False when it waits for none. */
  background(call: string): boolean;
  /** This member has the person asked something: until what this returns is called, that is not counted into the time a call waits for it. */
  hold(member: string): () => void;
  /** Whether one at work is to begin a turn of the lead's when it ends. */
  wakes(): boolean;
  /** How many begin one once they have ended, those among them that wait for a command of theirs; `stands`: whether the call that gave the work is part of the conversation. */
  awaited(stands: (call: string) => boolean): number;
  /** Of members whose end the lead was never told, sccode having stopped or been closed first: what became of each, and the call that gave its work. */
  untold(): readonly { readonly text: string; readonly call: string }[];
  /** Stops one member, or every one at work: one that waits for a command of its own does not go on when that ends. */
  stop(member?: string): void;
  /** The same for every one, and waits until they have stopped. */
  halt(): Promise<void>;
  close(): Promise<void>;
}

interface Member {
  readonly id: string;
  readonly name: string;
  readonly project: string;
  readonly call: string;
  /** The call that last gave it work. */
  given: string;
  /** What was said to it, as its record and its session have it. */
  words: Told;
  /** The model it was given: until it has answered, what there is to say of it. */
  readonly label?: string;
  /** Open while it works, and for as long as the lead's session when it was not waited for. */
  session?: Session;
  /** Being closed: until then its record is held, and it cannot be opened again. */
  leaving?: Promise<void>;
  /** Calls waiting for it. */
  waiting: number;
  stays: boolean;
  /** The lead's work, which no call waits for: its end begins a turn of the lead's. */
  wake: boolean;
  /** The lead was told that it goes on when a command of its ends: what comes of that begins one too. */
  goesOn: boolean;
  /** How its last turn ended, in words for the lead. */
  report?: { readonly end: TurnEnd; readonly text: string };
  /** As a face shows it, worked out once for as long as it is closed. */
  view?: MemberView;
}

/** What a call that does not wait comes back with, or one let go of: why it was, and how far the member is, follow. */
const GIVEN = /^Member .+ (?:is working on it|goes on with it|is told: it sees it before its next question); you are told when it ends\.(?: .+\.)?$/;
const NAME = /^[\p{L}\p{N}][\p{L}\p{N} ._-]{0,39}$/u;
/** Files named in a report; the rest are counted. */
const EDITED_SHOWN = 20;

const firstLine = (text: string): string => (text.trim().split('\n')[0] ?? '').slice(0, 200);
const tokensOf = (line: { readonly in?: number; readonly out?: number; readonly cacheRead?: number; readonly cacheWrite?: number; readonly before?: object }): number => (line.in ?? 0) + (line.out ?? 0) + (line.cacheRead ?? 0) + (line.cacheWrite ?? 0) + (line.before === undefined ? 0 : tokensOf(line.before));
/** How long a member worked, over the turns in these lines, one under way up to `now`; the time between them is not its. */
function worked(lines: readonly Line[], now: number): number {
  let sum = 0;
  let began: number | undefined;
  let seen = '';
  for (const line of lines) {
    // A turn cut off by a crash was over when it was last at work, not when its record was mended.
    if (!mends(line)) seen = line.at;
    if (line.kind === 'turn-start') began = Date.parse(line.at);
    else if (line.kind === 'turn-end' && began !== undefined) [sum, began] = [sum + Date.parse(seen) - began, undefined];
  }
  return began === undefined ? sum : sum + Math.max(0, now - began);
}
/** `4 min 12 s`; undefined for less than a second. */
function timeOf(ms: number): string | undefined {
  const all = Math.round(ms / 1000);
  const [hours, minutes, seconds] = [Math.floor(all / 3600), Math.floor(all / 60) % 60, all % 60];
  return all === 0 ? undefined : [hours === 0 ? '' : `${String(hours)} h`, minutes === 0 ? '' : `${String(minutes)} min`, seconds === 0 || hours > 0 ? '' : `${String(seconds)} s`].filter((part) => part !== '').join(' ');
}
const counted = (n: number, what: string): string => `${n.toLocaleString('en-US')} ${what}${n === 1 ? '' : 's'}`;
/** What a member spent; most of it is what every step reads again, which is not work done again. */
const spentOf = ({ tokens, cached }: { readonly tokens: number; readonly cached: number }): string => (cached === 0 ? counted(tokens, 'token') : `${counted(tokens - cached, 'new token')}, and ${cached.toLocaleString('en-US')} read again from the cache`);
const textOf = ({ text, parts = [] }: { readonly text?: string; readonly parts?: readonly Part[] }): string => (text ?? parts.flatMap((part) => (part.type === 'text' ? [part.text] : [])).join('\n')).trim();
const wordsOf = (line: Line | undefined): string => (line?.kind === 'said' ? textOf(line) : '');
const turnOf = (lines: readonly Line[]): number => ((last) => (last?.kind === 'turn-start' ? last.n : 1))(lines.findLast((line) => line.kind === 'turn-start'));
const stepsIn = (lines: readonly Line[]): number => lines.filter((line) => line.kind === 'call' && line.parent === undefined).length;
/** So many of its latest steps a face is told, several times a second. */
const LATELY = 3;
const BRIEF = 200;
type Told = Pick<MemberView, 'task' | 'first' | 'latest'>;
/** What a member was told: with what it was made, with what its last turn began, and what came last. `spoken`: not in its record yet. */
function toldIn(lines: readonly Line[], spoken: readonly Spoken[] = []): Told {
  let first: string | undefined;
  let task = '';
  let latest: Told['latest'];
  const say = (who: 'person' | 'lead', text: string, joins: boolean): void => {
    // Given the lead's conversation, its record begins with what the person said there.
    if (first === undefined && who !== 'lead') return;
    if (first !== undefined) latest = { who, text, joins };
    first ??= text;
    if (!joins) task = text;
  };
  let begins = true;
  for (const line of lines) {
    if (line.kind === 'turn-start') begins = line.by !== 'app';
    else if (line.kind === 'said' && (line.who === 'lead' || line.who === 'person')) {
      say(line.who, wordsOf(line), !begins);
      begins = false;
    }
  }
  for (const one of spoken) say(one.who, textOf(one), one.joins);
  return { task, ...(first === undefined || first === task ? {} : { first }), ...(latest === undefined ? {} : { latest }) };
}
/** A step without what it was given at length and what came back: enough to say what it is and how it stands. A long command is told from what it does on. */
function inBrief(call: CallView): BriefCall {
  const cut = (name: string, value: string): string => (name === 'command' && value.length > BRIEF ? telling(value) : value).slice(0, BRIEF);
  const args = Object.entries((call.args ?? {}) as Record<string, unknown>).flatMap(([name, value]) => (typeof value === 'string' ? [[name, cut(name, value)] as const] : ['number', 'boolean'].includes(typeof value) ? [[name, value] as const] : []));
  const { result, gate } = call;
  const came = result?.ok === true ? cameOf(call.tool, call.args, wordsOfResult(result)) : undefined;
  return {
    id: call.id,
    tool: call.tool,
    args: Object.fromEntries(args),
    ...(call.began === undefined ? {} : { began: call.began }),
    ...(gate === undefined ? {} : { gate: { allow: gate.allow, by: gate.by } }),
    ...(result === undefined ? {} : { result: { ok: result.ok, ...(result.stopped === true ? { stopped: true } : {}), ...(result.lost === true ? { lost: true } : {}), ...(result.ms === undefined ? {} : { ms: result.ms }) } }),
    ...(came === undefined ? {} : { came }),
    nested: call.nested.slice(-LATELY).map(inBrief),
  };
}
/** The commands a member's session has in the background now. */
const atWork = (session: Session): readonly JobView[] => session.jobList().filter((job) => job.ended === undefined);
/** Whether the end of one of them begins a turn of its. */
const waitsFor = (session: Session): boolean => atWork(session).some((job) => job.wake);
const refused = (text: string): HandResult => ({ ok: false, text: `Not given: ${text}` });

/** The model that answered last, as its record names it. */
const speaker = (lines: readonly Line[]): string | undefined => {
  const spoke = lines.findLast((line) => line.kind === 'said' && line.who === 'agent' && line.model !== undefined);
  return spoke?.kind === 'said' ? spoke.model : undefined;
};
/** The files its file tools changed, each once, as a face is to read them. */
const editedBy = (lines: readonly Line[], shown: (path: string) => string): string[] => [...new Set(lines.flatMap((line) => (line.kind === 'result' ? (line.changed ?? []).map((change) => shown(change.path)) : [])))];
/** A path as the lead of a project would write it: from the project, when it is inside. */
const within = (project: string) => (path: string): string => {
  const between = relative(project, path);
  return between === '' || between.startsWith('..') || isAbsolute(between) ? path : between.split(sep).join('/');
};

/** A member as a face shows it, from its record and what is known beside it. */
function memberView(lines: readonly Line[], its: Pick<MemberView, 'session' | 'name' | 'call' | 'working' | 'folder'> & { readonly words: Told } & { readonly inLine?: boolean; readonly awaited?: boolean; readonly label?: string; readonly edited: (lines: readonly Line[]) => string[] }): MemberView {
  const { working } = its;
  const last = lines.findLast((line) => line.kind === 'turn-end');
  const turn = lines.slice(Math.max(0, lines.findLastIndex((line) => line.kind === 'turn-start')));
  const began = turn[0]?.kind === 'turn-start' ? turn[0].at : undefined;
  const over = working || last === undefined ? undefined : last;
  const came = over === undefined ? '' : firstLine(wordsOf(turn.findLast((line) => line.kind === 'said' && line.who === 'agent')) || (over.kind === 'turn-end' ? (over.error ?? '') : ''));
  const model = (speaker(lines) ?? its.label)?.replace(/ \(.*$/, '');
  return {
    session: its.session,
    name: its.name,
    call: its.call,
    ...its.words,
    working,
    ...(working && its.inLine === true ? { inLine: true as const } : {}),
    ...(its.awaited === true ? { awaited: true as const } : {}),
    // One that is over and has no end in its record could not be written there.
    ...(!working && began !== undefined && !turn.some((line) => line.kind === 'turn-end') ? { ended: 'lost' as const } : last?.kind === 'turn-end' ? { ended: last.reason, ...(working || last.left === undefined ? {} : { left: last.left }) } : {}),
    steps: stepsIn(lines),
    tokens: lines.reduce((sum, line) => sum + (line.kind === 'model' ? tokensOf(line) : 0), 0),
    cached: lines.reduce((sum, line) => sum + (line.kind === 'model' ? (line.cacheRead ?? 0) + (line.before?.cacheRead ?? 0) : 0), 0),
    edited: its.edited(lines),
    ...(model === undefined ? {} : { model }),
    ...(its.folder === undefined ? {} : { folder: its.folder }),
    ...(began === undefined ? {} : { began }),
    ...(over === undefined ? {} : { over: over.at }),
    lately: transcript(turn).turns.at(-1)?.items.flatMap((item) => (item.kind === 'work' ? item.calls : [])).slice(-LATELY).map(inBrief) ?? [],
    ...(came === '' ? {} : { last: came }),
    ...(over?.kind === 'turn-end' && over.failure !== undefined ? { failure: over.failure } : {}),
  };
}

/** The members of a session that is not open, from its record and theirs: none is at work. */
export function membersIn(project: string, records: readonly { readonly session: string; readonly lines: readonly Line[] }[]): readonly { readonly view: MemberView; readonly lines: readonly Line[] }[] {
  const shown = within(project);
  return records.flatMap(({ session, lines }, n) => {
    const head = lines[0];
    if (head?.kind !== 'session' || !head.parent) return [];
    const folder = shown(head.project);
    return [{ lines, view: memberView(lines, { session, name: head.parent.name ?? `m${String(n + 1)}`, call: head.parent.call, words: toldIn(lines), working: false, ...(folder === head.project ? {} : { folder }), edited: (its) => editedBy(its, shown) }) }];
  });
}

export function openCrew(setup: CrewSetup): Crew {
  const { home, id: lead, project } = setup;

  /** A path as the lead would write it. */
  const shown = within(project);
  const editedIn = (lines: readonly Line[]): string[] => editedBy(lines, shown);

  const record = (id: string): readonly Line[] => readRecord(sessionFolder(home, id)).lines;
  /** The session a call gave its task to, when the call's result does not say (sccode stopped before it ended). */
  const bornOf = (call: string, at: string): string | undefined => {
    const from = at.replace(/[-:]/g, '').replace(/\.\d{3}/, '');
    return listSessions(home).find((id) => {
      if (id < from) return false;
      const head = record(id)[0];
      return head?.kind === 'session' && head.parent?.session === lead && head.parent.call === call;
    });
  };

  let read: Map<string, Member> | undefined;
  /** Every member this session gave a task, in order: those in its record, read once, and those since. */
  const members = (): Map<string, Member> => {
    if (read !== undefined) return read;
    const found = new Map<string, Member>();
    read = found;
    const lines = setup.lines();
    const calls = new Map(lines.flatMap((line) => (line.kind === 'call' && line.tool === 'member' ? [[line.id, line] as const] : [])));
    // Which they are is in the results, and those are written as each ends: they stand by when they were given their work, as while they were made.
    const given = [...calls.keys()];
    const results = lines.flatMap((line) => (line.kind === 'result' && calls.has(line.call) ? [line] : [])).sort((a, b) => given.indexOf(a.call) - given.indexOf(b.call));
    for (const line of results) {
      const call = calls.get(line.call)!;
      const id = line.session ?? (line.lost === true ? bornOf(call.id, call.at) : undefined);
      if (id === undefined || found.has(id)) continue;
      const its = record(id);
      const head = its[0];
      if (head?.kind !== 'session') continue;
      found.set(id, { id, name: head.parent?.name ?? freeName(found), project: head.project, call: call.id, given: call.id, words: toldIn(its), waiting: 0, stays: false, wake: false, goesOn: false });
    }
    return found;
  };
  const freeName = (taken: ReadonlyMap<string, Member>): string => {
    const names = new Set([...taken.values()].map((one) => one.name));
    let n = taken.size + 1;
    while (names.has(`m${String(n)}`)) n += 1;
    return `m${String(n)}`;
  };
  const named = (name: unknown): Member | undefined => [...members().values()].find((one) => one.name === name || one.id === name);
  const noSuch = (name: unknown): string => {
    const names = [...members().values()].map((one) => one.name);
    return `there is no member ${String(name)}. ${names.length === 0 ? 'This session has given no tasks to members.' : `Members of this session: ${names.join(', ')}.`}`;
  };

  /** What members closed now spent, question by question, read once from their records. */
  const closedSpending = new Map<string, readonly { readonly at: string; readonly tokens: number }[]>();
  const spendingOf = (lines: readonly Line[]): { at: string; tokens: number }[] => lines.flatMap((line) => (line.kind === 'model' ? [{ at: line.at, tokens: tokensOf(line) }] : []));

  /** Its last turn in words: how it ended, how many steps, the files it edited, its last answer. */
  const reportOf = (member: Member, lines: readonly Line[], end: TurnEnd): string => {
    const turn = lines.slice(lines.findLastIndex((line) => line.kind === 'turn-start'));
    const steps = stepsIn(turn);
    // As the turn left them: one it made for itself and removed again is nothing to look at.
    const made = new Set<string>();
    const paths = new Set<string>();
    const gone = new Set<string>();
    for (const change of turn.flatMap((line) => (line.kind === 'result' ? (line.changed ?? []) : []))) {
      if (!paths.has(change.path) && change.before === undefined) made.add(change.path);
      paths.add(change.path);
      if (change.after === undefined) gone.add(change.path);
      else gone.delete(change.path);
    }
    // On a server, as the file tools left it.
    const isThere = (path: string): boolean => (setup.far === undefined ? existsSync(path) : !gone.has(path));
    const edited = [...paths].flatMap((path) => (isThere(path) ? [shown(path)] : made.has(path) ? [] : [`${shown(path)} (gone now)`]));
    const files = edited.length === 0 ? '' : ` It edited ${edited.slice(0, EDITED_SHOWN).join(', ')}${edited.length > EDITED_SHOWN ? ` and ${String(edited.length - EDITED_SHOWN)} more` : ''}.`;
    // One cut off with sccode was ended in its record when that was next opened: no time to tell.
    const time = end.reason === 'lost' ? undefined : timeOf(worked(turn, setup.now().getTime()));
    const head = `Member ${member.name}: ${end.reason}${end.error === undefined ? '' : ` (${end.error})`}, ${counted(steps, 'step')}.${time === undefined ? '' : ` It took ${time}.`}${files}`;
    // All since its last step, for it may have been asked on, its answer cut off or taken for none (`kernel/turn.ts`). What
    // it said before that step is no answer: a member may end without a word.
    const acted = turn.findLastIndex((line) => line.kind === 'call' && line.parent === undefined);
    const answer = turn.slice(acted + 1).flatMap((line) => (line.kind === 'said' && line.who === 'agent' && line.handoff !== true ? [wordsOf(line)] : [])).filter((words) => words !== '').join('\n\n');
    const before = answer === '' ? wordsOf(turn.findLast((line) => line.kind === 'said' && line.who === 'agent')) : '';
    const none = answer === '' && end.reason === 'done' ? ` It wrote no last answer${before === '' ? '' : '; what follows is what it said on the way'}.` : end.left === undefined || end.left === 'empty' ? '' : ` Its last answer ${LEFT_SAID[end.left]}.`;
    const left = member.session === undefined ? [] : atWork(member.session);
    const then = left.some((job) => job.wake) && end.reason !== 'stopped' ? ' It goes on when that ends, and you are told.' : '';
    const runs = left.length === 0 ? '' : ` Still running in its background: ${left.map((job) => `${job.id} (${tellingLine(job.command).slice(0, 80)})`).join(', ')}.${then}`;
    const words = answer === '' ? before : answer;
    return `${head}${none}${runs}${words === '' ? '' : `\n\n${words}`}`;
  };

  let closing = false;
  /** Calls that wait for a member now. */
  const waits = new Map<string, { readonly member: Member; readonly clock: Allowed; readonly letGo: () => LetGo | undefined }>();
  /** What members have the person asked now, each with how the clocks that stand still for it go on. */
  const asked = new Set<{ readonly member: string; readonly goOn: (() => void)[] }>();
  /** Closed once no call waits for it, it works on nothing, no command of its runs and no words wait to be said to it, unless it stays: its record is what it goes on from. */
  const settle = async (member: Member): Promise<void> => {
    const { session } = member;
    if (closing || session === undefined || member.stays || member.waiting > 0 || session.running || atWork(session).length > 0 || session.later().length > 0) return;
    delete member.session;
    closedSpending.set(member.id, spendingOf(session.lines()));
    member.leaving = session.close().finally(() => delete member.leaving);
    await member.leaving;
  };
  const listen = (member: Member, session: Session): void => {
    member.session = session;
    delete member.view;
    closedSpending.delete(member.id);
    session.on((event) => {
      setup.heard?.(member.id, event);
      if (event.kind === 'spoken') member.words = toldIn(session.lines(), event.spoken);
      // The last of its commands has ended: when that begins no turn, there is nothing left to stay open for.
      if (event.kind === 'jobs' && event.running === 0 && !closing) setTimeout(() => void settle(member), 0);
      // The lead was told that it goes on when this ends. It does not when the person ended it, and no report of a turn says so.
      if (event.kind === 'job' && event.job.wake && event.job.ended !== undefined && member.goesOn && !session.running && !waitsFor(session) && !closing) {
        member.goesOn = false;
        const { job } = event;
        setup.tell(`Member ${member.name} did not go on: ${job.id} ${endOf(job)}: ${tellingLine(job.command).slice(0, 200)}`, false, member.given);
      }
      if (event.kind !== 'turn' || event.running || event.end === undefined || closing) return;
      const { end } = event;
      const report = reportOf(member, session.lines(), end);
      member.report = { end, text: report };
      // Once what follows the turn is known. A call that waits has the report as its result; otherwise it is news, and
      // begins a turn when the lead gave the task and has ended its own: it has nothing to wait with, and no one else
      // would tell it. Stopped, someone knows. Words that came as the turn ended have begun the next: a call that gave
      // them waits for that one, so this report is news, and it is the last turn's end that begins one.
      queueMicrotask(() => {
        if (closing) return;
        const next = session.running;
        // What it waits for itself ends later, and that is what the lead waits for then: not what the person asked of it meanwhile.
        const waits = end.reason !== 'stopped' && waitsFor(session);
        const turn = session.lines().findLast((line) => line.kind === 'turn-start');
        const due = member.wake || (member.goesOn && !(waits && turn?.kind === 'turn-start' && turn.by === 'person'));
        if (next || member.waiting === 0) setup.tell(report, due && !next && end.reason !== 'stopped', member.given);
        if (!next) [member.wake, member.goesOn] = [false, waits];
      });
      setTimeout(() => void settle(member), 0);
    });
  };
  const others = (id: string) => (): { name: string; task: string }[] => [...members().values()].flatMap((one) => (one.id !== id && one.session?.running === true ? [{ name: one.name, task: firstLine(one.words.first ?? one.words.task).slice(0, 80) }] : []));

  /** Its session, opened again when it is closed: with the model it last worked with, if that is still set up. */
  const awake = (member: Member): Session => {
    if (member.session === undefined) {
      const last = speaker(record(member.id))?.replace(/ \(.*$/, '');
      const model = setup.models().find((one) => one.name === last)?.name;
      listen(member, setup.open({ id: member.id, project: member.project, member: { session: lead, call: member.call, name: member.name, others: others(member.id) }, ...(model === undefined ? {} : { model }) }));
    }
    return member.session!;
  };

  /** A folder inside this project, or a folder beside it, as a member's project; or why not. Never one outside: this session may not write there either. */
  const folderFor = async (folder: unknown): Promise<{ readonly path: string } | string> => {
    if (typeof folder !== 'string' || folder === '') return { path: project };
    if (setup.far !== undefined) return setup.far(folder);
    const asked = resolve(project, folder);
    if (!existsSync(asked) || !statSync(asked).isDirectory()) return `there is no folder ${asked}.`;
    // As the system names both: one folder may be written in several ways (another case, a short name on Windows).
    return [real(project), ...(setup.folders?.() ?? [])].some((one) => inside(real(asked), one)) ? { path: asked } : `${asked} is not inside this project (${project}).`;
  };

  const hand: Hand = {
    name: 'member',
    description:
      'Give a task to a member: another agent in this project with most of your tools, which works separately and returns its last answer, or a question for you, and the files it edited. Tasks given in one step run in parallel. ' +
      'It is given the project, its instructions and the task, not this conversation. It keeps its own history: name it in `to`, now or later, to answer it, have its work changed or give it more.',
    parameters: {
      type: 'object',
      properties: {
        task: { type: 'string', description: 'What to do, with any information that is not in a file: it can read the files you can. With to: the next task.' },
        name: { type: 'string', description: 'A short name for a new one.' },
        to: { type: 'string', description: 'A member given a task before; one at work hears you before its next step.' },
        wait: { type: 'boolean', description: 'false: carry on, or end your turn; you are told when it ends. Meanwhile you can send it words (to), read its work or stop it.' },
        model: { type: 'string', description: 'One named under Where you are, instead of the one in use now.' },
        conversation: { type: 'boolean', description: 'true: it has this conversation so far too.' },
        folder: { type: 'string', description: 'A folder inside this project to work in as its own (a git worktree, say); paths in the task start there.' },
      },
      required: ['task'],
      additionalProperties: false,
    },
    concurrent: true,
    async run(raw, ctx): Promise<HandResult> {
      const args = raw as { readonly [name: string]: unknown };
      const { task, to } = args;
      if (typeof task !== 'string' || task.trim() === '') return { ok: false, text: 'Give the task.' };
      const given = (name: string): boolean => args[name] !== undefined && args[name] !== '' && args[name] !== false;
      let member: Member;
      if (given('to')) {
        if (['name', 'model', 'conversation', 'folder'].some(given)) return refused('to goes on with a member as it is; name, model, conversation and folder are for a new one.');
        const known = named(to);
        if (known === undefined) return refused(noSuch(to));
        member = known;
      } else {
        const name = given('name') ? String(args['name']).trim() : freeName(members());
        if (!NAME.test(name)) return refused('a name is up to 40 letters, digits, spaces, dots, dashes or underscores.');
        if (named(name) !== undefined) return refused(`there is already a member ${name}; to give it more, name it in to.`);
        const folder = await folderFor(args['folder']);
        if (typeof folder === 'string') return refused(folder);
        const model = given('model') ? String(args['model']) : undefined;
        if (model !== undefined && !setup.models().some((one) => one.name === model)) {
          return { ok: false, text: `There is no model "${model}" set up; there are: ${setup.models().map((one) => one.name).join(', ') || 'none but the one in use'}.` };
        }
        // Given this conversation: a fork of this session, up to the step that gives the task.
        let from: MemberOpening['from'];
        if (args['conversation'] === true) {
          const lines = setup.lines();
          const called = lines.find((line) => line.kind === 'call' && line.id === ctx.call);
          const turn = lines.findLast((line) => line.kind === 'turn-start');
          const step = called === undefined ? undefined : lines.findLast((line) => line.kind === 'model' && line.line < called.line);
          if (turn?.kind === 'turn-start' && step !== undefined) from = { session: lead, turn: turn.n, line: step.line };
        }
        // Its id is known once it is open; what it is told of the others is read later, when it begins.
        let id = '';
        const session = setup.open({ project: folder.path, member: { session: lead, call: ctx.call, name, others: () => others(id)() }, ...(model === undefined ? {} : { model }), ...(from === undefined ? {} : { from }) });
        id = session.id;
        const label = setup.label(model);
        member = { id, name, project: folder.path, call: ctx.call, given: ctx.call, words: { task }, ...(label === undefined ? {} : { label }), waiting: 0, stays: false, wake: false, goesOn: false };
        members().set(id, member);
        listen(member, session);
      }
      // Nothing to ask; the record says from here on that it began (`home/store/records.ts`).
      await ctx.gate({ allow: true, by: 'rule', rule: member.session?.running === true && given('to') ? AT_WORK : 'own-member' });
      while (member.leaving !== undefined) await member.leaving;
      // Stopped meanwhile: work given now would go on after the stop.
      if (ctx.signal.aborted) return { ok: false, text: 'Not given: stopped.', session: member.id };
      const session = awake(member);
      const was = session.running;
      member.given = ctx.call;

      if (args['wait'] === false) {
        // Not waited for: it stays open until this session closes, so what it left running goes on.
        member.stays = true;
        member.wake = true;
        void session.send(task);
        const does = was ? `is told: it sees it before its next question` : given('to') ? 'goes on with it' : 'is working on it';
        return { ok: true, text: `Member ${member.name} ${does}; you are told when it ends.`, session: member.id };
      }
      const stop = (): void => session.stop();
      ctx.signal.addEventListener('abort', stop, { once: true });
      member.waiting += 1;
      const clock = new Allowed(setup.front.ms, setup.front.over);
      for (const one of asked) if (one.member === member.name) one.goOn.push(clock.hold());
      try {
        let gone: Mover | undefined;
        const began = performance.now();
        // One that has just ended is not let go of: the call has what it came to.
        const letGo = new Promise<void>((done) => waits.set(ctx.call, { member, clock, letGo: () => (session.running ? { began, over: clock.over, go: (by) => done(void (gone = by)) } : undefined) }));
        const work = session.send(task);
        await Promise.race([work, letGo]);
        if (gone !== undefined && session.running) {
          // From here on it is as one not waited for.
          [member.stays, member.wake] = [true, true];
          const turn = session.lines().slice(session.lines().findLastIndex((line) => line.kind === 'turn-start'));
          const time = timeOf(worked(turn, setup.now().getTime()));
          const after = `after ${String(Math.round((performance.now() - began) / 1000))} s`;
          const why = gone === 'person' ? `The person moved it to the background ${after}.` : `Still at work ${after}, it goes on in the background.`;
          return { ok: true, text: `Member ${member.name} is working on it; you are told when it ends. ${why} So far: ${counted(stepsIn(turn), 'step')}${time === undefined ? '' : ` in ${time}`}.`, session: member.id };
        }
        const end = await work;
        return { ok: end.reason === 'done', text: member.report?.text ?? reportOf(member, session.lines(), end), session: member.id };
      } finally {
        waits.delete(ctx.call);
        clock.end();
        ctx.signal.removeEventListener('abort', stop);
        member.waiting -= 1;
        await settle(member);
      }
    },
  };

  const linesOf = (member: Member): readonly Line[] => member.session?.lines() ?? record(member.id);
  const views = (): MemberView[] =>
    [...members().values()].map((member) => {
      if (member.view !== undefined) return member.view;
      const folder = shown(member.project);
      const view = memberView(linesOf(member), {
        session: member.id,
        name: member.name,
        call: member.call,
        words: member.words,
        working: member.session?.running === true,
        inLine: member.session?.inLine === true,
        awaited: [...waits.values()].some((one) => one.member === member && one.letGo() !== undefined),
        ...(member.label === undefined ? {} : { label: member.label }),
        ...(folder === member.project && !(setup.folders?.() ?? []).some((one) => inside(real(folder), one)) ? {} : { folder }),
        edited: editedIn,
      });
      if (member.session === undefined) member.view = view;
      return view;
    });

  const library: Hand[] = [
    {
      name: 'member.stop',
      description: 'Stop a member at work. It stays, and member with to sets it going again.',
      parameters: { type: 'object', properties: { member: { type: 'string', description: 'Its name.' } }, required: ['member'], additionalProperties: false },
      concurrent: false,
      async run(raw): Promise<HandResult> {
        const which = (raw as { member?: unknown }).member;
        const member = named(which);
        if (member === undefined) return { ok: false, text: `Not stopped: ${noSuch(which)}` };
        if (member.session?.running !== true) return { ok: true, text: `Member ${member.name} is not working.` };
        member.session.stop();
        return { ok: true, text: `Stopping member ${member.name}; you are told when it has stopped.` };
      },
    },
    {
      name: 'member.list',
      description: 'The members this session has given tasks: each with whether it works, its steps, time and tokens so far, the session and turn it is at or ended (recall reads what it did in it, one under way too), its task, and what it was told last.',
      parameters: { type: 'object', properties: {}, additionalProperties: false },
      concurrent: true,
      async run(): Promise<HandResult> {
        const all = views();
        if (all.length === 0) return { ok: true, text: 'This session has given no tasks to members.' };
        const now = setup.now().getTime();
        const said = all.map((one) => {
          const time = timeOf(worked(linesOf(named(one.session)!), now));
          const standing = one.inLine === true ? 'waiting for a place among the members at work' : one.working ? 'working' : one.ended === undefined ? 'not started' : `ended (${one.ended})`;
          return [one.name, standing, `${counted(one.steps, 'step')}${time === undefined ? '' : ` in ${time}`}`, spentOf(one), `session ${one.session}, turn ${String(turnOf(linesOf(named(one.session)!)))}`, firstLine(one.first ?? one.task), ...(one.latest === undefined ? [] : [`told since: ${firstLine(one.latest.text)}`])].join(' · ');
        });
        return { ok: true, text: said.join('\n') };
      },
    },
  ];

  const spentBy = (at: string, to?: string): Record<string, number> => {
    const all: Record<string, number> = {};
    for (const member of members().values()) {
      let spending = member.session === undefined ? closedSpending.get(member.id) : spendingOf(member.session.lines());
      if (spending === undefined) {
        spending = spendingOf(existsSync(join(sessionFolder(home, member.id).records)) ? record(member.id) : []);
        closedSpending.set(member.id, spending);
      }
      const sum = spending.reduce((total, one) => (one.at >= at && (to === undefined || one.at <= to) ? total + one.tokens : total), 0);
      if (sum > 0) all[member.id] = sum;
    }
    return all;
  };

  return {
    hand,
    library,
    sessions: () => (read === undefined ? [] : [...read.values()].flatMap((one) => (one.session === undefined ? [] : [one.session]))),
    spentSince: (at, to) => Object.values(spentBy(at, to)).reduce((sum, one) => sum + one, 0),
    spentBy,
    views,
    records: () => [...members().values()].map((member) => ({ session: member.id, lines: linesOf(member), ...(member.session === undefined ? {} : { jobs: member.session.jobList() }) })),
    look(id) {
      const member = members().get(id);
      if (member === undefined) return undefined;
      const lines = linesOf(member);
      const model = speaker(lines);
      const spoken = member.session?.spoken() ?? [];
      const unsaved = member.session?.unsaved();
      return { lines, working: member.session?.running === true, ...(model === undefined ? {} : { model }), ...(spoken.length === 0 ? {} : { spoken }), ...(unsaved === undefined ? {} : { unsaved }) };
    },
    say(id, text, parts) {
      const member = members().get(id);
      if (member === undefined) throw new Error(noSuch(id));
      const speak = (): void => {
        if (closing) throw new Error('this session is being closed');
        void awake(member).send(text, parts, 'person');
      };
      return member.leaving === undefined ? speak() : member.leaving.then(speak);
    },
    unsay(id, at) {
      const member = members().get(id);
      const back = member?.session?.unsay(at);
      return back;
    },
    letGo: (call) => waits.get(call)?.letGo(),
    background(call) {
      const its = waits.get(call)?.letGo();
      its?.go('person');
      return its !== undefined;
    },
    hold(name) {
      const one = { member: name, goOn: [...waits.values()].flatMap(({ member, clock }) => (member.name === name ? [clock.hold()] : [])) };
      asked.add(one);
      return () => {
        asked.delete(one);
        for (const goOn of one.goOn) goOn();
      };
    },
    wakes: () => read !== undefined && [...read.values()].some((one) => (one.wake || one.goesOn) && one.session !== undefined && (one.session.running || (one.session.awaits() !== undefined && atWork(one.session).some(waitedFor)))),
    awaited: (stands) => [...(read?.values() ?? [])].filter((one) => (one.wake || one.goesOn) && one.session !== undefined && (one.session.running || one.session.awaits() !== undefined) && stands(one.given)).length,
    untold() {
      const lines = setup.lines();
      const calls = new Set(lines.flatMap((line) => (line.kind === 'call' && line.tool === 'member' ? [line.id] : [])));
      /** The last call of each that came back before its work was done, or never. */
      const waits = new Map<string, { readonly call: string; readonly line: number }>();
      for (const line of lines) {
        if (line.kind !== 'result' || !calls.has(line.call) || !(line.lost === true || GIVEN.test(line.text ?? ''))) continue;
        const id = line.session ?? [...members().values()].find((one) => one.call === line.call)?.id;
        if (id !== undefined) waits.set(id, { call: line.call, line: line.line });
      }
      return [...waits].flatMap(([id, { call, line }]) => {
        const member = members().get(id);
        // Told by the program, or by what a later call given to it came back with.
        const told = member !== undefined && lines.some((later) => later.line > line && (later.kind === 'said' ? later.who === 'app' && later.text?.includes(`Member ${member.name}: `) === true : later.kind === 'result' && calls.has(later.call) && later.text?.startsWith(`Member ${member.name}: `) === true));
        if (member === undefined || told) return [];
        const its = record(id);
        const over = its.findLast((one) => one.kind === 'turn-start' || one.kind === 'turn-end');
        if (over === undefined) return [];
        const cut = over.kind === 'turn-start' || over.reason === 'lost' || (over.reason === 'stopped' && over.by === 'app');
        const text = cut ? reportOf(member, its, { reason: 'lost', error: 'sccode stopped while it worked' }) : over.kind === 'turn-end' ? reportOf(member, its, { reason: over.reason, ...(over.error === undefined ? {} : { error: over.error }) }) : '';
        return [{ text: cut ? `${text}\n\nIt keeps all it did: given more in \`to\`, it goes on from there.` : text, call }];
      });
    },
    stop(id) {
      for (const one of this.sessions()) if ((one.running || waitsFor(one)) && (id === undefined || one.id === id)) one.stop();
    },
    async halt() {
      const all = this.sessions();
      for (const one of all) if (!one.running && waitsFor(one)) one.stop();
      await Promise.all(all.filter((one) => one.running).map((one) => one.halt()));
    },
    async close() {
      closing = true;
      for (const one of this.sessions()) await one.close();
      await Promise.allSettled([...(read?.values() ?? [])].map((one) => one.leaving));
    },
  };
}
