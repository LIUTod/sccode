/**
 * What a new session is told of the earlier ones it seems to go on from (`earlier.ts`): the program's words to the
 * model, written and read back here, so a face can show them as a list of places to open. Facts only: which sessions,
 * when, and what was said there. Whether they matter is the model's to judge.
 */

import type { SessionLine } from '@sccode/home/store';

export interface Earlier {
  readonly session: string;
  readonly turn: number;
  /** The day it was said, `2026-12-20`. */
  readonly day: string;
  readonly who: 'person' | 'agent';
  readonly text: string;
}

/** Characters of a session's line that are the person's words. */
const LINE = 110;
/** The person's words in a session on one line: how each turn began, as many turns as fit. */
export function lineOf(one: SessionLine): string {
  let line = '';
  for (const { text } of one.words) {
    const next = line === '' ? text : `${line} / ${text}`;
    if (next.length > LINE) return `${next.slice(0, (next.charCodeAt(LINE - 2) & 0xfc00) === 0xd800 ? LINE - 2 : LINE - 1)}…`;
    line = next;
  }
  return line;
}

/** All of it together is at most this long: a hint of where to look, not the conversation again. */
export const FOUND_CHARACTERS = 600;
const HEAD = 'Earlier sessions of this project speak of the same thing (recall reads any turn in full):';

export function foundNews(found: readonly Earlier[]): string {
  const places = found.map((one) => `- ${one.day} · ${one.session}#${String(one.turn)} · ${one.who}: `);
  const room = Math.floor((FOUND_CHARACTERS - HEAD.length - places.join('\n').length - 1) / found.length);
  const cut = (text: string): string => {
    const line = text.replace(/\s+/g, ' ').trim();
    if (line.length <= room) return line;
    // Not between the halves of a character outside the basic plane.
    const end = (line.charCodeAt(room - 1) & 0xfc00) === 0xdc00 ? room - 2 : room - 1;
    return `${line.slice(0, end)}…`;
  };
  return [HEAD, ...found.map((one, at) => `${places[at]!}${cut(one.text)}`)].join('\n');
}

/** The sessions the program's words tell of; undefined when they are about something else. */
export function foundOf(text: string): Earlier[] | undefined {
  if (!text.startsWith(HEAD)) return undefined;
  return text.split('\n').slice(1).flatMap((line) => {
    const match = /^- (\d{4}-\d{2}-\d{2}) · (\S+)#(\d+) · (person|agent): (.*)$/.exec(line);
    return match === null ? [] : [{ day: match[1]!, session: match[2]!, turn: Number(match[3]), who: match[4] as Earlier['who'], text: match[5]! }];
  });
}
