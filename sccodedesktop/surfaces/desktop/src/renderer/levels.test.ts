import { describe, expect, it } from 'vitest';

import { levelsFor } from './levels.ts';

const SIX = ['off', 'low', 'medium', 'high', 'xhigh', 'max'] as const;

describe('the thinking levels a model is offered', () => {
  it('only its own, with the one in force always named', () => {
    expect(levelsFor({ levels: SIX, usual: 'medium' }, undefined)).toEqual({ offered: SIX, now: 'medium' });
    expect(levelsFor({ levels: SIX, usual: 'medium', thinking: 'high' }, undefined).now).toBe('high');
    expect(levelsFor({ levels: SIX, usual: 'medium', thinking: 'high' }, 'max').now).toBe('max');
  });
  it('one the model does not have becomes the nearest, and it is said', () => {
    expect(levelsFor({ levels: ['low', 'high', 'max'], usual: 'high' }, 'off')).toEqual({ offered: ['low', 'high', 'max'], now: 'low', instead: 'off' });
  });
  it('nothing to choose: it does not think, or it always does', () => {
    expect(levelsFor({ levels: [] }, 'high')).toEqual({ offered: [], now: undefined, fixed: 'none' });
    expect(levelsFor({ levels: ['on'], usual: 'on' }, 'off')).toEqual({ offered: [], now: 'on', fixed: 'always' });
  });
  it('its service takes nothing said of it: nothing to choose, and not that the model does not think', () => {
    expect(levelsFor({ refused: true }, 'high')).toEqual({ offered: [], now: undefined, fixed: 'refused' });
  });
  it('a model nothing is known of: the plain ones, and none in force until one is chosen', () => {
    expect(levelsFor({}, undefined)).toEqual({ offered: ['off', 'low', 'medium', 'high'], now: undefined });
    expect(levelsFor({ thinking: 'low' }, undefined).now).toBe('low');
  });
});
