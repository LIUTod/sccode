/**
 * What goes with a question beside what every service takes, for it to find again what it has read before.
 *
 * The conversation's name: some keep what they have read by a name given with each question, and a relay sends the
 * questions of one name to one account of its own. Where it goes is told from the address, for the services whose own
 * pages say so; the others are told none. It says nothing of this computer, and is the same each time the conversation
 * is opened, whatever model it goes on with.
 *
 * What an answer's messages were and where each stood (`Part.phase`, `after`): what goes back in another form is not
 * the answer that was given.
 *
 * A change of how hard to think, told between the messages (`depth.ts`): told at the head of the request, all of the
 * conversation is read anew.
 *
 * A service that does not take one of them says so, or only refuses: it is asked the same question without, and what it
 * refused is not sent again while the program runs.
 */

import { createHash } from 'node:crypto';

import type { Message, Part } from '@sccode/home/format';

/** Where a name goes: headers, fields of the body. */
export interface Naming {
  readonly headers?: Readonly<Record<string, string>>;
  readonly body: Readonly<Record<string, unknown>>;
}

export interface Service {
  readonly protocol: string;
  readonly baseUrl?: string | undefined;
  readonly model: string;
  /** Asked with a sign-in in place of a key. */
  readonly signedIn?: boolean;
}

const inField = (name: string): Naming => ({ body: { prompt_cache_key: name } });
const asUser = (name: string): Naming => ({ body: { metadata: { user_id: name } } });
/** Some go by the headers, some by the field. */
const everywhere = (name: string): Naming => ({ headers: { 'session-id': name, 'x-client-request-id': name }, ...inField(name) });

function hostOf({ protocol, baseUrl }: Service): string {
  if (baseUrl === undefined) return protocol === 'anthropic' ? 'api.anthropic.com' : protocol.startsWith('openai') ? 'api.openai.com' : '';
  try {
    return new URL(baseUrl).hostname.toLowerCase();
  } catch {
    return '';
  }
}
/** From 5.6 on what was read is found by its words alone, and a name only keeps apart what conversations have in common. */
function foundByName(model: string): boolean {
  const [, major, minor = '0'] = /^gpt-(\d+)(?:\.(\d+))?/.exec(model.toLowerCase()) ?? [];
  return major !== undefined && (Number(major) < 5 || (Number(major) === 5 && Number(minor) < 6));
}

/** Whether a service's own pages say that a change of the level can be told between the messages. */
const takesBetween = (service: Service): boolean =>
  service.protocol === 'openai_responses' && service.signedIn !== true && /(?:^|\.)api\.openai\.com$/.test(hostOf(service)) && Number(/^gpt-(\d+)/.exec(service.model.toLowerCase())?.[1] ?? 0) >= 6;

/** How a service is told the name; undefined: it is told none. */
export function namingOf(service: Service): ((name: string) => Naming) | undefined {
  const { protocol, model, signedIn } = service;
  const host = hostOf(service);
  if (signedIn === true) return everywhere;
  if (/(?:^|\.)api\.openai\.com$/.test(host)) return foundByName(model) ? inField : undefined;
  if (/(?:^|\.)(?:moonshot|kimi)\.(?:cn|ai|com)$/.test(host)) return protocol === 'anthropic' ? asUser : protocol.startsWith('openai') ? inField : undefined;
  if (protocol === 'openai_responses') return everywhere;
  return protocol === 'anthropic' && host !== 'api.anthropic.com' && model.toLowerCase().includes('claude') ? asUser : undefined;
}

