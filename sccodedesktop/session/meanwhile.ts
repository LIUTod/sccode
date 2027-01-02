/**
 * What went on in a conversation after a side question beside it was last told of it: told before the next question of
 * that line, from the record, as facts. What the line stands on stays as it began, so its requests go on from one
 * another; what came since is told in its place in time, once. Pure.
 */

import type { Line } from '@sccode/home/format';

import { inWords, shortened, ONE_PART } from './handoff.ts';
import { oneLine } from './requesthosts.ts';
import { roughTokens } from './tokens.ts';
import { transcript, type CallView, type TurnView } from './transcript.ts';
import { longWords, stepAsRun, turnLine } from './words.ts';

/** What went on is told within this many tokens, and within this part of the model's window. */
export const MEANWHILE_TOKENS = 4_000;
const MEANWHILE_PART = 32;

const NAMED = { person: 'The person', lead: 'The lead agent', agent: 'The agent' } as const;
/** How a background command or a member ended, as the program tells the agent there. Told in other words here: by those a session finds what it was told of its own. */
const ENDED = /^(?:Background job|Member) ([^\n]+)/;
const endedThere = (words: string): string | undefined => {
  const its = ENDED.exec(words);
  return its === null ? undefined : `- ${its[0].startsWith('Member') ? 'The member' : 'The background command'} ${its[1]!}`;
};

const counted = (n: number, what: string): string => `${n.toLocaleString('en-US')} ${what}${n === 1 ? '' : 's'}`;

/** One thing that happened, under the line of its turn; no text: that line says it. */
interface Entry {
  readonly line: number;
  readonly turn?: TurnView;
  readonly step?: true;
  readonly text?: string;
}

function stepLine(call: CallView, project: string, jobs: ReadonlySet<string>, now: Date): string {
  const { result, gate } = call;
  const refused = gate?.allow === false;
  const { verb, object } = stepAsRun(call, project, result !== undefined && !refused);
  const how = (): string => {
    if (result === undefined) {
      const so = call.began === undefined ? '' : `, ${longWords(now.getTime() - Date.parse(call.began), 'en')} so far`;
      return `${gate === undefined ? 'no result yet' : 'still running'}${so}`;
    }
    if (refused) return 'refused, not run';
    if (jobs.has(call.id)) return `goes on in the background as ${call.id}`;
    if (result.lost === true) return 'no result was recorded';
    return `${result.stopped === true ? 'stopped' : result.ok ? 'done' : 'failed'}${result.ms === undefined ? '' : `, ${longWords(result.ms, 'en')}`}`;
  };
  return `- ${oneLine(object === '' ? verb : `${verb} ${object}`)}: ${how()}`;
}

/** An undo, by how many of the turns it left out are among those told before line `since`. */
function undoLine({ left, returned }: { readonly left: readonly number[]; readonly returned: readonly number[] }, begunBefore: (turn: number) => boolean): string | undefined {
  const known = left.filter(begunBefore).length;
  const others = left.length - known;
  const undid = left.length === 0 ? [] : [`The person undid ${counted(left.length, 'turn')}: ${[...(known === 0 ? [] : [`the last ${counted(known, 'turn')} of what you have`]), ...(others === 0 ? [] : [`${counted(others, 'turn')} begun since, not given here`])].join(', and ')}.`];
  const again = returned.length === 0 ? [] : [`The person took back an undo: ${counted(returned.length, 'turn')} ${returned.length === 1 ? 'is' : 'are'} in the conversation again.`];
  return [...undid, ...again].join(' ') || undefined;
}

/**
 * What the record `lines` has from line `since` on, for the model that answers beside it: what was said there and by
 * whom, each step in a line with how it ended, those that still run, the turns undone. The newest within the room that
 * what was said earlier has after a handoff; how much there is before that is said. Undefined when nothing came.
 */
