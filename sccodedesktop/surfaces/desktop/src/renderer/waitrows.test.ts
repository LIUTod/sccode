import { describe, expect, it } from 'vitest';

import { partsShown, stillAsked, waitRows, type Asked } from './waitrows.ts';

const said = (text: string, at: string, more: object = {}) => ({ parts: [{ type: 'text' as const, text }], who: 'person' as const, at, joins: true, ...more });
const later = (n: number, text: string) => ({ n, text, files: 0, parts: [{ type: 'text' as const, text }] });
const now = { spoken: [], later: [], asked: [] as readonly Asked[], lines: [], idle: false };
const states = (given: Parameters<typeof waitRows>[0]): readonly (readonly [string, string])[] => waitRows(given).map((one) => [one.text, one.state] as const);

describe('the messages over the input', () => {
  it('has those of this turn before those for after it, each group as it was said', () => {
    expect(states({ ...now, spoken: [said('a', '1', { waits: 'step' }), said('b', '2', { waits: 'answer' })], later: [later(4, 'c'), later(7, 'd')] })).toEqual([
      ['a', 'step'],
      ['b', 'answer'],
      ['c', 'after'],
      ['d', 'after'],
    ]);
  });
  it('leaves those that begin a turn to the conversation', () => {
    expect(states({ ...now, spoken: [said('a', '1', { joins: false })] })).toEqual([]);
  });
  it('says of one that nothing holds up that it is being added', () => {
    expect(waitRows({ ...now, spoken: [said('a', '1')] })[0]).toMatchObject({ state: 'joining', now: false, back: true });
  });
  it('says of those left over from a turn that was stopped or failed that they were not sent', () => {
    expect(states({ ...now, idle: true, later: [later(1, 'a')] })).toEqual([['a', 'unsent']]);
  });
  it('has the words the lead said to a member, which are not the person\'s to take back', () => {
    expect(waitRows({ ...now, spoken: [said('a', '1', { who: 'lead', waits: 'step' })] })[0]).toMatchObject({ lead: true, now: false, back: false });
  });

  describe('asked for at once', () => {
    it('cannot be asked for twice', () => {
      expect(waitRows({ ...now, spoken: [said('a', '1', { waits: 'answer' })] })[0]).toMatchObject({ state: 'answer', now: true });
      expect(waitRows({ ...now, spoken: [said('a', '1', { waits: 'answer' })], asked: [{ key: '1', text: 'a', since: '1', over: false }] })[0]).toMatchObject({ state: 'joining', now: false, back: false });
    });
    it('goes on saying what it waits for where a step cannot be cut short', () => {
      expect(waitRows({ ...now, spoken: [said('a', '1', { waits: 'step' })], asked: [{ key: '1', text: 'a', since: '1', over: true }] })[0]).toMatchObject({ state: 'step', now: false, back: true });
    });

    const asked: readonly Asked[] = [{ key: 'later-4', n: 4, text: 'c', parts: [], since: '5', over: false }];
    it('stays the same row as it leaves those for later and joins the turn', () => {
      expect(waitRows({ ...now, later: [later(4, 'c')], asked })).toMatchObject([{ key: 'later-4', state: 'joining', now: false, back: false }]);
      expect(waitRows({ ...now, asked })).toMatchObject([{ key: 'later-4', text: 'c', state: 'joining' }]);
      expect(waitRows({ ...now, spoken: [said('c', '6')], asked })).toMatchObject([{ key: 'later-4', text: 'c', state: 'joining' }]);
    });
    it('is not taken for the same words said earlier', () => {
      expect(waitRows({ ...now, spoken: [said('c', '3', { waits: 'step' }), said('c', '6')], asked }).map((one) => one.key)).toEqual(['3', 'later-4']);
    });
    it('is gone the moment the conversation has the words, or they begin a turn of their own', () => {
      const line = { line: 9, at: '7', turn: 1, kind: 'said', who: 'person', parts: [{ type: 'text', text: 'c' }], typedAt: '6' } as const;
      expect(waitRows({ ...now, lines: [line], asked })).toEqual([]);
      expect(waitRows({ ...now, spoken: [said('c', '6', { joins: false })], asked })).toEqual([]);
    });
    it('waits as before when the answer came and it is among those for later still: the record could not take it', () => {
      const back = { ...now, later: [later(4, 'c')], asked: [{ ...asked[0]!, over: true }] };
      expect(waitRows({ ...back, idle: true })[0]).toMatchObject({ key: 'later-4', state: 'unsent', now: true, back: true });
      expect(waitRows(back)[0]).toMatchObject({ state: 'after', now: true, back: true });
    });
    it('is kept in mind until its answer came and nothing of it is left, and no longer: the same words said again are others', () => {
      const [mine, over] = [asked[0]!, { ...asked[0]!, over: true }];
      const waits = said('c', '6', { waits: 'step' });
      const kept = (one: Asked, there: Partial<typeof now> = {}): boolean => stillAsked({ ...now, ...there, asked: [one] }).length === 1;
      expect([kept(mine), kept(mine, { later: [later(4, 'c')] as never })]).toEqual([true, true]);
      expect([kept(over, { spoken: [waits] as never }), kept({ key: '6', text: 'c', since: '6', over: true }, { spoken: [waits] as never })]).toEqual([true, true]);
      expect([kept(over), kept(over, { later: [later(4, 'c')] as never }), kept({ key: '6', text: 'c', since: '6', over: true })]).toEqual([false, false, false]);
    });
    it('is gone once the answer came, wherever the words are by then', () => {
      expect(waitRows({ ...now, asked: [{ ...asked[0]!, over: true }] })).toEqual([]);
    });
  });
});

describe('what a message is shown by', () => {
  const parts = (...all: readonly object[]) => all as never;
  it('is its own words on one line, without what is quoted before them', () => {
    expect(partsShown('> what the answer said\n\nshorter,\n  please', [])).toMatchObject({ words: 'shorter, please' });
    expect(partsShown('> only this', [])).toMatchObject({ words: 'only this' });
  });
  it('has the pictures apart from the files, and leaves out what an @ stands for', () => {
    const shown = partsShown('look', parts({ type: 'image', path: 'files/a.png', name: 'a.png' }, { type: 'file', path: '/x/notes.pdf', name: 'notes.pdf' }, { type: 'text', name: '@other', text: 'about it' }, { type: 'text', name: 'pasted text', text: 'one\ntwo' }));
    expect(shown.pictures.map((one) => one.path)).toEqual(['files/a.png']);
    expect(shown.others).toEqual([
      { kind: 'text', name: 'pasted text', text: 'one\ntwo' },
      { kind: 'file', name: 'notes.pdf' },
    ]);
  });
});
