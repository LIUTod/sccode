/**
 * What the model's context is made of, by kind: what it is told, its tools, the conversation, the
 * notes and skills, what came along as files. A service counts a whole request and never its parts, so these are
 * weights by the length of each part, near enough to say what takes the room; a face scales them to the service's
 * count and says they are near. Pure: from the context as the record gives it.
 */

import type { Context, Part, ToolDeclaration } from '@sccode/home/format';

import { PICTURE_TOKENS } from './tokens.ts';

export interface Composition {
  /** Tokens by length (`tokens.ts`), not the service's. */
  readonly system: number;
  readonly tools: number;
  readonly talk: number;
  readonly known: number;
  readonly files: number;
  readonly count: { readonly tools: number; readonly notes: number; readonly skills: number; readonly files: number };
}

/** The parts told, in their order: in the system text (in an older record all of them), and before the conversation. */
const HEADINGS = ['# How you work', '# What you know', '# Where you are', '# Skills', '# Instructions for agents', '# Now'] as const;
const HERE = ['# What you know about this project', '# Skills of this project', '# This project', '# Now'] as const;
/** The part of the system text under one heading, up to the next of these. */
function under(system: string, heading: (typeof HEADINGS)[number]): string {
  const from = system.indexOf(`\n\n${heading}`);
  if (from < 0) return '';
  const ends = HEADINGS.slice(HEADINGS.indexOf(heading) + 1).map((next) => system.indexOf(`\n\n${next}`, from + 2)).filter((at) => at > 0);
  return system.slice(from, ends.length === 0 ? undefined : Math.min(...ends));
}
/** The same of what is told before the conversation. Looked for from its end: a project's instructions, first in it, may have any heading. */
function underHere(here: string, heading: (typeof HERE)[number]): string {
  let end = here.length;
  for (const one of [...HERE].reverse()) {
    const from = `\n\n${here}`.lastIndexOf(`\n\n${one}\n\n`, end);
    if (one === heading) return from < 0 ? '' : here.slice(from, end);
    if (from >= 0) end = from;
  }
  return '';
}
const items = (texts: readonly string[]): number => texts.reduce((sum, text) => sum + (text.match(/^- /gm)?.length ?? 0), 0);

/**
 * What the model is given besides the conversation as the person sees it, word for word: nothing else goes to it.
 * `known` is in `system` and `here` too; `words` are the program's own in the conversation, in their order.
 */
export interface Told {
  readonly system: string;
  readonly here: string;
  readonly tools: readonly ToolDeclaration[];
  readonly known: string;
  readonly words: readonly string[];
}

const knownIn = ({ system, here }: Pick<Context, 'system' | 'here'>): { readonly notes: readonly string[]; readonly skills: readonly string[] } => ({
  notes: [under(system, '# What you know'), underHere(here, '# What you know about this project')],
  skills: [under(system, '# Skills'), underHere(here, '# Skills of this project')],
});

export function toldIn(context: Pick<Context, 'system' | 'here' | 'tools' | 'messages'>): Told {
  const { notes, skills } = knownIn(context);
  return {
    system: context.system,
    here: context.here,
    tools: context.tools,
    known: [...notes, ...skills].map((text) => text.trim()).filter((text) => text !== '').join('\n\n'),
    words: context.messages.flatMap((message) => (message.role === 'user' && message.who === 'app' ? [message.parts.flatMap((part) => (part.type === 'text' && part.name === undefined ? [part.text] : [])).join('\n')] : [])).filter((text) => text !== ''),
  };
}

export function compositionOf(context: Pick<Context, 'system' | 'here' | 'tools' | 'messages'>, rough: (text: string) => number): Composition {
  const { notes, skills } = knownIn(context);
  const known = [...notes, ...skills].reduce((sum, text) => sum + rough(text), 0);
  let talk = 0;
  let files = 0;
  let count = 0;
  const add = (part: Part): void => {
    if (part.type === 'text' && part.name === undefined) talk += rough(part.text);
    // Handed back as the service wrote it, or as its words.
    else if (part.type === 'think') talk += rough(part.opaque ?? part.text);
    else {
      count += 1;
      files += part.type === 'image' ? PICTURE_TOKENS : rough(part.type === 'text' ? part.text : `${part.name ?? ''} ${part.path}`);
    }
  };
  for (const message of context.messages) {
    message.parts.forEach(add);
    if (message.role === 'assistant') for (const call of message.calls) talk += rough(call.argsText ?? JSON.stringify(call.args ?? {})) + rough(call.tool);
  }
  const whole = (n: number): number => Math.round(n);
  return {
    system: whole(rough(context.system) + rough(context.here) - known),
    tools: whole(rough(JSON.stringify(context.tools))),
    talk: whole(talk),
    known: whole(known),
    files: whole(files),
    count: { tools: context.tools.length, notes: items(notes), skills: items(skills), files: count },
  };
}
