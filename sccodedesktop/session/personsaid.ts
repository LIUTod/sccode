/**
 * What the person said to a session last, for the workbench: in one line, cut short, with how much went with it. Their
 * words, a command of their own and a goal they set are; an answer to a question or to the lock is not. Told line by line
 * as the record grows (`doing.ts`), or read from a whole one (`went.ts`). Pure.
 */

import type { Line, Part } from '@sccode/home/format';

import { goalOf, type NextGoal } from './goal.ts';
import { partsOf } from './transcript.ts';

export interface PersonSaid {
  /** One line; empty when only pictures or files were sent. */
  readonly text: string;
  readonly pictures?: number;
  /** Files, and texts pasted in. */
  readonly files?: number;
  /** Not read yet: it joins the turn at work before its next step (`doing.ts`). */
  readonly waits?: true;
}

const CHARACTERS = 200;
/** So much of long words is looked at for their one line. */
const READ = 4000;
/** What the words begin with when parts of an answer are quoted in them: those are not the person's. */
const QUOTED = /^(?:(?:>(?: [^\n]*)?)?\n)+/;

const lineOf = (text: string): string => {
  const line = text.slice(0, READ).replace(/\s+/g, ' ').trim();
  return line.length > CHARACTERS ? `${line.slice(0, CHARACTERS - 1)}…` : line;
};

/** Of what was sent, as the record has it; undefined when nothing of it can be shown. */
export function saidOf(parts: readonly Part[]): PersonSaid | undefined {
  const whole = parts.flatMap((part) => (part.type === 'text' && part.name === undefined ? [part.text] : [])).join('\n');
  const own = whole.replace(QUOTED, '');
  const text = lineOf(own.trim() === '' ? whole : own);
  const pictures = parts.filter((part) => part.type === 'image').length;
  // What an `@` name in the words stands for goes with them by that name: the words say it.
  const files = parts.filter((part) => part.type === 'file' || (part.type === 'text' && part.name?.startsWith('@') === false)).length;
  if (text === '' && pictures === 0 && files === 0) return undefined;
  return { text, ...(pictures === 0 ? {} : { pictures }), ...(files === 0 ? {} : { files }) };
}

/** Told the lines of a record one after another. */
export function saying(): {
  readonly line: (line: Line) => void;
  /** The goal that waits for the turn at work to end; none does. */
  readonly next: (goal: NextGoal | undefined) => void;
  /** After an undo: what is the last then (`personIn`). */
  readonly back: (to: PersonSaid | undefined) => void;
  readonly now: () => PersonSaid | undefined;
} {
  let last: PersonSaid | undefined;
  /** The goal there is, by the line it was set after. */
  let from: number | undefined;
  /** Goals whose text is not said by the person as they begin: the model's own, and one that waited, said before. */
  const others = new Set<string>();
  let waits: string | undefined;
  return {
    line(line) {
      if (line.kind === 'said' && line.who === 'person') last = saidOf(partsOf(line)) ?? last;
      else if (line.kind === 'command') last = { text: lineOf(`!${line.command}`) };
      else if (line.kind === 'call' && line.tool === 'goal.set') others.add(String((line.args as { readonly goal?: unknown } | undefined)?.goal).trim());
      else if (line.kind === 'set' && line.what === 'goal') {
        const goal = goalOf(line.to);
        if (goal === undefined || goal.from === from) return;
        from = goal.from;
        if (line.by === 'person' && !others.delete(goal.text)) last = { text: lineOf(goal.text) };
      }
    },
    next(goal) {
      if (goal?.text === waits) return;
      waits = goal?.text;
      if (goal === undefined || goal.asked === true) return;
      last = { text: lineOf(goal.text) };
      others.add(goal.text);
    },
    back: (to) => void (last = to),
    now: () => last,
  };
}

/** Of a whole record. `turns`: those the conversation stands on; what was said in one undone is not the last any more. */
export function personIn(lines: readonly Line[], turns: readonly { readonly n: number }[]): PersonSaid | undefined {
  const stands = new Set([0, ...turns.map((turn) => turn.n)]);
  const said = saying();
  let at = 0;
  for (const line of lines) {
    if (line.kind === 'turn-start') at = line.n;
    else if (line.kind === 'undo') at = line.to;
    else if (stands.has(at)) said.line(line);
  }
  return said.now();
}
