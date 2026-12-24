/** What came of something asked for in the settings: done, or why not. */

import { describe, expect, it } from 'vitest';

import type { Response } from '@sccode/session/protocol';

import { broughtIn, ruleRefused } from './came.ts';

const answer = (more: object): Response => ({ id: 1, ok: true, ...more }) as Response;

describe('a rule taken out or put back', () => {
  it('is done only when nothing was in the way', () => {
    expect(ruleRefused(answer({ rules: [] }))).toBeUndefined();
    expect(ruleRefused({ id: 1, ok: false, error: 'the connection fell' })).toBe('the connection fell');
    expect(ruleRefused(answer({ rules: [], problem: 'rules.json: EACCES' }))).toBe('rules.json: EACCES');
    expect(ruleRefused(answer({ rules: [], whyNot: 'same' }))).toBe('已有相同的规则');
    expect(ruleRefused(answer({ rules: [], whyNot: 'not-there' }))).toBe('此文件夹不存在');
  });
});

describe('notes and skills brought in', () => {
  it('what came, or why nothing did: that is no result, and it can be asked for again', () => {
    expect(broughtIn(answer({ grown: { notes: 2, skills: 1 } }))).toEqual({ grown: '已导入 2 条笔记、1 个技能，并记入变更记录' });
    expect(broughtIn(answer({ grown: { notes: 0, skills: 0 } }))).toEqual({ grown: '没有新的笔记或技能' });
    expect(broughtIn({ id: 1, ok: false, error: 'EACCES' })).toEqual({ problem: 'EACCES' });
  });
});
