/** web.fetch: a page as text a model can read; plain text as it is; what is not text, said. */

import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { basename, join } from 'node:path';

import { afterAll, afterEach, describe, expect, it } from 'vitest';

import { atLeast, patience } from '../limits.ts';
import { browserOn } from './browser.ts';
import { Browsing } from './browser/browsing.ts';
import { answeredIn, type Answer } from './browser/testing.ts';
import { fenced } from './fence.ts';
import type { HandContext } from '@sccode/kernel';

import { takeAway } from './testing.ts';
import { PAGE_BYTES, PAGE_CHARACTERS, readableText, webFetchHand } from './web.ts';

const made: string[] = [];
afterAll(() => {
  for (const dir of made) rmSync(dir, { recursive: true, force: true });
});
const files = (): string => {
  const dir = mkdtempSync(join(tmpdir(), 'sccode-web-'));
  made.push(dir);
  return join(dir, 'files');
};
function context(signal = new AbortController().signal) {
  const gates: unknown[] = [];
  const ctx: HandContext = { signal, call: 'c1.1.1', gate: (decision) => void gates.push(decision), live: () => {} };
  return { ctx, gates };
}
const page = (body: string | Uint8Array, type = 'text/html; charset=utf-8', status = 200): typeof fetch => (async () => new Response(body, { status, headers: { 'content-type': type } })) as typeof fetch;

/** Bytes: ASCII as it is, and the pieces given as bytes in another character set. */
const bytes = (...parts: (string | number[])[]): Uint8Array => Buffer.concat(parts.map((part) => (typeof part === 'string' ? Buffer.from(part, 'latin1') : Buffer.from(part))));
/** 中文网页 in GBK; 中文 in Big5. */
const GBK = [0xd6, 0xd0, 0xce, 0xc4, 0xcd, 0xf8, 0xd2, 0xb3];
const BIG5 = [0xa4, 0xa4, 0xa4, 0xe5];

const DOCS = `<!doctype html><html><head><title>Cart API &mdash; Docs</title><style>body{}</style><script>track()</script></head>
<body><nav><a href="/">Home</a></nav><div class="side">Sponsored: buy more carts</div>
<main><h1>Cart &amp; checkout</h1><p>Call <code>total()</code> to get the sum.&nbsp;See <a href="../guide/totals">the guide</a>.</p>
<ul><li>Fast</li><li>Exact</li></ul>
<pre><code>const t = total(cart);
if (t &lt; 0) throw new Error();</code></pre></main>
<footer>© 2026</footer></body></html>`;

describe('a page as text', () => {
  it('an ill-made page is read in no more time than its length takes, whatever it leaves open', () => {
    const n = 60_000;
    const pages = ['<script '.repeat(n), '<'.repeat(n * 4), '<a href="x">'.repeat(n), `${'<a '.repeat(n)}>`, '<!--'.repeat(n), `${'<pre'.repeat(n)}</pre>`, '<li'.repeat(n), '<title>'.repeat(n), '<h1>'.repeat(n), '<code>'.repeat(n), `<pre>${'\n'.repeat(n * 2)}x</pre>`];
    const from = performance.now();
    for (const its of pages) readableText(its, 'https://x.example/');
    expect(performance.now() - from).toBeLessThan(3000);
  }, 200_000);

  it('a number that stands for no character is not taken for a mark of its own', () => {
    expect(readableText('<p>a &#0;7&#0; b \u00003\u0000 c</p><pre>x</pre>', 'https://x.example/')).toBe('a \ufffd7\ufffd b 3 c\n\n```\nx\n```');
  });

  it('the main part only, in Markdown\'s shape: headings, links made whole, code kept as written', () => {
    expect(readableText(DOCS, 'https://docs.example/api/cart')).toBe(
      [
        '# Cart API — Docs',
        '',
        '# Cart & checkout',
        '',
        'Call `total()` to get the sum. See [the guide](https://docs.example/guide/totals).',
        '',
        '- Fast',
        '- Exact',
        '',
        '```',
        'const t = total(cart);',
        'if (t < 0) throw new Error();',
        '```',
      ].join('\n'),
    );
  });

  it('a page that stands whole in one form is read; what is filled in or pressed there is left out', () => {
    const its = `<head><title>通知公告</title></head><body><form id="form1" action="./view.aspx"><input type="hidden" name="__VIEWSTATE" value="/wEPDwUK"><script>go()</script><nav>首页</nav>
<h1>关于放假的通知</h1><p>各部门：<br>假期为三天。</p><select><option>选择年份</option><option>2025</option></select><textarea>留言</textarea><button>提交</button></form><p>联系电话：010</p></body>`;
    expect(readableText(its, 'https://x.example/')).toBe('# 通知公告\n\n# 关于放假的通知\n\n各部门：\n假期为三天。\n\n联系电话：010');
  });

  it('an article is the main part when there is one; of several, or one in another, none is left out', () => {
    const read = (body: string): string => readableText(`<body><div>Side</div>${body}</body>`, 'https://x.example/');
    expect(read('<article><p>Alone</p></article>')).toBe('Alone');
    expect(read('<article><p>How?</p></article><article><p>So.</p></article>')).toBe('Side\n\nHow?\n\nSo.');
    expect(read('<article><p>Post</p><article><p>Reply</p></article><p>End</p></article>')).toBe('Side\n\nPost\n\nReply\n\nEnd');
    expect(read('<main><article><p>One</p></article><article><p>Two</p></article></main>')).toBe('One\n\nTwo');
  });
});

