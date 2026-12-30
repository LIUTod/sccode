/**
 * How one step reads: how it stands, the word its result comes down to, how long it took,
 * and its result in parts a page can show. The hands word their results for the model, in English, with notes in
 * brackets after what a command printed (`hands/output.ts`); here the notes are taken off and said in the window's
 * words, and the output is left as it was. Pure: tested on the hands' own wording.
 */

import { changedIn, foundIn, pageIn, placesIn, readIn, wordsOfResult } from '@sccode/session/stepcounts';
import type { MemberView } from '@sccode/session/protocol';
import type { CallView } from '@sccode/session/transcript';
import { goingWords, kindOfStep, longWords, meant, tellingLine } from '@sccode/session/words';

import { within } from './changed.ts';
import { t } from './i18n.ts';
import { tokens } from './meters.ts';
import { getPrefs } from './prefs.ts';

export type StepState = 'running' | 'waiting' | 'done' | 'failed' | 'stopped' | 'refused' | 'lost';

/** `live`: its turn is under way; `asking`: the session waits for a yes of the person's. */
export function stateOf(call: CallView, live: boolean, asking = false): StepState {
  const { gate, result } = call;
  if (result === undefined) return !live ? 'lost' : asking && gate === undefined ? 'waiting' : 'running';
  if (gate?.allow === false) return 'refused';
  if (result.lost === true) return 'lost';
  if (result.stopped === true) return 'stopped';
  return result.ok ? 'done' : 'failed';
}

/**
 * A command that only calls one entry of the library, as that entry's call: what was asked, and what came back. Under
 * its own name: it is stopped, and its output followed, as the command it is. While it is under way it waits for a yes
 * of its own: that the command was let through says nothing of it.
 */
export function seenAs(call: CallView): CallView {
  const inner = meant(call);
  const one = inner[0];
  if (inner.length !== 1 || one === undefined || one === call) return call;
  const result = one.result ?? call.result;
  const gate = one.gate ?? (result === undefined && call.nested.length > 0 ? undefined : call.gate);
  return { ...one, id: call.id, ...(call.began === undefined ? {} : { began: call.began }), ...(gate === undefined ? {} : { gate }), ...(result === undefined ? {} : { result }) };
}

/** A call while the model still writes it: what it is going to be, and the file it names. */
export function writingWords({ tool, path }: { readonly tool: string; readonly path?: string }, project: string): { readonly verb: string; readonly object: string } {
  const file = path === undefined ? '' : within(path, project);
  switch (tool) {
    case 'write':
      return file === '' ? { verb: t('正在编写文件'), object: '' } : { verb: t('正在编写'), object: file };
    case 'edit':
      return { verb: t('正在编写修改'), object: file };
    case 'shell':
      return { verb: t('正在编写命令'), object: '' };
    case 'python':
      return { verb: t('正在编写 Python 代码'), object: '' };
    case 'member':
      return { verb: t('正在编写成员任务'), object: '' };
    default:
      return { verb: t('正在准备下一步'), object: file };
  }
}

/** A result's words, its pictures left out. */
export const textOfResult = (result: CallView['result']): string => wordsOfResult(result);

export const picturesOf = (call: CallView): string[] => (call.result?.parts ?? []).flatMap((part) => (part.type === 'image' ? [part.path] : []));

/** What a command or a piece of Python printed, and how it ended. */
export interface Printed {
  /** What it printed; for a long one, the start and the end the result holds. */
  readonly output: string;
  /** Characters left out between them. */
  readonly between?: number;
  readonly code?: number;
  readonly signal?: string;
  /** Ran past its time, in seconds. */
  readonly timedOut?: number;
  /** The background command it became, or began as. */
  readonly job?: string;
  /** It could not be started: why. */
  readonly notRun?: string;
  /** The connection to the server it was for: `ran`: it broke while the command ran; else there was none. */
  readonly broke?: { readonly server: string; readonly ran: boolean };
}

