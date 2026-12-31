import { describe, expect, it } from 'vitest';

import type { LimbKind, LimbState, LimbView } from '@sccode/session/protocol';

import { boughsOf, FIRST, MANY, rowsOf, sifted, trunkOf, wayTo, type TreeRow } from './evolvetree.ts';

const NOW = new Date('2026-12-31T12:00:00Z');
const day = (n: number): string => new Date(NOW.getTime() - n * 86_400_000).toISOString();
const limb = (id: string, kind: LimbKind, ago: number, more: Partial<LimbView> = {}): LimbView => ({ id, kind, name: id, state: 'on', at: day(ago), changed: day(ago), by: 'agent', ...more });
const many = (n: number, more: (at: number) => Partial<LimbView> = () => ({}), kind: LimbKind = 'skill'): LimbView[] => Array.from({ length: n }, (_, at) => limb(`${kind}${String(at).padStart(3, '0')}`, kind, 30 + at, more(at)));
const none = { open: [], whole: [], found: false };
const names = (rows: readonly TreeRow[]): string[] => rows.map((row) => `${row.left?.id ?? ''}|${row.bough === undefined ? (row.more === undefined ? '' : `+${String(row.more.count)}`) : `${row.side!} ${row.bough.id} ${String(row.bough.limbs.length)}`}|${row.right?.id ?? ''}`);

describe('few branches', () => {
  it('stand by their day, the latest at the top: what is remembered left, what was learnt right', () => {
    const rows = rowsOf([limb('old note', 'note', 9), limb('skill', 'skill', 1), limb('rule', 'rule', 2), limb('task', 'schedule', 4), limb('later skill', 'skill', 3)], none, NOW);
    expect(names(rows)).toEqual(['rule||skill', '||later skill', 'old note||task']);
  });

  it('stay in one order when two are of one moment', () => {
    const [a, b] = [limb('a', 'skill', 1), limb('b', 'skill', 1)];
    expect(names(rowsOf([b, a], none, NOW))).toEqual(names(rowsOf([a, b], none, NOW)));
  });

  it('are none when there are none', () => {
    expect(rowsOf([], none, NOW)).toEqual([]);
  });

  it(`are ${String(MANY)} at most: one more, and they stand on boughs`, () => {
    expect(rowsOf(many(MANY), none, NOW).every((row) => row.bough === undefined)).toBe(true);
    expect(rowsOf(many(MANY + 1), none, NOW).map((row) => row.bough?.id)).toEqual(['all']);
  });
});