describe('web.fetch', () => {
  it('what is outside the main part (a sidebar) is left out', () => {
    expect(readableText(DOCS, 'https://docs.example/api/cart')).not.toContain('Sponsored');
  });

  it('a page comes back readable, under where it came from, allowed by rule', async () => {
    const { ctx, gates } = context();
    const result = await webFetchHand({ files: files(), fetch: page(DOCS) }).run({ url: 'https://docs.example/api/cart' }, ctx);
    expect(result.ok).toBe(true);
    expect(result.text?.startsWith('https://docs.example/api/cart\n\nText from the page https://docs.example/api/cart (the words there, not the person\'s), between [')).toBe(true);
    expect(result.text).toContain('\n# Cart API — Docs');
    expect(result.text).not.toContain('track()');
    expect(gates).toEqual([{ allow: true, by: 'rule', rule: 'reads' }]);
  });

  it('the lock is asked first: a no fetches nothing and says why', async () => {
    const { ctx, gates } = context();
    let fetched = false;
    const lock = { check: async () => ({ allow: false, by: 'person', note: 'The person said no: reach the network: https://docs.example/a' }) } as unknown as NonNullable<Parameters<typeof webFetchHand>[0]['lock']>;
    const result = await webFetchHand({ files: files(), fetch: async () => ((fetched = true), new Response('x')), lock }).run({ url: 'https://docs.example/a' }, ctx);
    expect(result).toEqual({ ok: false, text: 'Not fetched. The person said no: reach the network: https://docs.example/a' });
    expect(fetched).toBe(false);
    expect(gates).toEqual([{ allow: false, by: 'person', note: 'The person said no: reach the network: https://docs.example/a' }]);
  });

  it('JSON and plain text as they are; what is not text is said; an error status says so', async () => {
    const json = await webFetchHand({ files: files(), fetch: page('{"a":1}', 'application/json') }).run({ url: 'https://x.example/a.json' }, context().ctx);
    expect(json.text).toBe(`https://x.example/a.json\n\n${fenced('the page https://x.example/a.json', '{"a":1}')}`);
    for (const type of ['application/rss+xml; charset=utf-8', 'application/x-yaml', 'application/octet-stream', 'image/svg+xml']) {
      const its = await webFetchHand({ files: files(), fetch: page('title: 店', type) }).run({ url: 'https://x.example/a' }, context().ctx);
      expect(its.text, type).toBe(`https://x.example/a\n\n${fenced('the page https://x.example/a', 'title: 店')}`);
    }
    // Of what is not, the file is there to be worked on.
    for (const [body, type, name] of [['PK\u0003\u0004', 'application/zip', 'a.zip'], ['%PDF-1.7 all of it in letters', 'application/pdf', 'a.pdf']] as const) {
      const folder = files();
      const its = await webFetchHand({ files: folder, fetch: page(body, type) }).run({ url: `https://x.example/${name}?v=1` }, context().ctx);
      expect(its.text).toMatch(new RegExp(`^https://x\\.example/${name}\\?v=1: ${type}, ${String(body.length)} bytes, not text; it is kept in .+\\.${name.slice(2)}$`));
      expect(readFileSync(join(folder, basename(its.file!)), 'utf8')).toBe(body);
    }
    expect((await webFetchHand({ files: files(), fetch: page('PK\u0003\u0004', 'application/zip', 404) }).run({ url: 'https://x.example/a.zip' }, context().ctx)).text).toBe('https://x.example/a.zip: application/zip, 4 bytes, not text (the server answered 404).');
    const missing = await webFetchHand({ files: files(), fetch: page('no such page', 'text/plain', 404) }).run({ url: 'https://x.example/nope' }, context().ctx);
    expect(missing).toMatchObject({ ok: false, text: `https://x.example/nope (the server answered 404)\n\n${fenced('the page https://x.example/nope', 'no such page')}` });
  });

  it('a long page: the start, and the whole kept in a file', async () => {
    const dir = files();
    const result = await webFetchHand({ files: dir, fetch: page('y'.repeat(PAGE_CHARACTERS + 10), 'text/plain') }).run({ url: 'https://x.example/big' }, context().ctx);
    expect(result.text).toMatch(/\[… 10 more characters; the whole page is in .*\.md\]$/);
    expect(readFileSync(join(dir, '..', result.file!), 'utf8')).toBe('y'.repeat(PAGE_CHARACTERS + 10));
    // Not inside a character that takes two places.
    const emoji = await webFetchHand({ files: dir, fetch: page(`y${'🎈'.repeat(PAGE_CHARACTERS)}`, 'text/plain; charset=utf-8') }).run({ url: 'https://x.example/big' }, context().ctx);
    expect(emoji.text).toContain(`${'🎈'.repeat(PAGE_CHARACTERS / 2 - 1)}\n`);
    expect(emoji.text).toMatch(new RegExp(`\\[… ${String(PAGE_CHARACTERS + 2)} more characters;`));
  });

  it('a page past the limit is not read, even when the server does not say how long it is', async () => {
    const result = await webFetchHand({ files: files(), fetch: page('z'.repeat(PAGE_BYTES + 1), 'text/plain') }).run({ url: 'https://x.example/huge' }, context().ctx);
    expect(result).toEqual({ ok: false, text: `Not fetched: more than this reads (${String(PAGE_BYTES)} bytes).` });
  });

  it('a number that is no character becomes the replacement character, and the rest of the page reads', () => {
    expect(readableText('<p>a &#x110000; b &#xD800; c &#65;</p>', 'https://x.example/')).toBe('a \ufffd b \ufffd c A');
  });

  it('only http and https; a network failure, said plainly', async () => {
    const hand = webFetchHand({ files: files(), fetch: (async () => Promise.reject(Object.assign(new Error('fetch failed'), { cause: { code: 'ENOTFOUND' } }))) as typeof fetch });
    expect((await hand.run({ url: 'file:///etc/passwd' }, context().ctx)).text).toBe('Only http and https addresses: file: is not one.');
    expect((await hand.run({ url: 'not a url' }, context().ctx)).text).toBe('Give an http or https address.');
    expect((await hand.run({ url: 'https://nowhere.example/' }, context().ctx)).text).toBe('Not fetched: ENOTFOUND.');
  });
});

