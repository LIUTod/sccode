/** A call that is stopped, or pages the person takes, while something is being done: nothing more of it is done, and what was is said. */

import { writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';

import { afterEach, describe, expect, it } from 'vitest';

import { browserWorks, cleanUp, ref, until, world, type World } from './testing.ts';

const works = await browserWorks();
afterEach(cleanUp, 30_000);

const FORM = `<!doctype html><title>Form</title><style>*{margin:0}button,input,select{position:absolute;width:120px;height:40px}</style>
<button style="left:10px;top:10px">Buy</button><input style="left:10px;top:100px" aria-label="Mail">
<select style="left:10px;top:200px" aria-label="Size"><option>Small</option><option>Large</option></select><input type="file" style="left:10px;top:300px" aria-label="Photo">
<div role="button" id="card" style="position:absolute;left:300px;top:10px;width:60px;height:40px">Card</div>
<script>window.log = []; for (const kind of ['mousedown', 'mouseup', 'click', 'keydown', 'input', 'change']) addEventListener(kind, () => log.push(kind), true)</script>`;

async function form(): Promise<{ its: World; n: (what: string) => string; log: () => Promise<string[]> }> {
  const its = world();
  writeFileSync(join(its.project, 'form.html'), FORM);
  const { text } = await its.call('open', { url: pathToFileURL(join(its.project, 'form.html')).href });
  return { its, n: (what) => ref(text, what), log: async () => (await its.browser.browsing.page(1)!.run('log.splice(0)')) as string[] };
}

describe.skipIf(!works)('stopped, or taken by the person', () => {
  it('at the person’s yes: none of what was asked for is done', async () => {
    const { its, n, log } = await form();
    const { browsing } = its.browser;
    const file = join(its.project, 'form.html');
    const acts: readonly (readonly [string, Record<string, unknown>])[] = [
      ['click', { ref: n('button "Buy"') }],
      ['hover', { ref: n('button "Buy"') }],
      ['drag', { ref: n('button "Card"'), right: 100 }],
      ['type', { ref: n('textbox "Mail"'), text: 'a@b.test', enter: true }],
      ['choose', { ref: n('select "Size"'), choices: ['Large'] }],
      ['press', { key: 'a' }],
      ['upload', { ref: n('file "Photo"'), files: [file] }],
      ['eval', { js: 'log.push("script")' }],
      ['reload', { resend: true }],
    ];
    its.setMode('careful');
    let then = (): void => {};
    its.asked.push = () => (then(), 0);
    for (const [name, args] of acts) {
      const stop = new AbortController();
      then = () => stop.abort();
      expect([name, await its.call(name, args, stop.signal)]).toEqual([name, { ok: false, text: 'Not done: stopped.' }]);
      then = () => browsing.take();
      expect([name, await its.call(name, args)]).toEqual([name, { ok: false, text: 'Not done: the person took the browser into their own hands.' }]);
      browsing.giveBack();
    }
    expect(await log()).toEqual([]);
    const stop = new AbortController();
    then = () => stop.abort();
    expect(await its.call('open', { url: 'http://nowhere.test/' }, stop.signal)).toEqual({ ok: false, text: 'Not opened: stopped.' });
    expect(browsing.size).toBe(1);
  }, 60_000);

  it('between the text and Enter, between two keys, on the way of a drag: said how far it came, and nothing stays pressed', async () => {
    const { its, n, log } = await form();
    const page = its.browser.browsing.page(1)!;
    let stop = new AbortController();
    const fill = page.fill.bind(page);
    page.fill = async (...given) => {
      const how = await fill(...given);
      stop.abort();
      return how;
    };
    expect(await its.call('type', { ref: n('textbox "Mail"'), text: 'a@b.test', enter: true }, stop.signal)).toEqual({ ok: false, text: `Typed into ${n('textbox "Mail"')}; Enter was not pressed: stopped.` });
    expect(await page.run('document.querySelector("input").value')).toBe('a@b.test');
    expect(await log()).toEqual(['mousedown', 'mouseup', 'click', 'input']);

    stop = new AbortController();
    const press = page.press.bind(page);
    let pressed = 0;
    page.press = async (...given) => {
      await press(...given);
      pressed += 1;
      if (pressed === 3) stop.abort();
    };
    expect(await its.call('press', { key: 'a', times: 50 }, stop.signal)).toEqual({ ok: false, text: 'Pressed 3 of 50 times, then not: stopped.' });
    expect((await log()).filter((kind) => kind === 'keydown')).toHaveLength(3);

    const { browsing } = its.browser;
    browsing.look('window', { width: 640, height: 450 });
    const off = browsing.on((event) => {
      if (event.kind === 'view' && event.view.act?.down === true && event.view.act.x > 340) browsing.take();
    });
    expect(await its.call('drag', { ref: n('button "Card"'), right: 200 })).toEqual({ ok: false, text: `${n('button "Card"')} was let go of on the way: the person took the browser into their own hands.` });
    off();
    browsing.giveBack();
    expect((await log()).filter((kind) => kind.startsWith('mouse'))).toEqual(['mousedown', 'mouseup']);
  }, 60_000);

  it('while it waits behind another call on the page: it is not done after it', async () => {
    const { its, n, log } = await form();
    const slow = its.call('eval', { js: 'new Promise((done) => setTimeout(done, 600))' });
    await until(() => its.browser.browsing.view().steps.at(-1)?.what === 'script');
    const stop = new AbortController();
    const clicks = its.call('click', { ref: n('button "Buy"') }, stop.signal);
    const again = its.call('reload', {}, stop.signal);
    setTimeout(() => stop.abort(), 100);
    expect((await slow).ok).toBe(true);
    expect([await clicks, await again]).toEqual([{ ok: false, text: 'Not done: stopped.' }, { ok: false, text: 'Not done: stopped.' }]);
    expect(await log()).toEqual([]);
  }, 60_000);
});
