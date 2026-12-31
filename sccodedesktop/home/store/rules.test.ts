/** The person's rules in the home (`rules.json`): read, added once, taken away; a file that cannot be used says why. */

import { lstatSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { afterAll, describe, expect, it } from 'vitest';

import { openHome } from './home.ts';
import { BadSettings } from './json.ts';
import { addRule, readRules, removeRule, rulesNow } from './rules.ts';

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

  it('leave for a server is kept under a name of its own: where no servers are known, it is leave for nothing', () => {
    const at = home();
    const file = join(at.root, 'rules.json');
    const rule = { allow: 'run', command: 'docker compose up', on: 'web-1' } as const;
    expect(addRule(at, rule)).toBe(true);
    expect(JSON.parse(readFileSync(file, 'utf8'))).toEqual({ rules: [{ allow: 'run-on', command: 'docker compose up', on: 'web-1' }] });
    expect(readRules(at)).toEqual([rule]);
    expect(addRule(at, rule)).toBe(false);
    // One for this computer is another, and what is never done there says it as before.
    expect(addRule(at, { allow: 'run', command: 'docker compose up' })).toBe(true);
    expect(addRule(at, { deny: 'run', command: 'git push', on: 'web-1' })).toBe(true);
    expect((JSON.parse(readFileSync(file, 'utf8')) as { rules: object[] }).rules.slice(1)).toEqual([{ allow: 'run', command: 'docker compose up' }, { deny: 'run', command: 'git push', on: 'web-1' }]);
    // Taken away, and put back where it was.
    expect(removeRule(at, 0)).toEqual(rule);
    expect(addRule(at, rule, 0)).toBe(true);
    expect(readRules(at)[0]).toEqual(rule);
  });

  it('one for a server that was kept as any other holds, and stays as it was written', () => {
    const at = home();
    const file = join(at.root, 'rules.json');
    const before = [{ allow: 'run', command: 'docker compose up', on: 'web-1' }, { allow: 'run-on', command: 'pm2 restart' }, { allow: 'run-on', command: ' ', on: 'web-1' }, { deny: 'run-on', command: 'x', on: 'web-1' }];
    writeFileSync(file, JSON.stringify({ rules: before }));
    expect(readRules(at)).toEqual([before[0]]);
    expect(rulesNow(at).bad.map(({ place }) => place)).toEqual([2, 3, 4]);
    expect(addRule(at, { allow: 'run', command: 'docker compose up', on: 'web-1' })).toBe(false);
    expect(addRule(at, { allow: 'browse' })).toBe(true);
    expect(JSON.parse(readFileSync(file, 'utf8'))).toEqual({ rules: [...before, { allow: 'browse' }] });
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

  it('an entry that cannot be used says why, by its place, and holds back no other', () => {
    const at = home();
    const good = { deny: 'run', command: 'git push' };
    const why = (entry: unknown): string | undefined => {
      writeFileSync(join(at.root, 'rules.json'), JSON.stringify({ rules: [good, entry, good] }));
      const { rules, bad } = rulesNow(at);
      expect(rules).toEqual([good, good]);
      expect(bad).toHaveLength(1);
      expect(bad[0]!.place).toBe(2);
      return bad[0]!.why;
    };
    expect(why({ allow: 'run' })).toMatch(/needs the command/);
    expect(why({ deny: 'type', command: 5 })).toMatch(/command is not text/);
    expect(why({ deny: 'read' })).toMatch(/needs the folder/);
    expect(why({ allow: 'read', path: 'x' })).toMatch(/needs the folder/);
    expect(why({ allow: 'fly' })).toMatch(/fly is not one of/);
    expect(why({ allow: 'write', path: 'relative' })).toMatch(/an absolute path/);
    expect(why({ allow: 'run', deny: 'run', command: 'x' })).toMatch(/either allow or deny/);
    expect(why(null)).toMatch(/either allow or deny/);
  });

  it('a file none of which can be read says so, and is never written over', () => {
    const at = home();
    const path = join(at.root, 'rules.json');
    for (const text of ['{ "rules": [], }', '', '[]', '{ "rules": {} }']) {
      writeFileSync(path, text);
      expect(rulesNow(at)).toMatchObject({ rules: [], bad: [], problem: expect.stringContaining('rules.json') as string });
      expect(() => readRules(at)).toThrow(BadSettings);
      expect(() => addRule(at, { deny: 'browse' })).toThrow(BadSettings);
      expect(() => removeRule(at, 0)).toThrow(BadSettings);
      expect(readFileSync(path, 'utf8')).toBe(text);
    }
  });

  it.skipIf(process.platform === 'win32')('a link to a file that is not there now (on a disk not connected, say) is not no rules: it cannot be read, and stays', () => {
    const at = home();
    const file = join(at.root, 'rules.json');
    symlinkSync(join(at.root, 'elsewhere', 'rules.json'), file);
    expect(rulesNow(at)).toMatchObject({ rules: [], bad: [], problem: expect.stringContaining(file) as string });
    expect(() => addRule(at, { allow: 'browse' })).toThrow(BadSettings);
    expect(lstatSync(file).isSymbolicLink()).toBe(true);
  });

  it('adding and taking away leave what is not understood where it is, and count only what is', () => {
    const at = home();
    const path = join(at.root, 'rules.json');
    const [one, two] = [{ allow: 'run', command: 'pnpm test' }, { deny: 'browse' }] as const;
    const later = { deny: 'computer', app: 'x' };
    const rules = (): unknown => (JSON.parse(readFileSync(path, 'utf8')) as { rules: unknown }).rules;
    writeFileSync(path, JSON.stringify({ note: 'mine', rules: [one, later, two] }));
    expect(removeRule(at, 1)).toEqual(two);
    expect(rules()).toEqual([one, later]);
    expect(addRule(at, two, 1)).toBe(true);
    expect(rules()).toEqual([one, later, two]);
    expect(addRule(at, { allow: 'browse' }, 0)).toBe(true);
    expect(readRules(at)).toEqual([{ allow: 'browse' }, one, two]);
    expect(JSON.parse(readFileSync(path, 'utf8'))).toMatchObject({ note: 'mine' });
  });

  it('a rule about another site is another rule', () => {
    const at = home();
    addRule(at, { allow: 'fetch', host: 'docs.example.com' });
    addRule(at, { allow: 'fetch', host: 'api.example.com' });
    addRule(at, { allow: 'fetch', host: 'docs.example.com', at: '2026-12-23T00:00:00.000Z' });
    expect(readRules(at).map((rule) => rule.host)).toEqual(['docs.example.com', 'api.example.com']);
  });
});
