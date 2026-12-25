/** What of another app is chosen, and what that comes to when it is brought in. */

import { describe, expect, it } from 'vitest';

import { chosenAs, chosenOf, FIRST, howMany, picksOf, pressed, pressedOne, ranged, standsOf, thingOf, type Holds, type Thing } from './bringchoice.ts';

const NOW = Date.parse('2026-06-30T12:00:00.000Z');
const had = (key: string, updated: string, more: object = {}): Thing => thingOf({ key: `k-${key}`, source: key, title: key, project: '/p', there: true, updated, ...more });
const SESSIONS = [had('late', '2026-06-29T08:00:00.000Z'), had('month', '2026-06-02T08:00:00.000Z'), had('old', '2026-01-02T08:00:00.000Z'), had('came', '2026-06-28T08:00:00.000Z', { session: 's1' }), had('went-on', '2026-06-27T08:00:00.000Z', { session: 's2', since: true })];
const item = (key: string, state: Thing['state']): Thing => ({ key, name: key, state });
const keys = (things: readonly Thing[]): string[] => things.map((one) => one.key);

describe('what is chosen', () => {
  it('of the conversations those of the last thirty days that are not here yet; one that went on there comes again', () => {
    expect(keys(chosenOf('sessions', SESSIONS, FIRST, NOW))).toEqual(['late', 'month', 'went-on']);
    expect(keys(chosenOf('sessions', SESSIONS, ranged(FIRST, true), NOW))).toEqual(['late', 'month', 'old', 'went-on']);
    expect(standsOf('sessions', SESSIONS, FIRST, NOW)).toBe(true);
  });

  it('of another kind all that can come', () => {
    const things = [item('a', 'new'), item('b', 'there'), item('c', 'cannot')];
    expect(keys(chosenOf('services', things, FIRST, NOW))).toEqual(['a']);
    expect(standsOf('services', [item('b', 'there')], FIRST, NOW)).toBe(false);
  });

  it('a kind pressed is left out, and pressed again is as it was to begin with', () => {
    const none = pressed('sessions', SESSIONS, FIRST, NOW);
    expect(standsOf('sessions', SESSIONS, none, NOW)).toBe(false);
    expect(keys(chosenOf('sessions', SESSIONS, pressed('sessions', SESSIONS, none, NOW), NOW))).toEqual(['late', 'month', 'went-on']);
  });

  it('pressed when nothing in it is late, it is all of it', () => {
    const old = [had('old', '2026-01-02T08:00:00.000Z')];
    expect(standsOf('sessions', old, FIRST, NOW)).toBe(false);
    expect(keys(chosenOf('sessions', old, pressed('sessions', old, FIRST, NOW), NOW))).toEqual(['old']);
  });

  it('one by one it begins from what was chosen; part of it is said to be a part; a press on the kind takes all', () => {
    const one = pressedOne('sessions', SESSIONS, FIRST, 'late', NOW);
    expect(keys(chosenOf('sessions', SESSIONS, one, NOW))).toEqual(['month', 'went-on']);
    expect(standsOf('sessions', SESSIONS, one, NOW)).toBe('mixed');
    expect(keys(chosenOf('sessions', SESSIONS, pressedOne('sessions', SESSIONS, one, 'old', NOW), NOW))).toEqual(['month', 'old', 'went-on']);
    expect(standsOf('sessions', SESSIONS, pressed('sessions', SESSIONS, one, NOW), NOW)).toBe(true);
    expect(standsOf('sessions', SESSIONS, chosenAs('sessions', FIRST, new Set()), NOW)).toBe(false);
  });

  it('a range chosen takes the place of what was chosen by hand', () => {
    const one = pressedOne('sessions', SESSIONS, FIRST, 'late', NOW);
    expect(keys(chosenOf('sessions', SESSIONS, ranged(one, false), NOW))).toEqual(['late', 'month', 'went-on']);
  });
});

describe('what comes', () => {
  it('the conversations last, notes and skills counted as many as they are; a kind left out does not come', () => {
    const holds: Holds = { sessions: { things: SESSIONS }, connections: { things: [item('a', 'new'), item('b', 'there')] }, schedules: { things: [item('c', 'new')] }, grown: { things: [{ ...item('grown', 'new'), counts: 7 }] } };
    const picks = picksOf(holds, FIRST, NOW);
    expect(picks.map((one) => one.kind)).toEqual(['connections', 'schedules', 'grown', 'sessions']);
    expect(howMany(picks)).toBe(1 + 1 + 7 + 3);
    expect(howMany(picksOf(holds, pressed('grown', holds.grown!.things, FIRST, NOW), NOW))).toBe(5);
    expect(picksOf({}, FIRST, NOW)).toEqual([]);
  });
});
