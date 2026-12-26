/** More of what a person's hands do on a page: waiting, the pointer resting, scrolling, dragging, choosing, keys held together, forward and again, a file kept. */

import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

import { afterEach, describe, expect, it } from 'vitest';

import { placesFor, readable } from '../lock/places.ts';
import { strokeOf } from './keys.ts';
import { browserWorks, cleanUp, ref, serve, world } from './testing.ts';

const works = await browserWorks();
afterEach(cleanUp, 30_000);

describe.skipIf(!works)('waiting', () => {
  it('for a text, as the page is read: it comes, it goes, or the time runs out and the page is given as it is', async () => {
    const { call } = world();
    const base = await serve({
      '/': `<title>Build</title><h1>The build of the shop, begun at two minutes past ten</h1><p id="out">Building…</p><script>setTimeout(() => { out.textContent = 'All 12 tests passed'; document.body.insertAdjacentHTML('beforeend', '<button>Publish</button>'); }, 700)</script>`,
    });
    const open = await call('open', { url: base });
    expect(open.text).toContain('Building…');
    const came = await call('wait', { until: 'text', text: 'tests passed' });
    expect(came).toMatchObject({ ok: true, text: expect.stringMatching(/^The text is there, after [\d.]+ s\.\nPage 1: /) as unknown });
    expect(came.text).toContain('All 12 tests passed');
    // What can be acted on is waited for by its words too, and an expression may be given.
    expect((await call('wait', { until: 'text', text: 'button "Publish"' })).text).toMatch(/^The text is there/);
    expect((await call('wait', { until: 'text', text: '/\\d+ tests (passed|failed)/' })).text).toMatch(/^The text is there/);
    expect((await call('wait', { until: 'gone', text: 'Building…' })).text).toMatch(/^It is gone, after [\d.]+ s\./);
    const late = await call('wait', { until: 'text', text: 'never said', timeout: 0.5 });
    expect(late).toMatchObject({ ok: true, text: expect.stringMatching(/^Not yet after 0\.\d s\.\nPage 1: [\s\S]*All 12 tests passed/) as unknown });
    expect(await call('wait', { until: 'text' })).toEqual({ ok: false, text: 'Give the text to wait for.' });
    expect(await call('wait', { until: 'text', text: '/(/' })).toEqual({ ok: false, text: '/(/ is not a regular expression.' });
    expect(await call('wait', { until: 'sun' })).toMatchObject({ ok: false });
  }, 60_000);

  it('for a thing to be there and usable, by its number or a selector; in a page that comes later, and in a frame', async () => {
    const { call } = world();
    const base = await serve({
      '/': `<title>Form</title><button id="pay" disabled>Pay</button><script>setTimeout(() => pay.disabled = false, 600); setTimeout(() => location.href = '/next', 1600)</script>`,
      '/next': `<title>Next</title><iframe src="/frame" width="300" height="200"></iframe>`,
      '/frame': `<title>In</title><script>setTimeout(() => document.body.insertAdjacentHTML('beforeend', '<ul class="results"><li>One</li></ul>'), 500)</script>`,
    });
    const open = await call('open', { url: base });
    const pay = ref(open.text, 'button "Pay"');
    const usable = await call('wait', { until: 'element', ref: pay });
    expect(usable.text).toMatch(new RegExp(`^${pay} can be used, after [\\d.]+ s\\.`));
    expect(usable.text).not.toContain('disabled');
    const found = await call('wait', { until: 'element', selector: '.results li' });
    expect(found.text).toMatch(/^\.results li is there, after /);
    expect(found.text).toContain('One');
    expect(await call('wait', { until: 'element', selector: '[[' })).toMatchObject({ ok: false, text: '[[ is not a selector.' });
    expect(await call('wait', { until: 'element' })).toEqual({ ok: false, text: 'Give the thing to wait for: its number (ref), or a selector.' });
  }, 60_000);

  it('for the address, and for the page to be still', async () => {
    const { call } = world();
    const base = await serve({
      '/': `<title>In</title><h1>Signing in at the shop takes a moment or two</h1><p id="n">0</p><script>let n = 0; const tick = setInterval(() => { n += 1; document.getElementById('n').textContent = n; if (n === 8) { clearInterval(tick); setTimeout(() => location.href = '/done?ok=1', 1500); } }, 100)</script>`,
      '/done': '<title>Done</title><h1>Arrived</h1>',
    });
    await call('open', { url: base });
    const still = await call('wait', { until: 'quiet', quiet: 0.6 });
    expect(still.text).toMatch(/^Nothing changed on it for 0\.6 s\./);
    expect(still.text).toContain('\n8\n');
    const there = await call('wait', { until: 'address', text: '/done' });
    expect(there.text).toMatch(/^It is at .*\/done\?ok=1, after /);
    expect(there.text).toContain('# Arrived');
  }, 60_000);

  it('for a download under way, or one that has yet to begin; it can be read where it is said to be', async () => {
    const { call, browser, files, home, project } = world();
    const base = await serve({
      '/': '<title>Files</title><a href="/slow">Slow</a>',
      '/slow': (_request, response) => {
        response.setHeader('content-type', 'application/octet-stream');
        response.setHeader('content-disposition', 'attachment; filename="big.bin"');
        response.write('half'.repeat(1024));
        setTimeout(() => response.end('done'), 8000);
      },
      '/late': (_request, response) => {
        response.setHeader('content-disposition', 'attachment; filename="late.txt"');
        response.end('late');
      },
    });
    const open = await call('open', { url: base });
    const clicked = await call('click', { ref: ref(open.text, 'link "Slow"') });
    expect(clicked.text).toContain('Downloading "big.bin"');
    const path = join(files, 'downloads', 'big.bin');
    expect((await call('wait', { until: 'download' })).text).toContain(`Downloaded "big.bin" (4,100 bytes): ${path}`);
    expect(readable(path, placesFor({ project, home }))).toBe(true);
    expect(readFileSync(path, 'utf8')).toBe(`${'half'.repeat(1024)}done`);
    // Begun only now: the answer before names all that came until then, so on a busy computer one begun by the page's own clock is in that.
    const late = call('wait', { until: 'download' });
    await browser.browsing.page(1)!.run(`setTimeout(() => { const a = document.createElement('a'); a.href = '/late'; a.click(); }, 500), 0`);
    expect((await late).text).toContain('Downloaded "late.txt" (4 bytes)');
    expect((await call('wait', { until: 'download', timeout: 0.3 })).text).toMatch(/^Not yet after 0\.\d s: no download has begun\./);
  }, 60_000);

  it('a question the page asks ends it, so does the page going, so does stopping; the person\'s hands pause it', async () => {
    const { call, browser } = world();
    const base = await serve({
      '/ask': `<title>Ask</title><script>setTimeout(() => { document.title = confirm('Go on?'); }, 500)</script>`,
      '/shut': `<title>o</title><button onclick="window.w = window.open('/bye')">open</button>`,
      '/bye': `<title>Bye</title><button>Bye</button><script>setTimeout(() => close(), 900)</script>`,
      '/plain': '<title>Plain</title><p id="out">waiting</p>',
    });
    await call('open', { url: `${base}/ask` });
    expect((await call('wait', { until: 'text', text: 'never' })).text).toMatch(/^Not waited further, after [\d.]+ s\.\nPage 1: .*\nIt asks \(confirm\), and waits/);
    const opener = await call('open', { url: `${base}/shut` });
    await call('click', { ref: ref(opener.text, 'button "open"') });
    expect((await call('wait', { until: 'text', text: 'never', page: 3 })).text).toContain('Page 3 closed itself.');

    const stop = new AbortController();
    const stopped = call('wait', { until: 'text', text: 'never', page: 2 }, stop.signal);
    setTimeout(() => stop.abort(), 300);
    const began = Date.now();
    expect(await stopped).toEqual({ ok: false, text: 'Stopped waiting.' });
    expect(Date.now() - began).toBeLessThan(2000);

    // The person takes the pages: nothing is read meanwhile, and the time is not used up.
    await call('open', { url: `${base}/plain` });
    const waiting = call('wait', { until: 'text', text: 'signed in', timeout: 2 });
    await new Promise((done) => setTimeout(done, 300));
    browser.browsing.take();
    await new Promise((done) => setTimeout(done, 2500));
    await browser.browsing.page(4)!.run(`out.textContent = 'signed in'`);
    browser.browsing.giveBack();
    const after = await waiting;
    expect(after.text).toMatch(/^The text is there, after /);
    expect(after.text).toContain('The person used the browser themselves');
  }, 60_000);
});

