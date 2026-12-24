/** A page told again: what was told before is left out, what is new is all there. */

import fc from 'fast-check';
import { describe, expect, it } from 'vitest';

import { again } from './telling.ts';

const menu = Array.from({ length: 40 }, (_, at) => `[e${String(at + 1)} link "Category ${String(at)}" → /c/${String(at)}]`).join(' ');
const page = (...lines: readonly string[]): string => ['Title: Shop', menu, '# Kettle', ...lines, `Help. ${'All about help. '.repeat(30)}`].join('\n');
const told = (before: string, now: string, anew = false) => again(before, now, { anew, most: 15_000 });

describe('a page told again', () => {
  it('with nothing new says so; with one thing new, that and what stands before it', () => {
    const before = page('Price', 'Asking…', '[e50 button "Buy" disabled]');
    expect(told(before, before)).toMatchObject({ changed: false });
    const now = told(before, page('Price', '¥117', '[e50 button "Buy"]'));
    expect(now.changed).toBe(true);
    expect(now.text).toMatch(/^\[… [\d,]+ characters as before\]\nPrice\n¥117\n\[e50 button "Buy"\]\n\[… [\d,]+ characters as before\]\n\[gone from it:\]\n- Asking…$/);
  });

  it('one link of a long menu that changed is told alone; what stood on two lines and stands on one is gone once', () => {
    const now = told(page('Same'), page('Same').replace('"Category 20"', '"Category 20 (3)"'));
    expect(now.text).toContain('[e21 link "Category 20 (3)" → /c/20]');
    expect(now.text.length).toBeLessThan(400);
    expect(told(page('- One kettle', '- One kettle'), page('- One kettle')).text).toMatch(/\[gone from it:\]\n- - One kettle$/);
  });

  it('another page of the site: the same menu with numbers of its own is left out, what differs is told', () => {
    const other = page('Another page.').replaceAll(/\[e(\d+)/g, (_all, number: string) => `[e${String(Number(number) + 100)}`);
    const now = told(page('This page.'), other, true);
    expect(now.text).toMatch(/^\[… [\d,]+ characters as before\]\n.*# Kettle\nAnother page\.\n\[… [\d,]+ characters as before\]$/s);
    expect(now.text).not.toContain('Category 3"');
    expect(now.left).toBeGreaterThan(1000);
  });

  it('is cut where a piece ends, and says how far it went', () => {
    const rows = Array.from({ length: 2000 }, (_, at) => `Row ${String(at)}`);
    const whole = page(...rows);
    const now = again(page('Row'), whole, { anew: false, most: 3000 });
    expect(now.text.length).toBeLessThan(3300);
    expect(whole.slice(now.to)).toMatch(/^\nRow \d+\n/);
    expect(whole.slice(0, now.to).endsWith(now.text.split('\n[gone')[0]!.split('\n').at(-1)!)).toBe(true);
  });

  it('whatever changed: every line that is new is in it, and nothing is made up', () => {
    const line = fc.constantFrom('Price', '¥1', '¥2', '', menu, '[e50 button "Buy"]', '[e51 button "Sell"]', 'Long. '.repeat(80), 'End');
    fc.assert(
      fc.property(fc.array(line, { maxLength: 12 }), fc.array(line, { maxLength: 12 }), (before, now) => {
        const { text, changed, left } = told(before.join('\n'), now.join('\n'));
        for (const one of now) if (one !== '' && !before.includes(one)) for (const part of one.split(/(?<= )(?=\[e\d+ )/)) expect(text).toContain(part.trim());
        const counts = (lines: readonly string[]): string => [...lines].filter((one) => one !== '').sort().join('\n');
        if (counts(before) !== counts(now)) expect(changed).toBe(true);
        for (const shown of text.split(/\n?\[gone from it:\]/)[0]!.split('\n')) if (!/^\[… [\d,]+ characters as before\]$/.test(shown)) expect(now.join('\n')).toContain(shown);
        expect(left).toBeLessThanOrEqual(now.join('\n').length);
      }),
      { numRuns: 2000 },
    );
  });
});