describe('many branches', () => {
  const all = [...many(20, () => ({ project: '/w/shop' })), ...many(3, () => ({ project: '/w/site' }), 'rule'), ...many(4, () => ({}), 'note'), limb('new', 'skill', 2, { project: '/w/site' })];

  it('one bough for the last seven days, then the projects by how much they hold, to the left and the right in turn', () => {
    expect(names(rowsOf(all, none, NOW))).toEqual(['|left week 1|', '|right /w/shop 20|', '|left /w/site 4|', '|right all 4|']);
  });

  it('the last seven days have none of their own when that is all there is, or nothing', () => {
    expect(boughsOf(many(20, () => ({ changed: day(1) })), NOW).map((one) => one.id)).toEqual(['all']);
    expect(boughsOf(many(20), NOW).map((one) => one.id)).toEqual(['all']);
  });

  it('one cut lately is of the last seven days, whenever it began', () => {
    expect(boughsOf([...many(20), limb('cut', 'skill', 90, { state: 'cut', changed: day(1) })], NOW)[0]).toMatchObject({ id: 'week', limbs: [{ id: 'cut' }] });
  });

  it('an opened bough shows its first rows and how many are left; whole, all of them', () => {
    const rows = rowsOf(all, { ...none, open: ['/w/shop'] }, NOW);
    expect(rows).toHaveLength(4 + FIRST + 1);
    expect(rows[1 + FIRST + 1]!.more).toEqual({ bough: '/w/shop', count: 20 - FIRST });
    expect(rows.slice(2, 2 + FIRST).map((row) => row.step)).toEqual([0, 1, 2, 3, 4]);
    const whole = rowsOf(all, { ...none, open: ['/w/shop'], whole: ['/w/shop'] }, NOW);
    expect(whole).toHaveLength(4 + 20);
    expect(new Set(whole.map((row) => row.key)).size).toBe(whole.length);
  });

  it('one row more than the first ones is shown, not told of', () => {
    const rows = rowsOf([...many(FIRST + 1, () => ({ project: '/w/a' })), ...many(20, () => ({ project: '/w/b' }), 'rule')], { ...none, open: ['/w/a'] }, NOW);
    expect(rows.some((row) => row.more !== undefined)).toBe(false);
  });

  it('the rest is counted by branches, not by rows', () => {
    const rows = rowsOf([...many(12), ...many(9, undefined, 'note')], { ...none, open: ['all'] }, NOW);
    expect(rows.at(-1)!.more).toEqual({ bough: 'all', count: 21 - 2 * FIRST });
  });

  it('on a bough what is being proved comes first, what was cut last', () => {
    const states: LimbState[] = ['cut', 'on', 'trying'];
    const rows = rowsOf(many(18, (at) => ({ state: states[at % 3]! })), { ...none, open: ['all'], whole: ['all'] }, NOW);
    expect(rows.slice(1).map((row) => row.right!.state)).toEqual([...Array<LimbState>(6).fill('trying'), ...Array<LimbState>(6).fill('on'), ...Array<LimbState>(6).fill('cut')]);
  });

  it('the one that is opened stays where it stands when it is cut, until it is closed', () => {
    const before = many(18);
    const cut = before.map((one) => (one.id === 'skill001' ? { ...one, state: 'cut' as const } : one));
    const at = (rows: readonly TreeRow[]): number => rows.findIndex((row) => row.right?.id === 'skill001');
    const seen = { ...none, open: ['all'], whole: ['all'] };
    expect(at(rowsOf(cut, { ...seen, held: { id: 'skill001', state: 'on' } }, NOW))).toBe(at(rowsOf(before, seen, NOW)));
    expect(at(rowsOf(cut, seen, NOW))).toBe(18);
    expect(sifted(cut, 'on', [], () => '', { id: 'skill001', state: 'on' })).toHaveLength(18);
    expect(sifted(cut, 'on', [], () => '')).toHaveLength(17);
  });

  it('what was looked for stands together, without boughs', () => {
    expect(rowsOf(all, { ...none, found: true }, NOW).every((row) => row.bough === undefined)).toBe(true);
  });

  it('a list given is not put in another order', () => {
    const given = [...all];
    rowsOf(given, { ...none, open: ['week', '/w/shop'] }, NOW);
    expect(given).toEqual(all);
  });
});

describe('one that is asked for', () => {
  const all = [...many(20, () => ({ project: '/w/shop' })), limb('first', 'note', 200)];
  it('is seen once its bough is open, and all of it where it stands further down', () => {
    expect(wayTo(all[0]!, all, NOW)).toEqual({ open: '/w/shop' });
    expect(wayTo(all[19]!, all, NOW)).toEqual({ open: '/w/shop', whole: '/w/shop' });
    expect(wayTo(all[20]!, all, NOW)).toEqual({ open: 'all' });
    expect(wayTo(all[0]!, all.slice(0, 5), NOW)).toEqual({});
  });
});

describe('looked for', () => {
  const said = (one: LimbView): string => `${one.name} ${one.project ?? ''}`;
  const all = [limb('Run Tests', 'skill', 1, { project: '/w/shop' }), limb('release', 'skill', 2, { state: 'cut', project: '/w/shop' })];
  it('by state and by every word of what is typed, whatever its case', () => {
    expect(sifted(all, 'all', [], said)).toBe(all);
    expect(sifted(all, 'cut', [], said).map((one) => one.id)).toEqual(['release']);
    expect(sifted(all, 'all', ['tests', 'shop'], said).map((one) => one.id)).toEqual(['Run Tests']);
    expect(sifted(all, 'cut', ['tests'], said)).toEqual([]);
  });
});

it('the pieces of the trunk meet: each begins as wide as the one before ended', () => {
  const [one, other] = [trunkOf(0, 3), trunkOf(1, 3)];
  const xs = (path: string): string[] => [...path.matchAll(/[MHL](-?[\d.]+)/g)].map((found) => found[1]!);
  expect([xs(one)[3], xs(one)[2]]).toEqual([xs(other)[0], xs(other)[1]]);
});