const BOARD = `<title>Board</title><style>div,li{padding:12px}#menu .in{display:none}#menu:hover .in{display:block}</style>
<div id="menu">Menu<div class="in"><a href="/s">Settings</a></div></div>
<ul><li draggable="true" id="a" role="option" ondragstart="event.dataTransfer.setData('text/plain','card A')">Card A</li></ul>
<div id="bin" role="button" ondragover="event.preventDefault()" ondrop="event.preventDefault();this.textContent='Has '+event.dataTransfer.getData('text/plain')">Bin</div>
<div id="knob" role="slider" aria-label="Volume" style="position:absolute;left:20px;top:400px;width:20px;height:20px;padding:0;background:#333"></div><p id="moved" style="margin-top:300px"></p>
<script>let from; knob.onpointerdown = (e) => { from = e.clientX; knob.setPointerCapture(e.pointerId); }; knob.onpointermove = (e) => { if (from !== undefined) moved.textContent = 'moved ' + Math.round(e.clientX - from); }; knob.onpointerup = () => { moved.textContent += ', let go'; from = undefined; };</script>`;

describe.skipIf(!works)('the pointer', () => {
  it('rests on a thing, so what opens under it opens; drags one onto another, and by a distance', async () => {
    const { call } = world();
    const base = await serve({ '/': BOARD });
    const open = await call('open', { url: base });
    expect(open.text).not.toContain('Settings');
    // The menu has no number of its own until the page shows a hand over it: its words are waited for by the first thing in it.
    const page = await call('eval', { js: `menu.setAttribute('role', 'button'); menu.setAttribute('aria-label', 'Menu')` });
    expect(page.ok).toBe(true);
    const seen = await call('snapshot');
    const hovered = await call('hover', { ref: ref(seen.text, 'button "Menu"') });
    expect(hovered.text).toContain(`The pointer is on ${ref(seen.text, 'button "Menu"')}.`);
    expect(hovered.text).toContain('link "Settings"');

    const card = ref(seen.text, 'option "Card A"');
    const bin = ref(seen.text, 'button "Bin"');
    const dropped = await call('drag', { ref: card, to: bin });
    expect(dropped.text).toContain(`Dragged ${card} onto ${bin}.`);
    expect(dropped.text).toContain('Has card A');

    const knob = ref(seen.text, 'slider "Volume"');
    const slid = await call('drag', { ref: knob, right: 120 });
    expect(slid.text).toContain(`Dragged ${knob} 120 right.`);
    expect(slid.text).toContain('moved 120, let go');
    expect(await call('drag', { ref: knob })).toEqual({ ok: false, text: 'Say where to: another thing\'s number (to), or how far (right, down).' });
  }, 60_000);

  it('scrolls the page, or what a thing is in, and says where that is then; one at its end says so', async () => {
    const { call } = world();
    const base = await serve({
      '/': `<title>Long</title><div id="list" style="height:300px;overflow:auto;width:400px">${Array.from({ length: 60 }, (_, n) => `<button style="display:block;height:30px">Row ${String(n + 1)}</button>`).join('')}</div><div id="feed" style="height:3000px">Feed</div><p id="end">End</p>
<script>onscroll = () => { if (innerHeight + scrollY > document.documentElement.scrollHeight - 50 && !window.more) { more = true; setTimeout(() => document.body.insertAdjacentHTML('beforeend', '<p style="height:800px">More of it</p>'), 100); } }</script>`,
    });
    const open = await call('open', { url: base });
    const down = await call('scroll', { down: 700 });
    // The pointer is over the feed in the middle of the page, not over the list.
    expect(down.text).toMatch(/^Scrolled 700 down: from 700 to 1420 of \d+ are in view\./);
    const row = ref(open.text, 'button "Row 2"');
    const list = await call('scroll', { ref: row, down: 400 });
    expect(list.text).toMatch(/^Scrolled 400 down in what \S+ is in: from 4\d\d to 7\d\d of 18\d\d are in view\./);
    const end = await call('scroll', { to: 'bottom' });
    expect(end.text).toMatch(/^Scrolled to the bottom: /);
    expect((await call('wait', { until: 'text', text: 'More of it' })).text).toMatch(/^The text is there/);
    await call('scroll', { to: 'bottom' });
    expect((await call('scroll', { down: 500 })).text).toMatch(/^It did not move: it is at its end \(from \d+ to (\d+) of \1 are in view\)\./);
    expect((await call('scroll', { to: 'top' })).text).toMatch(/^Scrolled to the top: from 0 to 720 of /);
    expect(await call('scroll', {})).toMatchObject({ ok: false });
  }, 60_000);
});