const MIDDLE = /\n\n\[… (\d+) characters in between; [^\n]* …\]\n\n/;
/** A note the hands add on a line of its own after the output. */
const NOTE = /(?:^|\n)\(([^\n]+)\)$/;

export function printedOf(call: CallView): Printed {
  let output = textOfResult(call.result);
  const found: { code?: number; signal?: string; timedOut?: number; job?: string; notRun?: string; broke?: NonNullable<Printed['broke']> } = {};
  const began = /^Running in the background as job ([\w.-]+)\. /.exec(output);
  if (began !== null) return { output: '', job: began[1]! };
  for (;;) {
    const note = NOTE.exec(output);
    if (note === null) break;
    const words = note[1]!;
    const code = /^exit code (\d+)$/.exec(words);
    const signal = /^ended by (\w+)$/.exec(words);
    const time = /^(?:stopped|interrupted) after (\d+) s: it ran past its time/.exec(words);
    const job = /goes on(?: in the background)? as job ([\w.-]+)[,;]/.exec(words);
    const start = /^could not run: (.*)$/.exec(words) ?? /^Python could not start: (.*)$/.exec(words);
    const broke = /^(?:not run: (\S+) could not be reached|the connection to (\S+) broke while it ran: .*)$/.exec(words);
    if (broke !== null) found.broke = { server: broke[1] ?? broke[2]!, ran: broke[1] === undefined };
    else if (code !== null) found.code = Number(code[1]);
    else if (signal !== null) found.signal = signal[1]!;
    else if (time !== null) found.timedOut = Number(time[1]);
    else if (job !== null) found.job = job[1]!;
    else if (start !== null) found.notRun = start[1]!;
    else if (!/^(?:no output$|stopped\b|The person stopped this step|the shell exited; |Python (?:ended|started again)|it did not stop when interrupted|.*variables are gone)/.test(words)) break;
    output = output.slice(0, note.index);
  }
  const middle = MIDDLE.exec(output);
  return { output, ...(middle === null ? {} : { between: Number(middle[1]) }), ...found };
}

const args = (call: CallView): Record<string, unknown> => (typeof call.args === 'object' && call.args !== null ? (call.args as Record<string, unknown>) : {});

/** So long a command has room in its row. Where the row says all of it, it is not repeated under it. */
const SAID_WHOLE = 60;
export const wholeInRow = (command: string): boolean => command.length <= SAID_WHOLE && tellingLine(command) === command.trim();

/** Lines added and taken away, as far as the call itself says; nothing for a file replaced (its change says). */
export const countsOf = (call: CallView): { readonly added: number; readonly removed: number } | undefined => (call.result?.ok !== true ? undefined : changedIn(kindOfStep(call), args(call), textOfResult(call.result)));

/** How long it took: `1.2 秒`, `12 秒`, then `1 分 24 秒`. */
export function tookOf(ms: number): string {
  if (ms < 9950) return t('{n} 秒', { n: (Math.max(ms, 0) / 1000).toFixed(1) });
  return longWords(ms, getPrefs().language);
}

/** Calls quicker than this show no time: it would be noise on every row. */
export const TIMED_MS = 1000;

export interface Hit {
  readonly session: string;
  readonly turn: number;
  readonly date: string;
  /** Whose session, when it was said. */
  readonly about: string;
  readonly who: string;
  readonly words: string;
}

