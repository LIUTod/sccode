/**
 * One turn: ask the model, do what it says, until it stops, is stopped, fails, or the purse is empty.
 * No reminders, no loop detection, no modes: every decision about the work is
 * the model's; the kernel only carries it out and hands every fact over, that an
 * answer came back empty or named a step it did not take (`noend.ts`) among them.
 */

import { Unsure, type CallFact, type Fact, type FailureKind, type TurnLeft, type TurnReason } from '@sccode/home/format';

import { noEnd } from './noend.ts';
import type { Answer, Failure, Hand, HandResult, ProposedCall, TurnEnd, TurnStart, World } from './types.ts';

type Draft = Fact extends infer F ? (F extends Fact ? Omit<F, 'at'> : never) : never;

/** The last-resort result for a call the turn could not finish (the world broke). Never seen in a sound run. */
export const NOT_RUN_ENDED = 'Not run: the turn ended first.';

/**
 * How often in a row the turn goes on after an answer nothing came of: one cut off (`CUTS`), and one that is no end
 * (`noend.ts`). A model that never comes to an end is not paid for without one.
 */
const CUTS = 3;
const NO_ENDS = 2;
/** What the model is told when its answer was cut off without a call: where, what became of it, and that `what` goes on. */
export function cutWords({ said, cost }: Pick<Answer, 'said' | 'cost'>, what = 'turn'): string {
  const at = cost.out === undefined ? '' : ` at ${cost.out.toLocaleString('en-US')} tokens`;
  const spoke = said.some((part) => part.type === 'text' && part.text.trim() !== '');
  return `The model service cut that answer off${at}${spoke ? '; what it says so far stands' : ', while you were thinking: nothing was said or done'}. The ${what} goes on.`;
}
/** Whether the program's words are such a note. */
export const isCutWords = (text: string): boolean => text.startsWith('The model service cut that answer off');

const isFailure = (outcome: Answer | Failure): outcome is Failure => 'failure' in outcome;
const message = (error: unknown): string => (error instanceof Error ? error.message : String(error));

