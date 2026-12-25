/** What goes wrong on a page, as the agent that opened it can read it: exceptions, the console, requests that failed. */

import { writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';

import { afterEach, describe, expect, it } from 'vitest';

import { countsSaid, Problems } from './problems.ts';
import { answered, answersLate, browserWorks, cleanUp, ref, until, world } from './testing.ts';

const at = (url: string, line = 0, column = 0) => ({ callFrames: [{ functionName: '', scriptId: '3', url, lineNumber: line, columnNumber: column }] });
const words = (value: string) => ({ type: 'string', value });
const wrote = (page: Problems, type: string, args: unknown[], url = 'http://shop.test/app.js') => page.heard('s', 'Runtime.consoleAPICalled', { type, args, stackTrace: at(url, 4, 8) });
const threw = (page: Problems, id: number, description: string) => page.heard('s', 'Runtime.exceptionThrown', { exceptionDetails: { exceptionId: id, text: 'Uncaught', url: 'http://shop.test/app.js', lineNumber: 8, columnNumber: 15, exception: { type: 'object', subtype: 'error', className: 'Error', description } } });
const lost = (page: Problems, url: string, why = 'the server responded with a status of 500 (Internal Server Error)', id = '7.1') => page.heard('s', 'Log.entryAdded', { entry: { source: 'network', level: 'error', text: `Failed to load resource: ${why}`, url, networkRequestId: id } });

describe('what went wrong on a page', () => {
  it('each kind in its own words, in the order it came, with where; plain writing to the console is left out', () => {
    const page = new Problems();
    wrote(page, 'log', [words('fine')]);
    wrote(page, 'warning', [words('careful')]);
    threw(page, 1, "TypeError: Cannot read properties of undefined (reading 'map')\n    at Orders (http://shop.test/Orders.js:12:18)\n    at http://shop.test/app.js:9:16");
    wrote(page, 'error', [words('went %s with %d'), words('wrong'), { type: 'number', value: 5, description: '5' }]);
    wrote(page, 'assert', [words('one is two')]);
    lost(page, 'http://shop.test/api/orders');
    lost(page, 'http://shop.test/none.js', 'net::ERR_CONNECTION_REFUSED');
    page.heard('s', 'Log.entryAdded', { entry: { source: 'security', level: 'error', text: "Loading the image 'http://other.test/a.png' violates the Content Security Policy.", url: 'http://shop.test/', lineNumber: 0 } });
    page.heard('s', 'Log.entryAdded', { entry: { source: 'deprecation', level: 'warning', text: 'Old.' } });
    page.heard('s', 'Log.entryAdded', { entry: { source: 'other', level: 'info', text: 'Nothing.' } });
    expect(page.read()).toBe(`warning: careful
    at http://shop.test/app.js:5:9
uncaught: TypeError: Cannot read properties of undefined (reading 'map')
    at Orders (http://shop.test/Orders.js:12:18)
    at http://shop.test/app.js:9:16
error: went wrong with 5
    at http://shop.test/app.js:5:9
error: Assertion failed: one is two
    at http://shop.test/app.js:5:9
request failed (500 Internal Server Error): http://shop.test/api/orders
request failed (net::ERR_CONNECTION_REFUSED): http://shop.test/none.js
error: Loading the image 'http://other.test/a.png' violates the Content Security Policy.
    at http://shop.test/:1
warning: Old.`);
    expect(countsSaid(page.since(undefined))).toBe('1 uncaught exception, 3 console errors, 2 failed requests, 2 warnings');
  });

  it('the same thing again is counted, not listed again; an exception handled later is taken back', () => {
    const page = new Problems();
    for (let n = 0; n < 5; n += 1) wrote(page, 'error', [words('again')]);
    threw(page, 1, 'Error: later');
    threw(page, 2, 'Error: twice');
    threw(page, 3, 'Error: twice');
    page.heard('s', 'Runtime.exceptionRevoked', { exceptionId: 1 });
    page.heard('s', 'Runtime.exceptionRevoked', { exceptionId: 3 });
    // An id counts in its own frame alone.
    page.heard('other', 'Runtime.exceptionRevoked', { exceptionId: 2 });
    expect(page.read()).toBe('error (×5): again\n    at http://shop.test/app.js:5:9\nuncaught: Error: twice\n    at http://shop.test/app.js:9:16');
  });

  it('values as a console shows them', () => {
    const page = new Problems();
    const holds = (type: string, more: object) => ({ type, ...more });
    wrote(page, 'error', [
      words('got'),
      holds('object', { className: 'Object', description: 'Object', preview: { type: 'object', description: 'Object', overflow: true, properties: [{ name: 'id', type: 'number', value: '7' }, { name: 'name', type: 'string', value: 'mug' }, { name: 'in', type: 'object', value: 'Object' }] } }),
      holds('object', { subtype: 'array', description: 'Array(2)', preview: { type: 'object', subtype: 'array', description: 'Array(2)', overflow: false, properties: [{ name: '0', type: 'number', value: '1' }, { name: '1', type: 'string', value: 'b' }] } }),
      holds('object', { subtype: 'null', value: null }),
      holds('undefined', {}),
      holds('number', { unserializableValue: 'NaN', description: 'NaN' }),
      holds('object', { subtype: 'map', className: 'Map', description: 'Map(1)', preview: { type: 'object', subtype: 'map', description: 'Map(1)', overflow: false, properties: [{ name: 'size', type: 'number', value: '1' }] } }),
    ]);
    wrote(page, 'error', [words('%cstyled%c, 100%% %o'), words('color:red'), words(''), words('x'), words('more')]);
    wrote(page, 'error', [words('\u001b[31mred\u001b[0m\u0007')]);
    const lines = page.read().split('\n').filter((line) => !line.startsWith('    at'));
    expect(lines).toEqual(['error: got {id: 7, name: "mug", in: Object, …} [1, "b"] null undefined NaN Map(1)', 'error: styled, 100% x more', 'error: red']);
  });

  it('no value of a query, no name and password in an address, nothing that a header or a cookie holds', () => {
    const page = new Problems();
    lost(page, 'https://me:hunter2@shop.test/api/orders?key=AIzaSecret&page=2&flag#token=abc123');
    lost(page, 'https://shop.test/s?AIzaSecretAlone');
    wrote(page, 'error', [words('Request https://shop.test/pay?card=4111#/pay failed with Bearer abc.def-123')], 'http://shop.test/app.js?t=17120');
    wrote(page, 'error', [{ type: 'object', description: 'Object', preview: { type: 'object', description: 'Object', overflow: false, properties: [{ name: 'Authorization', type: 'string', value: 'Basic bWU6aHVudGVyMg==' }, { name: 'x-api-key', type: 'string', value: 'k-55aa' }, { name: 'status', type: 'number', value: '401' }] } }]);
    wrote(page, 'error', [words('Set-Cookie: sid=9f8e7d; theme=dark')]);
    wrote(page, 'error', [words(`sent ${['sk', 'live', '1234567890abcd'].join('-')} and ${['eyJhbGci1', 'eyJzdWIi', 'c2ln'].join('.')}`)]);
    threw(page, 1, "SyntaxError: Unexpected token ':'\n    at load (http://shop.test/a.js?v=secret:3:7)");
    const text = page.read();
    for (const secret of ['hunter2', 'AIza', 'page=2', 'abc123', '4111', 'abc.def', 'bWU6', 'k-55aa', '9f8e7d', 'dark', '1234567890', 'eyJ', 'v=secret', '17120']) expect(text).not.toContain(secret);
    expect(text).toContain('request failed (500 Internal Server Error): https://shop.test/api/orders?key=…&page=…&…#token=…');
    expect(text).toContain('https://shop.test/s?…');
    expect(text).toContain('error: Request https://shop.test/pay?card=…#/pay failed with Bearer …\n    at http://shop.test/app.js?t=…:5:9');
    expect(text).toContain('error: {Authorization: …, x-api-key: …, status: 401}');
    expect(text).toContain('Set-Cookie: …');
    expect(text).toContain("uncaught: SyntaxError: Unexpected token ':'\n    at load (http://shop.test/a.js?v=…:3:7)");
  });

  it('bounded: how many are kept, how long each is, and how many of a stack\'s places', () => {
    const page = new Problems();
    for (let n = 0; n < 500; n += 1) wrote(page, 'error', [words(`number ${String(n)}`)]);
    const kept = page.read();
    // The first ones, which often cause the rest, and the last ones, which what was just done caused.
    expect(kept).toContain('error: number 0\n');
    expect(kept).toContain('error: number 499\n');
    expect(kept).toMatch(/\n\[… 460 more in between\]\n/);
    expect(kept.match(/^error:/gm)).toHaveLength(40);
    expect(countsSaid(page.since(undefined))).toBe('500 console errors');

    const long = new Problems();
    wrote(long, 'error', [words('x'.repeat(100_000))]);
    threw(long, 1, `Error: deep${Array.from({ length: 60 }, (_, n) => `\n    at f${String(n)} (http://shop.test/${'d/'.repeat(400)}app.js:${String(n)}:1)`).join('')}`);
    const text = long.read();
    expect(text.length).toBeLessThan(2500);
    expect(text.match(/^ {4}at /gm)).toHaveLength(5);
    // What repeats is counted, and a page that writes long texts without end does not keep the service busy.
    const began = performance.now();
    for (let n = 0; n < 1000; n += 1) wrote(long, 'error', [words(['x', 'token=', 'http://a/?b=', 'cookie: '][n % 4]!.repeat(5000))]);
    expect(performance.now() - began).toBeLessThan(2000);
    expect(long.read()).toContain('error (×251): xxx');
  });

  it('of the document that is there: gone with it, and back with it', () => {
    const page = new Problems();
    wrote(page, 'error', [words('of the first')]);
    page.starts();
    wrote(page, 'error', [words('as it was left')]);
    expect(page.read()).toContain('of the first');
    page.came(false, 'L2');
    expect(page.read()).toBe('');
    lost(page, 'http://shop.test/gone', 'the server responded with a status of 404 (Not Found)', 'L2');
    // The document itself: its status is said with its address already, so it is listed and not told of.
    expect(page.read()).toBe('request failed (404 Not Found): http://shop.test/gone (the page itself)');
    expect(countsSaid(page.since(undefined))).toBe('');
    // Back at a page the browser kept: it tells all of it again, before the page is there.
    page.starts();
    wrote(page, 'error', [words('of the first')]);
    page.came(true, 'L1');
    expect(page.read()).toContain('of the first');
    expect(page.read()).not.toContain('gone');
  });

  it('what is new since it was last looked at', () => {
    const page = new Problems();
    expect(countsSaid(page.since(undefined))).toBe('');
    wrote(page, 'error', [words('one')]);
    const { seen } = page;
    wrote(page, 'error', [words('one')]);
    expect(countsSaid(page.since(seen))).toBe('');
    threw(page, 1, 'Error: two');
    expect(countsSaid(page.since(seen))).toBe('1 uncaught exception');
  });

  it('the browser\'s own request for an icon no page names is not a fault of the page', () => {
    const page = new Problems();
    lost(page, 'http://shop.test/favicon.ico', 'the server responded with a status of 404 (Not Found)');
    expect(page.read()).toBe('');
  });
});

const works = await browserWorks();
afterEach(cleanUp, 30_000);

describe.skipIf(!works)('the errors of a page in the browser', () => {
  it('a page of the project that stays blank: said when it is opened, and why, in every mode', async () => {
    const { project, call, gates } = world({ mode: 'read-only' });
    writeFileSync(join(project, 'index.html'), '<!doctype html><title>Shop</title><div id="root"></div><script src="missing.js"></script><script type="module" src="app.mjs"></script><script>console.warn("old"); document.getElementById("rot").textContent = "hi";</script>');
    writeFileSync(join(project, 'app.mjs'), 'document.getElementById("root").textContent = "Shop";');
    const url = pathToFileURL(join(project, 'index.html')).href;
    const opened = await call('open', { url });
    expect(opened.ok).toBe(true);
    const line = 'New on page 1: 1 uncaught exception, 1 console error, 2 failed requests; browser.errors has the details.';
    expect(opened.text).toContain(`${line}\nPage 1: ${url}\n`);
    // Told once; read again only when something new is there.
    expect((await call('snapshot')).text).not.toContain('New on page 1');

    const read = await call('errors');
    expect(read.ok).toBe(true);
    expect(gates.at(-1)).toEqual({ allow: true, by: 'rule', rule: 'reads' });
    const text = read.text ?? '';
    expect(text.startsWith(`Page 1: ${url}\nSince it was loaded: 1 uncaught exception, 1 console error, 2 failed requests, 1 warning.\nText from page 1 (the words there, not the person's), between [`)).toBe(true);
    expect(text).toContain("uncaught: TypeError: Cannot set properties of null (setting 'textContent')\n    at file://");
    expect(text).toContain('warning: old\n    at file://');
    expect(text).toMatch(/request failed \(net::ERR_FILE_NOT_FOUND\): file:\S+\/missing\.js/);
    expect(text).toMatch(/error: Access to script at 'file:\S+\/app\.mjs' from origin 'null' has been blocked by CORS policy/);

    // Mended and loaded again: what was wrong before is not kept.
    writeFileSync(join(project, 'index.html'), '<!doctype html><title>Shop</title><p>Here</p>');
    expect((await call('reload')).text).not.toContain('New on page 1');
    expect((await call('errors')).text).toBe(`Page 1: ${url}\nNo errors, warnings or failed requests since it was loaded.`);
  }, 60_000);

  it('answers of 400 and more and requests nobody answers; what a click causes is said with it; a query\'s values are not', async () => {
    const its = world();
    await answered(its, {
      '/': `<title>Orders</title><button onclick="fetch('/api/orders?key=SECRET&page=2', { method: 'POST' }).then((r) => r.json()).then((o) => o.rows.map(String))">Load</button><img src="/pic.png"><script>for (let n = 0; n < 3; n += 1) fetch('/api/me').catch(() => {}); fetch('http://dead.test/x').catch(() => {})</script>`,
      '/api/orders': { status: 500, type: 'application/json', body: '{}' },
      '/api/me': { status: 401, type: 'application/json', body: '{}' },
      'dead.test/x': 'refused',
    });
    const opened = await its.call('open', { url: 'http://shop.test/', page: 1 });
    expect(opened.text).toContain('New on page 1: 3 failed requests');
    const clicked = await its.call('click', { ref: ref(opened.text, 'button "Load"') });
    expect(clicked.text).toContain('Clicked ');
    await until(() => its.browser.browsing.page(1)!.problems.read().includes('orders'));
    const text = (await its.call('errors')).text ?? '';
    expect(text).toContain('request failed (404 Not Found): http://shop.test/pic.png');
    expect(text).toContain('request failed (×3) (401 Unauthorized): http://shop.test/api/me');
    expect(text).toContain('request failed (net::ERR_CONNECTION_REFUSED): http://dead.test/x');
    expect(text).toContain('request failed (500 Internal Server Error): http://shop.test/api/orders?key=…&page=…');
    expect(text).toMatch(/uncaught: TypeError: Cannot read properties of undefined \(reading 'map'\)\n {4}at /);
    expect(JSON.stringify([opened, clicked, text])).not.toContain('SECRET');

    // A page that is itself an error: its status is with its address; nothing is told twice.
    const missing = await its.call('open', { url: 'http://shop.test/none', page: 1 });
    expect(missing.text).toContain('Page 1: http://shop.test/none (HTTP 404)');
    expect(missing.text).not.toContain('New on page 1');
    expect((await its.call('errors')).text).toContain('request failed (404 Not Found): http://shop.test/none (the page itself)');
    // Back at the one before, as the browser kept it or loaded anew: what was wrong there is there.
    await its.call('back');
    expect((await its.call('errors')).text).toContain('http://shop.test/pic.png');
  }, 60_000);

  it('frames of other sites, one that cannot be reached, and workers belong to the page', async () => {
    const its = world();
    await answered(its, {
      'shop.test/': `<title>Frames</title><iframe src="http://other.test/in"></iframe><iframe src="http://dead.test/in"></iframe><script>new Worker(URL.createObjectURL(new Blob(['console.error("in the worker"); boom()'], { type: 'text/javascript' })))</script>`,
      'other.test/in': '<p>in</p><script>console.error("in the frame"); nope()</script>',
      'dead.test/in': 'refused',
    });
    await its.call('open', { url: 'http://shop.test/', page: 1 });
    const { problems } = its.browser.browsing.page(1)!;
    await until(() => /boom/.test(problems.read()) && /dead/.test(problems.read()) && /nope/.test(problems.read()));
    const text = (await its.call('errors')).text ?? '';
    expect(text).toContain('error: in the frame\n    at http://other.test/in');
    expect(text).toContain('uncaught: ReferenceError: nope is not defined');
    expect(text).toMatch(/request failed \(.*\): http:\/\/dead\.test\/in/);
    expect(text).toContain('error: in the worker');
    expect(text).toContain('Uncaught ReferenceError: boom is not defined');
  }, 60_000);

  it('a page whose script never ends, and one that asks something: read all the same', async () => {
    const { call } = world({ wait: 1500 });
    await call('open', { url: 'data:text/html,<title>busy</title><script>console.error("before it hangs");setTimeout(()=>{for(;;);},50)</script>' });
    const hung = await call('errors');
    expect(hung.text).toContain('error: before it hangs');
    // It was waited for once; asked again, it is not waited for as long anew.
    const from = performance.now();
    expect((await call('snapshot')).text).toContain('It could not be read: the page did not answer within');
    expect(performance.now() - from).toBeLessThan(6000);
    await call('open', { url: 'data:text/html,<title>asks</title><script>console.error("before it asks");confirm("Sure?")</script>' });
    // On a busy computer the page is still on its way: the one before it takes a whole core.
    let asks = '';
    for (const end = Date.now() + 20_000; !asks.includes('before it asks') && Date.now() < end; await new Promise((done) => setTimeout(done, 100))) asks = (await call('errors')).text ?? '';
    expect(asks).toContain('error: before it asks');
  }, 60_000);

  it.skipIf(process.platform === 'win32')('a page that asks something as it loads, on a busy computer: where it is and what went wrong before are known while it asks', async () => {
    const its = world();
    await its.call('open', { url: 'about:blank' });
    await answersLate(its, 400);
    const opened = await its.call('open', { url: 'data:text/html,<title>asks</title><script>console.error("before it asks");confirm("Sure?")</script>' });
    expect(opened.text).toMatch(/^New on page 2: 1 console error; .*\nPage 2: data:text\/html,.*\nIt asks \(confirm\), and waits/);
    expect((await its.call('errors')).text).toContain('error: before it asks');
  }, 60_000);
});
