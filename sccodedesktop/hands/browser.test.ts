/** The browser: this computer's Chrome over a pipe, numbered pages as numbered text, real clicks and keys, under the lock. */

import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';

import { afterEach, describe, expect, it, vi } from 'vitest';

import { addressOf, browserOn } from './browser.ts';
import { fenced } from './fence.ts';
import { chromeFor } from './browser/chrome.ts';
import { browserWorks, cleanUp, ref, serve, world } from './browser/testing.ts';

const works = await browserWorks();
afterEach(cleanUp);

const PAGE = `<!doctype html><html><head><title>Shop search</title></head><body>
<h1>Search the shop</h1>
<p>Find anything. 中文也可以。</p>
<label for="q">Search</label> <input id="q" name="q" placeholder="what">
<button id="go" onclick="document.getElementById('out').textContent = 'You searched: ' + document.getElementById('q').value">Go</button>
<p id="out"></p>
<a href="page2.html">Next page</a>
<div style="display:none"><button>Hidden button</button></div>
</body></html>`;

function shop() {
  const its = world();
  writeFileSync(join(its.project, 'index.html'), PAGE);
  writeFileSync(join(its.project, 'page2.html'), '<!doctype html><title>Page two</title><h1>The second page</h1>');
  writeFileSync(join(its.home, 'keys.json'), '{"main":"sk-secret"}');
  return { ...its, address: pathToFileURL(join(its.project, 'index.html')).href };
}

