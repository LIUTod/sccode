import { describe, expect, it } from 'vitest';

import type { ImportSaid, SessionSummary } from '@sccode/session/protocol';

import { broughtWith, rowsIn } from './imported.ts';

const summary = (id: string, from?: SessionSummary['from']): SessionSummary => ({ id, project: '/work/shop', title: 'later words', updated: '2026-12-23T00:00:00.000Z', running: false, turn: 0, ...(from === undefined ? {} : { from }) }) as SessionSummary;

describe('a conversation brought in', () => {
  it('whose it is: the session’s own, or the one a fork goes back to; under its own title, not the session’s', () => {
    const summaries = [summary('a', { imported: 'scream-code', title: '购物车', at: '2026-11-30T02:00:00.000Z' }), summary('b', { session: 'a', turn: 2 }), summary('c')];
    expect(broughtWith(summaries, 'a')).toBe(summaries[0]);
    expect(broughtWith(summaries, 'b', [{ session: 'a' }])).toBe(summaries[0]);
    expect(broughtWith(summaries, 'b')).toBeUndefined();
    expect(broughtWith(summaries, 'c')).toBeUndefined();
    expect(broughtWith(summaries, 'gone')).toBeUndefined();
  });

  it('its messages one by one, tools used one after another together, each under a name that stays', () => {
    const said: ImportSaid[] = [
      { who: 'note', text: '(left out)' },
      { who: 'person', text: 'a' },
      { who: 'tool', text: 'Read `a`', output: '1' },
      { who: 'tool', text: 'shell `b`' },
      { who: 'agent', text: 'done' },
      { who: 'meanwhile', text: 'b' },
      { who: 'tool', text: 'todo' },
    ];
    const rows = rowsIn(4000, said);
    expect(rows.map((row) => [row.who, row.said.length])).toEqual([['note', 1], ['person', 1], ['tool', 2], ['agent', 1], ['meanwhile', 1], ['tool', 1]]);
    expect(rows.map((row) => row.key)).toEqual(['i:4000:0', 'i:4000:1', 'i:4000:2', 'i:4000:4', 'i:4000:5', 'i:4000:6']);
  });
});
