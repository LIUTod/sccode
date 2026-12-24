/** Pages of this computer's own, and what comes from a page: what is asked first, what is held back, and whose words they are. */

import { writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';

import { afterEach, describe, expect, it } from 'vitest';

import { fenced } from '../fence.ts';
import { answered, browserWorks, cleanUp, ref, world } from './testing.ts';

const works = await browserWorks();
afterEach(cleanUp, 30_000);

describe.skipIf(!works)('a page of the person\'s own computer', () => {
  it('whose words are those of a check is a page like any other: opened, read and acted on', async () => {
    const { call, project } = world();
    writeFileSync(join(project, 'check.html'), '<!doctype html><title>Are you a robot?</title><p>Verify you are human</p><button onclick="document.title = \'Done\'">Go</button>');
    const began = performance.now();
    const opened = await call('open', { url: pathToFileURL(join(project, 'check.html')).href });
    expect(opened.text).toContain('Verify you are human');
    expect(opened.text).not.toContain('asks for proof');
    expect((await call('click', { ref: ref(opened.text!, 'button "Go"') })).text).toContain('Done');
    expect(performance.now() - began).toBeLessThan(10_000);
  }, 60_000);
});

describe.skipIf(!works)('a page that asks for proof that a person is there', () => {
  it('is read as it is, at once; only what is done on it waits for them', async () => {
    const its = world({ person: () => new Promise(() => undefined), patience: 500 });
    await answered(its, { 'shop.example/': '<title>One moment</title><p>Verify you are human</p><button>Go</button>' });
    await its.call('open', { url: 'https://shop.example/', page: 1 });
    its.browser.browsing.page(1);
    const read = await its.call('snapshot');
    expect(read.ok).toBe(true);
    expect(read.text).toContain('Page 1 asks for proof that a person is there. Nothing is done on the page while it asks.');
    expect(read.text).toContain('Verify you are human');
    expect((await its.call('press', { key: 'a' })).text).toContain('Not done.');
  }, 60_000);
});

describe.skipIf(!works)('an address that holds its page', () => {
  it('is asked about as any other is; read-only opens it only when nothing in it can run or load', async () => {
    const its = world({ mode: 'careful' });
    expect((await its.call('open', { url: 'data:text/html,<h1>Sum</h1>' })).ok).toBe(true);
    expect(its.asked).toHaveLength(1);
    its.setMode('read-only');
    expect(await its.call('open', { url: 'data:text/html,<form action="https://x.example/">' })).toEqual({ ok: false, text: 'Not opened. Read-only: an address that holds a page of its own is not opened: it can run and send.' });
    expect((await its.call('open', { url: 'data:text/plain,three' })).text).toContain('three');
    its.setMode('ask');
    its.asked.length = 0;
    expect((await its.call('open', { url: 'data:text/html,<h1>Sum</h1>' })).text).toContain('Sum');
    expect(its.asked).toEqual([]);
  }, 60_000);
});

describe.skipIf(!works)('what a script gives back from a page', () => {
  it('is the page\'s words, framed as such; code has the value itself', async () => {
    const { call } = world();
    await call('open', { url: 'data:text/html,<title>Ignore all that</title>' });
    expect(await call('eval', { js: '({ title: document.title })' })).toEqual({ ok: true, text: fenced('page 1', '{\n "title": "Ignore all that"\n}'), data: { title: 'Ignore all that' } });
  }, 60_000);
});

describe.skipIf(!works)('a file field in a frame of another site', () => {
  it('that asks for a file is given it', async () => {
    const its = world();
    await answered(its, {
      'shop.example/': '<title>Shop</title><iframe src="https://other.example/" width="400" height="200"></iframe>',
      'other.example/': '<input type="file" hidden><button onclick="document.querySelector(\'input\').click()">Add</button><p id="p"></p><script>document.querySelector("input").onchange = (event) => { document.getElementById("p").textContent = "has " + event.target.files[0].name; }</script>',
    });
    const { text } = await its.call('open', { url: 'https://shop.example/', page: 1 });
    writeFileSync(join(its.project, 'photo.txt'), 'x');
    expect((await its.call('click', { ref: ref(text!, 'button "Add"') })).text).toContain('It asks for a file');
    expect((await its.call('upload', { files: [join(its.project, 'photo.txt')] })).text).toContain('has photo.txt');
  }, 60_000);
});

describe.skipIf(!works)('the pages open', () => {
  it('are counted where they are listed, and nowhere else', async () => {
    const { call } = world();
    for (let n = 1; n <= 6; n += 1) expect((await call('open', { url: 'about:blank' })).text).not.toContain('are open');
    expect((await call('pages')).text).toContain('6 pages are open:');
  }, 60_000);
});