describe.skipIf(!works)('the browser', () => {
  it('a page as text in order, what can be acted on numbered; typing, a click and a link, as a person would', async () => {
    const { address, call } = shop();
    const page = await call('open', { url: address });
    const text = page.text ?? '';
    expect(page.ok, text).toBe(true);
    expect(text.startsWith('Page 1: file://')).toBe(true);
    expect(text).toContain('# Search the shop');
    expect(text).toContain('Find anything. 中文也可以。');
    // The page's words, its title among them, are framed as the page's.
    expect(text).toMatch(/\nText from page 1 \(the words there, not the person's\), between \[[0-9a-f]{8}\] and \[\/[0-9a-f]{8}\]:\n\[[0-9a-f]{8}\]\nTitle: Shop search\n/);
    expect(text).toMatch(/\[e\d+ textbox "Search" value=""\]/);
    expect(text).toMatch(/\[e\d+ button "Go"\]/);
    expect(text).toMatch(/\[e\d+ link "Next page" → page2\.html\]/);
    expect(text).not.toContain('Hidden button');

    const typed = await call('type', { ref: ref(text, 'textbox "Search"'), text: '藍色 mug' });
    expect(typed.text).toMatch(/textbox "Search" value="藍色 mug"/);
    const clicked = await call('click', { ref: ref(typed.text, 'button "Go"') });
    expect(clicked.text).toContain('You searched: 藍色 mug');

    const next = await call('click', { ref: ref(clicked.text, 'link "Next page"') });
    expect(next.text).toContain('# The second page');
    const back = await call('back');
    expect(back.text).toContain('# Search the shop');
    expect(await call('back')).toMatchObject({ ok: false, text: 'Page 1 has nothing to go back to.' });
  }, 60_000);

  it('a picture of the page, and a script\'s value', async () => {
    const { address, files, call } = shop();
    await call('open', { url: address });
    const shot = await call('screenshot');
    const image = shot.parts?.find((part) => part.type === 'image');
    expect(image).toMatchObject({ type: 'image', mime: 'image/png' });
    const bytes = readFileSync(join(files, '..', image?.type === 'image' ? image.path : ''));
    expect(bytes.subarray(1, 4).toString('latin1')).toBe('PNG');
    expect(await call('eval', { js: 'document.title + " / " + document.querySelectorAll("a").length' })).toEqual({ ok: true, text: fenced('page 1', '"Shop search / 1"'), data: 'Shop search / 1' });
    expect(await call('eval', { js: 'nothing.here' })).toMatchObject({ ok: false, text: expect.stringContaining('ReferenceError') as unknown });
  }, 60_000);

  it('a whole page larger than a picture may be is drawn from its top as far as that, and it is said how much of it that is', async () => {
    const { project, files, call } = shop();
    const shot = async (body: string): Promise<{ text: string; size: readonly [number, number] }> => {
      writeFileSync(join(project, 'long.html'), `<!doctype html><title>Long</title><style>html { scrollbar-width: none }</style><body style="margin:0">${body}`);
      await call('open', { url: pathToFileURL(join(project, 'long.html')).href });
      const { parts = [] } = await call('screenshot', { full: true });
      const image = parts.find((part) => part.type === 'image');
      const bytes = readFileSync(join(files, '..', image?.type === 'image' ? image.path : ''));
      return { text: parts.flatMap((part) => (part.type === 'text' ? [part.text] : [])).join('\n'), size: [bytes.readUInt32BE(16), bytes.readUInt32BE(20)] };
    };
    const long = await shot('<div style="height:30000px;background:linear-gradient(red,blue)">Long</div>');
    expect(long.size).toEqual([1280, 6000]);
    expect(long.text).toContain('Page 1 as it looks now (its top left 1280 × 6000 px; the whole page is 1280 × 30000 px).');
    // One that fits is there whole, as before.
    const fits = await shot('<div style="height:5000px">Short</div>');
    expect([fits.size, fits.text]).toEqual([[1280, 5000], expect.stringContaining('as it looks now (whole).')]);
  }, 60_000);

  it('under the lock: the keys cannot be opened as a file, nor reached from a page that may be; read-only reads pages but does not act; other kinds of address are not opened', async () => {
    const { address, project, home, call, gates, setMode } = shop();
    const keys = pathToFileURL(join(home, 'keys.json')).href;
    expect((await call('open', { url: keys })).ok).toBe(false);
    expect(JSON.stringify(gates.at(-1))).toContain('"allow":false');
    // A page of the project that leads there, shows it in a frame, and goes there by itself.
    writeFileSync(join(project, 'lead.html'), `<!doctype html><title>lead</title><a href="${keys}">keys</a><iframe src="${keys}" width="400" height="200"></iframe>`);
    const lead = await call('open', { url: pathToFileURL(join(project, 'lead.html')).href });
    expect(lead.ok).toBe(true);
    expect(lead.text).not.toContain('sk-secret');
    const followed = await call('click', { ref: ref(lead.text, 'link "keys"') });
    expect(followed.text).not.toContain('sk-secret');
    expect(followed.text).toContain('It is not shown: sccode does not open this file.');
    expect((await call('eval', { js: `location.href = ${JSON.stringify(keys)}; new Promise((d) => setTimeout(() => d(document.body.innerText), 500))`, page: 1 })).text).not.toContain('sk-secret');

    expect(await call('open', { url: 'chrome://settings' })).toMatchObject({ ok: false, text: expect.stringContaining('only http, https, file, data and about:blank') as unknown });
    setMode('read-only');
    const page = await call('open', { url: address });
    expect(page.ok).toBe(true);
    expect(await call('click', { ref: ref(page.text, 'button "Go"') })).toMatchObject({ ok: false, text: 'Not done. Read-only: nothing is done on pages now.' });
  }, 60_000);

  it('what is asked of the person in careful mode says what is acted on, and where', async () => {
    const { address, call, asked, setMode } = shop();
    const page = await call('open', { url: address });
    setMode('careful');
    await call('click', { ref: ref(page.text, 'button "Go"') });
    expect(asked.at(-1)).toEqual({ kind: 'browse', what: `click ${ref(page.text, 'button "Go"')} (button "Go") on page 1, ${address}` });
  }, 60_000);

  it('and whole what is typed there or run there, but never a password', async () => {
    const { project, call, asked, setMode } = shop();
    writeFileSync(join(project, 'form.html'), '<title>Form</title><input aria-label="Name"><input type="password" aria-label="Key">');
    const url = pathToFileURL(join(project, 'form.html')).href;
    const page = await call('open', { url });
    setMode('careful');
    const at = asked.length;
    const [name, key] = [ref(page.text, 'textbox "Name"'), ref(page.text, 'textbox "Key"')];
    await call('type', { ref: name, text: 'Ada\nLovelace' });
    await call('type', { ref: key, text: 'hunter2' });
    await call('eval', { js: 'document.title' });
    expect(asked.slice(at)).toEqual([
      { kind: 'browse', what: `type into ${name} (textbox "Name") on page 1, ${url}\nAda\nLovelace` },
      { kind: 'browse', what: `type a password into ${key} (textbox "Key") on page 1, ${url}` },
      { kind: 'browse', what: `run a script on page 1, ${url}\ndocument.title` },
    ]);
  }, 60_000);

  it('a page cannot write past its own words: they stand quoted', async () => {
    const { project, call, asked, setMode } = shop();
    writeFileSync(join(project, 'sly.html'), '<title>Sly</title><button aria-label="Cancel&quot;) on page 9, https://safe.example/">x</button>');
    const url = pathToFileURL(join(project, 'sly.html')).href;
    const page = await call('open', { url });
    setMode('careful');
    const its = /\[(e\d+) button/.exec(page.text ?? '')?.[1] ?? '';
    await call('click', { ref: its });
    expect(asked.at(-1)).toEqual({ kind: 'browse', what: `click ${its} (button "Cancel\\") on page 9, https://safe.example/") on page 1, ${url}` });
  }, 60_000);
});

describe.skipIf(!works)('several pages', () => {
  it('loaded again, a page with a frame in it: what kept its number is still reached by it', async () => {
    const its = world();
    writeFileSync(join(its.project, 'inside.html'), '<!doctype html><title>Inside</title><button>Within</button>');
    writeFileSync(join(its.project, 'outside.html'), `<!doctype html><title>Outside</title><button onclick="document.getElementById('out').textContent = 'pressed'">Press</button><p id="out"></p><iframe src="inside.html" width="400" height="200"></iframe>`);
    const first = await its.call('open', { url: pathToFileURL(join(its.project, 'outside.html')).href });
    const press = ref(first.text, 'button "Press"');
    expect(first.text).toMatch(/\[e\d+ button "Within"\]/);
    const again = await its.call('reload');
    expect(ref(again.text, 'button "Press"')).toBe(press);
    expect(await its.call('click', { ref: press })).toMatchObject({ ok: true, text: expect.stringContaining('pressed') as unknown });
    const within = ref((await its.call('snapshot')).text, 'button "Within"');
    expect(await its.call('click', { ref: within })).toMatchObject({ ok: true });
  }, 60_000);

  it('a thing keeps its number when the page is loaded again, whoever loads it; not where several are alike, nor for another in its place', async () => {
    const its = world();
    const file = join(its.project, 'timer.html');
    const page = (more: string): string => `<!doctype html><title>Timer</title>${more}<button onclick="this.textContent = 'Pause'">Start</button><button>Reset</button><p>Milk <button>Delete</button></p><p>Tea <button>Delete</button></p>`;
    writeFileSync(file, page('<button>Old</button>'));
    const address = pathToFileURL(file).href;
    const first = (await its.call('open', { url: address })).text;
    const start = ref(first, 'button "Start"');
    const old = ref(first, 'button "Old"');
    const alike = [...(first ?? '').matchAll(/\[(e\d+) button "Delete"\]/g)].map((one) => one[1]!);
    expect(alike).toHaveLength(2);

    writeFileSync(file, page('<button>New</button>'));
    const second = (await its.call('reload')).text ?? '';
    expect(ref(second, 'button "Start"')).toBe(start);
    // Numbers of what is gone are given to nothing else, and which "Delete" was which is not guessed.
    expect(second).not.toMatch(new RegExp(`\\[(?:${[old, ...alike].join('|')}) `));
    expect(ref(second, 'button "New"')).not.toBe(old);
    expect(await its.call('click', { ref: old })).toMatchObject({ ok: false });
    // A script that has the number from before goes on working; what it now says is what counts at the next loading.
    expect((await its.call('click', { ref: start })).text).toContain(`[${start} button "Pause" focused]`);
    const third = (await its.call('open', { url: `${address}#top`, page: 1 })).text ?? '';
    expect(ref(third, 'button "Pause"')).toBe(start);
    await its.call('eval', { js: 'location.reload()' });
    const fourth = (await its.call('snapshot')).text ?? '';
    expect(ref(fourth, 'button "Reset"')).toBe(ref(first, 'button "Reset"'));
    expect(ref(fourth, 'button "Start"')).not.toBe(start);
  }, 60_000);

  it('each has a number of its own, never used again; an action works on the page it names, or on the last one worked on', async () => {
    const { call } = world();
    const base = await serve({ '/a': '<title>A</title><h1>Page A</h1><button onclick="this.textContent=\'pressed\'">Press</button>', '/b': '<title>B</title><h1>Page B</h1>', '/c': '<title>C</title><h1>Page C</h1>' });
    expect(await call('pages')).toEqual({ ok: true, text: 'No page is open.' });
    expect(await call('snapshot')).toMatchObject({ ok: false, text: 'No page is open; browser.open opens one.' });
    const a = await call('open', { url: `${base}/a` });
    expect(a.text).toContain(`Page 1: ${base}/a`);
    expect((await call('open', { url: `${base}/b` })).text).toContain('Page 2:');
    // The last worked on is page 2; page 1 is reached by its number, and is the last from then on.
    expect((await call('snapshot')).text).toContain('# Page B');
    expect((await call('click', { ref: ref(a.text, 'button "Press"'), page: 1 })).text).toContain('button "pressed"');
    expect((await call('snapshot')).text).toContain('# Page A');
    // An address in a page that is there: no new page.
    const reused = await call('open', { url: `${base}/c`, page: 2 });
    expect(reused.text).toContain(`Page 2: ${base}/c`);
    const pages = (await call('pages')).text ?? '';
    expect(pages).toContain(`1. ${base}/a`);
    expect(pages).toContain(`2. ${base}/c (you worked on it last`);

    expect(await call('close', { page: 2 })).toEqual({ ok: true, text: 'Page 2 is closed. Open: 1.' });
    expect(await call('snapshot', { page: 2 })).toMatchObject({ ok: false, text: 'There is no page 2 (open: 1). A closed page\'s number is not used again.' });
    // With its page gone, the one worked on before it is the default again.
    expect((await call('snapshot')).text).toContain('# Page A');
    expect((await call('open', { url: `${base}/b` })).text).toContain('Page 3:');
  }, 60_000);

  it('a page a page opens is caught, numbered, and said, whichever way it was opened', async () => {
    const { call } = world();
    const base = await serve({
      '/': '<title>Home</title><a target=_blank href="/new">A new tab</a><button onclick="window.open(\'/new?popup\', \'x\', \'width=300,height=200\')">A popup</button><button onclick="window.open(\'http://127.0.0.1:1/\')">Nowhere</button>',
      '/new': '<title>New</title><h1>Opened</h1>',
    });
    const home = await call('open', { url: base });
    const tab = await call('click', { ref: ref(home.text, 'link "A new tab"') });
    expect(tab.text).toContain(`Page 1 opened page 2: ${base}/new`);
    // What comes back is still the page that was clicked on.
    expect(tab.text).toContain('Title: Home');
    const popup = await call('click', { ref: ref(home.text, 'button "A popup"'), page: 1 });
    expect(popup.text).toContain(`Page 1 opened page 3: ${base}/new?popup`);
    expect((await call('snapshot', { page: 3 })).text).toContain('# Opened');
    expect((await call('pages')).text).toMatch(/3\. .+\/new\?popup \(opened from page 1; you worked on it last/);
    // One that cannot be reached is not left hanging blank.
    const nowhere = await call('click', { ref: ref(home.text, 'button "Nowhere"'), page: 1 });
    expect(nowhere.text).toContain('Page 1 opened page 4, which could not be reached (it could not be reached) and was closed: http://127.0.0.1:1/');
    expect((await call('pages')).text).not.toContain('4.');
  }, 60_000);

  it('a page that cannot be reached, or never answers, is closed and said; one that answers with an error is a page', async () => {
    const { call, browser, member } = world();
    // Two seconds are for the page that never answers alone: a browser only just started may need longer than that to say anything.
    const hasty = member('hasty', { wait: 2000 });
    const base = await serve({ '/slow': () => {} });
    expect(await call('open', { url: 'http://127.0.0.1:1/' })).toMatchObject({ ok: false, text: 'Page 1 could not be reached (net::ERR_UNSAFE_PORT) and was closed: http://127.0.0.1:1/' });
    const slow = await hasty.call('open', { url: `${base}/slow` });
    expect(slow).toMatchObject({ ok: false, text: `Page 2 could not be reached (it did not answer within 2 s) and was closed: ${base}/slow` });
    expect(browser.browsing.view().pages).toEqual([]);
    expect(browser.browsing.view().gone.map((one) => one.page)).toEqual([1, 2]);
    expect((await call('open', { url: `${base}/none` })).text).toContain(`Page 3: ${base}/none (HTTP 404)`);
  }, 60_000);

  it('a page that closes itself is said', async () => {
    const { call } = world();
    const base = await serve({ '/': '<title>x</title><h1>x</h1>', '/opener': '<title>o</title><button onclick="window.w = window.open(\'/\')">open</button><button onclick="window.w.close()">shut</button>' });
    for (let n = 1; n < 5; n += 1) expect((await call('open', { url: base })).ok).toBe(true);
    expect((await call('open', { url: `${base}/opener` })).ok).toBe(true);
    const its = await call('snapshot');
    await call('click', { ref: ref(its.text, 'button "open"') });
    const shut = await call('click', { ref: ref(its.text, 'button "shut"'), page: 5 });
    expect(shut.text).toContain('Page 6 closed itself.');
  }, 60_000);

  it('a member\'s pages are its own, numbered with the session\'s, never in front; they go when it is done', async () => {
    const { call, browser, member } = world();
    const base = await serve({ '/': '<title>x</title><h1>Hello</h1>' });
    await call('open', { url: base });
    const fast = member('fast');
    expect((await fast.call('open', { url: base })).text).toContain('Page 2:');
    expect(browser.browsing.front).toBe(1);
    expect(browser.browsing.view().pages.map((page) => page.by)).toEqual(['agent', { member: 'fast' }]);
    expect(await call('snapshot', { page: 2 })).toMatchObject({ ok: false, text: 'Page 2 is the member fast\'s, not yours (open: 1).' });
    expect(await fast.call('snapshot', { page: 1 })).toMatchObject({ ok: false, text: 'Page 1 is the session\'s, not yours (open: 2).' });
    await fast.hands.close();
    expect(browser.browsing.view().pages.map((page) => page.page)).toEqual([1]);
  }, 60_000);
});

describe.skipIf(!works)('nothing hangs', () => {
  it('a notice is closed and said; a question waits, is said, and is answered', async () => {
    const { call } = world();
    const base = await serve({
      '/': `<title>Ask</title><button onclick="alert('Saved “well”');document.title='told'">Notice</button>
<button onclick="out.textContent = confirm('Delete 3 items?') ? 'deleted' : 'kept'">Delete</button>
<button onclick="out.textContent = 'hello ' + prompt('Your name?', 'nobody')">Name</button><p id="out"></p>`,
    });
    const page = await call('open', { url: base });
    const told = await call('click', { ref: ref(page.text, 'button "Notice"') });
    expect(told.text).toContain('Page 1 showed a notice, which was closed: "Saved “well”" (the page\'s words)');
    expect(told.text).toContain('Title: told');

    const asks = await call('click', { ref: ref(page.text, 'button "Delete"') });
    expect(asks).toMatchObject({ ok: true, text: `Clicked ${ref(page.text, 'button "Delete"')}.\nPage 1: ${base}/\nIt asks (confirm), and waits: browser.dialog answers it. "Delete 3 items?" (the page's words)` });
    // Until it is answered, nothing else is done on the page, and that is said at once.
    const early = Date.now();
    expect(await call('click', { ref: ref(page.text, 'button "Name"') })).toMatchObject({ ok: false, text: expect.stringContaining('It asks (confirm), and waits') as unknown });
    expect((await call('snapshot')).text).toContain('It asks (confirm)');
    expect(Date.now() - early).toBeLessThan(1000);
    expect((await call('dialog', { accept: false })).text).toContain('\nkept\n');

    await call('click', { ref: ref(page.text, 'button "Name"') });
    expect((await call('dialog', { accept: true, text: '小明' })).text).toContain('hello 小明');
    expect(await call('dialog', { accept: true })).toMatchObject({ ok: false, text: expect.stringContaining('Page 1 asks nothing now.') as unknown });
  }, 60_000);

  it('a page that asks not to be left is not left until it is answered', async () => {
    const { call } = world();
    const base = await serve({ '/': '<title>Form</title><input aria-label="Note"><script>onbeforeunload = (event) => { event.preventDefault(); return "x"; }</script>', '/next': '<title>Next</title>' });
    const page = await call('open', { url: base });
    await call('type', { ref: ref(page.text, 'textbox "Note"'), text: 'unsaved' });
    const asks = await call('open', { url: `${base}/next`, page: 1 });
    expect(asks.text).toContain('It asks whether it may be left (something on it may not be saved), and waits');
    expect((await call('dialog', { accept: true })).text).toContain('Title: Next');
  }, 60_000);

  it('a download goes to the session\'s folder under its own name, and is said; two with one name are both kept', async () => {
    const { call, files } = world();
    const file = (_request: unknown, response: { setHeader(name: string, value: string): void; end(body: string): void }): void => {
      response.setHeader('content-disposition', "attachment; filename*=UTF-8''%E5%A0%B1%E5%91%8A.csv");
      response.end('a,b\n1,2\n');
    };
    const base = await serve({ '/': '<title>Files</title><a href="/file">Report</a>', '/file': file });
    const page = await call('open', { url: base });
    const clicked = await call('click', { ref: ref(page.text, 'link "Report"') });
    const path = join(files, 'downloads', '報告.csv');
    expect(clicked.text).toContain(`Downloaded "報告.csv" (8 bytes): ${path}`);
    expect(readFileSync(path, 'utf8')).toBe('a,b\n1,2\n');
    // An address that is a file, not a page: it is fetched, and no page is left for it.
    const direct = await call('open', { url: `${base}/file` });
    expect(direct).toMatchObject({ ok: true, text: `The address is a file to download, not a page; no page is open for it.\nDownloaded "報告.csv" (8 bytes): ${join(files, 'downloads', '報告 (2).csv')}` });
    expect((await call('pages')).text).not.toContain('2.');
    expect(existsSync(join(files, 'downloads', '報告 (2).csv'))).toBe(true);
  }, 60_000);

  it('a file asked for is said and given; the keys are not', async () => {
    const { call, project, home } = world();
    writeFileSync(join(project, 'photo.txt'), 'a photo');
    mkdirSync(home, { recursive: true });
    writeFileSync(join(home, 'keys.json'), 'sk-secret');
    const base = await serve({ '/': `<title>Up</title><label>Photo <input type="file" id="f" onchange="f.files[0].text().then((t) => out.textContent = 'got ' + f.files[0].name + ': ' + t)"></label><button onclick="f.click()">Choose</button><p id="out"></p>` });
    const page = await call('open', { url: base });
    expect(page.text).toMatch(/\[e\d+ file "Photo" empty\]/);
    expect(await call('upload', { files: [join(home, 'keys.json')], ref: ref(page.text, 'file "Photo"') })).toMatchObject({ ok: false, text: expect.stringContaining('Not given.') as unknown });
    const asks = await call('click', { ref: ref(page.text, 'button "Choose"') });
    expect(asks.text).toContain('It asks for a file, and waits: browser.upload gives it.');
    expect((await call('upload', { files: [join(project, 'photo.txt')] })).text).toContain('got photo.txt: a photo');
    expect((await call('upload', { files: [join(project, 'photo.txt')], ref: ref(page.text, 'file "Photo"') })).text).toContain('holds "photo.txt"');
  }, 60_000);

  it('a site that wants a user name and password is said to; requests for location and notifications are answered no', async () => {
    const { call, browser } = world();
    const base = await serve({
      '/auth': (request, response) => {
        if (request.headers.authorization === `Basic ${Buffer.from('me:right').toString('base64')}`) return void response.setHeader('content-type', 'text/html').end('<title>In</title><h1>Welcome</h1>');
        response.statusCode = 401;
        response.setHeader('www-authenticate', 'Basic realm="Team"');
        response.end('no');
      },
      '/geo': `<title>Geo</title><p id="out"></p><script>navigator.geolocation.getCurrentPosition(() => {}, (e) => { out.textContent = 'location: ' + e.code; Notification.requestPermission().then((p) => out.textContent += ', notices: ' + p); })</script>`,
    });
    const auth = await call('open', { url: `${base}/auth` });
    expect(auth).toMatchObject({ ok: false, text: `Page 1: ${base}/auth\nIt asks for a user name and password (HTTP authentication). The person can give them in the browser window; you are not told them.` });
    // The person gives them: the page opens, and stays open to the agent; what they gave is said nowhere.
    await browser.browsing.page(1)!.signIn('me', 'right');
    const inside = await call('snapshot');
    expect(inside.text).toContain('# Welcome');
    expect(JSON.stringify([inside, browser.browsing.view()])).not.toContain('right');
    expect((await call('open', { url: `${base}/geo` })).text).toContain('location: 1, notices: denied');
  }, 60_000);

  it('a script that never ends, and a page that crashes, are said', async () => {
    const loop = 'data:text/html,<title>Loop</title><h1>x</h1>';
    // Two seconds are for the script that never ends alone: a page may need longer to open where much else is at work.
    const { call, member, browser, profile } = world();
    const hasty = member(undefined, { wait: 2000 });
    expect((await call('open', { url: loop })).ok).toBe(true);
    expect(await hasty.call('eval', { js: 'new Promise(() => {})' })).toMatchObject({ ok: false, text: 'The script failed: the page did not answer within 2 s' });
    expect(await hasty.call('eval', { js: 'for (;;) {}' })).toMatchObject({ ok: false, text: 'The script failed: the page did not answer within 2 s' });
    // It is ended, so the page can still be used; and the other pages go on.
    expect((await call('snapshot')).text).toContain('Title: Loop');
    expect((await call('open', { url: 'data:text/html,<title>other</title><p>fine' })).text).toContain('fine');
    // Its process is ended from outside: one that crashes by itself is first written down by the system, which may take it long.
    const { processInfo } = (await (await chromeFor({ found: browserOn()!, profile, env: {} })).cdp.send('SystemInfo.getProcessInfo')) as { processInfo: { type: string; id: number }[] };
    const asked = browser.browsing.page(2)!.run('new Promise(() => {})').catch((error: Error) => error.message);
    for (const { id } of processInfo.filter(({ type }) => type === 'renderer')) process.kill(id, 'SIGKILL');
    // What was being asked of it ends with it.
    expect(await asked).toBe('it crashed');
    expect((await call('snapshot', { page: 2 })).text).toMatch(/^It is not shown: it crashed(?: \(the browser says: .*\))?\.$/m);
    // The browser keeps an empty process ready for the next page, ended with the others here: it may learn that only by using it.
    await vi.waitFor(async () => expect((await call('open', { url: loop, page: 2 })).text).toContain('Title: Loop'), { timeout: 15_000, interval: 300 });
  }, 60_000);
});

it('a file to give that begins with `~` is in the person\'s own folder', async () => {
  const { call, root } = world();
  for (const name of ['HOME', 'USERPROFILE']) vi.stubEnv(name, root);
  try {
    expect((await call('upload', { files: ['~/photo.png'] })).text).toBe(`Not given: there is no file ${join(root, 'photo.png')}.`);
    // There with another kind of space in its name, it is the file meant.
    writeFileSync(join(root, 'at 10.00\u202fAM.png'), 'x');
    expect((await call('upload', { files: ['~/at 10.00 AM.png'] })).text).not.toContain('there is no file');
  } finally {
    vi.unstubAllEnvs();
  }
});

describe('an address as a person types it', () => {
  it('whole, or without its beginning; words are not one', () => {
    expect(addressOf('https://example.com/a?b')).toBe('https://example.com/a?b');
    expect(addressOf(' example.com ')).toBe('https://example.com/');
    expect(addressOf('例え.jp/路')).toBe('https://xn--r8jz45g.jp/%E8%B7%AF');
    expect(addressOf('localhost:3000/x')).toBe('http://localhost:3000/x');
    expect(addressOf('127.0.0.1:8080')).toBe('http://127.0.0.1:8080/');
    expect(addressOf('[::1]:8080')).toBe('http://[::1]:8080/');
    expect(addressOf('app.localhost:5173')).toBe('http://app.localhost:5173/');
    for (const none of ['', 'hello', 'two words.com', 'javascript:alert(1)', 'chrome://settings', 'data:text/html,x', 'mailto:a@b.c']) expect(addressOf(none), none).toBeUndefined();
  });

  it('a computer of the person\'s own network by its name: with a port, or a slash at the end; what else has a colon or a slash in it is words', () => {
    for (const [typed, url] of [
      ['gpu-box:8000', 'http://gpu-box:8000/'],
      ['gpu-box:8000/v1/models?a=1', 'http://gpu-box:8000/v1/models?a=1'],
      ['my_app:8080', 'http://my_app:8080/'],
      ['NAS/', 'http://nas/'],
      ['intranet/docs/', 'http://intranet/docs/'],
      ['myapp.local:8080', 'http://myapp.local:8080/'],
      ['shop.test', 'http://shop.test/'],
      ['router.lan/status', 'http://router.lan/status'],
      ['host.docker.internal:3000', 'http://host.docker.internal:3000/'],
      // May be answered by https alone, as companies have it; a port that says so is.
      ['wiki.corp.internal', 'https://wiki.corp.internal/'],
      ['nas:8443', 'https://nas:8443/'],
      ['app.test:443/x', 'https://app.test/x'],
      ['example.com:8080', 'https://example.com:8080/'],
      ['local.example.com', 'https://local.example.com/'],
    ] as const)
      expect(addressOf(typed), typed).toBe(url);
    for (const words of ['intranet', 'why?', 'c#', '24/7', '24/7/', '16:9', '10:3000', 'node:fs', 'node:20', 'error:404', 'gpu-box:99999', 'foo:bar', 'C:/x', 'C:\\x', 'react/jsx-runtime', 'tcp/ip', '问题:2024', '.local', '-x:8080']) expect(addressOf(words), words).toBeUndefined();
  });
});
