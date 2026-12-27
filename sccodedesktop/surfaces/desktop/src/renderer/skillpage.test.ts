import type { SkillVersionView, SkillView } from '@sccode/session/protocol';
import { expect, it } from 'vitest';

import { harmTitle, instructionsOf, mendWords, numberOf } from './skillpage.ts';

const versions = (n: number): SkillVersionView[] => Array.from({ length: n }, (_, at) => ({ id: `v${String(n - at)}`, at: '2026-12-01T08:00:00.000Z' }));
const skill = (more: Partial<SkillView>): SkillView => ({ name: 'price-table', description: '整理报价', path: '/home/skills/price-table/SKILL.md', folder: '/home/skills/price-table', place: 'home', where: 'skills/price-table/', ...more });
const harm = { at: '', id: 'a', skill: 'price-table', used: { turns: 3, bad: 0, undone: 0, stopped: 0, corrected: 0 }, others: { turns: 0, bad: 0, undone: 0, stopped: 0, corrected: 0 }, why: 'broke', against: [1, 2, 3].map((turn) => ({ session: 's', turn, why: ['broke'] })) } as unknown as NonNullable<SkillView['harm']>;

it('tells what stands before the instructions from the instructions', () => {
  expect(instructionsOf('---\nname: a\ndescription: >\n  one\n  two\nlicense: MIT\nmetadata:\n  by: me\n---\n\n# A\n\nDo it.\n', true)).toEqual({ head: 'license: MIT\nmetadata:\n  by: me', text: '# A\n\nDo it.', cut: false });
  // Without one that can be read, all of it is there to be looked at.
  expect(instructionsOf('---\nname: a\n---\nDo it.', false)).toEqual({ head: 'name: a', text: 'Do it.', cut: false });
  expect(instructionsOf('# A\n\nDo i…', true)).toEqual({ head: '', text: '# A\n\nDo i…', cut: true });
});

it('calls a version by the number the host has for it, however many are listed', () => {
  const listed = versions(20).map((one, at) => ({ ...one, number: 31 - at }));
  expect(numberOf(listed, 'v20')).toBe(31);
  expect(numberOf(listed, 'v1')).toBe(12);
  expect(numberOf(listed, 'gone')).toBeUndefined();
});

it('counts them from the first where the host has no numbers, and not where some may be missing', () => {
  expect(numberOf(versions(3), 'v3')).toBe(3);
  expect(numberOf(versions(3), 'v1')).toBe(1);
  expect(numberOf(versions(3), 'gone')).toBeUndefined();
  expect(numberOf(versions(20), 'v4')).toBeUndefined();
});

it('says what one did and what became of it', () => {
  expect(harmTitle(skill({ harm }), versions(1))).toBe('脚本连续 3 轮出错，已自动停用');
  const back = skill({ harm: { ...harm, version: 'v2', former: 'v1' } });
  expect(harmTitle(back, versions(3))).toBe('脚本连续 3 轮出错，已恢复到第 1 版');
  expect(harmTitle(back, versions(20).slice(0, 5))).toBe('脚本连续 3 轮出错，已恢复到之前的版本');
  expect(mendWords(back, versions(3))).toBe('技能 price-table：脚本连续 3 轮出错，已恢复到第 1 版。出错的是第 2 版。查明原因并修复。');
  expect(mendWords(skill({ harm }), versions(1))).toBe('技能 price-table：脚本连续 3 轮出错，已自动停用。查明原因并修复。');
  expect(mendWords(skill({ problem: 'it has no description' }), [])).toBe('技能 price-table 无法使用：SKILL.md 中没有 description。查明原因并修复。');
});