/** The name of a conversation, in the form of a UUID: some take no other. */
export function nameOf(conversation: string): string {
  const hex = createHash('sha256').update(`conversation ${conversation}`).digest('hex');
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-8${hex.slice(13, 16)}-a${hex.slice(17, 20)}-${hex.slice(20, 32)}`;
}

type Extra = 'name' | 'marks' | 'level';
/** What a refusal says when it is one of them that is not taken. */
const SAYS: Readonly<Record<Extra, RegExp>> = { name: /prompt_cache_key|session[-_]id|client[-_]request[-_]id|\buser_id\b|\bmetadata\b/i, marks: /\bphase\b/i, level: /configuration[_ ]update|\binput\[\d+\]\.(?:type|reasoning)\b/i };

/** What a connection's service was found to do with them. */
export interface Extras {
  readonly naming: ((name: string) => Naming) | undefined;
  /** Whether its interface has a place for what an answer's messages were. */
  readonly marking: boolean;
  /** Whether a change of the level can be told between the messages. */
  readonly between: boolean;
  /** Answered with it, or refused it; not there: not known. */
  readonly takes: Map<Extra, boolean>;
  /** How often it failed by itself with one of them, and answered the same question without. */
  readonly failed: Map<Extra, number>;
}
export const extrasOf = (service: Service): Extras => ({ naming: namingOf(service), marking: service.protocol === 'openai_responses', between: takesBetween(service), takes: new Map(), failed: new Map() });
/** A service that takes none, as far as is known of it. */
export const noExtras = (): Extras => ({ naming: undefined, marking: false, between: false, takes: new Map(), failed: new Map() });

const marked = (part: Part): boolean => (part.type === 'text' || part.type === 'think') && ((part.type === 'text' && part.phase !== undefined) || part.after !== undefined);
function unmarked(part: Part): Part {
  if (!marked(part)) return part;
  const { phase: _phase, after: _after, ...rest } = part as Part & { readonly phase?: string; readonly after?: number };
  return rest;
}

export interface Beside {
  /** The name as it goes with the next request, if it does. */
  naming(): Naming | undefined;
  /** An answer's parts as they go back in it. */
  given(parts: readonly Part[]): readonly Part[];
  /** Whether a change of the level is told between the messages. */
  between(): boolean;
  /** Refused in words that name one of them: whether the question is to be asked without it, which is so from now on. */
  named(words: string): boolean;
  /** Refused, or failed by itself (`failed`), and nothing says why: whether there was one it has never answered with, which is now left out, to see. */
  unsure(failed: boolean): boolean;
  /** Something else was changed in the question, or it failed again: what was left out last says nothing. */
  other(): void;
  took(): void;
}

/** What goes with one question, asked once or again. `changed`: the level was changed in its conversation. */
export function openBeside(service: Extras, conversation: string | undefined, messages: readonly Message[], changed = false): Beside {
  const name = service.naming === undefined || conversation === undefined ? undefined : service.naming(nameOf(conversation));
  const there = new Set<Extra>();
  if (name !== undefined && service.takes.get('name') !== false) there.add('name');
  if (service.marking && service.takes.get('marks') !== false && messages.some((message) => message.role === 'assistant' && message.parts.some(marked))) there.add('marks');
  if (changed && service.between && service.takes.get('level') !== false) there.add('level');
  /** Left out of the last request alone, to see whether it was that. */
  let tried: { readonly failed: boolean; readonly what: readonly Extra[] } | undefined;
  return {
    naming: () => (there.has('name') ? name : undefined),
    given: (parts) => (there.has('marks') ? parts : parts.map(unmarked)),
    between: () => there.has('level'),
    named(words) {
      const one = [...there].find((extra) => SAYS[extra].test(words));
      if (one === undefined) return false;
      service.takes.set(one, false);
      return there.delete(one);
    },
    unsure(failed) {
      const what = [...there].filter((extra) => service.takes.get(extra) !== true);
      if (what.length === 0) return false;
      for (const extra of what) there.delete(extra);
      tried = { failed, what };
      return true;
    },
    other: () => void (tried = undefined),
    took() {
      for (const extra of there) service.takes.set(extra, true);
      for (const extra of tried?.what ?? []) {
        const times = (service.failed.get(extra) ?? 0) + 1;
        service.failed.set(extra, times);
        // A failure of its own may have been only that: twice, it is taken for this.
        if (tried?.failed === false || times > 1) service.takes.set(extra, false);
      }
      tried = undefined;
    },
  };
}
