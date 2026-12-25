/** Tokens spent, from what each record comes to: by day, model, project and session; members with the one that gave them work. */

import { describe, expect, it } from 'vitest';

import type { Digest, Spent } from './digest.ts';
import { usageOf } from './usage.ts';

const digest = (id: string, days: Record<string, { turns: number; by: Record<string, Spent> }>, more: Partial<Digest> = {}): Digest => ({ id, project: '/w/shop', began: '', updated: '', words: id, turns: 1, stands: 1, days, ...more });
const view = (digests: readonly Digest[], span = 7) => usageOf(digests, { span, today: '2026-03-10', model: 'main', titleOf: (id) => `the ${id}` });

describe('usage', () => {
  it('each day of the span, those with nothing too, read apart from the cache; today apart', () => {
    const { days, today, total } = view([
      digest('a', { '2026-03-10': { turns: 2, by: { main: [100, 20, 900, 30, 4] } }, '2026-03-04': { turns: 1, by: { main: [1, 1, 0, 0, 1] } }, '2026-03-03': { turns: 9, by: { main: [5000, 0, 0, 0, 1] } } }),
    ]);
    expect(days.map((day) => day.day)).toEqual(['2026-03-04', '2026-03-05', '2026-03-06', '2026-03-07', '2026-03-08', '2026-03-09', '2026-03-10']);
    expect(days.at(-1)).toEqual({ day: '2026-03-10', tokens: 1050, read: 100, written: 20, cached: 900, kept: 30, turns: 2 });
    expect(days[1]).toEqual({ day: '2026-03-05', tokens: 0, read: 0, written: 0, cached: 0, kept: 0, turns: 0 });
    expect(today).toMatchObject({ tokens: 1050, turns: 2, sessions: [{ id: 'a', title: 'the a', project: '/w/shop', tokens: 1050 }] });
    // What lies before the span is in none of its sums.
    expect(total).toEqual({ tokens: 1052, read: 101, written: 21, cached: 900, kept: 30, turns: 3 });
  });

  it('by model, project and session over the span, the most first; a model never chosen is the default', () => {
    const { models, projects, sessions } = view([
      digest('a', { '2026-03-09': { turns: 1, by: { '': [10, 0, 0, 0, 1], small: [500, 0, 0, 0, 1] } } }),
      digest('b', { '2026-03-09': { turns: 1, by: { main: [700, 0, 0, 0, 1] } } }, { project: '/w/api' }),
      digest('c', { '2026-01-01': { turns: 1, by: { main: [9999, 0, 0, 0, 1] } } }),
    ]);
    expect(models).toEqual([{ model: 'main', tokens: 710 }, { model: 'small', tokens: 500 }]);
    expect(projects).toEqual([{ project: '/w/api', tokens: 700 }, { project: '/w/shop', tokens: 510 }]);
    expect(sessions).toEqual([{ id: 'b', title: 'the b', project: '/w/api', tokens: 700 }, { id: 'a', title: 'the a', project: '/w/shop', tokens: 510 }]);
  });

  it('a member\'s tokens are its lead\'s, in its project; a turn given to it is not one of the person\'s', () => {
    const { sessions, projects, total, today } = view([
      digest('lead', { '2026-03-10': { turns: 1, by: { main: [100, 0, 0, 0, 1] } } }),
      digest('m1', { '2026-03-10': { turns: 3, by: { main: [40, 0, 0, 0, 1] } } }, { project: '/w/shop/api', lead: { session: 'lead', name: 'api' } }),
    ]);
    expect(sessions).toEqual([{ id: 'lead', title: 'the lead', project: '/w/shop', tokens: 140 }]);
    expect(projects).toEqual([{ project: '/w/shop', tokens: 140 }]);
    expect(total).toMatchObject({ tokens: 140, turns: 1 });
    expect(today.turns).toBe(1);
  });

  it('a deleted session still counts in the sums, and is not one to open', () => {
    const { total, sessions, projects } = view([digest('gone', { '2026-03-10': { turns: 1, by: { main: [100, 0, 0, 0, 1] } } }, { aside: true })]);
    expect(total.tokens).toBe(100);
    expect(projects).toEqual([{ project: '/w/shop', tokens: 100 }]);
    expect(sessions).toEqual([]);
  });

  it('one day alone: what that day went to, and nothing of the days after it', () => {
    const own = [
      { day: '2026-03-08', what: 'title', model: 'small', project: '/w/shop', spent: [5, 1, 0, 0, 1] as const },
      { day: '2026-03-08', what: 'tidy', model: 'small', spent: [20, 4, 0, 0, 1] as const },
      { day: '2026-03-08', what: 'tidy', model: 'small', spent: [6, 0, 0, 0, 1] as const },
      { day: '2026-03-09', what: 'review', model: 'small', spent: [900, 0, 0, 0, 1] as const },
    ];
    const both = digest('a', { '2026-03-08': { turns: 2, by: { main: [100, 0, 0, 0, 1] } }, '2026-03-09': { turns: 1, by: { main: [700, 0, 0, 0, 1] } } });
    const day = usageOf([both, digest('b', { '2026-03-09': { turns: 1, by: { main: [50, 0, 0, 0, 1] } } })], { span: 1, today: '2026-03-08', model: 'main', titleOf: (id) => id, own });
    expect(day).toMatchObject({ days: [{ day: '2026-03-08', tokens: 136, turns: 2 }], total: { tokens: 136, turns: 2 }, sessions: [{ id: 'a', tokens: 100 }], projects: [{ project: '/w/shop', tokens: 106 }] });
    expect(day.own).toEqual([{ what: 'tidy', tokens: 30 }, { what: 'title', tokens: 6 }]);
    expect(day.models).toEqual([{ model: 'main', tokens: 100 }, { model: 'small', tokens: 36 }]);
  });

  it('what sccode asked a model on its own is counted with the rest', () => {
    const { days, models } = usageOf([], { span: 1, today: '2026-03-10', model: 'main', titleOf: () => '', own: [{ day: '2026-03-10', model: 'small', spent: [30, 5, 0, 0, 1] }, { day: '2026-03-01', model: 'small', spent: [30, 5, 0, 0, 1] }] });
    expect(days).toEqual([{ day: '2026-03-10', tokens: 35, read: 30, written: 5, cached: 0, kept: 0, turns: 0 }]);
    expect(models).toEqual([{ model: 'small', tokens: 35 }]);
  });

  it('questions the service said nothing of are counted apart: unknown is not none', () => {
    const now = view([digest('a', { '2026-03-10': { turns: 1, by: { main: [100, 0, 0, 0, 3, 2] } }, '2026-03-01': { turns: 1, by: { main: [0, 0, 0, 0, 5, 5] } } })]);
    expect([now.total.tokens, now.unsaid]).toEqual([100, 2]);
    expect(view([digest('a', { '2026-03-10': { turns: 1, by: { main: [100, 0, 0, 0, 3] } } })])).not.toHaveProperty('unsaid');
    expect(usageOf([], { span: 1, today: '2026-03-10', model: 'main', titleOf: () => '', own: [{ day: '2026-03-10', model: 'small', spent: [0, 0, 0, 0, 1, 1] }] })).toMatchObject({ models: [], unsaid: 1 });
  });

  it('questions counted by length are in the sums, and said to be', () => {
    const now = view([digest('a', { '2026-03-10': { turns: 1, by: { main: [100, 20, 0, 0, 3, 0, 2] } } })]);
    expect([now.total.tokens, now.estimated]).toEqual([120, 2]);
    expect(now).not.toHaveProperty('unsaid');
  });

  it('ninety days cross a change of clocks without missing or repeating one', () => {
    const { days } = view([], 90);
    expect(days).toHaveLength(90);
    expect(new Set(days.map((day) => day.day)).size).toBe(90);
    expect(days[0]!.day).toBe('2025-12-11');
  });
});
