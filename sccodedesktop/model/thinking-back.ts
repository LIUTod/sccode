/**
 * How the thinking of earlier answers goes back with the next question. Services differ: some refuse a question in which
 * an earlier answer comes without its thinking, some take it into account when it is there, some know no field for it.
 * An answer has none when the model did not think before it, when thinking was off, or when another model gave it (whose
 * thinking is not handed on). What a service wants is told from its address, else from whose model it is; one that
 * refuses says so, is asked the same question at once the other way, and that is kept while the program runs.
 *
 * What a service signs or seals holds only where it came from: the account, and for some models all that stood before
 * it. After a handoff, or with other instructions or tools, it is refused, and with it every later question. Those
 * refused are left out from then on; what is signed after them goes back.
 */

import { createHash } from 'node:crypto';

import type { Message, Part } from '@sccode/home/format';

export type ThinkingBack =
  /** None of its words: the service refuses the field. Of what it signs itself, the signed (`signedAlone`). */
  | 'none'
  /** That of the answers with calls; of the others, only what the service signed. */
  | 'steps'
  /** That of every answer. */
  | 'all'
  /** That of every answer, and said to be empty in one without any: the service refuses an answer that says nothing of it. */
  | 'each'
  /** The same with a space in the empty ones: the service takes empty for not said. */
  | 'spaced';

const BY_ADDRESS: readonly (readonly [RegExp, ThinkingBack])[] = [
  [/api\.openai\.com|openai\.azure\.com|api\.x\.ai|groq\.com|api\.anthropic\.com/, 'steps'],
  [/deepseek\.com|moonshot\.|kimi\.(?:com|ai)|xiaomimimo\.com/, 'each'],
  [/bigmodel\.cn|api\.z\.ai|volces\.com/, 'all'],
];
const BY_MODEL: readonly (readonly [RegExp, ThinkingBack])[] = [
  [/deepseek|kimi|mimo/, 'each'],
  [/glm|doubao|minimax/, 'all'],
];
/** The protocols in which thinking is words wherever it is. In the others it is mostly what the service signed, and none can be made up. */
const IN_WORDS: ReadonlySet<string> = new Set(['openai', 'anthropic']);

/** What a connection's service was found to want, or is taken to until it says otherwise. */
export interface Wanted {
  readonly protocol: string;
  how: ThinkingBack;
  /** Whether thinking there is none of can be said to be empty. */
  readonly empties: boolean;
  /** What was signed or sealed and is not taken any more, each by its digest. */
  readonly stale: Set<string>;
}
const digestOf = (opaque: string): string => createHash('sha256').update(opaque).digest('base64');

export function wantedBy(connection: { readonly protocol: string; readonly baseUrl?: string | undefined; readonly model: string }): Wanted {
  return { protocol: connection.protocol, stale: new Set(), ...firstWanted(connection) };
}
function firstWanted({ protocol, baseUrl, model }: Parameters<typeof wantedBy>[0]): Pick<Wanted, 'how' | 'empties'> {
  const at = (baseUrl ?? '').toLowerCase();
  const name = model.toLowerCase();
  // Its thinking goes back signed or not at all, and chat has no place for a signature: as plain words, gateways block it.
  if (name.includes('claude')) return { how: protocol === 'openai' ? 'none' : 'steps', empties: false };
  const there = BY_ADDRESS.find(([known]) => known.test(at))?.[1];
  // Given as an item of its own, in words: that of every answer, and no way is known to say that there was none.
  if (!IN_WORDS.has(protocol)) return { how: protocol === 'openai_responses' && there === 'each' ? 'all' : 'steps', empties: false };
  return { how: there ?? BY_MODEL.find(([known]) => known.test(name))?.[1] ?? 'steps', empties: true };
}

/** What a refusal says of the thinking given back. */
export type SaidOfThinking =
  /** Some is not there. */
  | 'missing'
  /** Its field, or its kind of block or item, is not known there. */
  | 'unknown'
  /** Some has no signature, and has to have one. */
  | 'unsigned'
  /** What is signed or sealed does not hold, or does not hold here. */
  | 'stale';

