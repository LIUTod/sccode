import { describe, expect, it } from 'vitest';

import { ruleNameOf, wholeAt } from './servicerules.ts';

describe('the rule that lets a whole server run', () => {
  it('calls it what the host says the lock calls it', () => {
    expect(ruleNameOf({ name: 'tracker' })).toBe('tracker');
    expect(ruleNameOf({ name: 'team', project: true, ruled: 'team@team-app-1a2b' })).toBe('team@team-app-1a2b');
    // A host from before this version says nothing of it: a rule by the name alone would be one for the person's own.
    expect(ruleNameOf({ name: 'team', project: true })).toBeUndefined();
  });

  it('is the one for all of its tools, not one of them, nor one that forbids', () => {
    const rules = [{ allow: 'run', command: 'ls' }, { allow: 'service', tool: 'tracker.list' }, { deny: 'service', tool: 'tracker' }, { allow: 'service', tool: 'tracker' }] as unknown as Parameters<typeof wholeAt>[0];
    expect(wholeAt(rules, 'tracker')).toBe(3);
    expect(wholeAt(rules, 'docs')).toBe(-1);
  });
});
