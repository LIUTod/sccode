import { describe, expect, it } from 'vitest';

import type { TurnView } from '@sccode/session/transcript';

import { placesOf, rowsOf } from './memberrows.ts';
import { turnsNow } from './steady.ts';

const none = (): boolean => false;

describe('how a turn of it ended', () => {
  const ends = (how: Partial<TurnView>): unknown => rowsOf([{ n: 1, state: 'done', items: [], ...how } as unknown as TurnView]);
  it('is said when it was not done, or when its last answer left something undone', () => {
    expect(ends({})).toEqual([]);
    expect(ends({ state: 'stopped' })).toMatchObject([{ kind: 'note', text: '已停止', bad: false }]);
    expect(ends({ left: 'named' })).toMatchObject([{ kind: 'note', text: '最后的回复只说明了下一步，未执行', bad: false }]);
  });
  it('is said where its end, or all of it, could not be written', () => {
    const why = 'the record could not be written (ENOSPC: no space left on device, write)';
    const turn = (how: Partial<TurnView>): TurnView => ({ n: 1, state: 'running', items: [], ...how }) as unknown as TurnView;
    const note = { kind: 'note', text: '会话记录无法写入：磁盘空间不足', bad: true };
    expect(rowsOf(turnsNow([turn({})], true, undefined))).toEqual([]);
    expect(rowsOf(turnsNow([turn({})], false, undefined))).toMatchObject([{ text: '已中断' }]);
    expect(rowsOf(turnsNow([turn({})], false, why), why)).toMatchObject([note]);
    expect(rowsOf(turnsNow([turn({ state: 'done' })], false, why), why)).toMatchObject([note]);
  });
});

describe('whose the columns are', () => {
  it('gives those at work one each, in their order', () => {
    expect(placesOf([], ['a', 'b'], none)).toEqual(['a', 'b']);
  });

  it('leaves them alone while none begins', () => {
    const places = ['a', 'b', 'c'];
    expect(placesOf(places, ['b'], none)).toBe(places);
    expect(placesOf(places, [], none)).toBe(places);
  });

  it('puts one that begins in the place of one that ended; the others do not move', () => {
    expect(placesOf(['a', 'b', 'c'], ['a', 'c', 'd'], none)).toEqual(['a', 'd', 'c']);
    expect(placesOf(['a', 'b', 'c'], ['a', 'd', 'e', 'f'], none)).toEqual(['a', 'd', 'e', 'f']);
    expect(placesOf(['a', 'b', 'c'], ['a', 'd'], none)).toEqual(['a', 'd', 'c']);
  });

  it('keeps one that was chosen or is being read', () => {
    expect(placesOf(['a', 'b'], ['b', 'c'], (one) => one === 'a')).toEqual(['a', 'b', 'c']);
  });

  it('gives all the columns to the next lot', () => {
    expect(placesOf(['a', 'b', 'c'], ['d'], none)).toEqual(['d']);
    expect(placesOf(['a', 'b', 'c'], ['d'], (one) => one === 'c')).toEqual(['d', 'c']);
  });
});
