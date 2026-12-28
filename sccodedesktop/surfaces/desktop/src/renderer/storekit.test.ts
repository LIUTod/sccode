/** What the tests of the window stand on (`storekit.ts`): nothing one of them began reaches the next. */

import { describe, expect, it } from 'vitest';

import { eachAlone } from './storekit.ts';

describe('each test has a page of its own', () => {
  eachAlone();

  it('one leaves a draft that is written down a moment later', async () => {
    const { keepDraft } = await import('./inputs.ts');
    keepDraft('a', { text: 'left behind' });
  });

  it('the next does not find it, however long it takes to begin', async () => {
    await new Promise((over) => setTimeout(over, 500));
    const { draftOf } = await import('./inputs.ts');
    expect(draftOf('a').text).toBe('');
  });
});
