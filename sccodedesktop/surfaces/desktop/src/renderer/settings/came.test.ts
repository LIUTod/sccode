/** What came of something asked for in the settings: done, or why not. */

import { describe, expect, it } from 'vitest';

import type { Response } from '@sccode/session/protocol';

import { ruleRefused } from './came.ts';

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
