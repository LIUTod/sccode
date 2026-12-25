/**
 * One question to the model that wants a draft back: how the notes kept by themselves (`reflect.ts`), the tidying
 * (`tidy.ts`) and a new seed (`grow.ts`) are asked for. No tools, and JSON that the program then checks.
 *
 * An answer no draft can be read from is asked for once more, and what both cost is counted: from a real service, 6 of
 * 170 came with their end before their beginning, and the words they were about would not have been looked at again.
 */

import { bothUsed, tokensOf } from '@sccode/home/format';
import type { Cost, Model } from '@sccode/kernel';

export interface Drafted<T> {
  /** None when the model did not answer, or not with a draft. */
  readonly draft?: T;
  /** The model did not answer: why. */
  readonly failed?: string;
  readonly cost: Cost;
  readonly tokens: number;
}

/** The JSON object in an answer, fenced or not, whatever stands around it; undefined when there is none. */
export function jsonIn(text: string): unknown {
  const fenced = /```(?:json)?\s*(\{[\s\S]*\})\s*```/.exec(text)?.[1];
  try {
    return JSON.parse(fenced ?? text.slice(text.indexOf('{'), text.lastIndexOf('}') + 1)) as unknown;
  } catch {
    return undefined;
  }
}

/** What two questions cost; when the first words came is the first one's. */
const both = (one: Cost, two: Cost): Cost => ({
  ...two,
  ...one,
  ...bothUsed(one, two),
  ...(one.ms === undefined && two.ms === undefined ? {} : { ms: (one.ms ?? 0) + (two.ms ?? 0) }),
  ...(one.before === undefined || two.before === undefined ? {} : { before: { ...bothUsed(one.before, two.before), tries: one.before.tries + two.before.tries, ms: one.before.ms + two.before.ms, why: two.before.why } }),
  ...(one.estimated === true || two.estimated === true ? { estimated: true as const } : {}),
});

/** `read`: the draft in the JSON of an answer; undefined when it is not one. `source`: what the question is told from. */
export async function askForDraft<T>(model: Model, question: { readonly system: string; readonly text: string; readonly source: string }, signal: AbortSignal, read: (json: unknown) => T | undefined): Promise<Drafted<T>> {
  let cost: Cost = {};
  const end = (more: Pick<Drafted<T>, 'draft' | 'failed'>): Drafted<T> => ({ ...more, cost, tokens: tokensOf(cost) });
  for (let asked = 0; asked < 2 && !signal.aborted; asked += 1) {
    const answer = await model.ask({ system: question.system, tools: [], messages: [{ role: 'user', who: 'app', parts: [{ type: 'text', text: question.text }], source: { session: question.source, line: 0 } }] }, signal, () => undefined);
    cost = asked === 0 ? (answer.cost ?? {}) : both(cost, answer.cost ?? {});
    if ('failure' in answer) return end({ failed: answer.message });
    const draft = read(jsonIn(answer.said.flatMap((part) => (part.type === 'text' ? [part.text] : [])).join('\n')));
    if (draft !== undefined) return end({ draft });
  }
  return end({});
}