export function meanwhile(lines: readonly Line[], since: number, about: { readonly session: string; readonly project: string; readonly window?: number }, now: Date): string | undefined {
  const moved = new Set<string>();
  const jobs = new Set<string>();
  const begun = new Map<number, number>();
  const ended = new Map<number, number>();
  for (const line of lines) {
    if (line.kind === 'turn-start') begun.set(line.n, line.line);
    if (line.kind === 'turn-end') ended.set(line.n, line.line);
    if (line.kind === 'result' && line.job === true) jobs.add(line.call);
    if (line.line >= since && line.kind === 'call') moved.add(line.id);
    if (line.line >= since && line.kind === 'result') moved.add(line.call);
  }
  const { turns, undos } = transcript(lines);
  const entries: Entry[] = [];
  let news = false;
  for (const turn of turns) {
    const from = entries.length;
    for (const item of turn.items) {
      if (item.kind === 'words' && item.line >= since && item.handoff !== true) {
        const words = inWords(item.parts);
        const text = item.who === 'app' ? endedThere(words) : words === '' ? undefined : `${NAMED[item.who]}${item.stopped === true ? ' (cut short)' : ''}: ${words}`;
        if (text !== undefined) entries.push({ line: item.line, turn, text });
      } else if (item.kind === 'work') {
        for (const call of item.calls) {
          // One that ran before too: how long it has run by now.
          const runs = turn.state === 'running' && call.result === undefined;
          if (!moved.has(call.id) && !runs) continue;
          entries.push({ line: item.line, turn, step: true, text: stepLine(call, about.project, jobs, now) });
          news ||= moved.has(call.id);
        }
      }
    }
    news ||= entries.slice(from).some((one) => one.step !== true);
    // Stopped, or failed: the line of the turn says so, also where nothing else came of it.
    if (turn.state === 'running' || turn.state === 'done' || (ended.get(turn.n) ?? -1) < since) continue;
    news = true;
    if (entries.length === from) entries.push({ line: ended.get(turn.n)!, turn });
  }
  for (const undo of undos) {
    const text = undo.line < since ? undefined : undoLine(undo, (turn) => (begun.get(turn) ?? Infinity) < since);
    if (text === undefined) continue;
    news = true;
    const at = entries.findIndex((one) => one.line > undo.line);
    entries.splice(at < 0 ? entries.length : at, 0, { line: undo.line, text });
  }
  if (!news) return undefined;

  const most = Math.min(MEANWHILE_TOKENS, (about.window ?? Infinity) / MEANWHILE_PART);
  const headed = (turn: TurnView): string => `Turn ${String(turn.n)} · ${turnLine(turn, 'en', now)}${turn.error === undefined ? '' : ` · ${oneLine(turn.error)}`}`;
  const told: string[] = [];
  let left = most;
  let first = entries.length;
  for (; first > 0; first -= 1) {
    const { turn, text } = entries[first - 1]!;
    const under = first < entries.length && entries[first]!.turn === turn;
    // Its further lines are set in: each thing that happened begins a line.
    const own = text === undefined ? [] : [shortened(text, most / ONE_PART).replaceAll('\n', '\n  ')];
    // Its turn's line comes before the first of it that is told.
    const head = turn === undefined ? [] : [headed(turn)];
    left -= [...own, ...(under ? [] : head)].reduce((sum, one) => sum + roughTokens(one) + 1, 0);
    if (left < 0 && first < entries.length) break;
    if (under) told.splice(turn === undefined ? 0 : 1, 0, ...own);
    else told.unshift(...head, ...own);
  }
  const before = entries.slice(0, first);
  const steps = before.filter((one) => one.step === true).length;
  const others = before.length - steps;
  const without = [...(steps === 0 ? [] : [counted(steps, 'step')]), ...(others === 0 ? [] : [counted(others, 'message')])].join(' and ');
  return [
    `What went on in the conversation above after the last you have of it, from its record (session ${about.session}). All of it was said and done there, none of it here. Of a step it has what it was and how it ended, not what it returned.`,
    ...(without === '' ? [] : [`Before these, not given here: ${without}.`]),
    ...told,
  ].join('\n');
}
