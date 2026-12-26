/** The model settings on disk: read with what they may hold, changed without losing what this code does not know. */

import { mkdtempSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { afterAll, describe, expect, it } from 'vitest';

import { openHome } from './home.ts';
import { BadSettings } from './json.ts';
import { changeModels, homeModels } from './models.ts';

const made: string[] = [];
afterAll(() => {
  for (const dir of made) rmSync(dir, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 });
});
const home = () => {
  const dir = mkdtempSync(join(tmpdir(), 'sccode-models-'));
  made.push(dir);
  return openHome(join(dir, '.sccode'), '');
};
const main = { protocol: 'openai', model: 'large' };

describe('the model settings', () => {
  it('which one does the small work in the background; one that is gone leaves it to the default', () => {
    const at = home();
    writeFileSync(at.models, JSON.stringify({ default: 'main', background: 'small', models: { main, small: { protocol: 'openai', model: 'small' } } }));
    expect(homeModels(at)).toMatchObject({ default: 'main', background: 'small' });
    writeFileSync(at.models, JSON.stringify({ default: 'main', background: 'small', models: { main } }));
    expect(homeModels(at).background).toBeUndefined();
  });

  it('what the catalogue said of a model stays with it', () => {
    const at = home();
    writeFileSync(at.models, JSON.stringify({ models: { main: { ...main, service: 'Example', output: 64000, pictures: true, thinks: false, window: 200000 } } }));
    expect(homeModels(at).models['main']).toEqual({ ...main, window: 200000, service: 'Example', output: 64000, pictures: true, thinks: false });
  });

  it('changed: written whole, the keys for the person alone, and what is not known kept', () => {
    const at = home();
    writeFileSync(at.models, JSON.stringify({ default: 'main', later: { kept: true }, models: { main: { ...main, note: 'mine' } } }));
    changeModels(at, (settings, keys) => {
      settings.models['other'] = { protocol: 'anthropic', model: 'o' };
      keys['other'] = 'sk-secret';
    });
    expect(JSON.parse(readFileSync(at.models, 'utf8'))).toEqual({ default: 'main', later: { kept: true }, models: { main: { ...main, note: 'mine' }, other: { protocol: 'anthropic', model: 'o' } } });
    expect(JSON.parse(readFileSync(at.keys, 'utf8'))).toEqual({ other: 'sk-secret' });
    if (process.platform !== 'win32') expect(statSync(at.keys).mode & 0o777).toBe(0o600);
  });

  it('the keys are written where they stand, there from the beginning: what covers the file from commands covers it still', () => {
    const at = home();
    const { ino } = statSync(at.keys);
    writeFileSync(at.models, JSON.stringify({ models: { main } }));
    changeModels(at, (_settings, keys) => void (keys['main'] = 'sk-secret'));
    expect(JSON.parse(readFileSync(at.keys, 'utf8'))).toEqual({ main: 'sk-secret' });
    expect(statSync(at.keys).ino).toBe(ino);
    expect(readdirSync(at.root).filter((name) => name.includes('partial'))).toEqual([]);
  });

  it('a file that cannot be read is said, and left as it is', () => {
    const at = home();
    writeFileSync(at.models, '{ "models": ');
    expect(() => changeModels(at, () => undefined)).toThrow(BadSettings);
    expect(readFileSync(at.models, 'utf8')).toBe('{ "models": ');
  });
});
