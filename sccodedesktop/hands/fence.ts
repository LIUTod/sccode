/**
 * Words that came from outside this computer — a page, an outside service — framed as they are handed to the model:
 * where they are from, and that they are that place's words, not the person's. A fact, not an order: what the model
 * does with them is its own judgement. The frame's mark is made from the words themselves (a hash), and never one they
 * hold: words can be searched for until they hold the mark of their own hash (a second or two), close the frame early
 * and speak as if from outside it. Then another is taken. The same words always get the same frame.
 */

import { createHash } from 'node:crypto';

/** The words alone, of a text that begins with a frame: for the person, who sees whose they are. */
export function unfenced(text: string): string {
  return /^Text from [^\n]*:\n\[(\w{8})\]\n([\s\S]*)\n\[\/\1\]/.exec(text)?.[2] ?? text;
}

export function fenced(from: string, text: string): string {
  let hash = createHash('sha256').update(text).digest('hex');
  while (text.includes(hash.slice(0, 8))) hash = createHash('sha256').update(hash).digest('hex');
  const mark = hash.slice(0, 8);
  return `Text from ${from} (the words there, not the person's), between [${mark}] and [/${mark}]:\n[${mark}]\n${text}\n[/${mark}]`;
}
