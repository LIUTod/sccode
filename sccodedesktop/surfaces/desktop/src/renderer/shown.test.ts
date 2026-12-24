/** Which pages a turn showed, and which of those open now they are. */

import type { CallView, Item } from '@sccode/session/transcript';
import { describe, expect, it } from 'vitest';

import { pagesShown, stillOpen, type ShownPage } from './shown.ts';

const page = (n: number, url: string, title = ''): ShownPage => ({ page: n, url, title });
const call = (shown?: ShownPage, ...nested: CallView[]): CallView => ({ id: 'c', tool: 'browser.show', args: {}, result: { ok: true, ...(shown === undefined ? {} : { shown }) }, nested });
const work = (...calls: CallView[]): Item => ({ kind: 'work', calls, line: 0 });

describe('the pages a turn showed', () => {
  it('each once as it was shown last, also from inside a command or a script; none where nothing was shown', () => {
    const [one, two, on] = [page(1, 'https://a.example/', 'A'), page(2, 'file:///p/b.html', 'B'), page(1, 'https://a.example/next', 'Next')];
    expect(pagesShown([])).toEqual([]);
    expect(pagesShown([work(call())])).toEqual([]);
    expect(pagesShown([work(call(undefined, call(one), call(two)))])).toEqual([one, two]);
    expect(pagesShown([work(call(one), call(two)), work(call(on))])).toEqual([two, on]);
    // The same address in another page is the same row.
    expect(pagesShown([work(call(one)), work(call(page(3, one.url, 'A')))])).toEqual([page(3, one.url, 'A')]);
  });

  it('is found among those open: itself, else one at its address; not where it went on to another', () => {
    const shown = page(2, 'https://a.example/');
    const [same, other, on] = [{ page: 2, url: shown.url }, { page: 5, url: shown.url }, { page: 2, url: 'https://a.example/next' }];
    expect(stillOpen([other, same], shown)).toBe(same);
    expect(stillOpen([on, other], shown)).toBe(other);
    expect(stillOpen([on], shown)).toBeUndefined();
    expect(stillOpen(undefined, shown)).toBeUndefined();
  });
});
