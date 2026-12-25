/** What a model service was found to take, where its window was thought to be larger. */

import { describe, expect, it } from 'vitest';

import { openLimits } from './limits.ts';

const NAME = 'work (some-model)';

describe('what a service takes', () => {
  it('is what its window is said to be, until it refuses less', () => {
    const limits = openLimits();
    expect(limits.of(NAME, 128_000)).toBe(128_000);
    limits.refused(NAME, 128_000, 100_000, 'too large');
    expect(limits.of(NAME, 128_000)).toBe(85_000);
    expect(limits.of('other (some-model)', 128_000)).toBe(128_000);
    // Said to be smaller than that by now: the smaller.
    expect(limits.of(NAME, 32_000)).toBe(32_000);
  });

  it('comes down again with the next refusal, and never up; a refusal past the window says nothing new', () => {
    const limits = openLimits();
    limits.refused(NAME, 128_000, 100_000, 'too large');
    limits.refused(NAME, 128_000, 90_000, 'too large');
    expect(limits.of(NAME, 128_000)).toBe(85_000);
    limits.refused(NAME, 128_000, 80_000, 'too large');
    expect(limits.of(NAME, 128_000)).toBe(68_000);
  });

  it('is not judged by a web server that refuses the size of the request, far below the window', () => {
    const limits = openLimits();
    limits.refused(NAME, 128_000, 30_000, '413 Request Entity Too Large');
    expect(limits.of(NAME, 128_000)).toBe(128_000);
    limits.refused(NAME, 128_000, 30_000, "This model's maximum context length is 32768 tokens");
    expect(limits.of(NAME, 128_000)).toBe(25_500);
  });

  it('is never so little that what the model is told hardly fits, and is asked anew once the connection is changed', () => {
    const limits = openLimits();
    limits.refused(NAME, 128_000, 9_000, 'prompt is too long');
    expect(limits.of(NAME, 128_000)).toBe(16_000);
    limits.forget('wor');
    expect(limits.of(NAME, 128_000)).toBe(16_000);
    limits.forget('work');
    expect(limits.of(NAME, 128_000)).toBe(128_000);
  });

  it('tells of the model it learnt of, and only when it learnt something', () => {
    const learnt: string[] = [];
    const limits = openLimits((label) => learnt.push(label));
    limits.refused(NAME, 128_000, 20_000, 'too large');
    expect(learnt).toEqual([]);
    limits.refused(NAME, 128_000, 100_000, 'too large');
    expect(learnt).toEqual([NAME]);
  });
});
