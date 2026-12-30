/**
 * What must hold in every record, as a check. Writers are tested against it; a
 * reader can use it to say what is wrong with a damaged file.
 */

import { IN_TURN } from './facts.ts';
import type { Line } from './lines.ts';

export interface Checked {
  /** Rules broken. Empty for a sound record. */
  readonly broken: readonly string[];
  /** The last turn has no end yet: true while a turn runs, or after a crash before the reopen closed it. */
  readonly unfinished: boolean;
}

export function check(lines: readonly Line[]): Checked {
  const broken: string[] = [];
  const at = (line: Line): string => `line ${String(line.line)}`;

  if (lines.length > 0 && lines[0]?.kind !== 'session') broken.push('the first line is not the session');
  let last = '';
  let open: number | undefined;
  const turns = new Set<number>([0]);
  let highest = 0;
  const calls = new Map<string, { gate: boolean; result: boolean; parent?: string }>();
  /** Commands that went on in the background: the calls inside them are bound to no turn. */
  const jobs = new Set<string>();
  /** Whether what is called inside this one is, however far in. */
  const within = (parent: string | undefined): boolean => parent !== undefined && (jobs.has(parent) || within(calls.get(parent)?.parent));
  const inJob = (id: string): boolean => within(calls.get(id)?.parent);
  /** Calls still waiting for their result: those of the running turn, and those inside a command in the background. */
  const pending = new Set<string>();
  /** The person's own commands: begun, and whether they have ended. */
  const commands = new Map<string, boolean>();
  /** The turn the record stands at: the last begun, or the one an undo went back to. */
  let current = 0;

  for (const line of lines) {
    if (line.kind === 'session' && line.line !== lines[0]?.line) broken.push(`${at(line)}: a second session line`);
    if (line.at < last) broken.push(`${at(line)}: time goes back`);
    last = line.at > last ? line.at : last;
    const loose = line.kind === 'call' ? within(line.parent) : (line.kind === 'gate' || line.kind === 'result') && inJob(line.call);
    if (IN_TURN.has(line.kind) && open === undefined && !loose) broken.push(`${at(line)}: ${line.kind} outside a turn`);

    switch (line.kind) {
      case 'turn-start':
        if (open !== undefined) broken.push(`${at(line)}: turn ${String(line.n)} starts while turn ${String(open)} runs`);
        if (turns.has(line.n) || line.n <= highest) broken.push(`${at(line)}: turn ${String(line.n)} is not new`);
        if (!turns.has(line.after)) broken.push(`${at(line)}: turn ${String(line.n)} continues from turn ${String(line.after)}, which is not in the record`);
        else if (line.after !== current) broken.push(`${at(line)}: turn ${String(line.n)} continues from turn ${String(line.after)}, but the record stands at turn ${String(current)}`);
        turns.add(line.n);
        current = line.n;
        highest = Math.max(highest, line.n);
        open = line.n;
        break;
      case 'turn-end':
        if (open !== line.n) broken.push(`${at(line)}: turn ${String(line.n)} ends but ${open === undefined ? 'no turn' : `turn ${String(open)}`} runs`);
        for (const id of pending) {
          if (inJob(id)) continue;
          broken.push(`${at(line)}: turn ${String(line.n)} ends with call ${id} still without a result`);
          pending.delete(id);
        }
        open = undefined;
        break;
      case 'undo':
        if (open !== undefined) broken.push(`${at(line)}: an undo inside turn ${String(open)}`);
        if (!turns.has(line.to)) broken.push(`${at(line)}: undo to turn ${String(line.to)}, which is not in the record`);
        current = line.to;
        break;
      case 'restore':
        if (open !== undefined) broken.push(`${at(line)}: a restore inside turn ${String(open)}`);
        break;
      case 'snapshot':
        // The one from before a turn is taken while the model is asked: nothing is touched until it is there.
        if (open !== undefined && !(line.edge === 'start' && line.turn === open)) broken.push(`${at(line)}: a snapshot inside turn ${String(open)}`);
        break;
      case 'made':
        if (open !== undefined) broken.push(`${at(line)}: a ${line.kind} inside turn ${String(open)}`);
        break;
      case 'call':
        if (calls.has(line.id)) broken.push(`${at(line)}: call ${line.id} is not new`);
        if (line.parent !== undefined && (calls.get(line.parent) === undefined || (calls.get(line.parent)?.result === true && !jobs.has(line.parent)))) {
          broken.push(`${at(line)}: nested call ${line.id} comes from ${line.parent}, which is not running`);
        }
        calls.set(line.id, { gate: false, result: false, ...(line.parent === undefined ? {} : { parent: line.parent }) });
        pending.add(line.id);
        break;
      case 'gate': {
        const call = calls.get(line.call);
        if (call === undefined) broken.push(`${at(line)}: gate for unknown call ${line.call}`);
        else if (call.gate) broken.push(`${at(line)}: a second gate for ${line.call}`);
        else if (call.result) broken.push(`${at(line)}: gate for ${line.call} after its result`);
        else call.gate = true;
        break;
      }
      case 'result': {
        const call = calls.get(line.call);
        if (call === undefined) broken.push(`${at(line)}: result for unknown call ${line.call}`);
        else if (call.result) broken.push(`${at(line)}: a second result for ${line.call}`);
        else call.result = true;
        pending.delete(line.call);
        if (line.job === true) jobs.add(line.call);
        // A call's own library calls have their results before it does, unless its command goes on.
        else for (const id of pending) if (id.startsWith(`${line.call}.`)) broken.push(`${at(line)}: call ${line.call} has its result while ${id}, called inside it, still runs`);
        break;
      }
      case 'command':
        if (commands.has(line.id)) broken.push(`${at(line)}: command ${line.id} is not new`);
        commands.set(line.id, false);
        break;
      case 'command-end':
        if (commands.get(line.id) !== false) broken.push(`${at(line)}: the end of command ${line.id}, which is ${commands.has(line.id) ? 'over' : 'not in the record'}`);
        commands.set(line.id, true);
        break;
      case 'forgot': {
        if (line.keep_from > line.line) broken.push(`${at(line)}: forgot keeps from line ${String(line.keep_from)}, after itself`);
        // The kept tail may not hold a result whose call was forgotten.
        const forgotten = new Set(lines.filter((other) => other.kind === 'call' && other.parent === undefined && other.line < line.keep_from).map((other) => (other.kind === 'call' ? other.id : '')));
        const split = lines.find((other) => other.kind === 'result' && other.line >= line.keep_from && other.line < line.line && forgotten.has(other.call));
        if (split !== undefined) broken.push(`${at(line)}: forgot splits call ${split.kind === 'result' ? split.call : ''} from its result`);
        break;
      }
      default:
        break;
    }
  }
  return { broken, unfinished: open !== undefined };
}
