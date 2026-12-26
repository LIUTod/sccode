/** web.fetch: a page as text a model can read; plain text as it is; what is not text, said. */

import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { afterAll, describe, expect, it } from 'vitest';

import { fenced } from './fence.ts';
import type { HandContext } from '@sccode/kernel';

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
    const zip = await webFetchHand({ files: files(), fetch: page('PK\u0003\u0004', 'application/zip') }).run({ url: 'https://x.example/a.zip' }, context().ctx);
    expect(zip.text).toBe('https://x.example/a.zip: application/zip, 4 bytes — not text.');
    const missing = await webFetchHand({ files: files(), fetch: page('no such page', 'text/plain', 404) }).run({ url: 'https://x.example/nope' }, context().ctx);
    expect(missing).toMatchObject({ ok: false, text: `https://x.example/nope (the server answered 404 )\n\n${fenced('the page https://x.example/nope', 'no such page')}` });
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
