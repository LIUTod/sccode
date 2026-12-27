import type { Context, Message } from '@sccode/home/format';
import type { Answer, Cost, Failure, Model } from '@sccode/kernel';

/**
 * Tokens in text, near enough and on the high side: a third of a token a character for ASCII, one a character for the
 * rest (Chinese and Japanese run close to a token a character; ÷ 3 for all of it counted them a third of that).
 */
export const roughTokens = (text: string): number => {
  let ascii = 0;
  for (let i = 0; i < text.length; i += 1) if (text.charCodeAt(i) < 128) ascii += 1;
  return ascii / 3 + (text.length - ascii);
};

/** A picture as the model services count one of about a megapixel, rather more than less. */
export const PICTURE_TOKENS = 1_500;

/** One message of the conversation as it goes to a model, near enough. */
export function messageTokens(message: Message): number {
  let size = 0;
  for (const part of message.parts) size += part.type === 'image' ? PICTURE_TOKENS : roughTokens(part.type === 'text' ? part.text : part.type === 'think' ? (part.opaque ?? part.text) : `${part.name ?? ''} ${part.path}`);
  if (message.role === 'assistant') for (const call of message.calls) size += roughTokens(call.tool) + roughTokens(call.argsText ?? JSON.stringify(call.args ?? {}));
  return size;
}

/** A whole request, near enough: what the model is told, its tools, the conversation (`talk`, where it is known). */
export const requestTokens = ({ system, here = '', tools, messages }: Pick<Context, 'system' | 'tools' | 'messages'> & { readonly here?: string }, talk = messages.reduce((sum, message) => sum + messageTokens(message), 0)): number => Math.ceil(roughTokens(system) + roughTokens(here) + roughTokens(JSON.stringify(tools)) + talk);

/** What its service counted of a conversation, the question and its answer, and what came since by its length; nothing where it has counted none. */
export const countedOf = ({ messages, counted }: Pick<Context, 'messages' | 'counted'>): { readonly tokens?: number } =>
  counted === undefined ? {} : { tokens: Math.ceil(messages.slice(counted.upTo).reduce((sum, message) => sum + messageTokens(message), counted.tokens)) };

const unsaid = (cost: Cost): boolean => cost.in === undefined && cost.out === undefined && cost.cacheRead === undefined && cost.cacheWrite === undefined;

/**
 * The model, whose answers always say what they used: where the service does not (some never do, none does for an
 * answer stopped half way), it is counted by length and marked so (`estimated`), for budgets, goals and the usage page
 * to go by. A request nothing came back for is not counted: whether it was read is not known.
 */
export function counting(model: Model): Model {
  return {
    async ask(request, ...rest) {
      const outcome: Answer | Failure = await model.ask(request, ...rest);
      const cost = outcome.cost ?? {};
      const parts = outcome.said ?? [];
      const calls = 'failure' in outcome ? [] : outcome.calls;
      if (!unsaid(cost) || (parts.length === 0 && calls.length === 0 && cost.firstMs === undefined)) return outcome;
      const written = messageTokens({ role: 'assistant', parts: [...parts], calls: calls.map(({ tool, args, argsText }, at) => ({ id: String(at), tool, args, ...(argsText === undefined ? {} : { argsText }) })), source: { session: '', line: 0 } });
      return { ...outcome, cost: { ...cost, in: requestTokens(request), out: Math.ceil(written), estimated: true } };
    },
  };
}