export async function runTurn(start: TurnStart, world: World): Promise<TurnEnd> {
  const { n } = start;
  const signal = world.person.signal;
  let last = '';
  /** Calls written but not yet given a result: if anything throws, each still gets one. */
  const pending = new Set<string>();
  let calls = 0;
  /** Room was made for the question being asked: if it is still too big, making room again will not help. */
  let madeRoom = false;
  /** Answers one after another that nothing came of: no call that could be run, and no end. */
  let idle = 0;
  /** What the last of them left undone, or that it was cut off; an empty one after it adds nothing to that. */
  let left: TurnLeft | 'cut' | undefined;

  const record = (fact: Draft): void => {
    const now = world.now().toISOString();
    last = now > last ? now : last;
    // One that cannot be written is the world's to keep (`World.record`).
    if (fact.kind === 'result') pending.delete(fact.call);
    if (fact.kind === 'call') pending.add(fact.id);
    try {
      world.record({ ...fact, at: last } as Fact);
    } catch (error) {
      // No call in the record, and so none to give a result.
      if (fact.kind === 'call' && !(error instanceof Unsure)) pending.delete(fact.id);
      throw error;
    }
  };
  const end = async (reason: TurnReason, extra: { by?: 'person' | 'app'; left?: TurnLeft; error?: string; failure?: FailureKind } = {}): Promise<TurnEnd> => {
    // What it did is safe before it is said to be over.
    if (reason !== 'failed' && world.sure !== undefined) await world.sure().catch((error: unknown) => ([reason, extra] = ['failed', { error: message(error) }]));
    for (const id of pending) record({ kind: 'result', call: id, ok: false, text: NOT_RUN_ENDED });
    // Words typed before the person stopped, that no question reached: theirs, so in the record, not lost.
    if (reason === 'stopped') heard();
    record({ kind: 'turn-end', n, reason, ...extra });
    return { reason, ...(extra.left === undefined ? {} : { left: extra.left }), ...(extra.error === undefined ? {} : { error: extra.error }), ...(extra.failure === undefined ? {} : { failure: extra.failure }) };
  };
  const heard = (): number => {
    const words = world.person.interjections();
    for (const word of words) {
      const who = word.who ?? 'person';
      record({ kind: 'said', who, ...(word.parts === undefined ? {} : { parts: [...word.parts] }), ...(word.text === undefined ? {} : { text: word.text }), ...(who !== 'app' && word.typedAt !== undefined ? { typedAt: word.typedAt } : {}) });
    }
    return words.length;
  };

  record({ kind: 'turn-start', n, after: start.after, by: start.by, ...(start.continues === undefined ? {} : { continues: start.continues }), ...(start.again === undefined ? {} : { again: start.again }) });

  try {
    if (start.handed !== undefined) record({ kind: 'said', who: 'app', text: start.handed.text, file: start.handed.file, imported: start.handed.imported });
    if (start.said !== undefined) {
      const { who, text, parts } = start.said;
      record({ kind: 'said', who, ...(text === undefined ? {} : { text }), ...(parts === undefined ? {} : { parts: [...parts] }) });
    }
    for (;;) {
      if (signal.aborted) return await end('stopped', { by: 'person' });
      if (!world.person.canSpend()) return await end('budget');
      heard();
      await world.makeRoom('soon');
      if (signal.aborted) return await end('stopped', { by: 'person' });
      // Making room asks the model too, and may take the last of what may be spent.
      if (!world.person.canSpend()) return await end('budget');
      // Said while room was made, which may take as long as an answer: with this question too.
      heard();

      let outcome: Answer | Failure;
      try {
        const request = world.context();
        await world.sure?.();
        // Stopped meanwhile: not asked.
        signal.throwIfAborted();
        outcome = await world.model.ask(request, signal, (event) => world.live(event));
      } catch (error) {
        // The record's failure, not the model's: nothing was asked.
        if (error instanceof Unsure) throw error;
        if (signal.aborted) return await end('stopped', { by: 'person' });
        outcome = { failure: 'other', message: message(error) };
      }

      if (isFailure(outcome)) {
        record({ kind: 'model', ...outcome.cost, finish: outcome.failure });
        if (outcome.failure === 'full' && !madeRoom) {
          madeRoom = true;
          await world.makeRoom('full');
          continue;
        }
        if (outcome.said !== undefined && outcome.said.length > 0) record({ kind: 'said', who: 'agent', parts: [...outcome.said], stopped: true });
        return await end('failed', { error: outcome.message, ...(outcome.kind === undefined ? {} : { failure: outcome.kind }) });
      }

      const answer = outcome;
      // It fitted: a later question of this turn that is too big may have room made for it again.
      madeRoom = false;
      const stopped = answer.finish === 'stopped' || signal.aborted;
      record({ kind: 'model', ...answer.cost, finish: answer.finish });
      if (answer.said.length > 0) record({ kind: 'said', who: 'agent', parts: [...answer.said], ...(stopped ? { stopped: true } : answer.finish === 'heard' ? { heard: true } : {}) });
      // Stopped while writing: calls not complete by then were never a request.
      if (stopped) return await end('stopped', { by: 'person' });
      // Nor where it was broken off for the person's words: what it says so far stands, and they follow it.
      if (answer.finish === 'heard') continue;

      if (answer.calls.length === 0) {
        // The person spoke as the model finished: the turn goes on.
        if (heard() > 0) continue;
        // Cut off, it is not the model's decision to stop: it goes on from there.
        const cut = answer.finish === 'cut';
        const named = cut ? undefined : noEnd(answer);
        const no = (named?.left === 'named' || named?.left === 'commentary') && world.wakes?.() === true ? undefined : named;
        if (cut) left = 'cut';
        else if (no !== undefined && (left === undefined || no.left !== 'empty')) left = no.left;
        const told = cut ? cutWords(answer) : no?.told;
        if (told === undefined) return await end('done');
        if (idle >= (cut ? CUTS : NO_ENDS)) return await (left === 'cut' ? end('cut') : end('done', { left: left! }));
        idle += 1;
        record({ kind: 'said', who: 'app', text: told });
        continue;
      }

      const step = answer.calls.map((proposed): CallFact & { readonly proposed: ProposedCall } => {
        calls += 1;
        return { kind: 'call', at: '', id: `c${String(n)}.${String(calls)}`, tool: proposed.tool, ...(proposed.argsText === undefined ? { args: proposed.args } : { argsText: proposed.argsText }), ...(proposed.given === undefined ? {} : { given: proposed.given }), proposed };
      });
      for (const { proposed: _proposed, at: _at, ...call } of step) record(call);
      await runStep(step, answer.finish === 'cut', world, record);
      if (signal.aborted) return await end('stopped', { by: 'person' });
      // Cut off again and again before a call was whole: nothing comes of asking on.
      const some = answer.finish !== 'cut' || step.some((call) => call.argsText === undefined);
      left = some ? undefined : 'cut';
      if (some) idle = 0;
      else if (idle < CUTS) idle += 1;
      else return await end('cut');
    }
  } catch (error) {
    // Not the model's failure and not a hand's (those become facts): the world broke. Still a well-formed record.
    return end('failed', { error: message(error) });
  }
}

