/** A page at another size, as on a phone: what it is laid out by, what is told of it, who changes it, and where it ends. */

import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';

import { afterEach, describe, expect, it } from 'vitest';

import type { HandResult } from '@sccode/kernel';

import { atLeast } from '../../limits.ts';
import { browserWorks, cleanUp, ref, until, world, type World } from './testing.ts';

const works = await browserWorks();
afterEach(cleanUp);

const AS = 'JSON.stringify([innerWidth, innerHeight, devicePixelRatio, screen.width, matchMedia("(pointer: coarse)").matches, matchMedia("(hover: none)").matches, matchMedia("(max-width: 600px)").matches])';
const PHONE = JSON.stringify([390, 844, 2, 390, true, true, true]);
/** Whether the computer has nothing that hovers, a mouse or the like: then its pages say so at every size. */
let hoverless = false;
const wide = (width: number, height: number): string => JSON.stringify([width, height, 1, 1920, false, hoverless, false]);
const usual = (): string => wide(1280, 720);
const SHOP = '<!doctype html><meta name="viewport" content="width=device-width, initial-scale=1"><title>Shop</title><style>*{margin:0}nav{display:block}.menu{display:none}@media (max-width:600px){nav{display:none}.menu{display:block;position:absolute;left:300px;top:20px;width:60px;height:40px}}</style><nav>All the lamps</nav><button class="menu" onclick="document.title = \'Opened\'">Menu</button><p style="height:3000px"></p>';

/** A page of the project, opened by the agent (page 1). */
async function opened(html = SHOP): Promise<World & { readonly address: string; readonly as: (page?: number) => Promise<unknown> }> {
  const its = world();
  writeFileSync(join(its.project, 'shop.html'), html);
  const address = pathToFileURL(join(its.project, 'shop.html')).href;
  await its.call('open', { url: address });
  hoverless = (await its.browser.browsing.page(1)!.run('matchMedia("(hover: none)").matches')) === true;
  return { ...its, address, as: (page = 1) => its.browser.browsing.page(page)!.run(AS) };
}
/** What a screenshot says, and how large the picture is. */
function picture(files: string, result: HandResult): { readonly text: string; readonly size: string } {
  const [said, image] = result.parts as unknown as readonly [{ readonly text: string }, { readonly path: string }];
  const bytes = readFileSync(join(files, '..', image.path));
  return { text: said.text, size: `${String(bytes.readUInt32BE(16))} × ${String(bytes.readUInt32BE(20))}` };
}