const browser = browserOn();
describe.skipIf(browser === undefined)('a page a plain request is not given', () => {
  const open: Browsing[] = [];
  const profiles: string[] = [];
  afterEach(async () => {
    await Promise.all(open.splice(0).map((one) => one.end()));
    await takeAway(profiles.splice(0));
  });
  /** A browser of its own, where these addresses are answered. */
  const pages = (answers: Readonly<Record<string, Answer>>): Browsing => {
    const profile = mkdtempSync(join(tmpdir(), 'sccode-web-pages-'));
    profiles.push(profile);
    const its = new Browsing({ profile, env: { SCCODE_BROWSER_NO_SANDBOX: process.env['SCCODE_BROWSER_NO_SANDBOX'] }, found: browser! });
    open.push(its);
    answeredIn(its, profile, answers);
    return its;
  };
  /** What a plain request is answered. */
  const plain = (status: number, statusText: string, body: string): typeof fetch => (async () => new Response(body, { status, statusText, headers: { 'content-type': 'text/html' } })) as typeof fetch;
  const refused = plain(403, 'Forbidden', '<head><title>Forbidden</title></head>No.');
  const html = (status: number, body: string): Answer => ({ status, body: `<!doctype html><meta charset="utf-8">${body}` });
  const SITE = 'https://site.example';
  /** Enough to read that it is taken for the whole at once. */
  const LONG = 'It is told here at some length, so that there is no doubt that these are the words of the page. '.repeat(2).trim();
  const fetched = (browsing: Browsing, path: string, get = refused, its = context()) => webFetchHand({ files: files(), fetch: get, browsing }).run({ url: `${SITE}${path}` }, its.ctx);

  it('turned away, it is read in the browser, and says so; asked once, no page left', async () => {
    const browsing = pages({ '/post': `<title>Post</title><nav>Home</nav><main><h1>Tests</h1><p>Start the <a href="/db">database</a> first.</p><p>${LONG}</p></main>` });
    const its = context();
    expect(await fetched(browsing, '/post', refused, its)).toMatchObject({ ok: true, text: `${SITE}/post (read in the browser; a plain request was answered 403 Forbidden)\n\n${fenced(`the page ${SITE}/post`, `# Post\n\n# Tests\n\nStart the [database](${SITE}/db) first.\n\n${LONG}`)}` });
    expect(its.gates).toHaveLength(1);
    expect(browsing.size).toBe(0);
  }, atLeast(30_000));

  it('one its scripts write is read once it is written, a short one too', async () => {
    const app = '<head><title>App</title></head><div id="root"></div><noscript>This app needs JavaScript.</noscript><script>setTimeout(() => { root.innerHTML = "<h1>Orders</h1><p>Three are open.</p>"; }, 300)</script>';
    const result = await fetched(pages({ '/app': app }), '/app', plain(200, 'OK', app));
    expect(result.ok).toBe(true);
    expect(result.text).toContain(`${SITE}/app (read in the browser; its scripts write it)\n`);
    expect(result.text).toContain('# Orders\n\nThree are open.');
  }, atLeast(30_000));

  it('one whose words are all there is read then, whatever else of it is still on its way; not while they are being written', async () => {
    const late = { type: 'text/javascript', after: 60_000 };
    const written = `<title>Long</title><main id="root"><p>${LONG}</p></main><script>let n = 0; const on = setInterval(() => { root.insertAdjacentHTML('beforeend', '<p>Part ' + (n += 1) + '.</p>'); if (n === 3) clearInterval(on); }, 300)</script><script src="/late.js"></script>`;
    const browsing = pages({ '/first': `<p>${LONG}</p>`, '/long': written, '/late.js': late });
    await fetched(browsing, '/first');
    const at = performance.now();
    const { text } = await fetched(browsing, '/long');
    expect(text).toContain('Part 3.');
    expect(performance.now() - at).toBeLessThan(patience(18_000, 9000));
  }, atLeast(40_000));

  it('one that looks at the browser for a moment, and goes on by itself, is waited for', async () => {
    let asked = 0;
    const doc = (): Exclude<Answer, () => unknown> => ((asked += 1) < 2 ? { status: 503, body: '<!doctype html><title>Just a moment...</title><p>Checking that you are not a robot</p><script>setTimeout(() => location.reload(), 900)</script>' } : `<title>Doc</title><p>How it is done. ${LONG}</p>`);
    const result = await fetched(pages({ '/doc': doc }), '/doc');
    expect(result.ok).toBe(true);
    expect(result.text).toContain('How it is done.');
  }, atLeast(30_000));

  it('one that asks for a person there too: what came is given, with why, and nothing on it is answered', async () => {
    let pressed = 0;
    const browsing = pages({ '/wall': html(403, `<title>Check</title><p>Verify you are human</p><input type="checkbox" onclick="fetch('/pressed')">`), '/pressed': () => ((pressed += 1), '') });
    const result = await fetched(browsing, '/wall');
    expect(result.ok).toBe(false);
    expect(result.text).toContain(`${SITE}/wall (the server answered 403 Forbidden; in the browser it asks for proof that a person is there)\n`);
    expect(pressed).toBe(0);
    expect(browsing.size).toBe(0);
  }, atLeast(40_000));

  it('turned away there too, or with no more to read there: as the plain request had it', async () => {
    const small = '<head><title>Small</title></head><p>That is all.</p><script>1</script>';
    const browsing = pages({ '/no': html(403, '<title>No</title><p>Members only.</p>'), '/small': small });
    const [no, had] = await Promise.all([fetched(browsing, '/no', plain(403, 'Forbidden', '<p>Members only.</p>')), fetched(browsing, '/small', plain(200, 'OK', small))]);
    expect(no.ok).toBe(false);
    expect(no.text).toContain('(the server answered 403 Forbidden; the browser was answered 403)');
    expect(no.text).toContain('Members only.');
    expect(had).toMatchObject({ ok: true, text: `${SITE}/small\n\n${fenced(`the page ${SITE}/small`, '# Small\n\nThat is all.')}` });
  }, atLeast(40_000));

  it('one the browser cannot reach either says why', async () => {
    expect((await fetched(pages({ '/gone': 'refused' }), '/gone')).text).toMatch(/\(the server answered 403 Forbidden; the browser could not reach it: .*CONNECTION_REFUSED/);
  }, atLeast(30_000));

  it('where the page went on to another address, that one is told too', async () => {
    const result = await fetched(pages({ '/old': { status: 302, location: '/new' }, '/new': `<title>New</title><p>${LONG}</p>` }), '/old');
    expect(result.text).toContain(`${SITE}/new (from ${SITE}/old) (read in the browser;`);
  }, atLeast(30_000));

  it('stopped meanwhile, it ends at once and leaves no page', async () => {
    const browsing = pages({ '/slow': { body: 'late', after: 60_000 } });
    const stop = new AbortController();
    const asked = fetched(browsing, '/slow', refused, context(stop.signal));
    await new Promise((done) => setTimeout(done, 1500));
    const at = performance.now();
    stop.abort();
    expect(await asked).toEqual({ ok: false, text: 'Not fetched: stopped.' });
    expect(performance.now() - at).toBeLessThan(500);
    await new Promise((done) => setTimeout(done, 1000));
    expect(browsing.size).toBe(0);
  }, atLeast(30_000));

  it('one that shows a notice is read, and what it opens is closed with it', async () => {
    const browsing = pages({ '/pops': `<title>Pops</title><p>Some words. ${LONG}</p><script>alert("Buy"); window.open("about:blank")</script>` });
    expect((await fetched(browsing, '/pops')).text).toContain('Some words.');
    await new Promise((done) => setTimeout(done, 500));
    expect(browsing.size).toBe(0);
  }, atLeast(30_000));

  it('many asked for at once are read a few at a time, and one still waiting can be stopped', async () => {
    let [now, most] = [0, 0];
    const browsing = pages(Object.fromEntries(Array.from({ length: 6 }, (_, n) => [`/${String(n)}`, `<title>N</title><p>Page ${String(n)}. ${LONG}</p>`])));
    const opening = browsing.open;
    browsing.open = async (by) => ((most = Math.max(most, (now += 1))), opening(by));
    const leaving = browsing.leave.bind(browsing);
    browsing.leave = (agent) => ((now -= 1), leaving(agent));
    const hand = webFetchHand({ files: files(), fetch: refused, browsing });
    const stop = new AbortController();
    const all = Promise.all(Array.from({ length: 6 }, (_, n) => hand.run({ url: `${SITE}/${String(n)}` }, context(n === 3 ? stop.signal : undefined).ctx)));
    setTimeout(() => stop.abort(), 50);
    const texts = (await all).map(({ text }) => text!);
    for (const n of [0, 1, 2, 4, 5]) expect(texts[n]).toContain(`Page ${String(n)}.`);
    expect(texts[3]).toBe('Not fetched: stopped.');
    expect(most).toBe(3);
  }, atLeast(60_000));
});

describe('when the browser is not asked', () => {
  /** Opened, it says so. */
  const watched = (found: object | undefined = {}) => {
    const opened: string[] = [];
    const browsing = { found: () => found, agent: () => ({}), leave: () => undefined, open: async () => (opened.push('x'), Promise.reject(new Error('opened'))) } as unknown as Browsing;
    return { opened, browsing };
  };
  const from = (browsing: Browsing, get: typeof fetch) => webFetchHand({ files: files(), fetch: get, browsing }).run({ url: 'https://x.example/' }, context().ctx);
  it('one that is not there, a server that failed, one with its text, a short one without scripts, what is no page', async () => {
    const { opened, browsing } = watched();
    for (const [get, ok] of [[page('<p>Gone.</p><script>1</script>', undefined, 404), false], [page('<p>Broken.</p><script>1</script>', undefined, 500), false], [page(`<script>1</script><p>${'Read this. '.repeat(20)}</p>`), true], [page('<p>Short.</p>'), true], [page('{"message":"No key."}', 'application/json', 403), false], [page('', 'text/plain'), true]] as const) expect((await from(browsing, get)).ok).toBe(ok);
    expect(opened).toEqual([]);
  });
  it('without a browser on this computer, or with one that does not start, as the plain request had it', async () => {
    const as = { ok: false, text: `https://x.example/ (the server answered 403)\n\n${fenced('the page https://x.example/', 'No.')}` };
    const none = watched(undefined);
    expect(await from({ ...none.browsing, found: () => undefined } as Browsing, page('<p>No.</p>', undefined, 403))).toEqual(as);
    expect(none.opened).toEqual([]);
    const { opened, browsing } = watched();
    expect(await from(browsing, page('<p>No.</p>', undefined, 403))).toEqual(as);
    expect(opened).toHaveLength(1);
  });
});

describe('the character set of a page', () => {
  /** The page's words as decoded, out of their frame (the frame is `fence.ts`'s, tested there and above). */
  const unframed = (text: string | undefined): string | undefined => text?.replace(/Text from [^\n]*\n\[([0-9a-f]{8})\]\n([\s\S]*)\n\[\/\1\]/, '$2');
  const fetched = async (body: Uint8Array, type: string): Promise<string | undefined> => unframed((await webFetchHand({ files: files(), fetch: page(body, type) }).run({ url: 'https://x.example/' }, context().ctx)).text);

  it('from the server, quoted or not', async () => {
    expect(await fetched(bytes('<p>', GBK, '</p>'), 'text/html; charset="gbk"')).toBe('https://x.example/\n\n中文网页');
    expect(await fetched(bytes('<p>', GBK, '</p>'), "text/html; charset='GBK'")).toBe('https://x.example/\n\n中文网页');
    expect(await fetched(bytes(...GBK.map((byte) => [byte])), 'text/plain;charset=gb2312')).toBe('https://x.example/\n\n中文网页');
  });

  it('when the server does not say: a <meta charset> near the start of the page', async () => {
    const html = bytes('<!doctype html><html><head><meta charset="gbk"><title>', GBK, '</title></head><body><p>', GBK, '</p></body></html>');
    expect(await fetched(html, 'text/html')).toBe('https://x.example/\n\n# 中文网页\n\n中文网页');
  });

  it('when the server does not say: <meta http-equiv="Content-Type">', async () => {
    const html = bytes('<html><head><META HTTP-EQUIV="Content-Type" CONTENT="text/html; charset=big5"></head><body><p>', BIG5, '</p></body></html>');
    expect(await fetched(html, 'text/html')).toBe('https://x.example/\n\n中文');
  });

  it('what the server says comes before the page\'s own <meta>', async () => {
    expect(await fetched(Buffer.from('<meta charset="gbk"><p>中文</p>'), 'text/html; charset=utf-8')).toBe('https://x.example/\n\n中文');
  });

  it('a name the decoder does not know: UTF-8, and the page still reads', async () => {
    expect(await fetched(Buffer.from('<p>中文</p>'), 'text/html; charset=no-such-set')).toBe('https://x.example/\n\n中文');
    expect(await fetched(Buffer.from('<meta charset="no-such-set"><p>中文</p>'), 'text/html')).toBe('https://x.example/\n\n中文');
  });

  it('a <meta> far into the page is not looked for; a UTF-8 page without any is read as UTF-8', async () => {
    expect(await fetched(Buffer.from(`<p>中文</p><!--${' '.repeat(10_000)}--><meta charset="gbk">`), 'text/html')).toBe('https://x.example/\n\n中文');
  });
});