/** What a search of the records found, as its result words it (`session/recall.ts`). */
export function hitsOf(call: CallView): Hit[] {
  const text = textOfResult(call.result);
  const hits: Hit[] = [];
  for (const found of text.matchAll(/^([\w-]+)#(\d+) · (\d{4}-\d\d-\d\d)((?: · [^\n]*)?)\n {2}(person|agent|lead|app|tool): ([^\n]*)/gm)) {
    hits.push({ session: found[1]!, turn: Number(found[2]), date: found[3]!, about: /in the session "(.*)"$/.exec(found[4]!)?.[1] ?? '', who: found[5]!, words: found[6]! });
  }
  return hits;
}

/** The notes a search found: the lines under the name of a file of notes, each a note or a line the person wrote. */
export function notesFound(call: CallView): { readonly date?: string; readonly kind?: string; readonly words: string }[] {
  const found: { date?: string; kind?: string; words: string }[] = [];
  let under = false;
  for (const line of textOfResult(call.result).split('\n')) {
    if (/^In (?:the notes about |.*retired\.md, ).*:$/.test(line)) under = true;
    else if (line === '') under = false;
    else if (under && !/^\(\d+ more notes /.test(line)) {
      const note = /^- (\d{4}-\d\d-\d\d) · (\w+) · (.+?)(?: · |$)/.exec(line);
      found.push(note === null ? { words: line } : { date: note[1]!, kind: note[2]!, words: note[3]! });
    }
  }
  return found;
}

/** A page's words without the frame around them, and what came after it. */
export const pageOf = (call: CallView): string => pageIn(textOfResult(call.result));

/** What a search of the web found, as its list says it. */
export const foundOf = (call: CallView): ReturnType<typeof foundIn> => foundIn(textOfResult(call.result));

export interface Word {
  readonly text: string;
  readonly tone?: 'bad';
}

const [linesSaid, entriesSaid] = [(n: number): string => t('{n} 行', { n }), (n: number): string => t('{n} 项', { n })];
const foundSaid = (n: number): string => (n === 0 ? t('没有结果') : t('{n} 条结果', { n }));

/** The word a step's result comes down to; undefined when there is nothing to add to its verb. */
export function wordOf(call: CallView, state: StepState): Word | undefined {
  switch (state) {
    case 'running':
      return undefined;
    case 'waiting':
      return { text: t('待批准') };
    case 'refused':
      // By the person: their answer stands at the step's end (`stepanswer.tsx`).
      return call.gate?.by === 'person' ? undefined : { text: t('未获批准') };
    case 'lost':
      return { text: t('已中断') };
    default:
  }
  const kind = kindOfStep(call);
  const { tool } = meant(call).at(-1)!;
  const text = textOfResult(call.result);
  if (kind === 'run' || kind === 'python') {
    const { code, signal, timedOut, job, notRun } = printedOf(call);
    if (job !== undefined) return { text: t('在后台运行') };
    if (state === 'stopped') return { text: t('已停止') };
    if (notRun !== undefined) return { text: t('无法运行'), tone: 'bad' };
    if (timedOut !== undefined) return { text: t('超时（{n} 秒）', { n: timedOut }), tone: 'bad' };
    if (signal !== undefined) return { text: t('被 {signal} 结束', { signal }), tone: 'bad' };
    if (code !== undefined) return { text: t('退出码 {code}', { code }), tone: 'bad' };
    return state === 'failed' ? { text: kind === 'python' && /^Traceback /m.test(text) ? t('出错') : t('未完成'), tone: 'bad' } : undefined;
  }
  if (state === 'stopped') return { text: t('已停止') };
  if (state === 'failed') {
    if (kind === 'edit') return { text: t('未修改'), tone: 'bad' };
    if (kind === 'write') return { text: t('未写入'), tone: 'bad' };
    if (kind === 'fetch') {
      const status = /\(the server answered (\d{3})\b/.exec(text)?.[1];
      return { text: status === undefined ? t('无法打开') : t('服务器返回 {status}', { status }), tone: 'bad' };
    }
    const check = tool === 'goal.done' ? /^Not done yet: its check (did not pass|could not be run)\./.exec(text)?.[1] : undefined;
    if (check !== undefined) return { text: check === 'did not pass' ? t('检查未通过') : t('检查未能运行'), tone: 'bad' };
    return { text: t('未完成'), tone: 'bad' };
  }
  if (kind === 'read') {
    if (picturesOf(call).length > 0) return { text: t('图片') };
    const read = readIn(text);
    if (read === undefined) return undefined;
    if ('from' in read) return { text: t('第 {from}–{to} 行，共 {all} 行', read) };
    return { text: 'entries' in read ? entriesSaid(read.entries) : linesSaid(read.lines) };
  }
  if (kind === 'write') return text.startsWith('Created ') ? { text: t('新文件') } : undefined;
  if (kind === 'edit') {
    const places = placesIn(text);
    return places === undefined ? undefined : { text: t('{n} 处', { n: places }) };
  }
  if (kind === 'search') return { text: foundSaid(foundOf(call).length) };
  if (kind === 'recall' && typeof args(call)['query'] === 'string') return { text: foundSaid(notesFound(call).length + hitsOf(call).length) };
  const yes = call.gate?.allow === true && call.gate.by === 'person' && call.gate.kept === undefined ? [t('已批准')] : [];
  if (tool === 'goal.set') return { text: [...budgetSaid(meant(call).at(-1)!), ...yes, t('本轮结束后开始')].join(' · ') };
  if (tool === 'goal.done' && /^Noted: the goal is done[^\n]*\. Its check passed\.\n/.test(text)) return { text: t('检查已通过|goal') };
  if (kind === 'schedule' && yes.length > 0) return { text: yes[0]! };
  return undefined;
}

/** A step as the workbench is told it: of its result, the numbers it comes to. `job`: it goes on in the background. */
export type BriefStep = MemberView['lately'][number] & { readonly job?: true };
/** The same for one told in brief, for the end of its row: a change by its lines, what was read or found by how much, else how long it took. */
export function endOf(call: BriefStep, state: StepState): string | undefined {
  if (state === 'running' || state === 'waiting') return undefined;
  if (state === 'refused') return t('未获批准');
  const kind = kindOfStep(call);
  const program = kind === 'run' || kind === 'python';
  if (call.job === true) return t('在后台运行');
  if (state !== 'done' && !(state === 'failed' && program)) return wordOf(call, state)?.text;
  const { added = 0, removed = 0, lines, entries, found } = call.came ?? {};
  const changed = [...(added > 0 ? [`+${String(added)}`] : []), ...(removed > 0 ? [`−${String(removed)}`] : [])];
  if (changed.length > 0) return changed.join(' ');
  if (entries !== undefined) return entriesSaid(entries);
  if (lines !== undefined) return linesSaid(lines);
  if (found !== undefined) return foundSaid(found);
  // A change to a file and a note are there at once.
  const ms = call.result?.ms;
  return ms === undefined || ms < TIMED_MS || kind === 'edit' || kind === 'write' || kind === 'remember' ? undefined : tookOf(ms);
}
/** How long something has gone on by now, in whole seconds, then `1 分 04 秒`. */
export const goneOn = (ms: number): string => goingWords(ms, getPrefs().language);

/**
 * The person said yes to this step, for this once: told while its row is open. A yes that is kept, and a no, are told at
 * any time (`stepanswer.tsx`); a goal and a schedule say it among their own words.
 */
export function approvedOnce(call: CallView): boolean {
  const { gate } = call;
  return gate?.by === 'person' && gate.allow && gate.kept === undefined && kindOfStep(call) !== 'schedule' && meant(call).at(-1)!.tool !== 'goal.set';
}

/** The limits a goal was set with, a word for each; a part at 0, or left out, is none. */
function budgetSaid(call: CallView): readonly string[] {
  const { turns, tokens: spend, minutes } = args(call);
  const limits = [
    ...(typeof turns === 'number' && turns > 0 ? [t('{n} 轮', { n: turns })] : []),
    ...(typeof spend === 'number' && spend > 0 ? [`${tokens(spend)} tokens`] : []),
    ...(typeof minutes === 'number' && minutes > 0 ? [t('{n} 分钟', { n: minutes })] : []),
  ];
  return limits.length === 0 ? [t('不限')] : limits;
}

/** How many of these steps failed, a script's own calls not counted: they are its business. */
export const failuresIn = (calls: readonly CallView[]): number => calls.filter((call) => stateOf(call, true) === 'failed').length;
