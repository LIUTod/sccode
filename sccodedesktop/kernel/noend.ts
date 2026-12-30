/**
 * Whether an answer without a call ends the turn, as far as its form tells: it does, unless it holds nothing, a call
 * written as words, words its service marks as said on the way, or words that stop at a step they announce. The model
 * takes that step for one under way, and the person is left waiting: what the model is told is only that nothing came of
 * it. Whether the work is done stays the model's to say: asked again, it goes on or ends.
 */

import type { TurnLeft } from '@sccode/home/format';

import type { Answer } from './types.ts';

/** What an answer that is no end left undone, and what the model is told of it; undefined for one that is. */
export function noEnd({ said, written }: Pick<Answer, 'said' | 'written'>): { readonly left: TurnLeft; readonly told: string } | undefined {
  if (written === true) return { left: 'written', told: 'That answer held a tool call written as words: it reached no tool, and nothing of it was run. The turn goes on.' };
  const text = said.flatMap((part) => (part.type === 'text' ? [part.text] : [])).join('\n');
  if (text.trim() === '') return { left: 'empty', told: 'That answer came back empty: no words and no tool call. The turn goes on.' };
  const last = said.findLast((part) => part.type === 'text' && part.text.trim() !== '');
  if (last?.type === 'text' && last.phase === ON_THE_WAY) return { left: 'commentary', told: 'That answer was words on the way, as the model service marks them (commentary), with no tool call in it: nothing was done after them. The turn goes on; it ends with an answer that is done, or that waits for the person.' };
  if (announces(text)) return { left: 'named', told: 'That answer ended by naming a next step, with no tool call in it: nothing of that step was done. The turn goes on; it ends with an answer that is done, or that waits for the person.' };
  return undefined;
}

/** What a service calls the words a model says while it works, with more to come (`Part.phase`). */
const ON_THE_WAY = 'commentary';

/**
 * Whether words end at a step their writer is about to take: at a colon with nothing after it, or in a last sentence
 * that opens by saying so. No more is read into them: what else a sentence may mean is not for a table of words, and
 * one that asks something of the person first is theirs to answer.
 */
export function announces(text: string): boolean {
  // Code at the end is what was to be shown, whatever its last line is.
  if (/(?:```|~~~)\s*$/u.test(text)) return false;
  const words = text.replace(/(?<![\s*_`])[\s*_`]+$/u, '');
  if (/[:：]$/u.test(words)) return true;
  const sentences = words.split(/\n+|(?<=[。！!？?])(?=[^。！!？?])|(?<=\.)\s+/u);
  const last = (sentences.pop() ?? '').replace(/^[\s*_`>#-]+/u, '');
  if (/[?？]$/u.test(last) || /[?？]$/u.test(sentences.at(-1) ?? '')) return false;
  return (OPENS.test(last) || OPENS_EN.test(last)) && !DONE.test(last) && !THEIRS.test(last);
}

/** 我来看一下, 让我检查, 接下来我先跑测试, 正在改, in both forms of the script. */
const OPENS = new RegExp(
  '^(?:(?:好[的嘞]?|明白|收到|那么?|那麼|现在|現在|接下[来來]|下面|下一步|首先|接着|接著|同时|同時)[，,：:]?)*' +
    '(?:我(?:现在|現在|接下[来來]|就|会|會|直接)*(?:[来來先去]|开始|開始|接着|接著|继续|繼續|这就|這就|马上|馬上|立刻|立即|现在|現在)' +
    '|我(?:看|查|试|試|跑|读|讀|找)一?[下眼遍]|[让讓]我(?![们們])|(?:正在|马上|馬上|这就|這就|现在开始|現在開始)(?!.{0,6}的))',
  'u',
);
const OPENS_EN = /^(?:(?:ok(?:ay)?|sure|great|now|next|first|so|and)[ ,]+)*(?:let me|let['’]s|i['’]ll|i will|i['’]m going to|i am going to)\s+(?!know\b|be\b|leave\b|stop\b|explain\b|say\b|wait\b)/iu;
/** 我先跑了一遍: it was done. */
const DONE = /^[^，,；;。]*(?:已|刚|剛|了(?!解))/u;
/** It speaks to the person, or waits for something. */
const THEIRS = /[你您]|\b(?:you|your|if|once|when|until|unless|after|later)\b/iu;
