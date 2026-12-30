/** What is typed for a scheduled task and not saved: read back as written, whatever a version before had written. */

import { beforeEach, describe, expect, it, vi } from 'vitest';

const kept = new Map<string, string>();
vi.stubGlobal('localStorage', { getItem: (key: string) => kept.get(key) ?? null, setItem: (key: string, value: string) => void kept.set(key, value) });
vi.mock('./bench.ts', async () => ({ bench: (await import('./live.ts')).live<{ schedules: readonly unknown[] }>({ schedules: [] }) }));

const { bench } = await import('./bench.ts');
const { setPrefs } = await import('./prefs.ts');
const { budgetWords } = await import('./amounts.ts');
const { changesIn, differs, draftOf, drafts, draftsIn, keepDraft, unsavedOf } = await import('./taskdrafts.ts');

const had = { id: 's-1', task: '检查链接', project: '/w/shop', every: { kind: 'day', at: '03:00' }, when: 'every day at 03:00', budget: 80_000, created: '2026-12-20T00:00:00.000Z', mode: 'read-only' } as const;

describe('drafts of scheduled tasks', () => {
  beforeEach(() => (kept.clear(), drafts.set({ of: {} })));

  it('one that cannot be written down stays in the window, and it is said', async () => {
    const { onDraftsKept } = await import('./keeping.ts');
    const told: (string | undefined)[] = [];
    onDraftsKept((why) => void told.push(why));
    const set = vi.spyOn(localStorage, 'setItem').mockImplementationOnce(() => {
      throw new Error('exceeded the quota');
    });
    keepDraft('', { ...draftOf(undefined, '/w/shop'), task: 'x' });
    expect([told, drafts.get().of['']?.task]).toEqual([['exceeded the quota'], 'x']);
    keepDraft('', { ...draftOf(undefined, '/w/shop'), task: 'xy' });
    expect(told).toEqual(['exceeded the quota', undefined]);
    set.mockRestore();
  });

  it('a form left with nothing changed in it is not one', () => {
    const first = draftOf(undefined, '/w/shop');
    expect(differs({ ...first }, first)).toBe(false);
    expect(differs({ ...first, task: 'x' }, first)).toBe(true);
    expect(differs({ ...first, every: { ...first.every } }, first)).toBe(false);
    expect(differs({ ...first, every: { ...first.every, time: '10:00' } }, first)).toBe(true);
    expect(draftOf(had)).toMatchObject({ task: '检查链接', budget: '80,000', lateHours: '12', mode: 'read-only' });
  });

  it('an amount somebody set is said as it was set: shortened only where that is the same number', () => {
    expect([200_000, 200_400, 15_000, 12_345, 1_200_000, 100_000_000, 120_400_000].map(budgetWords)).toEqual(['20 万 token', '200,400 token', '1.5 万 token', '12,345 token', '120 万 token', '1 亿 token', '120,400,000 token']);
    setPrefs({ language: 'en' });
    expect([200_000, 200_400, 200_450, 1_200_000, 2_000_000_000].map(budgetWords)).toEqual(['200K tokens', '200.4K tokens', '200,450 tokens', '1.2M tokens', '2B tokens']);
    setPrefs({ language: 'zh' });
  });

  it('is written down until let go of, and those of tasks no longer there go with it', () => {
    bench.set({ schedules: [had] });
    keepDraft('', { ...draftOf(undefined), task: 'a new one' });
    keepDraft('s-1', { ...draftOf(had), task: 'changed' });
    expect(Object.keys(draftsIn(kept.get('sccode.task-drafts')!))).toEqual(['', 's-1']);
    bench.set({ schedules: [] });
    keepDraft('', { ...draftOf(undefined), task: 'a new one, longer' });
    expect(Object.entries(drafts.get().of).map(([id, one]) => [id, one.task])).toEqual([['', 'a new one, longer']]);
    keepDraft('', undefined);
    expect(kept.get('sccode.task-drafts')).toBe('{}');
  });

  it('only what differs from the task as it stands is what there is to save', () => {
    const first = draftOf(had);
    expect(changesIn(had, first)).toEqual({});
    expect(changesIn(had, { ...first, task: '检查链接\n只写结论 ', budget: '9 万', mode: 'ask' })).toEqual({ task: '检查链接\n只写结论', budget: 90_000, mode: null });
    expect(changesIn(had, { ...first, budget: '80000' })).toEqual({});
    expect(changesIn(had, { ...first, name: '链接', project: '/w/api', lateHours: '3', timeZone: 'Asia/Tokyo', every: { ...first.every, time: '10:00' } })).toEqual({ name: '链接', project: '/w/api', lateHours: 3, timeZone: 'Asia/Tokyo', every: { kind: 'day', at: '10:00' } });
    // Something in it that cannot be read yet, though nothing else is wrong.
    expect(changesIn(had, { ...first, task: ' ' })).toBeUndefined();
    expect(changesIn(had, { ...first, budget: 'much' })).toBeUndefined();
    expect(changesIn(had, { ...first, every: { ...first.every, time: '25' } })).toBeUndefined();
  });

  it('the same time in other words is no change', () => {
    const { every: _, ...others } = had;
    for (const every of [{ kind: 'rule', rule: 'RRULE:FREQ=HOURLY;BYMINUTE=0;INTERVAL=5' }, { kind: 'day', at: '9:00' }, { kind: 'rule', rule: 'BYMINUTE=0;BYHOUR=9;BYDAY=TU,MO;FREQ=WEEKLY' }] as const) {
      const its = { ...others, every };
      expect(changesIn(its, { ...draftOf(its), lateHours: '3' })).toEqual({ lateHours: 3 });
    }
  });

  it('where only the words of a task were written, only they are unsaved, whatever else was changed since', () => {
    bench.set({ schedules: [had] });
    keepDraft('s-1', { ...draftOf(had), task: '检查链接，只写结论', words: true });
    const [its] = Object.values(draftsIn(kept.get('sccode.task-drafts')!));
    const { mode: _, ...others } = had;
    const later = { ...others, every: { kind: 'day', at: '10:00' }, budget: 50_000 } as const;
    expect(unsavedOf(later, its)).toEqual({ task: '检查链接，只写结论' });
    expect(unsavedOf({ ...later, task: '检查链接，只写结论' }, its)).toBeUndefined();
    expect(unsavedOf(later, undefined)).toBeUndefined();
  });

  it('of a whole form an earlier version kept, what differs is unsaved', () => {
    expect(unsavedOf(had, { ...draftOf(had), budget: '50,000' })).toEqual({ budget: 50_000 });
    expect(unsavedOf(had, draftOf(had))).toBeUndefined();
  });

  it('a field emptied and left so is still empty', () => {
    const { every } = draftOf(undefined);
    keepDraft('', { ...draftOf(undefined), every: { ...every, kind: 'hours', minute: Number.NaN } });
    expect(draftsIn(kept.get('sccode.task-drafts')!)['']!.every).toEqual({ ...every, kind: 'hours', minute: Number.NaN });
  });

  it('what an earlier version did not write is as in a new form; what cannot be read is none', () => {
    expect(draftsIn('{"":{"task":"half","every":{"kind":"week"}},"s-2":{"name":"no task"}}')).toEqual({ '': { ...draftOf(undefined), task: 'half', every: { ...draftOf(undefined).every, kind: 'week' } } });
    expect([draftsIn(null), draftsIn('not json'), draftsIn('null'), draftsIn('[]')]).toEqual([{}, {}, {}, {}]);
  });
});
