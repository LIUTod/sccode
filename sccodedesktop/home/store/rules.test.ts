/** The person's rules in the home (`rules.json`): read, added once, taken away; a file that cannot be used says why. */

import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { afterAll, describe, expect, it } from 'vitest';

import { openHome } from './home.ts';
import { BadSettings } from './models.ts';
import { addRule, readRules, removeRule } from './rules.ts';

const made: string[] = [];
afterAll(() => {
  for (const dir of made) rmSync(dir, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 });
});
const home = () => {
  const dir = mkdtempSync(join(tmpdir(), 'sccode-rules-'));
  made.push(dir);
  return openHome(join(dir, '.sccode'), '');
};

describe('the person\'s rules', () => {
  it('none at first; added (the same one once), read, taken away by its place', () => {
    const at = home();
    expect(readRules(at)).toEqual([]);
    addRule(at, { allow: 'run', command: 'git push', at: '2026-12-22T10:00:00.000Z' });
    addRule(at, { allow: 'run', command: 'git push', at: '2026-12-22T11:00:00.000Z' });
    addRule(at, { deny: 'browse', at: '2026-12-22T12:00:00.000Z' });
    expect(readRules(at)).toEqual([{ allow: 'run', command: 'git push', at: '2026-12-22T10:00:00.000Z' }, { deny: 'browse', at: '2026-12-22T12:00:00.000Z' }]);
    expect(removeRule(at, 0)).toMatchObject({ allow: 'run' });
    expect(removeRule(at, 5)).toBeUndefined();
    expect(JSON.parse(readFileSync(join(at.root, 'rules.json'), 'utf8'))).toEqual({ rules: [{ deny: 'browse', at: '2026-12-22T12:00:00.000Z' }] });
  });

  it('the same permission given in two sessions is one rule', () => {
    const at = home();
    expect(addRule(at, { allow: 'run', command: 'pnpm test', session: 's1' })).toBe(true);
    expect(addRule(at, { allow: 'run', command: 'pnpm test', session: 's2' })).toBe(false);
    expect(readRules(at)).toHaveLength(1);
  });

  it('one taken away can be put back in its place', () => {
    const at = home();
    expect(addRule(at, { allow: 'fetch', host: 'docs.example.com' })).toBe(true);
    expect(addRule(at, { allow: 'fetch', host: 'api.example.com' })).toBe(true);
    expect(addRule(at, { allow: 'fetch', host: 'api.example.com' })).toBe(false);
    addRule(at, { deny: 'run', command: 'git push' });
    const gone = removeRule(at, 1)!;
    expect(gone).toMatchObject({ host: 'api.example.com' });
    expect(addRule(at, gone, 1)).toBe(true);
    expect(readRules(at).map((rule) => rule.host ?? rule.command)).toEqual(['docs.example.com', 'api.example.com', 'git push']);
  });

  it('what cannot be used says why', () => {
    const at = home();
    const bad = (rules: unknown): void => writeFileSync(join(at.root, 'rules.json'), JSON.stringify({ rules }));
    bad([{ allow: 'run' }]);
    expect(() => readRules(at)).toThrow(/needs the command/);
    bad([{ deny: 'read' }]);
    expect(() => readRules(at)).toThrow(/needs the folder/);
    bad([{ allow: 'read', path: 'x' }]);
    expect(() => readRules(at)).toThrow(/needs the folder/);
    bad([{ allow: 'fly' }]);
    expect(() => readRules(at)).toThrow(BadSettings);
    bad([{ allow: 'write', path: 'relative' }]);
    expect(() => readRules(at)).toThrow(/an absolute path/);
    bad([{ allow: 'run', deny: 'run', command: 'x' }]);
    expect(() => readRules(at)).toThrow(/either allow or deny/);
  });

  it('a rule about another site is another rule', () => {
    const at = home();
    addRule(at, { allow: 'fetch', host: 'docs.example.com' });
    addRule(at, { allow: 'fetch', host: 'api.example.com' });
    addRule(at, { allow: 'fetch', host: 'docs.example.com', at: '2026-12-23T00:00:00.000Z' });
    expect(readRules(at).map((rule) => rule.host)).toEqual(['docs.example.com', 'api.example.com']);
  });
});
