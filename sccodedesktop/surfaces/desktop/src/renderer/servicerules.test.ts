import { describe, expect, it } from 'vitest';

import { projectServiceName } from '../../../../session/services.ts';
import { ruleNameOf, wholeAt } from './servicerules.ts';

describe('the rule that lets a whole server run', () => {
  it('calls it what the lock calls it', async () => {
    expect(await ruleNameOf({ name: 'tracker' }, '/w/team-app/.mcp.json')).toBe('tracker');
    for (const path of ['/w/team-app/.mcp.json', '/w/项目 一/.mcp.json']) expect(await ruleNameOf({ name: 'team', project: true }, path)).toBe(projectServiceName('team', path));
    // As on Windows, whose paths are told apart by either sign.
    expect(await ruleNameOf({ name: 'team', project: true }, 'C:\\work\\team-app\\.mcp.json')).toMatch(/^team@team-app-[0-9a-f]{4}$/);
  });

  it('is the one for all of its tools, not one of them, nor one that forbids', () => {
    const rules = [{ allow: 'run', command: 'ls' }, { allow: 'service', tool: 'tracker.list' }, { deny: 'service', tool: 'tracker' }, { allow: 'service', tool: 'tracker' }] as unknown as Parameters<typeof wholeAt>[0];
    expect(wholeAt(rules, 'tracker')).toBe(3);
    expect(wholeAt(rules, 'docs')).toBe(-1);
  });
});
