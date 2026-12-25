/** What waits over the input, against a service that comes back. */

import { expect, it } from 'vitest';

import { attach, answers, eachAlone, kept, type Asked } from './storekit.ts';

eachAlone();

it('what waits is asked for each time the session is read: once the service came back, words that had joined the turn wait there', async () => {
  kept.set('sccode.window', JSON.stringify({ tabs: ['a'], used: ['a'] }));
  await import('./store.ts');
  await import('./queued.ts');
  const waits = ({ kind, session }: Asked): boolean => kind === 'later' && session === 'a';
  for (const time of [1, 2]) {
    const port = attach();
    await answers(port, { held: waits });
    expect([time, port.asked.filter(waits).length]).toEqual([time, 1]);
  }
});