describe.skipIf(!works)('a page laid out as on a phone', () => {
  it('has its width, its touch screen and what its styles make of them; said with the page and its picture, until it is put back', async () => {
    const { call, as, files } = await opened();
    expect(await as()).toBe(usual());
    const phone = await call('size', { width: 390 });
    expect(await as()).toBe(PHONE);
    expect(phone.text).toContain('It is laid out at 390 × 844, with a touch screen, as on a phone.');
    expect(phone.text).toContain('button "Menu"');
    expect(phone.text).not.toContain('All the lamps');
    expect(picture(files, await call('screenshot'))).toEqual({ text: 'Page 1 as it looks now (in view; laid out at 390 × 844, with a touch screen, as on a phone).', size: '780 × 1688' });
    const whole = picture(files, await call('screenshot', { full: true }));
    expect(whole.text).toBe('Page 1 as it looks now (whole; laid out at 390 × 844, with a touch screen, as on a phone).');
    expect(whole.size).toMatch(/^780 × 6\d{3}$/);
    expect((await call('click', { ref: ref(phone.text, 'button "Menu"') })).text).toContain('Title: Opened');

    const back = await call('size');
    expect(await as()).toBe(usual());
    expect(back.text).toContain('All the lamps');
    expect(back.text).not.toContain('laid out at');
    expect(picture(files, await call('screenshot'))).toEqual({ text: 'Page 1 as it looks now (in view).', size: '1280 × 720' });
  }, atLeast(30_000));

  it('stays so on whatever is opened in it, and is no other page\'s', async () => {
    const { call, as, address } = await opened();
    await call('size', { width: 390, page: 1 });
    expect((await call('open', { url: address })).text).not.toContain('laid out at');
    expect(await as(2)).toBe(usual());
    expect((await call('open', { url: `${address}?again`, page: 1 })).text).toContain('It is laid out at 390 × 844');
    expect(await as()).toBe(PHONE);
    expect((await call('reload', { page: 1 })).text).toContain('It is laid out at 390 × 844');
    expect(await as()).toBe(PHONE);
    // A page that is opened from it is one of its own.
    await call('eval', { js: 'void open("about:blank")', page: 1 });
    expect(await as(3)).toBe(usual());
  }, atLeast(30_000));

  it('is pressed by touch: what listens to nothing else hears it', async () => {
    const { call } = await opened('<!doctype html><meta name="viewport" content="width=device-width"><title>No</title><button>Menu</button><script>document.querySelector("button").addEventListener("touchstart", () => { document.title = "Touched"; });</script>');
    const { text } = await call('size', { width: 390 });
    expect((await call('click', { ref: ref(text, 'button "Menu"') })).text).toContain('Title: Touched');
  }, atLeast(30_000));

  it('that says nothing of phones is as wide as they make it, and the hands of both land where they aim', async () => {
    const { browser: { browsing }, call, files } = await opened('<!doctype html><title>Old</title><style>*{margin:0}body{height:3000px}button{position:absolute;left:700px;top:1200px;width:200px;height:100px}</style><button onclick="document.title += \'!\'">Buy</button>');
    const { text } = await call('size', { width: 390 });
    expect((await call('click', { ref: ref(text, 'button "Buy"') })).text).toContain('Title: Old!');
    expect(picture(files, await call('screenshot')).size).toBe('780 × 1688');
    browsing.look('window', { width: 400, height: 600, scale: 2 });
    await until(() => browsing.view().pages[0]!.size.width === 980);
    await browsing.page(1)!.run('scrollTo(0, 0)');
    const { size } = browsing.view().pages[0]!;
    expect(Math.round((size.height / size.width) * 390)).toBe(844);
    expect(await browsing.pointed(1, 720, 1220)).toMatchObject({ tag: 'button', box: { x: 700, y: 1200, width: 200, height: 100 } });
    const handed = await browsing.handOver(1, 720, 1220);
    expect(handed?.picture).toBeDefined();
    expect(handed?.text).toContain('of what is in view (980 × 2121)');
    browsing.take();
    browsing.inHand(1)!.mouse({ type: 'down', x: 720, y: 1220, button: 'left', buttons: 1 });
    browsing.inHand(1)!.mouse({ type: 'up', x: 720, y: 1220, button: 'left' });
    await until(() => browsing.page(1)!.title === 'Old!!');
    // Two quick presses bring a phone nearer to what is pressed: the places of both hands would be others by then.
    for (const type of ['down', 'up', 'down', 'up'] as const) browsing.inHand(1)!.mouse({ type, x: 300, y: 300, button: 'left', ...(type === 'down' ? { buttons: 1 } : {}) });
    await new Promise((done) => setTimeout(done, 800));
    expect(await browsing.page(1)!.run('Math.round(visualViewport.width)')).toBe(980);
  }, atLeast(30_000));

  it('a wide size is a screen of that size, a wrong one is said; neither asks the person', async () => {
    const { call, as, asked, setMode } = await opened();
    setMode('careful');
    expect((await call('size', { width: 1600, height: 900 })).text).toContain('It is laid out at 1600 × 900.');
    expect(await as()).toBe(wide(1600, 900));
    expect((await call('size', { width: 90, height: 99_999 })).text).toContain('It is laid out at 320 × 2560, with a touch screen, as on a phone.');
    expect(await call('size', { width: 'phone' })).toEqual({ ok: false, text: 'Give the width and the height in pixels, or neither for the usual size.' });
    expect((await call('size', { height: 1000 })).text).toContain('It is laid out at 1280 × 1000.');
    setMode('read-only');
    expect((await call('size', { width: 390 })).ok).toBe(true);
    expect(asked).toEqual([]);
  }, atLeast(30_000));

  it('is the person\'s to change too: the last press holds, and the agent is told of that one', async () => {
    const { browser: { browsing }, call, as } = await opened();
    for (const on of [true, false, true, false, true]) browsing.phone(1, on);
    expect(browsing.view().pages[0]).toMatchObject({ phone: true, size: { width: 390, height: 844 } });
    expect(await as()).toBe(PHONE);
    const told = (await call('snapshot')).text!;
    expect(told).toContain('The person had page 1 laid out as on a phone.');
    expect(told).toContain('It is laid out at 390 × 844');
    expect(told).not.toContain('usual size');
    browsing.phone(1, false);
    expect(browsing.view().pages[0]).not.toHaveProperty('phone');
    expect((await call('snapshot')).text).toContain('The person put page 1 back to its usual size.');
    expect(await as()).toBe(usual());
    // What the agent does, the person sees.
    await call('size', { width: 768, height: 1024 });
    expect(browsing.view().pages[0]).toMatchObject({ phone: true, size: { width: 768, height: 1024 } });
  }, atLeast(30_000));

  it('on a page of the person\'s own: laid out so whatever their window\'s room, and in that room again afterwards', async () => {
    const { browser: { browsing }, project } = world();
    writeFileSync(join(project, 'own.html'), SHOP);
    await browsing.visit(pathToFileURL(join(project, 'own.html')).href);
    await until(() => browsing.page(1)!.title === 'Shop' && !browsing.page(1)!.loading);
    browsing.look('window', { width: 640, height: 450, scale: 2 });
    const at = (): Promise<unknown> => browsing.page(1)!.run('innerWidth + "x" + innerHeight');
    expect(await at()).toBe('640x450');
    browsing.phone(1, true);
    expect(await at()).toBe('390x844');
    browsing.look('window', { width: 900, height: 700, scale: 2 });
    expect(await at()).toBe('390x844');
    expect(browsing.view().pages[0]).toMatchObject({ own: true, phone: true });
    browsing.phone(1, false);
    expect(await at()).toBe('900x700');
  }, atLeast(30_000));
});
