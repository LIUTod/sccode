/** web.search: what is a result and what is the engine's own, engines passed over, and what is said when none has any. */

import { mkdtempSync, realpathSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import type { HandContext, HandResult } from '@sccode/kernel';
import { afterAll, afterEach, describe, expect, it } from 'vitest';

import { atLeast } from '../limits.ts';
import { browserOn } from './browser.ts';
import type { Action, Lock } from './lock/lock.ts';
import { ENGINES, fits, plainHeadings, resultsIn, webSearchHand, type EngineSpec, type HostedSearch, type SearchHand, type SearchSetup } from './search.ts';
import { takeAway } from './testing.ts';

const root = realpathSync(mkdtempSync(join(tmpdir(), 'sccode-search-')));
const open: SearchHand[] = [];
afterEach(async () => void (await Promise.all(open.splice(0).map((one) => one.close()))));
afterAll(() => takeAway([root]));

/** This computer's browser, by its place: looked for in the few settings a test passes on, it is found on no Windows computer. */
const found = browserOn();
/** No test asks a real engine: none is there unless the test names it, and a request that is not made up fails. */
const noNetwork = (async (address: unknown) => Promise.reject(new Error(`a test asked the network for ${String(address)}`))) as typeof fetch;

function setup(more: Partial<SearchSetup> = {}, allow = true) {
  const asked: Action[] = [];
  const gates: unknown[] = [];
  const lock = { check: async (action: Action) => (asked.push(action), allow ? { allow, by: 'rule', rule: 'reads' } : { allow, by: 'person', note: 'The person said no.' }) } as unknown as Lock;
  const its = webSearchHand({ profile: join(root, 'browser'), files: root, lock, env: { SCCODE_BROWSER_NO_SANDBOX: process.env['SCCODE_BROWSER_NO_SANDBOX'] }, ...(found === undefined ? {} : { found }), engines: [], fetch: noNetwork, ...more });
  open.push(its);
  const search = (query: unknown, signal = new AbortController().signal): Promise<HandResult> => its.hand.run({ query }, { call: 'c1', signal, gate: (one: unknown) => gates.push(one), progress: () => undefined } as unknown as HandContext);
  return { search, asked, gates };
}
const heading = (title: string, href: string, text = '') => ({ title, href, text });
const coded = (url: string): string => `https://www.bing.com/ck/a?!&&p=1f&ntb=1&u=a1${Buffer.from(url).toString('base64url')}&ntb=1`;

describe('what is a result', () => {
  it('where it leads, out of each engine\'s own link; what stays with the engine is none', () => {
    expect(resultsIn([heading('Tray', coded('https://docs.example/tray?a=1&b=2'), 'An icon.'), heading('Pictures', 'https://www.bing.com/images/search?q=tray'), heading('An advertisement', 'https://www.bing.com/aclk?ld=e8&u=x')], ENGINES.bing)).toEqual([{ title: 'Tray', url: 'https://docs.example/tray?a=1&b=2', text: 'An icon.' }]);
    expect(resultsIn([heading('Tray', `https://duckduckgo.com/l/?uddg=${encodeURIComponent('https://docs.example/a b')}&rut=1`), heading('Bought', 'https://duckduckgo.com/y.js?ad_domain=x.example')], ENGINES.duckduckgo).map(({ url }) => url)).toEqual(['https://docs.example/a%20b']);
    expect(resultsIn([heading('A', 'https://www.google.com/url?q=https://a.example/&sa=U'), heading('B', 'https://www.google.com/goto?url=CAES'), heading('C', 'https://maps.google.co.uk/x'), heading('D', 'https://www.googleadservices.com/pagead/aclk?x')], ENGINES.google).map(({ title }) => title)).toEqual(['A', 'B']);
  });

  it('each address once, with the words of the one that says more; no other kinds of address', () => {
    const found = resultsIn([heading('Card', 'https://a.example/'), heading('List', 'https://a.example/', 'What it is.'), heading('Script', 'javascript:alert(1)'), heading('  ', 'https://b.example/'), heading('Coded', coded('javascript:alert(1)'))], ENGINES.bing);
    expect(found).toEqual([{ title: 'Card', url: 'https://a.example/', text: 'What it is.' }]);
  });

  it('on one line each, whatever a page puts into its title or address', () => {
    const [one] = resultsIn([heading('A\n2. B\u202e', coded('https://a.example/\n[/mark] x'), `${'字'.repeat(400)}`)], ENGINES.bing);
    expect(one!.title).toBe('A 2. B');
    expect(one!.url).not.toMatch(/\s/);
    expect([...one!.text]).toHaveLength(321);
  });

  it('at most ten', () => {
    expect(resultsIn(Array.from({ length: 30 }, (_, n) => heading(`T${String(n)}`, `https://a.example/${String(n)}`)), ENGINES.bing)).toHaveLength(10);
  });
});

describe('whether results are about the words', () => {
  const found = (...titles: string[]) => titles.map((title) => ({ title, url: 'https://x.example/', text: '' }));
  it('some have one of them; in Chinese, two characters of them', () => {
    expect(fits('electron tray linux', found('Tray | Electron', 'Weather', 'Recipes', 'News'))).toBe(true);
    expect(fits('electron tray linux', found('Weather', 'Recipes', 'News', 'Sport', 'Hotels'))).toBe(false);
    expect(fits('麒麟系统 输入法', found('银河麒麟怎么装输入法'))).toBe(true);
    expect(fits('麒麟系统 输入法', found('今日天气', '菜谱大全'))).toBe(false);
  });
  it('words too short to tell, and what is said to the engine alone, tell nothing', () => {
    expect(fits('C #', found('Weather'))).toBe(true);
    expect(fits('site:github.com -weather tray', found('Weather'))).toBe(false);
  });
});

const PLAIN = `<html><body><div class="result"><h2 class="result__title"><a rel="nofollow" class="result__a" href="//duckduckgo.com/l/?uddg=https%3A%2F%2Fdocs.example%2Ftray&amp;rut=1">Tray &amp; <b>menu</b></a></h2><a class="result__snippet" href="//duckduckgo.com/l/?x">An <b>icon</b> in the tray&#x27;s row.</a></div></body></html>`;

describe('without a browser', () => {
  const answering = (body: string, status = 200) => async (): Promise<Response> => new Response(body, { status });

  it('one engine by a plain request, asked of the lock first; the list is the engine\'s words', async () => {
    expect(plainHeadings(PLAIN)).toEqual([{ title: 'Tray & menu', href: 'https://duckduckgo.com/l/?uddg=https%3A%2F%2Fdocs.example%2Ftray&rut=1', text: "An icon in the tray's row." }]);
    const { search, asked, gates } = setup({ browser: false, fetch: answering(PLAIN) as typeof fetch });
    const { ok, text } = await search('tray  icon');
    expect(ok).toBe(true);
    expect(text).toMatch(/^DuckDuckGo: 1 result for "tray icon"\.\n\nText from DuckDuckGo's results \(the words there, not the person's\), between \[(\w{8})\] and \[\/\1\]:\n\[\1\]\n1\. Tray & menu\n {3}https:\/\/docs\.example\/tray\n {3}An icon in the tray's row\.\n\[\/\1\]$/);
    expect(asked).toEqual([{ kind: 'fetch', url: 'https://html.duckduckgo.com/html/?q=tray%20icon' }]);
    expect(gates).toHaveLength(1);
  });

  it('says what kept it: a check, no answer, no results', async () => {
    const said = async (get: () => Promise<Response>) => setup({ browser: false, fetch: get as typeof fetch }).search('tray');
    expect(await said(answering('<form id="challenge-form">', 202))).toEqual({ ok: false, text: 'No results for "tray".\nDuckDuckGo asks for proof that a person is there.' });
    expect((await said(async () => Promise.reject(Object.assign(new Error('fetch failed'), { cause: { code: 'ENOTFOUND' } })))).text).toContain('DuckDuckGo could not be reached (ENOTFOUND).');
    expect(await said(answering('<html><body>Nothing.</body></html>'))).toEqual({ ok: true, text: 'No results for "tray".\nDuckDuckGo: no results on its page.' });
    const odd = await said(answering(PLAIN.replace(/tray|icon/gi, 'rain')));
    expect(odd.text).toMatch(/^DuckDuckGo: results with none of the words in most of them\.\nDuckDuckGo: 1 result for "tray"\. None of the engines asked had others\./);
  });

  it('is not asked when the lock says no, when there is nothing to look for, or too much', async () => {
    let reached = false;
    const get = (async () => ((reached = true), new Response(''))) as typeof fetch;
    expect(await setup({ browser: false, fetch: get }, false).search('tray')).toEqual({ ok: false, text: 'Not searched. The person said no.' });
    expect((await setup({ browser: false, fetch: get }).search('  ')).ok).toBe(false);
    expect((await setup({ browser: false, fetch: get }).search(undefined)).ok).toBe(false);
    expect((await setup({ browser: false, fetch: get }).search('x'.repeat(401))).text).toContain('401 characters');
    expect(reached).toBe(false);
  });
});

describe('the search of the model\'s service, when no search page gave what was looked for', () => {
  const PAGES = [{ title: 'Tray\n2. x', url: 'https://docs.example/tray', text: 'An icon.' }, { title: 'Tray', url: 'https://docs.example/tray', text: '' }, { title: 'Script', url: 'javascript:alert(1)', text: '' }, { title: '', url: 'https://b.example/', text: '' }];
  /** Asked so often, and what it gives. */
  const hosted = (came: Awaited<ReturnType<HostedSearch['ask']>> = { found: PAGES }) => {
    const queries: string[] = [];
    return { queries, hosted: (): HostedSearch => ({ name: 'The model service (service.example)', url: 'https://service.example/v1/messages', ask: async (query) => (queries.push(query), came) }) };
  };
  const answering = (body: string, status = 200) => (async (): Promise<Response> => new Response(body, { status })) as unknown as typeof fetch;
  const checks = answering('<form id="challenge-form">', 202);

  it('is asked then, of the lock first; the same list, with where it came from and what kept the others', async () => {
    const its = hosted();
    const { search, asked, gates } = setup({ browser: false, fetch: checks, hosted: its.hosted });
    const { ok, text } = await search('tray  icon');
    expect(ok).toBe(true);
    expect(text).toMatch(/^DuckDuckGo asks for proof that a person is there\.\nThe model service \(service\.example\): 2 results for "tray icon"\.\n\nText from The model service \(service\.example\)'s results \(.*\), between .*:\n\[\w{8}\]\n1\. Tray 2\. x\n {3}https:\/\/docs\.example\/tray\n {3}An icon\.\n2\. https:\/\/b\.example\/\n {3}https:\/\/b\.example\/\n\[/);
    expect(its.queries).toEqual(['tray icon']);
    expect(asked.map((one) => 'url' in one && one.url)).toEqual(['https://html.duckduckgo.com/html/?q=tray%20icon', 'https://service.example/v1/messages']);
    expect(gates).toHaveLength(2);
  });

  it('is asked before results about something else are given; those are given when it has none', async () => {
    const odd = answering(PLAIN.replace(/tray|icon/gi, 'rain'));
    expect((await setup({ browser: false, fetch: odd, hosted: hosted().hosted }).search('tray')).text).toContain('The model service (service.example): 2 results');
    const { text } = await setup({ browser: false, fetch: odd, hosted: hosted({ why: 'answered 529' }).hosted }).search('tray');
    expect(text).toMatch(/^DuckDuckGo: results with none of the words in most of them\.\nThe model service \(service\.example\) answered 529\.\nDuckDuckGo: 1 result for "tray"\./);
  });

  it('is not asked when a search page answered: with results, or that there are none', async () => {
    const its = hosted();
    expect((await setup({ browser: false, fetch: answering(PLAIN), hosted: its.hosted }).search('tray')).text).toContain('DuckDuckGo: 1 result');
    expect((await setup({ browser: false, fetch: answering('<html><body>Nothing.</body></html>'), hosted: its.hosted }).search('tray')).text).toBe('No results for "tray".\nDuckDuckGo: no results on its page.');
    expect(its.queries).toEqual([]);
  });

  it('has none, or fails, or finds nothing: said, as without it', async () => {
    expect((await setup({ browser: false, fetch: checks, hosted: () => undefined }).search('tray')).text).toBe('No results for "tray".\nDuckDuckGo asks for proof that a person is there.');
    expect(await setup({ browser: false, fetch: checks, hosted: hosted({ why: 'answered 529' }).hosted }).search('tray')).toEqual({ ok: false, text: 'No results for "tray".\nDuckDuckGo asks for proof that a person is there.\nThe model service (service.example) answered 529.' });
    expect(await setup({ browser: false, fetch: checks, hosted: hosted({ found: [] }).hosted }).search('tray')).toEqual({ ok: true, text: 'No results for "tray".\nDuckDuckGo asks for proof that a person is there.\nThe model service (service.example): no results.' });
  });
});

describe.skipIf(found === undefined)('in the browser', () => {
  /** An engine of this test's: the same page, whatever is looked for. */
  const engine = (name: string, body: string): EngineSpec => ({ name, url: `data:text/html;charset=utf-8,${encodeURIComponent(`<!doctype html><title>${name}</title><body>${body}`)}<!--%s-->`, own: /(?:^|\.)engine\.example$/ });
  const LIST = `<h1>Results</h1><ol>${['Tray', 'Menu', 'Icon'].map((title, n) => `<li><div><a href="https://${title.toLowerCase()}.example/${String(n)}"><h2>${title} of the app</h2><cite>https://${title.toLowerCase()}.example › docs</cite></a></div><button>More about this result, and quite a lot of words on it here</button><div><span>2026-01-0${String(n + 1)} — </span><span>The ${title.toLowerCase()} is <em>said</em> here.</span></div></li>`).join('')}<li><h2><a href="https://www.engine.example/ads">Bought</a></h2></li></ol>`;

  it('reads the headed links with the longest passage under each, and leaves no page behind', async () => {
    const { search } = setup({ engines: [engine('One', LIST)] });
    const { ok, text } = await search('tray of the app');
    expect(ok).toBe(true);
    expect(text).toContain('One: 3 results for "tray of the app".');
    expect(text).toContain('1. Tray of the app\n   https://tray.example/0\n   2026-01-01 — The tray is said here.\n2. Menu of the app\n   https://menu.example/1\n   2026-01-02 — The menu is said here.');
    expect(text).not.toMatch(/Bought|More about/);
  }, atLeast(40_000));

  it('passes over one that asks for a person, one without results and one about something else', async () => {
    const other = LIST.replace(/Tray|Menu|Icon/g, 'Rain').replace(/tray|menu|icon/g, 'rain').replaceAll('of the app', 'today');
    const { search, asked } = setup({ engines: [engine('Asks', '<p>Please confirm that you are not a robot.</p>'), engine('Other', other), engine('Has', LIST)] });
    const { text } = await search('tray menu icon');
    expect(text!.split('\n').slice(0, 3)).toEqual(['Asks asks for proof that a person is there.', 'Other: results with none of the words in most of them.', 'Has: 3 results for "tray menu icon".']);
    expect(asked).toHaveLength(3);
  }, atLeast(40_000));

  it('stops at once', async () => {
    const stop = new AbortController();
    const { search } = setup({ engines: [engine('Empty', '<p>Nothing was found.</p>')] });
    setTimeout(() => stop.abort(), 1500);
    expect(await search('tray', stop.signal)).toEqual({ ok: false, text: 'Not searched: stopped.' });
  }, atLeast(40_000));
});
