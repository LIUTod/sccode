/** What each site keeps in the browser: listed, and taken away for one alone. */

import { afterEach, describe, expect, it, vi } from 'vitest';

import { Cdp } from './cdp.ts';
import { answered, browserWorks, cleanUp, serve, world } from './testing.ts';

const works = await browserWorks();
afterEach(cleanUp, 30_000);

describe.skipIf(!works)('what sites keep', () => {
  it('each site that keeps something, the latest first, with how much; clearing one leaves the others, and closes its pages alone', async () => {
    const { call, browser } = world();
    const { browsing } = browser;
    // Nothing kept yet: the browser is not started to say so.
    expect(await browsing.sites()).toEqual([]);
    expect(browsing.view().browser).not.toHaveProperty('version');

    const base = await serve({
      '/': (_request, response) => {
        response.setHeader('content-type', 'text/html');
        response.setHeader('set-cookie', ['who=me; Max-Age=3600; Path=/', 'theme=dark; Max-Age=3600; Path=/']);
        response.end(`<!doctype html><title>Signed in</title><script>localStorage.setItem('draft', 'x'.repeat(2000))</script>`);
      },
      '/only-stored': `<title>Stored</title><script>localStorage.setItem('n', '1'); indexedDB.open('db', 1).onupgradeneeded = (e) => e.target.result.createObjectStore('s')</script>`,
      '/nothing': '<title>Nothing kept</title>',
    });
    const other = base.replace('127.0.0.1', 'localhost');
    const third = base.replace('127.0.0.1', 'quiet.localhost');
    await call('open', { url: base });
    await call('open', { url: `${other}/only-stored` });
    await call('open', { url: `${third}/nothing` });
    const sites = await browsing.sites();
    expect(sites.map(({ site, cookies }) => ({ site, cookies }))).toEqual([
      { site: 'localhost', cookies: 0 },
      { site: '127.0.0.1', cookies: 2 },
    ]);
    expect(sites[0]!.bytes).toBeGreaterThan(0);
    expect(sites[1]!.bytes).toBeGreaterThan(2000);
    expect(sites.every((one) => Date.now() - Date.parse(one.opened!) < 60_000)).toBe(true);

    await browsing.clear('127.0.0.1');
    expect((await browsing.sites()).map((one) => one.site)).toEqual(['localhost']);
    expect(browsing.view().pages.map((page) => page.page)).toEqual([2, 3]);
    // The agent whose page it was is told, once.
    expect((await call('pages')).text).toContain('Page 1 was closed: the person cleared what 127.0.0.1 keeps in the browser (sign-ins, data).');
    expect(await call('eval', { js: 'localStorage.length', page: 2 })).toMatchObject({ data: 1 });
    await call('open', { url: `${base}/nothing` });
    expect(await call('eval', { js: 'document.cookie + localStorage.length' })).toMatchObject({ data: '0' });
  }, 60_000);

  it('a site is listed though the browser did not tell that its page came', async () => {
    const { hear } = Cdp.prototype;
    const untold: string[] = [];
    vi.spyOn(Cdp.prototype, 'hear').mockImplementation(function (this: Cdp, session, listener) {
      hear.call(this, session, (method, params) => {
        const url = method === 'Page.frameNavigated' ? (params['frame'] as { url: string }).url : '';
        if (url.startsWith('http')) untold.push(url);
        else listener(method, params);
      });
    });
    try {
      const at = world();
      await answered(at, { '/': `<title>x</title><script>localStorage.setItem('a', 'b')</script>` });
      await at.call('open', { url: 'https://shop.example.com/', page: 1 });
      expect(untold).toEqual(['https://shop.example.com/']);
      const sites = await at.browser.browsing.sites();
      expect(sites.map(({ site, cookies, bytes }) => ({ site, cookies, bytes }))).toEqual([{ site: 'example.com', cookies: 0, bytes: 2 }]);
      await at.browser.browsing.clear('example.com');
      expect(await at.browser.browsing.sites()).toEqual([]);
    } finally {
      vi.restoreAllMocks();
    }
  }, 60_000);

  it('they are known after the browser has ended and begun again; another session sees them, and its pages of the site close', async () => {
    const first = world();
    const base = await serve({ '/': `<title>x</title><script>localStorage.setItem('a', 'b')</script>` });
    await first.call('open', { url: base });
    await first.browser.close();
    const second = world({ root: first.root });
    const third = world({ root: first.root });
    await third.call('open', { url: base });
    expect((await second.browser.browsing.sites()).map((one) => one.site)).toEqual(['127.0.0.1']);
    await second.browser.browsing.clear('127.0.0.1');
    expect(third.browser.browsing.view().pages).toEqual([]);
    expect(await second.browser.browsing.sites()).toEqual([]);
    // All of it cleared at once: nothing is known any more.
    await third.call('open', { url: base });
    await second.browser.browsing.clear();
    expect(await second.browser.browsing.sites()).toEqual([]);
  }, 60_000);
});
