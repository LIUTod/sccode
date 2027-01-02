/**
 * What a turn was for, in one line, where turns are listed (going back, the changes of one turn): the person's words,
 * what went with them where they wrote none, or what the program began it with, said as the conversation says it. The
 * program's own words are written for the model (`appwords.ts`) and are not shown as they are.
 */

import type { Item, TurnView } from '@sccode/session/transcript';

import { appWords } from './appwords.ts';
import { readComments } from './comments.ts';
import { endedIn, sayingOf } from './endednews.ts';
import { t } from './i18n.ts';
import { splitQuotes } from './inputs.ts';
import { elementSaid, sentWith } from './pointing.ts';

type Words = Extract<Item, { kind: 'words' }>;

/** As much of the words as is looked at: what was asked may hold a whole file. */
const LOOKED_AT = 1000;
const MOST = 120;
const inLine = (text: string): string => text.replace(/\s+/g, ' ').trim();
/** What was said, without a long text brought along with it. */
const textOf = ({ parts }: Words): string => parts.flatMap((part) => (part.type === 'text' && part.name === undefined ? [part.text] : [])).join('\n');

/** What the person said, without the code their comments carry and what they quote; of words with none, what went with them. */
function saidIn(words: Words): string {
  const text = textOf(words);
  const said = readComments(text);
  const typed = inLine(splitQuotes((said?.typed ?? text).trimStart()).rest.slice(0, LOOKED_AT));
  if (typed !== '') return typed;
  if (said !== undefined) return t('对改动的意见 · {n} 条', { n: said.comments.length });
  const { elements, pasted } = sentWith(words.parts);
  const names = [...elements.map((one) => elementSaid(one.name)), ...pasted.map((one) => one.name), ...words.parts.flatMap((part) => (part.type === 'file' ? [part.name ?? part.path.split(/[\\/]/).at(-1)!] : []))];
  return names.length > 0 ? names.join(t('、')) : words.parts.some((part) => part.type === 'image') ? t('图片') : inLine(text);
}

/** Empty where it began with nothing a person would read. */
export function askedOf(turn: Pick<TurnView, 'items' | 'again'>): string {
  // What came once it was at work was added to it.
  const end = turn.items.findIndex((item) => item.kind !== 'words' || item.who === 'agent');
  const began = turn.items.slice(0, end < 0 ? turn.items.length : end).filter((item) => item.kind === 'words');
  const words = began.find((item) => item.who === 'person' || item.who === 'lead');
  if (words !== undefined) return saidIn(words).slice(0, MOST);
  for (const item of began) {
    const ended = endedIn(textOf(item), item.line);
    const line = typeof ended === 'object' ? `${sayingOf(ended)} · ${ended.name}` : appWords(textOf(item));
    if (line !== undefined) return inLine(line).slice(0, MOST);
  }
  return turn.again === undefined ? '' : t('重试第 {n} 轮', { n: turn.again });
}
