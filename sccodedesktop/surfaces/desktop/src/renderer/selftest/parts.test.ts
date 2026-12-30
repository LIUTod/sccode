import { readFileSync } from 'node:fs';

import { describe, expect, it } from 'vitest';

import { looksOnly } from '../../../../../hands/lock/looks.ts';
import { dealt, takes } from './parts.ts';

/** The names in the list of `index.ts`, which itself needs a window to be read. */
const source = readFileSync(new URL('./index.ts', import.meta.url), 'utf8');
const all = /AREA_WALKS[^{]*\{([^}]+)\}/.exec(source)![1]!.split(',').map((one) => one.split(':')[0]!.trim()).filter((one) => one !== '');
const areas = all.filter((name) => !['memory', 'first', 'theme', 'year', 'pace', 'aligned'].includes(name));

it('the check a goal is given (`goal.ts`) is asked about on every system: no command that only looks, which runs unasked where the system shuts commands in', () => {
  const check = /const CHECK = '([^']+)'/.exec(readFileSync(new URL('./goal.ts', import.meta.url), 'utf8'))![1]!;
  expect([looksOnly(check, { cwd: '/p', dialect: 'posix' }), looksOnly('grep x a.ts', { cwd: '/p', dialect: 'posix' })]).toEqual([undefined, { unnamed: [] }]);
});

describe('the self-test in parts', () => {
  it.each([2, 3, 4])('of %i: every area in one of them, in the order they are walked in', (parts) => {
    const each = dealt(areas, parts);
    expect(each).toHaveLength(parts);
    expect(each.flat().sort()).toEqual([...areas].sort());
    for (const its of each) expect(its).toEqual(areas.filter((name) => its.includes(name)));
  });

  it.each([3, 4])('of %i: none takes much longer than the others', (parts) => {
    const sums = dealt(areas, parts).map((its, at) => its.reduce((sum, name) => sum + takes(name), at === 0 ? 230 : 0));
    expect(Math.max(...sums) / Math.min(...sums)).toBeLessThan(1.1);
  });

  it('an area nobody has measured is walked too', () => {
    expect(dealt([...areas, 'brand-new'], 3).flat()).toContain('brand-new');
  });
});
