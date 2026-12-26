/** What a site is told of the browser: one and the same browser wherever it asks, as its own window would say. */

import { readFileSync } from 'node:fs';

import { afterEach, describe, expect, it } from 'vitest';

import { atLeast } from '../../limits.ts';
import { browserOn } from '../browser.ts';
import { versionOf } from './find.ts';
import { identityOf, windowsVersion } from './identity.ts';
import { answered, browserWorks, cleanUp, world } from './testing.ts';

const works = await browserWorks();
afterEach(cleanUp);

describe('the browser\'s name, version and system', () => {
  const windows = { platform: 'win32', arch: 'x64', version: '19.0.0' };

  it('are told as each browser tells them with a window', () => {
    expect(identityOf({ name: 'Google Chrome' }, '159.0.8154.113', { platform: 'darwin', arch: 'arm64', version: '26.5.2' })).toEqual({
      userAgent: 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/159.0.0.0 Safari/537.36',
      userAgentMetadata: {
        brands: [{ brand: 'Google Chrome', version: '159' }, { brand: 'Not/A)Brand', version: '8' }, { brand: 'Chromium', version: '159' }],
        fullVersionList: [{ brand: 'Google Chrome', version: '159.0.8154.113' }, { brand: 'Not/A)Brand', version: '8.0.0.0' }, { brand: 'Chromium', version: '159.0.8154.113' }],
        platform: 'macOS',
        platformVersion: '26.5.2',
        architecture: 'arm',
        bitness: '64',
        model: '',
        mobile: false,
        wow64: false,
      },
    });
    const edge = identityOf({ name: 'Microsoft Edge' }, '158.0.3700.1', windows);
    expect(edge.userAgent).toMatch(/\(Windows NT 10\.0; Win64; x64\).* Chrome\/158\.0\.0\.0 Safari\/537\.36 Edg\/158\.0\.0\.0$/);
    expect(edge.userAgentMetadata).toMatchObject({ platform: 'Windows', platformVersion: '19.0.0', architecture: 'x86' });
    expect(edge.userAgentMetadata.fullVersionList.map((one) => one.version)).toEqual(['158.0.3700.1', expect.any(String), '158.0.0.0']);
    // One of no known name gives its engine's alone.
    expect(identityOf({ name: 'thorium' }, '150.0.1.2', { platform: 'linux', arch: 'x64', version: '' }).userAgentMetadata.brands.map((one) => one.brand)).toEqual([expect.stringMatching(/^Not/), 'Chromium']);
  });

  it('Windows is told by the number each of its versions goes by', () => {
    expect(['10.0.17763', '10.0.19045', '10.0.22000', '10.0.22631', '10.0.26100', '10.0.26200'].map(windowsVersion)).toEqual(['7.0.0', '10.0.0', '14.0.0', '15.0.0', '19.0.0', '19.0.0']);
  });
});

describe.skipIf(!works)('what a site is told', () => {
  interface Told {
    readonly said: string;
    readonly inWorker: string;
    readonly automated: boolean;
    readonly hints: { readonly architecture: string; readonly bitness: string; readonly platformVersion: string; readonly brands: unknown; readonly fullVersionList: readonly { readonly version: string }[] };
    readonly low: unknown;
    readonly sizes: readonly (readonly [number, number, number])[];
  }
  const ASKS = `(async () => {
    const worker = new Worker(URL.createObjectURL(new Blob(['navigator.userAgentData.getHighEntropyValues(["platformVersion"]).then((v) => postMessage(navigator.userAgent + v.platformVersion))'])));
    return JSON.stringify({
      said: navigator.userAgent,
      inWorker: await new Promise((done) => (worker.onmessage = (e) => done(e.data))),
      automated: navigator.webdriver,
      hints: await navigator.userAgentData.getHighEntropyValues(['architecture', 'bitness', 'fullVersionList', 'platformVersion']),
      sizes: [[screen.width, outerWidth, innerWidth], [screen.height, outerHeight, innerHeight]],
    });
  })()`;

  it('agrees wherever it asks, in a page opened by a page too, and none of it is empty', async () => {
    const its = world();
    const asked = await answered(its, { 'site.test/': '<title>Asks</title><a target=_blank>New</a><script>document.querySelector("a").href = URL.createObjectURL(new Blob(["<title>New</title>"], { type: "text/html" }))</script>' });
    await its.call('open', { url: 'https://site.test/', page: 1 });
    const version = (await versionOf(browserOn()!))!;
    const { browsing } = its.browser;
    const told = JSON.parse((await browsing.page(1)!.run(ASKS)) as string) as Told;
    expect(told.said).toContain(`Chrome/${version.split('.')[0]!}.0.0.0`);
    expect(told.said).not.toContain('Headless');
    expect(told.inWorker).toBe(told.said + told.hints.platformVersion);
    expect(asked[0]!['user-agent']).toBe(told.said);
    expect(told.automated).toBe(false);
    expect(told.hints.fullVersionList.map((one) => one.version)).toContain(version);
    expect(told.hints).toMatchObject({ architecture: process.arch === 'arm64' ? 'arm' : 'x86', bitness: '64' });
    if (process.platform === 'darwin') expect(readFileSync('/System/Library/CoreServices/SystemVersion.plist', 'utf8')).toContain(`<string>${told.hints.platformVersion}</string>`);
    if (process.platform === 'win32') expect(told.hints.platformVersion).toMatch(/^[1-9]\d*\.0\.0$/);
    // The screen holds the window, and the window the page.
    for (const [screen, window, page] of told.sizes) expect([screen >= window, window >= page]).toEqual([true, true]);

    await browsing.page(1)!.run("document.querySelector('a').click()");
    await expect.poll(() => browsing.page(2)?.title, { timeout: 5000 }).toBe('New');
    expect(JSON.parse((await browsing.page(2)!.run(ASKS)) as string)).toEqual(told);
  }, atLeast(30_000));
});
