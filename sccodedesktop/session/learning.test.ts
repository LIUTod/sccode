/** Learning by itself: its switches. */

import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { afterAll, describe, expect, it } from 'vitest';

import { changeSettings, openHome, type Home } from '@sccode/home/store';

import { TOPICS } from './about.ts';
import { DAY_TOKENS, learningSettings } from './learning.ts';

const made: string[] = [];
afterAll(() => {
  for (const dir of made) rmSync(dir, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 });
});
function room(): Home {
  const root = mkdtempSync(join(tmpdir(), 'sccode-learning-'));
  made.push(root);
  return openHome(join(root, '.sccode'), '');
}

describe('the switches', () => {
  it('without a choice it is on, looks at no pages, and has the program\'s own measure for a day', () => {
    expect(learningSettings(room())).toEqual({ on: true, web: false, cap: DAY_TOKENS });
  });

  it('what the person chose holds; while the settings cannot be read nothing is learnt', () => {
    const home = room();
    changeSettings(home, { learning: { on: false, web: true, cap: 90_000 } });
    expect(learningSettings(home)).toEqual({ on: false, web: true, cap: 90_000 });
    writeFileSync(join(home.root, 'settings.json'), '{ "learning": ');
    expect(learningSettings(home)).toEqual({ on: false, web: false, cap: DAY_TOKENS });
  });

  it('what sccode tells of itself says how they stand', () => {
    const home = room();
    const said = (): string => TOPICS.find((topic) => topic.name === 'learning')!.lines({ home, mode: () => 'ask' }).join('\n');
    expect(said()).toContain('It is on now, without the web, with up to 400,000 tokens a day.');
    changeSettings(home, { learning: { web: true, cap: 90_000 } });
    expect(said()).toContain('It is on now, with the web, with up to 90,000 tokens a day.');
    changeSettings(home, { learning: { on: false } });
    expect(said()).toContain('It is off now.');
  });
});
