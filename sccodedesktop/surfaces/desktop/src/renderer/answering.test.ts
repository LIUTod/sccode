/** Questions on the way to their answers: which are on one card, what a press changes, what is sent, what is kept. */

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { answerOf, askedWords, cardsOf, give, givenTo, goOn, goTo, isAnswered, isDone, lacking, letGoOf, placeOf, press, together, type Given } from './answering.ts';
import type { Question } from './store.ts';

const ask = (question: number, more: Partial<Question> = {}): Question => ({ question, session: 's', kind: 'answer', text: `question ${String(question)}`, ...more });
const none: Given = { chosen: [], words: '' };

describe('the cards of what waits', () => {
  it('the questions of one asker are one card, a key is one of its own, each where its first came', () => {
    const waiting = [ask(1), ask(2, { kind: 'key' }), ask(3, { member: 'api' }), ask(4), ask(5, { kind: 'key' }), ask(6, { session: 't' }), ask(7, { member: 'api' })];
    expect(cardsOf(waiting).map((card) => [card.id, card.kind, card.questions.map((one) => one.question)])).toEqual([
      [1, 'answer', [1, 4]],
      [2, 'key', [2]],
      [3, 'answer', [3, 7]],
      [5, 'key', [5]],
      [6, 'answer', [6]],
    ]);
    expect([together(ask(1), ask(2)), together(ask(1), ask(2, { member: 'api' })), together(ask(1, { kind: 'key' }), ask(2, { kind: 'key' }))]).toEqual([true, false, false]);
  });

  it('are said in one line: the question itself, or how many and the first', () => {
    expect(cardsOf([ask(1, { text: '\nWhich one?\nMore about it.' })]).map(askedWords)).toEqual(['Which one?']);
    expect(cardsOf([ask(1, { text: '保存在哪里？' }), ask(2)]).map(askedWords)).toEqual(['2 个问题：保存在哪里？']);
  });
});

describe('what is given to a question', () => {
  const one = ask(1, { options: ['a', 'b', 'c'] });
  const several = ask(2, { options: ['a', 'b', 'c'], multiple: true });

  it('one option takes the place of the other, or several stand together in their order; pressed again, a mark goes', () => {
    expect(press(press(none, one, 'b'), one, 'a').chosen).toEqual(['a']);
    expect(press(press(none, one, 'b'), one, 'b').chosen).toEqual([]);
    expect(press(press(none, several, 'c'), several, 'a').chosen).toEqual(['a', 'c']);
    expect(press({ chosen: ['a', 'c'], words: 'x' }, several, 'a')).toEqual({ chosen: ['c'], words: 'x' });
  });

  it('passed over, what was chosen stays, and a press on it takes the skip back', () => {
    const skipped: Given = { chosen: ['a'], words: '', skipped: true };
    expect([isAnswered(skipped), isDone(skipped)]).toEqual([false, true]);
    expect(press(skipped, one, 'a')).toEqual({ chosen: ['a'], words: '' });
    expect(press(skipped, several, 'b')).toEqual({ chosen: ['a', 'b'], words: '' });
  });

  it('goes back as it was given: one choice as it reads, several as such, words with them or alone, nothing as passed over', () => {
    expect(answerOf(one, { chosen: ['a'], words: ' ' })).toEqual({ value: 'a' });
    expect(answerOf(one, { chosen: ['a'], words: ' for now ' })).toEqual({ value: ['a'], words: 'for now' });
    expect(answerOf(several, { chosen: ['a'], words: '' })).toEqual({ value: ['a'] });
    expect(answerOf(several, { chosen: ['a', 'c'], words: 'x' })).toEqual({ value: ['a', 'c'], words: 'x' });
    expect(answerOf(several, { chosen: [], words: ' none of them ' })).toEqual({ value: 'none of them' });
    expect(answerOf(one, none)).toEqual({ value: null });
    expect(answerOf(one, { chosen: ['a'], words: 'x', skipped: true })).toEqual({ value: null });
  });

  it('the next that lacks an answer is after this one, then round to those before', () => {
    const [done, skipped] = [{ chosen: ['a'], words: '' }, { ...none, skipped: true as const }];
    expect(lacking([none, none, none], 0)).toBe(1);
    expect(lacking([none, done, skipped, done], 3)).toBe(0);
    expect(lacking([done, none, done], 1)).toBeUndefined();
    expect(lacking([done, skipped], 0)).toBeUndefined();
  });
});

describe('answers not sent yet', () => {
  let stored: Record<string, string> = {};
  beforeEach(() => {
    vi.useFakeTimers();
    stored = {};
    vi.stubGlobal('localStorage', { getItem: (key: string) => stored[key] ?? null, setItem: (key: string, value: string) => void (stored[key] = value) });
  });
  afterEach(() => {
    letGoOf(() => true);
    vi.useRealTimers();
    vi.unstubAllGlobals();
    vi.resetModules();
  });

  it('are found again after the window has been away', async () => {
    give(ask(11), { chosen: ['a'], words: 'and b' });
    vi.advanceTimersByTime(1000);
    vi.resetModules();
    const again = await import('./answering.ts');
    expect(again.givenTo(ask(11))).toMatchObject({ chosen: ['a'], words: 'and b' });
    expect(again.givenTo(ask(12))).toEqual(none);
  });

  it('the question looked at is known by its card, and is the first when it is gone', () => {
    const [card] = cardsOf([ask(1), ask(2), ask(3)]);
    expect(placeOf(card!)).toBe(0);
    goTo(ask(3));
    expect(placeOf(card!)).toBe(2);
    expect(placeOf(cardsOf([ask(3, { member: 'api' }), ask(4, { member: 'api' })])[0]!)).toBe(0);
    expect(placeOf(cardsOf([ask(8), ask(9)])[0]!)).toBe(0);
  });

  it('a press that goes on in a moment, and what the person does before it does: one question on, not two; writing stays', () => {
    const [card] = cardsOf([ask(1), ask(2), ask(3)]);
    goTo(ask(1));
    give(ask(1), { chosen: ['a'], words: '' });
    goOn(card!, 180);
    expect(placeOf(card!)).toBe(0);
    vi.advanceTimersByTime(180);
    expect(placeOf(card!)).toBe(1);
    goTo(ask(1));
    goOn(card!, 180);
    goOn(card!);
    vi.advanceTimersByTime(1000);
    expect(placeOf(card!)).toBe(1);
    goTo(ask(1));
    goOn(card!, 180);
    give(ask(1), { chosen: ['a'], words: 'and' });
    vi.advanceTimersByTime(1000);
    expect(placeOf(card!)).toBe(0);
  });

  it('let go, what was written for them is given back by session; what was passed over is not', () => {
    give(ask(1), { chosen: [], words: ' keep this ' });
    give(ask(2), { chosen: ['a'], words: 'and this' });
    give(ask(3), { chosen: [], words: 'not this', skipped: true });
    give(ask(4, { session: 't' }), { chosen: ['a'], words: '' });
    give(ask(5, { session: 't' }), { chosen: [], words: 'waits still' });
    expect([...letGoOf((question) => question < 5)]).toEqual([['s', 'keep this\nand this']]);
    expect(givenTo(ask(1))).toEqual(none);
    expect(givenTo(ask(5)).words).toBe('waits still');
    expect(letGoOf((question) => question < 5).size).toBe(0);
  });
});
