import { describe, expect, it } from 'vitest';

import { lastThought, thoughtSeconds } from './thought.ts';

describe('the model’s thinking, shown so it is not taken for stuck (the person, 12-22)', () => {
  it('how long it took in whole seconds, and nothing where that says nothing', () => {
    expect(thoughtSeconds(8_600)).toBe(9);
    expect(thoughtSeconds(1_000)).toBe(1);
    expect(thoughtSeconds(400)).toBeUndefined();
    expect(thoughtSeconds(undefined)).toBeUndefined();
  });

  it('the line shown is the last thing thought, one line, its markers left out', () => {
    expect(lastThought('First I read the code.\n\n**Then** check the tests.')).toBe('Then check the tests.');
    expect(lastThought('one long line with no break')).toBe('one long line with no break');
    expect(lastThought('  \n ')).toBe('');
    expect(lastThought('## Plan\n- step one\n- step two')).toBe('step two');
  });
});
