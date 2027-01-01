/**
 * A short name for a session: asked of a model once, after the first turn that says what it is about ended, with the
 * beginning of what the person said and of what they were answered. A greeting says nothing of it: until more is said,
 * and when no model answers, the session goes by the person's first words. One question, no tools, a line back; the
 * person's own name for it always stands. Pure: a face runs `greets` too.
 */

import type { Cost, Model } from '@sccode/kernel';

const ASK = 'Name this conversation for a list of conversations: what it is about, in the language the person wrote in, at most 8 words, or 16 characters in Chinese or Japanese. Answer with the name alone: no quotes, no full stop. If nothing in it says what it is about yet, answer with a dash.';

/** Told apart by the fake model of the window's trials. */
export const TITLE_ASKED = ASK;

/** What is shown of each side: its beginning. */
const SAID = 700;
const ANSWERED = 400;
const LONGEST = 60;

/** Greetings in scripts written without spaces, and in those with them; in either, what may be said around one. */
const GREETING = /(?:大家|各位)?(?:早上|上午|中午|下午|晚上|[你您妳]们?|[你妳]們|大家|各位)好|哈[喽啰罗囉嘍羅]|早安|午安|晚安|[嗨嘿喂]|[你您妳]?在(?:吗|嗎|么|不在|不)(?![\p{Script=Han}])|こんにち[はわ]|こんばん[はわ]|おはよう(?:ございます)?|もしもし|はじめまして|안녕(?:하세요|하십니까)?/gu;
const GREETING_WORD = /(?<![\p{L}\p{N}-])(?:hi|hiya|hello|hey|heya|yo|greetings|good (?:morning|afternoon|evening|day)|hola|buenas|bonjour|salut|hallo|guten (?:morgen|tag|abend)|ciao|olá|привет|здравствуйте)(?![\p{L}\p{N}-])/giu;
const AROUND = /(?<![\p{L}\p{N}-])(?:there|again|everyone|all|sccode)(?![\p{L}\p{N}-])|[啊呀哦噢呢啦哈哟喲嘛吧吗嗎]/giu;
/** Longer than any greeting. */
const GREETING_LONGEST = 60;

/** Whether words only greet: they say nothing of what a session is about. */
export function greets(text: string): boolean {
  if (text.length > GREETING_LONGEST) return false;
  const left = text.replace(GREETING, ' ').replace(GREETING_WORD, ' ');
  return left !== text && !/[\p{L}\p{N}]/u.test(left.replace(AROUND, ' '));
}

const QUOTES: readonly (readonly [string, string])[] = [['"', '"'], ["'", "'"], ['“', '”'], ['‘', '’'], ['「', '」'], ['『', '』'], ['《', '》'], ['`', '`'], ['**', '**']];

/** A name is drawn as it stands, in a tab and in lists: the marks of code around a word are not. */
export const unmarked = (text: string): string => text.replaceAll('`', '');

/** The start of an answer as one plain line, for a list: without its code blocks, pictures and tables, and without the marks of the rest. */
export function plainLine(text: string, most: number): string {
  const plain = text
    // Marks and blocks are left out of it: some more is read than is kept.
    .slice(0, most * 10)
    .replace(/^[ \t]*(`{3,}|~{3,})[\s\S]*?(?:\n[ \t]*\1[`~]*[ \t]*$|$(?![\s\S]))/gm, ' ')
    .replace(/^[ \t]*(?:\|.*|(?:[-*_][ \t]*){3,})$/gm, ' ')
    .replace(/!\[[^\]\n]*\]\([^)\n]*\)/g, ' ')
    .replace(/\[([^\]\n]+)\]\([^)\n]*\)/g, '$1')
    .replace(/^[ \t]*(?:>[ \t]*)*(?:#{1,6}[ \t]+|[-*+][ \t]+(?:\[[ xX]\][ \t]+)?)?/gm, '')
    .replace(/(\*\*|~~)(?=\S)([\s\S]*?\S)\1/g, '$2')
    .replace(/(?<![\w*])\*(?=[^\s*])([^*\n]*[^\s*])\*(?![\w*])/g, '$1');
  const line = unmarked(plain).replace(/\s+/g, ' ').trim();
  return line.length > most ? `${line.slice(0, most - 1)}…` : line;
}

const sentences = new Intl.Segmenter('en', { granularity: 'sentence' });
/** The longest a sentence is kept for a name; of scripts whose characters are twice as wide, half as many. */
const CALLED = 60;
const DOUBLE = /[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Hangul}]/u;
const TELLS = /[\p{L}\p{N}]/u;
/** What a scheduled task is called wherever it is named: the name it was given, else the first sentence of what it does, without its marks and cut short. */
export function taskName({ name, task }: { readonly name?: string | undefined; readonly task: string }): string {
  if (name !== undefined) return name;
  const lines = task.split('\n').map((line) => plainLine(line.replace(/^\s*\d+[.)、]\s*/, ''), line.length + 1));
  const first = lines.find((line) => TELLS.test(line)) ?? task.trim();
  const said = ([...sentences.segment(first)].find(({ segment }) => TELLS.test(segment))?.segment ?? first).trim().replace(/(?<![.。])[.。：:]$/, '');
  const [all, most] = [[...said], DOUBLE.test(said) ? CALLED / 2 : CALLED];
  return all.length > most ? `${all.slice(0, most - 1).join('')}…` : said;
}

/** The name in what the model answered; undefined when there is none. */
export function titleIn(text: string): string | undefined {
  let name = text.split('\n').find((line) => line.trim() !== '')?.trim() ?? '';
  name = name.replace(/^#+\s*/, '').replace(/^(?:title|name|标题|標題)\s*[:：]\s*/i, '');
  for (let again = true; again; ) {
    again = false;
    for (const [open, close] of QUOTES) {
      if (name.length <= open.length + close.length || !name.startsWith(open) || !name.endsWith(close)) continue;
      name = name.slice(open.length, -close.length).trim();
      again = true;
    }
    const plain = name.replace(/[.。]$/, '');
    if (plain !== name) [name, again] = [plain, true];
  }
  return !/[\p{L}\p{N}]/u.test(name) || name.length > LONGEST ? undefined : unmarked(name);
}

/** Asks for one; what it cost, whether or not there is one. */
export async function askTitle(model: Model, about: { readonly said: string; readonly answered: string }, signal: AbortSignal): Promise<{ readonly title?: string; readonly cost: Cost }> {
  const text = `The person: ${about.said.slice(0, SAID)}\n\nThe answer: ${about.answered.slice(0, ANSWERED)}`;
  try {
    const answer = await model.ask({ system: ASK, tools: [], messages: [{ role: 'user', who: 'app', parts: [{ type: 'text', text }], source: { session: 'title', line: 0 } }] }, signal, () => undefined);
    if ('failure' in answer) return { cost: answer.cost ?? {} };
    const title = titleIn(answer.said.flatMap((part) => (part.type === 'text' ? [part.text] : [])).join(''));
    return { cost: answer.cost, ...(title === undefined ? {} : { title }) };
  } catch {
    // The first words stay its name.
    return { cost: {} };
  }
}