const SAYS: readonly (readonly [SaidOfThinking, RegExp])[] = [
  ['stale', /bound to a different conversation|invalid [`'"]?signature[`'"]? in\b|thought[ _]signatures?\b[^.]{0,40}(?:not valid|invalid|corrupt|expired)|(?:invalid|corrupted) thought[ _]signature|invalid_encrypted_content|encrypted content\b[\s\S]*(?:could not be|cannot be|invalid|not match)|without its required following item/i],
  ['unsigned', /\bsignature[`'"]?:? (?:field )?(?:is )?(?:required|missing)|missing [`'"]?signature\b/i],
  ['missing', /(?:reasoning|thinking)[\s\S]*passed back|reasoning[_ ]content\b[^.]{0,60}(?:missing|required|must be)|(?:missing|requires?|must (?:have|include|contain))[^.]{0,60}reasoning[_ ]content\b|expected `?thinking`?[\s\S]*but found/i],
  ['unknown', /reasoning_(?:content|details|text)\b[^.]{0,80}(?:unsupported|not (?:supported|permitted|allowed)|unknown|unrecogni[sz]ed|unexpected|extra|no such)|(?:unsupported|unknown|unrecogni[sz]ed|unexpected|extra|additional|no such)[^.]{0,80}reasoning_(?:content|details|text)\b|messages?\b[^\s:]*[.\]]reasoning\b/i],
  // A block of a message, an item of the input: not the word for how hard to think, which has the same name.
  ['unknown', /tag [`'"]thinking[`'"][\s\S]*does not match|(?:unknown|unsupported|unexpected|invalid|unrecogni[sz]ed)[^.]{0,40}(?:content|block)[^.]{0,30}\bthinking\b|\bthinking[`'"]? (?:content )?blocks?\b[^.]{0,40}(?:not (?:supported|allowed|permitted)|unsupported|unknown)/i],
  ['unknown', /[`'"]reasoning[`'"][\s\S]*function_call|(?:unknown|unsupported|unexpected|invalid|unrecogni[sz]ed)[^.]{0,40}\bitem\b[^.]{0,30}\breasoning\b|\breasoning[`'"]? (?:input )?items?\b[^.]{0,40}(?:not (?:supported|allowed|permitted)|unsupported|unknown)/i],
];

/** Undefined: nothing of it. */
export const saidOfThinking = (words: string): SaidOfThinking | undefined => SAYS.find(([, says]) => says.test(words))?.[0];

/** Refused for it, asked with it `asked`: whether there is another way to give it back, which is the one from now on. */
export function wantsOtherwise(wanted: Wanted, said: SaidOfThinking, asked: ThinkingBack, messages: readonly Message[]): boolean {
  if (said === 'stale') {
    const before = wanted.stale.size;
    for (const { opaque } of thoughtsOf(messages)) if (opaque !== undefined) wanted.stale.add(digestOf(opaque));
    return wanted.stale.size > before;
  }
  // Another question to the same service found it out meanwhile.
  if (wanted.how !== asked) return true;
  const next = said !== 'missing' ? 'none' : !wanted.empties || asked === 'none' ? asked : asked === 'each' || asked === 'spaced' ? 'spaced' : 'each';
  wanted.how = next;
  return next !== asked;
}

type Answered = Extract<Message, { role: 'assistant' }>;
type Thought = Extract<Part, { type: 'think' }>;
const thoughtsOf = (messages: readonly Message[]): Thought[] => messages.flatMap((message) => (message.role === 'assistant' ? message.parts.filter((part): part is Thought => part.type === 'think') : []));

/** The field of a chat message this conversation's thinking came in last, when not the usual one: an empty one goes there too. In the text, between tags, it came in none. */
export const fieldOf = (messages: readonly Message[]): string | undefined => thoughtsOf(messages).findLast(({ field }) => field?.startsWith('<') !== true)?.field;

/** Where no words of it go: what is signed of a thought, as the protocol has it. */
function signedAlone(protocol: string, part: Thought): readonly Part[] {
  // Sealed, it is an item all the same, of a kind the service does not know.
  if (protocol === 'openai_responses') return [];
  // Over chat, what is signed is a call, or stands in a field of its own.
  if (protocol === 'openai') return [{ ...part, text: '' }];
  // An empty signature is none.
  return part.opaque === '' ? [] : [part];
}

/**
 * An answer's parts as they go back. With words alone, thinking its service signs goes only when signed: cut off before
 * the signature came (a stop), it would be refused, and with it every later question.
 */
export function givenBack({ parts, calls }: Answered, { protocol, stale }: Pick<Wanted, 'protocol' | 'stale'>, how: ThinkingBack, field?: string): readonly Part[] {
  const inWords = how !== 'none' && how !== 'steps';
  const there = parts.flatMap((part): readonly Part[] => {
    if (part.type !== 'think') return [part];
    const { opaque, ...said } = part;
    // Without the signature, the words are what a service that reads them had; one that signs has no use for them.
    if (opaque !== undefined && stale.size > 0 && stale.has(digestOf(opaque))) return inWords && said.text !== '' ? [said] : [];
    if (opaque !== undefined) return how === 'none' ? signedAlone(protocol, part) : [part];
    if (part.text === '' || how === 'none' || (how === 'steps' && calls.length === 0)) return [];
    // Where every answer has to have the field, it is the field that is looked at.
    return [(how === 'each' || how === 'spaced') && part.field?.startsWith('<') === true ? { type: 'think', text: part.text } : part];
  });
  if (how === 'none' || how === 'steps' || how === 'all' || there.some((part) => part.type === 'think')) return there;
  return [{ type: 'think', text: how === 'spaced' ? ' ' : '', ...(field === undefined ? {} : { field }) }, ...there];
}