describe.skipIf(!works)('choices and keys', () => {
  it('one choice of a drop-down, or several where it takes several; what it has when it has not got it', async () => {
    const { call } = world();
    const base = await serve({
      '/': `<title>Order</title><label>Size <select onchange="out.textContent='size '+this.value"><option value="s">Small</option><option value="l">Large</option><option value="x" disabled>Huge</option></select></label>
<label>Extras <select multiple onchange="out.textContent='extras '+[...this.selectedOptions].map((o)=>o.value)+'.'"><option value="1" selected>Milk</option><option value="2">Sugar</option><option value="3">Lemon</option></select></label><p id="out"></p><button>Not a list</button>`,
    });
    const open = await call('open', { url: base });
    const size = ref(open.text, 'select "Size"');
    const extras = ref(open.text, 'select "Extras"');
    expect((await call('choose', { ref: size, choices: ['Large'] })).text).toMatch(new RegExp(`^Chose "Large" in ${size}\\.\\n[\\s\\S]*size l`));
    const both = await call('choose', { ref: extras, choices: ['Sugar', '3'] });
    expect(both.text).toContain(`Chose "Sugar", "Lemon" in ${extras}.`);
    // Exactly those: what was chosen before and is not among them is not any more.
    expect(both.text).toContain('extras 2,3.');
    expect((await call('choose', { ref: extras, choices: [] })).text).toContain('extras .');
    expect((await call('choose', { ref: size, choices: ['Tiny'] })).text).toContain(`Not done: ${size} has no choice "Tiny". It has: "Small", "Large" (the page's words).`);
    expect((await call('choose', { ref: size, choices: ['Small', 'Large'] })).text).toContain(`Not done: ${size} takes one choice.`);
    expect((await call('choose', { ref: ref(open.text, 'button "Not a list"'), choices: ['x'] })).text).toMatch(/Not done: e\d+ is a button, not a drop-down of the browser's own; what it opens is on the page once it is clicked\./);
  }, 60_000);

  it('keys held together, as often as asked; the clipboard is the person\'s', async () => {
    const { call } = world();
    const base = await serve({
      '/': `<title>Keys</title><input aria-label="Field" value="one two"><button>First</button><button>Second</button><p id="out"></p><p id="last"></p>
<script>const said = []; addEventListener('keydown', (e) => { said.push([e.ctrlKey && 'C', e.metaKey && 'M', e.altKey && 'A', e.shiftKey && 'S', e.key].filter(Boolean).join('+')); out.textContent = said.join(' '); }); addEventListener('keyup', (e) => last.textContent = 'let go of ' + e.key);</script>`,
    });
    const open = await call('open', { url: base });
    const field = ref(open.text, 'textbox "Field"');
    await call('click', { ref: field });
    // All of it selected, then taken away: the shortcut did what it does in a field on this system.
    await call('press', { key: 'Mod+A' });
    const emptied = await call('press', { key: 'Delete' });
    expect(emptied.text).toMatch(/textbox "Field" value=""/);
    const typed = await call('press', { key: 'Shift+h' });
    expect(typed.text).toMatch(/textbox "Field" value="H"/);
    await call('press', { key: 'Tab', times: 2 });
    const back = await call('press', { key: 'Shift+Tab' });
    expect(back.text).toMatch(/\[e\d+ button "First" focused\]/);
    const palette = await call('press', { key: 'Ctrl+Shift+P' });
    expect(palette.text).toContain('Pressed Ctrl+Shift+P.');
    expect(palette.text).toContain('C+S+P');
    expect(palette.text).toContain('let go of Control');
    expect(await call('press', { key: 'Mod+V' })).toEqual({ ok: false, text: 'Not pressed: copying, cutting and pasting use the person\'s clipboard. browser.type puts text in.' });
    expect(await call('press', { key: 'Hyper+x' })).toMatchObject({ ok: false, text: expect.stringMatching(/^There is no key Hyper\+x\. Keys: Enter, /) as unknown });
  }, 60_000);
});

describe.skipIf(!works)('forward, again, and kept', () => {
  it('forward after back; loaded again; a page that came from a form sent is not sent again unasked', async () => {
    const { call } = world();
    let sent = 0;
    let served = 0;
    const base = await serve({
      '/': (_request, response) => {
        served += 1;
        response.setHeader('content-type', 'text/html');
        response.end(`<title>Home</title><h1>Visit ${String(served)}</h1><a href="/b">B</a><form method="post" action="/order"><button>Order</button></form>`);
      },
      '/b': '<title>B</title><h1>Page B</h1>',
      '/order': (_request, response) => {
        sent += 1;
        response.setHeader('content-type', 'text/html');
        response.end(`<title>Thanks</title><h1>Order ${String(sent)}</h1>`);
      },
    });
    const home = await call('open', { url: base });
    await call('click', { ref: ref(home.text, 'link "B"') });
    await call('back');
    expect((await call('forward')).text).toContain('# Page B');
    expect(await call('forward')).toMatchObject({ ok: false, text: 'Page 1 has nothing to go forward to.' });
    await call('open', { url: base, page: 1 });
    const before = served;
    expect((await call('reload')).text).toContain(`# Visit ${String(before + 1)}`);

    const again = await call('snapshot');
    expect((await call('click', { ref: ref(again.text, 'button "Order"') })).text).toContain('# Order 1');
    const refused = await call('reload');
    expect(refused).toMatchObject({ ok: false, text: expect.stringMatching(/^Not reloaded: this page is the answer to a form that was sent \(POST\), and loading it again sends the form again; with resend: true it is\./) as unknown });
    expect(sent).toBe(1);
    expect(refused.text).toContain('# Order 1');
    expect((await call('reload', { resend: true })).text).toContain('# Order 2');
    expect(sent).toBe(2);
  }, 60_000);

  it('sending a form again is acting on the page: read-only does not', async () => {
    const { call, setMode } = world();
    let sent = 0;
    const base = await serve({ '/': '<title>f</title><form method="post" action="/order"><button>Order</button></form>', '/order': (_request, response) => { sent += 1; response.setHeader('content-type', 'text/html'); response.end(`<title>t</title><h1>Order ${String(sent)}</h1>`); } });
    const home = await call('open', { url: base });
    await call('click', { ref: ref(home.text, 'button "Order"') });
    setMode('read-only');
    expect(await call('reload', { resend: true })).toMatchObject({ ok: false, text: 'Not done. Read-only: nothing is done on pages now.' });
    expect(sent).toBe(1);
  }, 60_000);

  it('what a link, a picture or an address leads to is kept as a file, with the sign-ins of the browser; it is said when it cannot be', async () => {
    const { call, files, project, home, browser } = world();
    const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==', 'base64');
    const base = await serve({
      '/': (_request, response) => {
        response.setHeader('content-type', 'text/html');
        response.setHeader('set-cookie', 'who=me; Path=/');
        response.end('<!doctype html><meta charset="utf-8"><title>Docs</title><a href="/report.pdf?v=2">Report</a><button aria-label="Chart"><img src="/chart.png" width=40 height=40></button><a href="/secret">Secret</a><a href="#x">Here</a><a href="data:text/plain,hi">Inline</a>');
      },
      '/report.pdf': (_request, response) => {
        response.setHeader('content-type', 'application/pdf');
        response.end('%PDF-1.4 all of it');
      },
      '/chart.png': (_request, response) => {
        response.setHeader('content-type', 'image/png');
        response.end(png);
      },
      '/secret': (request, response) => {
        response.setHeader('content-disposition', "attachment; filename*=UTF-8''%E5%A0%B1%E5%91%8A.csv");
        response.statusCode = request.headers.cookie?.includes('who=me') === true ? 200 : 403;
        response.end('a,b');
      },
    });
    const open = await call('open', { url: base });
    const kept = await call('save', { ref: ref(open.text, 'link "Report"') });
    const path = join(files, 'downloads', 'report.pdf');
    expect(kept).toEqual({ ok: true, text: `Saved ${base}/report.pdf?v=2 (application/pdf, 18 bytes): ${path}` });
    expect(readFileSync(path, 'utf8')).toBe('%PDF-1.4 all of it');
    expect(browser.browsing.view().downloads.at(-1)).toMatchObject({ name: 'report.pdf', state: 'done' });
    expect((await call('save', { ref: ref(open.text, 'button "Chart"') })).text).toContain(join(files, 'downloads', 'chart.png'));
    expect(readFileSync(join(files, 'downloads', 'chart.png')).equals(png)).toBe(true);
    expect((await call('save', { ref: ref(open.text, 'link "Secret"') })).text).toContain(join(files, 'downloads', '報告.csv'));
    expect((await call('save', { url: `${base}/report.pdf` })).text).toContain(join(files, 'downloads', 'report (2).pdf'));
    expect(await call('save', { url: `${base}/none` })).toMatchObject({ ok: false, text: `Not saved: ${base}/none answered HTTP 404.` });
    // Nothing of the computer's own, and nothing the lock keeps, comes in this way.
    mkdirSync(home, { recursive: true });
    writeFileSync(join(home, 'keys.json'), 'sk-secret');
    expect(await call('save', { url: `file://${join(home, 'keys.json')}` })).toMatchObject({ ok: false, text: 'Not saved: only http, https, data and blob addresses are, not file:.' });
    expect(readable(join(files, 'downloads', 'report.pdf'), placesFor({ project, home }))).toBe(true);
    expect((await call('save', { ref: ref(open.text, 'link "Inline"') })).ok).toBe(true);
    expect(await call('save', {})).toEqual({ ok: false, text: 'Say what: a thing\'s number on the page (ref), or an address (url).' });
  }, 60_000);

  it('careful asks before an address is reached and before the pointer does anything; waiting and scrolling do not ask', async () => {
    const { call, asked, setMode } = world();
    const base = await serve({ '/': '<title>x</title><a href="/f">File</a><div style="height:3000px"></div>', '/f': 'f' });
    await call('open', { url: base });
    setMode('careful');
    await call('wait', { until: 'text', text: 'File' });
    await call('scroll', { down: 100 });
    await call('reload');
    expect(asked).toEqual([]);
    const file = ref((await call('snapshot')).text, 'link "File"');
    await call('hover', { ref: file });
    expect(asked.at(-1)).toMatchObject({ kind: 'browse', what: expect.stringContaining(`rest the pointer on ${file} (link "File") on page 1`) as unknown });
    await call('save', { ref: ref((await call('snapshot')).text, 'link "File"') });
    expect(asked.at(-1)).toEqual({ kind: 'fetch', url: `${base}/f` });
  }, 60_000);
});

describe('a key by its name', () => {
  it('one alone, one with others held, in the words people write them; a shifted one is what it types', () => {
    expect(strokeOf('Enter', false)).toMatchObject({ key: 'Enter', keyCode: 13, text: '\r', held: [] });
    expect(strokeOf('esc', false)).toMatchObject({ key: 'Escape' });
    expect(strokeOf('Down', false)).toMatchObject({ key: 'ArrowDown', keyCode: 40 });
    expect(strokeOf('a', false)).toMatchObject({ key: 'a', code: 'KeyA', keyCode: 65, text: 'a' });
    expect(strokeOf('Shift+a', false)).toMatchObject({ key: 'A', text: 'A', modifiers: 8 });
    expect(strokeOf('?', false)).toMatchObject({ key: '?', code: 'Slash', keyCode: 191, text: '?', modifiers: 8 });
    expect(strokeOf('Shift+1', false)).toMatchObject({ key: '!', code: 'Digit1' });
    expect(strokeOf('+', false)).toMatchObject({ key: '+', code: 'Equal' });
    expect(strokeOf('Ctrl++', false)).toMatchObject({ key: '+', modifiers: 10 });
    expect(strokeOf('F5', false)).toMatchObject({ key: 'F5', keyCode: 116 });
    // Held with Ctrl, Alt or Cmd it types nothing.
    expect(strokeOf('Ctrl+K', false)).toMatchObject({ key: 'k', modifiers: 2, held: ['Control'] });
    expect(strokeOf('Ctrl+K', false)).not.toHaveProperty('text');
    expect(strokeOf('Mod+A', true)).toMatchObject({ modifiers: 4, held: ['Meta'], commands: ['selectAll'] });
    expect(strokeOf('Mod+Shift+Z', true)).toMatchObject({ commands: ['redo'] });
    expect(strokeOf('Alt+Left', true)).toMatchObject({ commands: ['moveWordLeft'] });
    expect(strokeOf('Mod+A', false)).toMatchObject({ modifiers: 2, held: ['Control'], commands: ['selectAll'] });
    for (const none of ['', 'Hyper+x', 'Ctrl', 'Shift+', '中文', 'nokey']) expect(strokeOf(none, false), none).toBeUndefined();
  });
});
