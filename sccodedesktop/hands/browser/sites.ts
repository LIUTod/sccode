/**
 * What sites keep in the browser: which of them do, how much, and clearing one of them alone.
 *
 * The browser gives its cookies all at once, but what a site stored only to a page of that site. So the addresses
 * opened are written down here, in the browser's own folder (it goes when all of it is cleared, and no command reads
 * it); and one page that never reaches the network stands at each in turn, to see what is stored there.
 */

import { existsSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

import { renameOver } from '@sccode/home/store';

import type { Attached, Chrome, Owner } from './chrome.ts';

export interface SiteView {
  /** Its domain, as it is registered; a computer's name or address where there is none. */
  readonly site: string;
  readonly cookies: number;
  /** What it stored beside them. */
  readonly bytes: number;
  /** When a page of it was opened last (ISO time); absent when only its cookies are known. */
  readonly opened?: string;
}

interface Opened {
  readonly site: string;
  readonly at: string;
}
interface Cookie {
  readonly name: string;
  readonly domain: string;
  readonly path: string;
  readonly partitionKey?: unknown;
}

const FILE = 'sccode-sites.json';
/** The most addresses remembered: the ones opened last. */
const MOST = 400;
/** A site opened again is written down again after this long. */
const AGAIN_MS = 60 * 60_000;
/** How long a page is waited for to stand at an address; nothing of it comes over the network. */
const STAND_MS = 2000;

/** Whether anything was ever opened in the browser with this folder. */
export const everKept = (profile: string): boolean => existsSync(profile) && readdirSync(profile).length > 0;

/** The addresses opened, each the beginning of an origin's (`https://a.example`), with the site it belongs to. */
export class Sites {
  readonly #file: string;
  readonly #opened = new Map<string, Opened>();

  constructor(profile: string) {
    this.#file = join(profile, FILE);
    try {
      const read = JSON.parse(readFileSync(this.#file, 'utf8')) as Record<string, Opened>;
      for (const [origin, one] of Object.entries(read)) if (typeof one?.site === 'string' && typeof one.at === 'string') this.#opened.set(origin, one);
    } catch {
      // None yet.
    }
  }

  visited(url: string, registry: string): void {
    const { origin, hostname } = new URL(url);
    const known = this.#opened.get(origin);
    if (known !== undefined && Date.now() - Date.parse(known.at) < AGAIN_MS) return;
    this.#opened.delete(origin);
    this.#opened.set(origin, { site: registry === '' ? hostname : registry, at: new Date().toISOString() });
    while (this.#opened.size > MOST) this.#opened.delete(this.#opened.keys().next().value!);
    this.#write();
  }
  forget(origin: string): void {
    if (this.#opened.delete(origin)) this.#write();
  }
  #write(): void {
    try {
      const partial = `${this.#file}.partial`;
      writeFileSync(partial, JSON.stringify(Object.fromEntries(this.#opened)));
      renameOver(partial, this.#file);
    } catch {
      // Its folder is being cleared: nothing is to be remembered.
    }
  }

  get opened(): readonly (Opened & { readonly origin: string })[] {
    return [...this.#opened].map(([origin, one]) => ({ origin, ...one }));
  }
  /** The site a host belongs to: one it is known by, or, for a host only cookies speak of, itself. */
  of(host: string): string {
    const bare = host.replace(/^\./, '');
    const { opened } = this;
    return (opened.find(({ origin }) => new URL(origin).hostname === bare) ?? opened.find(({ site }) => bare === site || bare.endsWith(`.${site}`)))?.site ?? bare;
  }
  siteOf(url: string): string | undefined {
    return /^https?:/.test(url) ? this.of(new URL(url).hostname) : undefined;
  }
}

const cookiesIn = async (chrome: Chrome): Promise<readonly Cookie[]> => ((await chrome.cdp.send('Storage.getCookies')) as { cookies: Cookie[] }).cookies;

/** A page of nobody's: nothing it asks for reaches the network, and what it stands at runs nothing. */
async function aside<T>(chrome: Chrome, work: (at: Attached, stand: (origin: string) => Promise<boolean>) => Promise<T>): Promise<T> {
  const nobody: Owner = { popup: (_opener, page) => chrome.close(page.target), named: () => {}, closed: () => {}, pageOf: () => undefined, download: () => {}, ended: () => {}, clears: () => {} };
  const at = await chrome.open(nobody);
  const { cdp } = chrome;
  try {
    cdp.hear(at.session, (method, params) => {
      if (method === 'Fetch.requestPaused') cdp.tell('Fetch.fulfillRequest', { requestId: params['requestId'], responseCode: 200, responseHeaders: [{ name: 'content-type', value: 'text/html' }] }, at.session);
    });
    cdp.tell('Fetch.enable', { patterns: [{ urlPattern: '*' }] }, at.session);
    cdp.tell('Network.enable', {}, at.session);
    // What a site left to answer for it (a service worker) would run there otherwise.
    cdp.tell('Network.setBypassServiceWorker', { bypass: true }, at.session);
    cdp.tell('Runtime.runIfWaitingForDebugger', {}, at.session);
    const say = async (expression: string): Promise<unknown> =>
      ((await cdp.send('Runtime.evaluate', { expression, returnByValue: true }, at.session).catch(() => ({}))) as { result?: { value?: unknown } }).result?.value;
    return await work(at, async (origin) => {
      await say('globalThis.before = true');
      const { errorText } = (await cdp.send('Page.navigate', { url: `${origin}/` }, at.session)) as { errorText?: string };
      if (errorText !== undefined) return false;
      // The answer may come while the page before it still stands there: what is asked then is asked of that one.
      for (const end = Date.now() + STAND_MS; Date.now() < end; await new Promise((wait) => setTimeout(wait, 10))) {
        const here = await say('globalThis.before === true ? undefined : location.origin');
        // Elsewhere when the browser went on by itself (from http to https, say).
        if (here !== undefined) return here === origin;
      }
      return false;
    });
  } finally {
    cdp.drop(at.session);
    chrome.close(at.target);
  }
}

/** What stands in `localStorage` there, in bytes. */
const STORED = 'Object.entries(localStorage).reduce((sum, [key, value]) => sum + key.length + value.length, 0)';

export async function sitesIn(chrome: Chrome): Promise<readonly SiteView[]> {
  const { sites, cdp } = chrome;
  const found = new Map<string, { cookies: number; bytes: number; opened?: string }>();
  const its = (site: string): { cookies: number; bytes: number; opened?: string } => {
    const one = found.get(site) ?? { cookies: 0, bytes: 0 };
    found.set(site, one);
    return one;
  };
  for (const cookie of await cookiesIn(chrome)) its(sites.of(cookie.domain)).cookies += 1;
  const { opened } = sites;
  if (opened.length > 0) {
    await aside(chrome, async (at, stand) => {
      for (const { origin, site, at: when } of opened) {
        const one = its(site);
        if (one.opened === undefined || one.opened < when) one.opened = when;
        const { usage } = (await cdp.send('Storage.getUsageAndQuota', { origin }, at.session).catch(() => ({ usage: 0 }))) as { usage: number };
        one.bytes += usage;
        if (!(await stand(origin))) continue;
        const { result } = (await cdp.send('Runtime.evaluate', { expression: STORED, returnByValue: true }, at.session).catch(() => ({}))) as { result?: { value?: unknown } };
        if (typeof result?.value === 'number') one.bytes += result.value;
      }
    });
  }
  return [...found]
    .filter(([, one]) => one.cookies > 0 || one.bytes > 0)
    .map(([site, one]) => ({ site, ...one }))
    .sort((a, b) => (b.opened ?? '').localeCompare(a.opened ?? '') || a.site.localeCompare(b.site));
}

/** Clears what one site keeps. Its pages are closed first, whosever they are: one that is open would write it again. */
export async function clearSite(chrome: Chrome, site: string): Promise<void> {
  const { sites, cdp } = chrome;
  for (const owner of chrome.owners) owner.clears(site, `the person cleared what ${site} keeps in the browser (sign-ins, data)`);
  const cookies = (await cookiesIn(chrome)).filter((cookie) => sites.of(cookie.domain) === site);
  await aside(chrome, async (at) => {
    for (const { name, domain, path, partitionKey } of cookies) await cdp.send('Network.deleteCookies', { name, domain, path, ...(partitionKey === undefined ? {} : { partitionKey }) }, at.session);
    for (const { origin } of sites.opened.filter((one) => one.site === site)) await cdp.send('Storage.clearDataForOrigin', { origin, storageTypes: 'all' }, at.session);
  });
  for (const { origin } of sites.opened.filter((one) => one.site === site)) sites.forget(origin);
}