/** Runs a step's calls in order; neighbouring calls whose hands are concurrent run together. */
async function runStep(step: readonly (CallFact & { readonly proposed: ProposedCall })[], cut: boolean, world: World, record: (fact: Draft) => void): Promise<void> {
  const signal = world.person.signal;
  const handOf = (name: string): Hand | undefined => world.hands.offered().find((hand) => hand.name === name) ?? world.hands.find(name);

  const one = async (call: CallFact & { readonly proposed: ProposedCall }): Promise<void> => {
    const result = (outcome: HandResult & { ms?: number }): void => {
      const { parts, ...rest } = outcome;
      record({ kind: 'result', call: call.id, ...rest, ...(parts === undefined ? {} : { parts: [...parts] }) });
    };
    if (signal.aborted) return result({ ok: false, stopped: 'person', text: 'Not run: stopped.' });
    const hand = handOf(call.tool);
    if (hand === undefined) {
      const names = world.hands.offered().map((offered) => offered.name).join(', ');
      const elsewhere = world.hands.elsewhere?.(call.tool);
      return result({ ok: false, text: `There is no tool named "${call.tool}". The tools are: ${names}.${elsewhere === undefined ? '' : ` ${elsewhere}`}` });
    }
    if (call.argsText !== undefined) {
      return result({
        ok: false,
        text: cut
          ? 'Not run: the answer reached the output limit while this call was being written, so its arguments are incomplete. Make smaller calls.'
          : `Not run: the arguments are not valid JSON: ${call.argsText.slice(0, 200)}`,
      });
    }
    let gated: Promise<void> | undefined;
    /** The lock's decision could not be written, or not be made sure of: that is the world breaking, not the hand failing. */
    let broke: { readonly by: unknown } | undefined;
    const breaks = (error: unknown): never => {
      broke = { by: error };
      throw error;
    };
    const started = Date.now();
    let outcome: HandResult;
    try {
      outcome = await hand.run(call.args, {
        signal,
        call: call.id,
        gate: (decision) => {
          if (gated !== undefined) return gated;
          gated = Promise.resolve();
          try {
            record({ kind: 'gate', call: call.id, ...decision });
          } catch (error) {
            breaks(error);
          }
          // Nothing is done on a no.
          if (decision.allow && world.sure !== undefined) gated = world.sure().catch(breaks);
          return gated;
        },
        live: (text) => world.live({ kind: 'progress', call: call.id, text }),
      });
    } catch (error) {
      outcome = { ok: false, text: `${signal.aborted ? 'Stopped' : broke === undefined ? 'The tool failed' : 'Not run'}: ${message(error)}` };
    }
    result({ ...outcome, ok: outcome.ok && !signal.aborted, ms: Date.now() - started, ...(signal.aborted ? { stopped: 'person' as const } : {}) });
    if (broke !== undefined) throw broke.by;
  };

  for (let i = 0; i < step.length; ) {
    const call = step[i]!;
    const together = [call];
    if (handOf(call.tool)?.concurrent === true) {
      while (i + together.length < step.length && handOf(step[i + together.length]!.tool)?.concurrent === true) together.push(step[i + together.length]!);
    }
    // All of them, also when one could not be recorded: a hand still at work would write after the end of the turn.
    const broken = (await Promise.allSettled(together.map(one))).find((ended) => ended.status === 'rejected');
    if (broken !== undefined) throw broken.reason;
    i += together.length;
  }
}

