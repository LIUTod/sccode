/** Where words that are no address are looked for: by where the system is set to be, until the person chooses. */

import { describe, expect, it, vi } from 'vitest';

import { answers, attach, eachAlone, kept, settle } from './storekit.ts';

const KEPT = 'sccode.browser';
/** The window opened with this kept, on a system set to that region. */
async function opened(region: string, before?: object) {
  if (before !== undefined) kept.set(KEPT, JSON.stringify(before));
  Object.assign(window, { sccode: { call: async (what: string) => (what === 'settings.region' ? region : undefined), on: () => () => undefined, prefs: {}, platform: 'darwin', about: {} } });
  const { chooseEngine, pages, remember } = await import('./pages.ts');
  await new Promise((done) => setTimeout(done));
  return { chooseEngine, remember, inForce: () => pages.get().kept.engine };
}
const page = { page: 1, url: 'https://a.example/', title: 'A', by: 'person', state: 'ready' } as Parameters<typeof import('./pages.ts').remember>[0];

describe('where words are looked for', () => {
  eachAlone();

  it('Bing in mainland China and Google elsewhere, also where the region is not known', async () => {
    expect((await opened('CN')).inForce()).toBe('bing');
    vi.resetModules();
    for (const region of ['HK', 'US', '']) {
      expect((await opened(region)).inForce(), region).toBe('google');
      vi.resetModules();
    }
  });

  it('what the person chose, wherever the system is', async () => {
    const { chooseEngine } = await opened('CN');
    chooseEngine('google');
    vi.resetModules();
    expect((await opened('CN')).inForce()).toBe('google');
    vi.resetModules();
    expect((await opened('CN', { engine: 'baidu', recent: [] })).inForce()).toBe('baidu');
  });

  it('a page opened keeps no choice; the Google kept beside one before was none either', async () => {
    const { remember } = await opened('US');
    remember(page);
    vi.resetModules();
    expect((await opened('CN')).inForce()).toBe('bing');
    vi.resetModules();
    expect((await opened('CN', { engine: 'google', recent: [] })).inForce()).toBe('bing');
  });
});

describe('one more page than there can be', () => {
  eachAlone();

  it('is said with how many are open', async () => {
    const { visit } = await import('./pages.ts');
    const { getState } = await import('./store.ts');
    const port = attach();
    await answers(port);
    const done = visit('s', 'example.com');
    await settle();
    await answers(port, { wrong: (request) => (request.kind === 'browser-do' ? '24 pages are open' : undefined) });
    expect(await done).toBe(false);
    expect(getState().problem).toMatchObject({ what: '网页操作未完成', why: '已打开 24 个页面，达到上限' });
  });
});
