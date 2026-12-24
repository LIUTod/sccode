/** The system's proxy as the service is told of it: all of it when it asks, afterwards only when something is different. */

import { describe, expect, it } from 'vitest';

import { followWays } from './ways.ts';

const PAC = { 'https://one.example': 'PROXY 127.0.0.1:7890', 'https://two.example': 'DIRECT' } as Record<string, string>;

describe('what the system says of its proxy', () => {
  it('is asked for each address and for any other, and said to who asks', async () => {
    const said: unknown[] = [];
    const ways = followWays(async (url) => PAC[url] ?? 'DIRECT', (one) => said.push(one));
    // Nothing is said before the service has asked.
    await ways.look();
    expect(said).toEqual([]);
    await ways.asked(['https://one.example', 'https://two.example']);
    await ways.asked(['https://one.example', 'https://two.example']);
    const all = { 'https://one.example': 'PROXY 127.0.0.1:7890', 'https://two.example': 'DIRECT', '*': 'DIRECT' };
    expect(said).toEqual([all, all]);
  });

  it('is looked at again without being asked, and said only when it is different', async () => {
    const said: unknown[] = [];
    let now = 'DIRECT';
    const ways = followWays(async () => now, (one) => said.push(one));
    await ways.asked([]);
    await ways.look();
    expect(said).toEqual([{ '*': 'DIRECT' }]);
    now = 'PROXY 127.0.0.1:7890';
    await ways.look();
    await ways.look();
    expect(said).toEqual([{ '*': 'DIRECT' }, { '*': 'PROXY 127.0.0.1:7890' }]);
  });

  it('one who asked is answered, also when it is looked at again meanwhile and nothing is different', async () => {
    const said: unknown[] = [];
    const ways = followWays(async () => 'PROXY 127.0.0.1:7890', (one) => said.push(one));
    await ways.asked([]);
    // A service begun anew asks, and the window comes to the front in the same moment.
    await Promise.all([ways.asked([]), ways.look()]);
    expect(said).toEqual([{ '*': 'PROXY 127.0.0.1:7890' }, { '*': 'PROXY 127.0.0.1:7890' }]);
    await ways.look();
    expect(said).toHaveLength(2);
  });

  it('a slow answer does not take the place of a newer one; an address it cannot be asked about is left out', async () => {
    const said: unknown[] = [];
    const slow: ((answer: string) => void)[] = [];
    const ways = followWays((url) => (url === 'https://odd.example' ? Promise.reject(new Error('no')) : new Promise((done) => slow.push(done))), (one) => said.push(one));
    const [first, second] = [ways.asked(['https://odd.example']), ways.asked(['https://odd.example'])];
    slow[1]!('PROXY 127.0.0.1:7890');
    await second;
    slow[0]!('DIRECT');
    await first;
    expect(said).toEqual([{ '*': 'PROXY 127.0.0.1:7890' }]);
    await ways.asked('nothing like a list').catch(() => undefined);
    expect(said).toHaveLength(1);
  });
});
