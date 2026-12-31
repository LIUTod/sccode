/** The person's settings for the program: read as they are, changed a field at a time. */

import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { afterAll, describe, expect, it } from 'vitest';

import { openHome } from './home.ts';
import { changeSettings, readSettings } from './settings.ts';

const made: string[] = [];
afterAll(() => {
  for (const dir of made) rmSync(dir, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 });
});
const home = () => {
  const root = mkdtempSync(join(tmpdir(), 'sccode-settings-'));
  made.push(root);
  return openHome(join(root, '.sccode'), '');
};

describe('settings.json', () => {
  it('none without a file; one field changed leaves what is not known here as it was', () => {
    const at = home();
    expect(readSettings(at)).toEqual({});
    writeFileSync(join(at.root, 'settings.json'), JSON.stringify({ later: { x: 1 }, memory: { other: 'y' } }));
    expect(changeSettings(at, { memory: { keep: false } }).memory?.keep).toBe(false);
    expect(JSON.parse(readFileSync(join(at.root, 'settings.json'), 'utf8'))).toEqual({ later: { x: 1 }, memory: { other: 'y', keep: false } });
    expect(readSettings(at).memory?.keep).toBe(false);
  });

  it('learning has its own section, one field changed at a time', () => {
    const at = home();
    changeSettings(at, { learning: { web: true } });
    changeSettings(at, { learning: { cap: 50_000 } });
    expect(readSettings(at)).toEqual({ learning: { web: true, cap: 50_000 } });
    changeSettings(at, { learning: { cap: undefined } });
    expect(readSettings(at)).toEqual({ learning: { web: true } });
  });

  it('a file that cannot be used says why, and is not written over', () => {
    const at = home();
    for (const broken of ['{ "memory": ', '[]', '{ "memory": { "keep": "no" } }', '{ "memory": true }', '{ "background": { "awake": "often" } }', '{ "background": [] }', '{ "learning": { "on": 1 } }', '{ "learning": { "web": "yes" } }', '{ "learning": { "cap": 0 } }', '{ "learning": { "cap": "much" } }']) {
      writeFileSync(join(at.root, 'settings.json'), broken);
      expect(() => readSettings(at), broken).toThrow(/settings\.json/);
      expect(() => changeSettings(at, { memory: { keep: true } }), broken).toThrow(/settings\.json/);
      expect(readFileSync(join(at.root, 'settings.json'), 'utf8')).toBe(broken);
    }
  });
});
