/**
 * A call that came as words. A model writes its calls in marks of its own, which its service reads and passes on as
 * calls; now and then the service does not recognise them, and they arrive as the end of an answer that looks finished,
 * with nothing run. They are found here and taken out of what was said; they are not run. Words that tell how a call is
 * written look the same, so it is one only when it names a tool of this very question, stands outside code and
 * quotations, and nothing is said after it.
 */

import type { Part } from '@sccode/home/format';

/** A mark that opens a call or a list of them and has no name in it. */
const OPENS = String.raw`<(?:[｜|][^<>=\n]{0,60}|(?:[\w.-]{1,40}:)?(?:tool_calls?|function_calls?))>\s{0,8}`;
const NAME = String.raw`([\w.-]{1,128}?)`;
/** The name in a mark of its own: `invoke name="…"`, `function=…`. */
const IN_A_MARK = String.raw`<(?:[｜|][^<>=\n]{0,60}[｜|])?\s?(?:[\w.-]{1,40}:)?(?:invoke\s+name=["']?|function=)${NAME}["']?>(?=\s*(?:[<{]|$))`;
/** Or after one: in JSON, or bare, maybe with its kind before it and its number after it. */
const AFTER_ONE = String.raw`(?:\{\s{0,8}"name"\s{0,8}:\s{0,8}"${NAME}"|(?:function<[｜|][^<>=\n]{0,60}>|functions\.)?${NAME}(?::\d+)?[ \t]*(?=[<{\n]|$))`;
/** At the start of a line; marks made of tokens, which no one types, also right after the words. */
const CALL = new RegExp(String.raw`(?:(?<=^ {0,3})(?=<)|(?=<[｜|]))(?:(?:${OPENS}){0,4}${IN_A_MARK}|(?:${OPENS}){1,4}${AFTER_ONE})`, 'gm');
const CLOSES = /<(?:\/(?:[｜|][^<>\n]{0,60}[｜|])?\s?(?:[\w.-]{1,40}:)?(?:tool_calls?|function_calls?|invoke|function)|[｜|][^<>=\n]{0,60}end[^<>=\n]{0,20})>/g;

/** Whether the words up to `at` leave it inside a code block, code within a line, or a quotation. */
function quoted(text: string, at: number): boolean {
  const before = text.slice(0, at);
  const line = before.slice(before.lastIndexOf('\n') + 1);
  const fences = before.match(/^ {0,3}(?:```|~~~)/gm)?.length ?? 0;
  return fences % 2 === 1 || (line.match(/`/g)?.length ?? 0) % 2 === 1 || /^\s*>|["'“‘「『《]\s*$/.test(line);
}

/** Nothing is said after the last mark that closes; one cut off has none. */
const toItsEnd = (words: string): boolean => words.slice([...words.matchAll(CLOSES)].map((one) => one.index + one[0].length).at(-1) ?? words.length).trim() === '';

/** What was said without the call written out at its end, and whether there was one. `tools`: the names of those the question was asked with. */
export function withoutWritten(said: readonly Part[], tools: readonly string[]): { readonly said: readonly Part[]; readonly written: boolean } {
  const last = said.at(-1);
  if (last?.type !== 'text' || !last.text.includes('<')) return { said, written: false };
  const { text } = last;
  let from = text.length;
  for (const one of [...text.matchAll(CALL)].reverse()) {
    if (!tools.includes(one[1] ?? one[2] ?? one[3] ?? '') || quoted(text, one.index)) continue;
    if (!toItsEnd(text.slice(one.index, from))) break;
    from = one.index;
  }
  if (from === text.length) return { said, written: false };
  const rest = text.slice(0, from).trimEnd();
  return { said: [...said.slice(0, -1), ...(rest === '' ? [] : [{ ...last, text: rest }])], written: true };
}
