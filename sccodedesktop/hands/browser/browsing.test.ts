/** The person beside the agent's pages: which one is in front, its picture, taking the pages over and giving them back. */

import { readdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';

import { afterEach, describe, expect, it, vi } from 'vitest';

import { atLeast, patience } from '../../limits.ts';
import type { BrowserView, BrowsingEvent, Look } from './browsing.ts';
import { VIEW, type Page } from './page.ts';
import { answered, browserWorks, cleanUp, comes, ref, serve, until, world, type World } from './testing.ts';

const works = await browserWorks();
afterEach(cleanUp);
afterEach(() => void vi.restoreAllMocks());

/** What a window is told, kept; it draws each picture at once unless told not to. */
function windowAt(its: World, { draws = true, size = { width: 640, height: 450 } }: { draws?: boolean; size?: Look | undefined } = {}) {
  const { browsing } = its.browser;
  const pictures: Extract<BrowsingEvent, { kind: 'picture' }>[] = [];
  const views: BrowserView[] = [];
  browsing.on((event) => {
    if (event.kind === 'picture') {
      pictures.push(event);
      if (draws) browsing.drawn(event.frame);
    } else views.push(event.view);
  });
  browsing.look('window', size);
  return { browsing, pictures, views };
}
/** Width and height as a JPEG says them. */
function sizeOf(jpeg: string): { width: number; height: number } {
  const bytes = Buffer.from(jpeg, 'base64');
  for (let at = 2; at < bytes.length; at += 2 + bytes.readUInt16BE(at + 2)) {
    const marker = bytes[at + 1]!;
    if (marker >= 0xc0 && marker <= 0xc3) return { height: bytes.readUInt16BE(at + 5), width: bytes.readUInt16BE(at + 7) };
  }
  throw new Error('no size in it');
}
const pause = (ms: number): Promise<void> => new Promise((done) => setTimeout(done, ms));
/** Until none has come for a second; how many there are then. More than `most` is known at once. */
async function settled(pictures: readonly unknown[], most: number): Promise<number> {
  for (let had = -1; had !== pictures.length && pictures.length <= most; await pause(1000)) had = pictures.length;
  return pictures.length;
}
/** The places the page took a press at, once there are `count`: it takes a moment on a busy computer, and one that is lost never comes. */
async function taken(page: Page, count: number): Promise<unknown> {
  let at: unknown;
  for (const last = Date.now() + 8000; ; await pause(50)) {
    at = await page.run('at');
    if ((Array.isArray(at) && at.length >= count) || Date.now() > last) return at;
  }
}

const MOVING = '<title>Moving</title><style>@keyframes m{to{transform:translateX(900px)}}div{width:80px;height:80px;background:#36c;animation:m 1s linear infinite alternate}</style><div></div>';

describe.skipIf(!works)('which page is in front', () => {
  it('follows the page the agent works on, not at once from one just worked on; asked for by the agent, it says when it comes', async () => {
    const its = world();
    const base = await serve({ '/a': '<title>A</title>', '/b': '<title>B</title>' });
    // Page 1 is in front from when it begins to open, which a busy computer takes seconds for.
    const from = Date.now();
    await its.call('open', { url: `${base}/a` });
    expect(its.browser.browsing.front).toBe(1);
    await its.call('open', { url: `${base}/b` });
    const front = its.browser.browsing.front;
    const shown = await its.call('show', { page: 2 });
    // (On a busy computer the four seconds may be over by now.)
    if (Date.now() - from < 2500) {
      expect(front).toBe(1);
      expect(shown.text).toMatch(/^Page 2 comes to the front in about [1-4] s: page 1 was just used\. No window shows it here\.$/);
    }
    expect(await until(() => its.browser.browsing.front === 2, patience(25_000, 6000))).toBe(true);
    expect((await its.call('show')).text).toMatch(/^Page 2 is in front\./);
  }, atLeast(30_000));

  it('a page the person keeps is not left; they see which one was asked for, and letting go brings it', async () => {
    const its = world();
    const base = await serve({ '/a': '<title>A</title>', '/b': '<title>B</title>' });
    await its.call('open', { url: `${base}/a` });
    const { browsing } = windowAt(its);
    browsing.pin(true);
    await its.call('open', { url: `${base}/b` });
    expect((await its.call('show', { page: 2 })).text).toBe('The person keeps page 1 in front; they see that you ask for page 2.');
    expect(browsing.view()).toMatchObject({ front: 1, pinned: true, asked: 2 });
    browsing.pin(false);
    expect(await until(() => browsing.front === 2, patience(25_000, 6000))).toBe(true);
    expect(browsing.view().asked).toBeUndefined();
  }, atLeast(30_000));
});

describe.skipIf(!works)('a page nobody looks at', () => {
  // It counts the frames it is drawn in, and can open the same in a small window of its own.
  const BUSY = '<title>Busy</title><body style="margin:0"><button style="width:200px;height:100px" onclick="window.open(window.URL.createObjectURL(new Blob([document.documentElement.outerHTML], { type: \'text/html\' })), \'small\', \'width=400,height=300\')">More</button><script>frames = 0; const draw = () => { document.title = `Busy ${++frames}`; requestAnimationFrame(draw); }; draw()</script>';

  it('is not drawn, the last one opened neither, nor one in a window of its own; looked at, it goes on', async () => {
    const its = world();
    await answered(its, { 'site.test/': BUSY });
    const { text } = await its.call('open', { url: 'https://site.test/', page: 1 });
    await its.call('click', { ref: ref(text, 'button "More"') });
    const { browsing } = its.browser;
    expect(await until(() => browsing.size === 2)).toBe(true);
    await its.call('open', { url: `data:text/html,${encodeURIComponent(BUSY)}` });
    const { pictures } = windowAt(its);
    const count = (page: number): Promise<number> => browsing.page(page)!.run('frames') as Promise<number>;
    const drawn = async (page: number): Promise<number> => {
      const before = await count(page);
      await pause(500);
      return (await count(page)) - before;
    };
    for (const page of [1, 2, 3]) {
      browsing.choose(page);
      expect(await until(() => pictures.some((picture) => picture.page === page))).toBe(true);
      expect(await drawn(page)).toBeGreaterThan(5);
    }
    // A minute later, and nobody looks.
    const { now } = Date;
    vi.spyOn(Date, 'now').mockImplementation(() => now() + 60_000);
    browsing.unwatched();
    await pause(300);
    expect(await Promise.all([1, 2, 3].map(drawn))).toEqual([0, 0, 0]);
    // One more comes and goes: none of them takes its place in front of the browser.
    await its.call('open', { url: 'data:text/html,<title>Short</title>' });
    browsing.close(4);
    await pause(300);
    expect(await Promise.all([1, 2, 3].map(drawn))).toEqual([0, 0, 0]);
  }, atLeast(30_000));
});

describe.skipIf(!works)('a page opened by a page', () => {
  // What it opens is made in the page itself, so no server is needed.
  const FIRST = '<title>First</title><body style="margin:0"><a target=_blank style="position:absolute;left:0;top:0;width:200px;height:100px">New</a><script>document.querySelector("a").href = URL.createObjectURL(new Blob(["<title>New</title><h1>Opened</h1>"], { type: "text/html" }))</script>';
  const press = (page: Page): void => {
    page.mouse({ type: 'down', x: 60, y: 50, button: 'left', buttons: 1, count: 1 });
    page.mouse({ type: 'up', x: 60, y: 50, button: 'left', count: 1 });
  };

  it('is in front at once where the agent opened it, and is seen for a while though the agent goes on where it was', async () => {
    const its = world();
    await answered(its, { 'site.test/': FIRST });
    const { text } = await its.call('open', { url: 'https://site.test/', page: 1 });
    const { browsing } = windowAt(its);
    await its.call('click', { ref: ref(text, 'link "New"') });
    expect(browsing.front).toBe(2);
    await its.call('snapshot', { page: 1 });
    expect(browsing.front).toBe(2);
    expect(await until(() => browsing.front === 1, patience(25_000, 6000))).toBe(true);
  }, atLeast(30_000));

  it('is in front at once where the person opened it, with the pages in their hands and with that page kept', async () => {
    const its = world();
    await answered(its, { 'site.test/': FIRST });
    await its.call('open', { url: 'https://site.test/', page: 1 });
    const { browsing } = windowAt(its, { size: { width: 1280, height: 720 } });
    browsing.take();
    press(browsing.inHand(1)!);
    // How soon it comes is what is checked here, so no longer is given on any computer.
    expect(await until(() => browsing.front === 2, 1500)).toBe(true);
    expect(browsing.held).toBe(true);
    browsing.choose(1);
    browsing.pin(true);
    press(browsing.inHand(1)!);
    expect(await until(() => browsing.front === 3, 1500)).toBe(true);
  }, atLeast(30_000));
});

describe.skipIf(!works)('its picture', () => {
  it('comes at the size it is looked at, only while someone looks, and the next only once the last is drawn', async () => {
    const its = world();
    const base = await serve({ '/': MOVING });
    await its.call('open', { url: base });
    const { browsing, pictures } = windowAt(its, { draws: false });
    expect(await until(() => pictures.length > 0)).toBe(true);
    // Undrawn, the browser sends no more than the few it may have under way, however slowly those come.
    const piled = await settled(pictures, 3);
    expect(piled).toBeLessThanOrEqual(3);
    await pause(600);
    expect(pictures.length).toBe(piled);
    expect(sizeOf(pictures[0]!.jpeg)).toEqual({ width: 640, height: (640 * VIEW.height) / VIEW.width });
    browsing.drawn(pictures.at(-1)!.frame);
    expect(await until(() => pictures.length > piled)).toBe(true);

    browsing.look('window', undefined);
    const seen = await settled(pictures, piled + 3);
    // Drawn, the last one lets no other come: no one looks.
    browsing.drawn(pictures.at(-1)!.frame);
    await pause(1000);
    expect(pictures.length).toBe(seen);
  }, atLeast(30_000));

  it('a new name that changes nothing drawn is known all the same, once the page goes on from its question', async () => {
    const its = world();
    await its.call('open', { url: 'data:text/html,<title>Asks</title><h1>Still</h1>' });
    const { browsing } = windowAt(its);
    expect(await until(() => browsing.view().pages[0]?.title === 'Asks')).toBe(true);
    // What its first pictures had asked is over.
    await pause(2000);
    const page = browsing.page(1)!;
    void page.run('void (document.title = confirm("Go on?") ? "Went on" : "Stayed")').catch(() => {});
    expect(await until(() => page.dialog !== undefined)).toBe(true);
    await page.answer(true);
    expect(await until(() => browsing.view().pages[0]?.title === 'Went on')).toBe(true);
  }, atLeast(30_000));

  it('at most a dozen a second while the agent works; the page that comes to the front is the one shown', async () => {
    const its = world();
    const base = await serve({ '/': MOVING, '/still': '<title>Still</title><h1>Still</h1>' });
    await its.call('open', { url: base });
    const { browsing, pictures } = windowAt(its);
    await until(() => pictures.length > 0);
    const from = pictures.length;
    await pause(2000);
    const rate = (pictures.length - from) / 2;
    expect(rate).toBeGreaterThan(3);
    expect(rate).toBeLessThanOrEqual(14.5);
    await its.call('open', { url: `${base}/still` });
    browsing.choose(2);
    expect(await until(() => pictures.at(-1)?.page === 2)).toBe(true);
    // A page that does not move sends nothing more.
    await pause(500);
    const still = pictures.length;
    await pause(1500);
    expect(pictures.length).toBe(still);
  }, atLeast(30_000));

  it('what stands there once a page has stopped moving is its last state, however many were dropped on the way', async () => {
    const its = world();
    const base = await serve({ '/': '<title>x</title><body style="margin:0;background:#000">' });
    await its.call('open', { url: base });
    const { browsing, pictures } = windowAt(its);
    for (const [turns, colour] of [[40, 'rgb(250,0,0)'], [47, 'rgb(0,250,0)'], [54, 'rgb(0,0,250)']] as const) {
      await browsing.page(1)!.run(`new Promise((done) => { let n = 0; const t = setInterval(() => { n += 1; document.body.style.background = n === ${String(turns)} ? '${colour}' : 'rgb(' + n + ',' + n + ',' + n + ')'; if (n === ${String(turns)}) { clearInterval(t); done(); } }, 7); })`);
      await pause(800);
      const last = `data:image/jpeg;base64,${pictures.at(-1)!.jpeg}`;
      const seen = (await browsing.page(1)!.run(`(async () => { const i = new Image(); i.src = ${JSON.stringify(last)}; await i.decode(); const c = new OffscreenCanvas(1, 1).getContext('2d'); c.drawImage(i, 0, 0); return [...c.getImageData(0, 0, 1, 1).data].slice(0, 3).map((v) => (v > 125 ? 250 : 0)).join(','); })()`)) as string;
      expect(`rgb(${seen})`).toBe(colour);
    }
    const still = pictures.length;
    await pause(1000);
    expect(pictures.length).toBe(still);
  }, atLeast(30_000));

  it('a page that does not move costs next to nothing while it is looked at', async () => {
    const its = world();
    const rows = Array.from({ length: 400 }, (_, n) => `<p>Row ${String(n)} <a href="#">open</a></p>`).join('');
    const base = await serve({ '/': `<title>Long</title>${rows}` });
    await its.call('open', { url: base });
    windowAt(its, { size: { width: 1280, height: 720 } });
    // What a browser does on starting is over.
    await pause(6000);
    // On a busy computer the browser is still at something else at times: what it costs is the least of a few looks.
    let share = 1;
    for (let look = 0; look < 4 && share >= 0.05; look += 1) {
      const before = await its.browser.browsing.spent();
      await pause(4000);
      share = Math.min(share, ((await its.browser.browsing.spent()) - before) / 4);
    }
    console.info(`the browser, its page still and looked at: ${(share * 100).toFixed(2)}% of a core`);
    expect(share).toBeLessThan(0.05);
  }, atLeast(45_000));
});

/** Where the page took each press; every press changes something on it, so a picture of it is being taken much of the time. */
const PRESSED = '<title>Pressed</title><style>body{margin:0;height:2000px}</style><p id="n" style="position:fixed;left:0;top:0">0</p><script>window.at = []; addEventListener("mousedown", (e) => { at.push(e.clientX + "," + e.clientY); n.textContent = at.length; }, true)</script>';
describe.skipIf(!works)('a page of the person\'s own, on a screen of two points for each of its own', () => {
  const press = (its: World, x: number, y: number): void => {
    const page = its.browser.browsing.inHand(1)!;
    page.mouse({ type: 'move', x, y });
    page.mouse({ type: 'down', x, y, button: 'left', buttons: 1, count: 1 });
    page.mouse({ type: 'up', x, y, button: 'left', count: 1 });
  };
  const size = { width: 500, height: 400, scale: 2 };

  it('takes every press where it was made, while its fine picture is being taken too, scrolled or not', async () => {
    const its = world();
    const base = await serve({ '/': PRESSED });
    const { browsing, pictures } = windowAt(its, { size });
    await browsing.visit(base);
    await until(() => browsing.view().pages[0]?.title === 'Pressed');
    const made: string[] = [];
    for (let n = 0; n < 160; n += 1) {
      if (n === 80) await browsing.page(1)!.run('scrollTo(0, 300)');
      const at = { x: 150 + (n % 7), y: 100 + (n % 5) };
      made.push(`${String(at.x)},${String(at.y)}`);
      press(its, at.x, at.y);
      await pause(11);
    }
    expect(await taken(browsing.page(1)!, made.length)).toEqual(made);
    // What stands there in the end is the page where it is scrolled to, as finely as the screen is, and it stays so:
    // it does not go back and forth between that and a coarser one.
    // The last of what changed may come after a fine picture of what was there before it: at rest is when none came for a while.
    let rested = -1;
    for (const end = Date.now() + 10_000; Date.now() < end && (rested !== pictures.length || sizeOf(pictures.at(-1)!.jpeg).width !== 1000); await pause(1000)) rested = pictures.length;
    expect(sizeOf(pictures.at(-1)!.jpeg)).toEqual({ width: 1000, height: 800 });
    rested = pictures.length;
    await pause(1500);
    expect(pictures.slice(rested).filter((picture) => sizeOf(picture.jpeg).width !== 1000)).toHaveLength(0);
  }, atLeast(30_000));

  it('goes on to another page while its picture is being taken, and stands there at its own size', async () => {
    const its = world();
    const base = await serve({ '/': PRESSED.replace('Pressed', 'One'), '/two': PRESSED.replace('Pressed', 'Two') });
    const { browsing } = windowAt(its, { size });
    await browsing.visit(base);
    const wrong: unknown[] = [];
    for (let n = 0; n < 8; n += 1) {
      const there = n % 2 === 0 ? 'Two' : 'One';
      await pause(300);
      // Something on it changes: its picture is taken anew, and the next page comes meanwhile.
      press(its, 40, 40);
      await pause(20 + n * 4);
      await browsing.visit(`${base}${n % 2 === 0 ? '/two' : ''}`, 1);
      await until(() => browsing.view().pages[0]?.title === there);
      await pause(250);
      press(its, 150, 100);
      const at = await taken(browsing.page(1)!, 1);
      if (JSON.stringify(at) !== '["150,100"]') wrong.push([n, at]);
    }
    expect(wrong).toEqual([]);
  }, atLeast(40_000));
});

/** The page writes how many presses it took; its picture comes after each while it is being shown. */
const COUNTS = (title: string, height = 2000): string => `<title>${title}</title><style>body{margin:0;height:${String(height)}px}</style><p id="n" style="position:fixed;left:0;top:0">0</p><script>let n = 0; addEventListener("mousedown", () => { n += 1; document.querySelector("#n").textContent = n; });</script>`;
describe.skipIf(!works)('a page drawn finely', () => {
  /** A page at rest, looked at on a screen of two points for each of its own; whatever changes on it, no finer picture of it is had. */
  const atRest = async () => {
    const its = world();
    writeFileSync(join(its.project, 'one.html'), `<!doctype html><meta charset="utf-8">${COUNTS('One')}`);
    const url = pathToFileURL(join(its.project, 'one.html')).href;
    const looked = windowAt(its, { size: { width: 500, height: 400, scale: 2 } });
    await looked.browsing.visit(url);
    await until(() => looked.browsing.view().pages[0]?.title === 'One' && looked.pictures.length > 0);
    await pause(1000);
    const page = looked.browsing.page(1)!;
    const fine = vi.spyOn(page, 'fine').mockResolvedValue(undefined);
    const from = looked.pictures.length;
    return { ...looked, url, page, fine, shown: () => looked.pictures.slice(from).map(({ jpeg }) => jpeg) };
  };

  it('a picture of the whole of it is drawn less finely where it would be larger than one may be, and is cut only where the page itself is', async () => {
    const its = world();
    const { browsing } = windowAt(its, { size: { width: 500, height: 400, scale: 2 } });
    // One document that takes its height from its address: while one gives way to the next, the browser refuses a picture.
    writeFileSync(join(its.project, 'tall.html'), '<!doctype html><title>At rest</title><style>html { scrollbar-width: none }</style><body style="margin:0"><div style="background:linear-gradient(red,blue)"></div><script>onhashchange = () => { document.querySelector("div").style.height = `${location.hash.slice(1)}px`; document.title = location.hash; };</script>');
    const url = pathToFileURL(join(its.project, 'tall.html')).href;
    await browsing.visit(url);
    await until(() => browsing.view().pages[0]?.title === 'At rest' && browsing.page(1)!.layout.scale === 2);
    await pause(1000);
    const shot = async (tall: number, whole = true) => {
      await browsing.visit(`${url}#${String(tall)}`, 1);
      await until(() => browsing.view().pages[0]?.title === `#${String(tall)}`);
      const { bytes, cut } = await browsing.page(1)!.shoot('png', whole);
      return { size: [bytes.readUInt32BE(16), bytes.readUInt32BE(20)], cut };
    };
    expect(await shot(2900)).toEqual({ size: [1000, 5800], cut: undefined });
    const { size: [width = 0, height = 0], cut } = await shot(3501);
    expect(cut).toBeUndefined();
    expect(height).toBeLessThanOrEqual(6000);
    expect(height).toBeGreaterThan(5990);
    expect(width).toBe(Math.round((500 * 6000) / 3501));
    expect(await shot(9001)).toEqual({ size: [500, 6000], cut: { to: { width: 500, height: 6000 }, of: { width: 500, height: 9001 } } });
    expect(await shot(9001, false)).toEqual({ size: [1000, 800], cut: undefined });
  }, atLeast(30_000));

  it('a change just as a fine picture is done is seen, with nothing after it', async () => {
    const { browsing, page, pictures, fine } = await atRest();
    fine.mockRestore();
    const own = page.fine.bind(page);
    let done = (): void => {};
    vi.spyOn(page, 'fine').mockImplementation(async () => {
      const jpeg = await own();
      setTimeout(() => done(), 0);
      return jpeg;
    });
    const press = (): void => {
      const hand = browsing.inHand(1)!;
      hand.mouse({ type: 'down', x: 60, y: 60, button: 'left', buttons: 1, count: 1 });
      hand.mouse({ type: 'up', x: 60, y: 60, button: 'left', count: 1 });
    };
    const blind: number[] = [];
    for (let n = 0; n < 4; n += 1) {
      const taken = new Promise<void>((over) => (done = over));
      press();
      await taken;
      const before = pictures.length;
      press();
      if (!(await comes(() => pictures.length > before, 3000))) blind.push(n);
      await pause(700);
    }
    expect(blind).toEqual([]);
  }, atLeast(40_000));

  it('a change by itself is seen as it came where no finer picture of it can be had', async () => {
    const { browsing, page, shown, fine } = await atRest();
    const hand = browsing.inHand(1)!;
    hand.mouse({ type: 'down', x: 60, y: 60, button: 'left', buttons: 1, count: 1 });
    hand.mouse({ type: 'up', x: 60, y: 60, button: 'left', count: 1 });
    expect(await comes(() => shown().length > 0), `asked for finely ${String(fine.mock.calls.length)} times, the page counts ${String(await page.run('document.getElementById("n").textContent'))}`).toBe(true);
  }, 60_000);

  it('one shown already is not shown again, nor an older one after it, nor one of a page that is left or not looked at', async () => {
    const { browsing, url, page, shown, fine } = await atRest();
    const came = (jpeg: string): void => browsing.picture(page, jpeg, () => {});
    // The second comes at once after the first: a page in motion, whose pictures are shown as they come.
    came('first');
    came('second');
    await until(() => fine.mock.calls.length > 1);
    await pause(100);
    expect(shown()).toEqual(['second']);

    let none = (): void => {};
    fine.mockImplementation(() => new Promise((done) => (none = () => done(undefined))));
    came('not looked at');
    browsing.look('window', undefined);
    none();
    await pause(100);
    expect(shown()).not.toContain('not looked at');

    browsing.look('window', { width: 500, height: 400, scale: 2 });
    await pause(500);
    came('left');
    const late = none;
    const { document } = page;
    await browsing.visit(url, 1);
    await until(() => page.document > document);
    late();
    await pause(100);
    expect(shown()).not.toContain('left');
  }, 60_000);
});

describe.skipIf(!works)('a page that goes on to another while someone looks', () => {
  const press = (its: World): void => {
    const page = its.browser.browsing.inHand(1)!;
    page.mouse({ type: 'down', x: 60, y: 60, button: 'left', buttons: 1, count: 1 });
    page.mouse({ type: 'up', x: 60, y: 60, button: 'left', count: 1 });
  };
  /** Whether what changes on the page now is seen. */
  const seen = async (its: World, pictures: readonly unknown[]): Promise<boolean> => {
    await pause(500);
    const before = pictures.length;
    press(its);
    // Asked up to two dozen times in one test, which has to end in time to say when none came.
    return comes(() => pictures.length > before, 5000);
  };

  it('looked at in the moment its first page comes, it is seen', async () => {
    const blind: number[] = [];
    for (let n = 0; n < 3; n += 1) {
      const its = world();
      const base = await serve({ '/': COUNTS('One') });
      await its.browser.browsing.visit(base);
      const { browsing, pictures } = windowAt(its, { size: { width: 500, height: 400 } });
      await until(() => browsing.view().pages[0]?.title === 'One');
      if (!(await seen(its, pictures))) blind.push(n);
      await cleanUp();
    }
    expect(blind).toEqual([]);
  }, 60_000);

  it('the next page is seen as it changes, whenever the one before it was drawn finely', async () => {
    const its = world();
    const base = await serve({ '/': COUNTS('One'), '/two': COUNTS('Two', 100) });
    const { browsing, pictures } = windowAt(its, { size: { width: 500, height: 400, scale: 2 } });
    await browsing.visit(base);
    // What came of it, and when: a plain picture from the browser, a fine one asked for.
    let told: string[] = [];
    let from = 0;
    const tell = (what: string): void => void told.push(`${String(Math.round(performance.now() - from))} ms ${what}`);
    const page = browsing.page(1)!;
    const [picture, fine] = [browsing.picture.bind(browsing), page.fine.bind(page)];
    vi.spyOn(browsing, 'picture').mockImplementation((...given) => {
      tell('plain');
      picture(...given);
    });
    vi.spyOn(page, 'fine').mockImplementation(async () => {
      tell('fine asked for');
      const jpeg = await fine();
      tell(jpeg === undefined ? 'no fine one' : 'fine');
      return jpeg;
    });
    const blind: string[] = [];
    for (let n = 0; n < 24; n += 1) {
      const there = n % 2 === 0 ? 'Two' : 'One';
      [told, from] = [[], performance.now()];
      // It moves, and is drawn finely once it rests: the next page comes about then.
      for (let k = 0; k < 3; k += 1) {
        browsing.inHand(1)!.mouse({ type: 'wheel', x: 200, y: 200, dx: 0, dy: 120 });
        await pause(16);
      }
      await pause(200 + (n % 8) * 40);
      await browsing.visit(`${base}${n % 2 === 0 ? '/two' : ''}`, 1);
      await until(() => browsing.view().pages[0]?.title === there);
      tell('there; pressed 500 ms later');
      if (!(await seen(its, pictures))) {
        // Whether the press never came to the page, its picture not from the browser, or not to the window.
        blind.push(`${String(n)}: the page counts ${String(await page.run('document.getElementById("n").textContent'))}; ${told.join(', ')}`);
        browsing.look('window', undefined);
        browsing.look('window', { width: 500, height: 400, scale: 2 });
      }
    }
    expect(blind).toEqual([]);
  }, 90_000);
});

const FORM = `<title>Sign in</title><label>Name <input id="n"></label><label>Password <input id="p" type="password"></label>
<label>City <select id="c"><option>Taipei</option><option>Tainan</option><option disabled>Mars</option></select></label>
<button onclick="out.textContent = 'hello ' + n.value.length">Go</button><p id="out"></p>`;
/** The middle of an element, for the person's own mouse. */
const middle = async (its: World, selector: string): Promise<{ x: number; y: number }> => ((await its.call('eval', { js: `(() => { const b = document.querySelector(${JSON.stringify(selector)}).getBoundingClientRect(); return { x: b.x + b.width / 2, y: b.y + b.height / 2 }; })()` })) as { data?: unknown }).data as { x: number; y: number };

describe.skipIf(!works)('the pages in the person\'s hands', () => {
  it('their mouse, keys, input method and paste reach the page; none of what they put in is told, only that they did', async () => {
    const its = world();
    const base = await serve({ '/': FORM });
    await its.call('open', { url: base });
    const [name, secret, city] = [await middle(its, '#n'), await middle(its, '#p'), await middle(its, '#c')];
    const { browsing, views } = windowAt(its);
    // Not in their hands: nothing they do goes through.
    expect(browsing.inHand(1)).toBeUndefined();
    browsing.take();
    const page = browsing.inHand(1)!;
    const click = (at: { x: number; y: number }): void => {
      page.mouse({ type: 'move', ...at });
      page.mouse({ type: 'down', ...at, button: 'left', buttons: 1, count: 1 });
      page.mouse({ type: 'up', ...at, button: 'left', count: 1 });
    };
    expect(await page.cursor(name.x, name.y)).toBe('text');
    click(name);
    page.key({ type: 'down', key: 'a', code: 'KeyA', keyCode: 65, text: 'a' });
    page.key({ type: 'up', key: 'a', code: 'KeyA', keyCode: 65 });
    page.compose('wang');
    page.compose('王');
    page.insert('王小明');
    await page.paste(' 貼上');
    page.key({ type: 'down', key: 'a', code: 'KeyA', keyCode: 65, modifiers: 4, commands: ['selectAll'] });
    expect(await page.selected()).toBe('a王小明 貼上');
    click(secret);
    page.insert('hunter2-秘密');
    // A password is not given out to be copied.
    page.key({ type: 'down', key: 'a', code: 'KeyA', keyCode: 65, modifiers: 4, commands: ['selectAll'] });
    expect(await page.selected()).toBe('');
    // The choices of a select are drawn by the window: the system's own menu is not in the picture.
    const choices = await browsing.choices(1, city.x, city.y);
    expect(choices?.options).toEqual([{ text: 'Taipei', chosen: true, off: false }, { text: 'Tainan', chosen: false, off: false }, { text: 'Mars', chosen: false, off: true }]);
    await page.choose(1);
    browsing.giveBack();

    const read = await its.call('snapshot');
    expect(read.text).toMatch(/^The person used the browser themselves for \d+ s and gave it back\. Page 1, in front of them, is at http/);
    expect(read.text).toContain('textbox "Name" value=(typed by the person)');
    expect(read.text).toContain('value=(hidden)');
    expect(read.text).toContain('Tainan');
    await until(() => views.at(-1)?.held === undefined);
    for (const word of ['王小明', 'hunter2', '貼上']) expect(JSON.stringify([read, views])).not.toContain(word);
  }, atLeast(30_000));

  it('copying and cutting ask the page first; what cannot be had is not taken away', async () => {
    const its = world();
    await answered(its, {
      'edit.test/': `<title>Edit</title><style>*{margin:0}body>*{position:absolute;left:0;width:300px;height:40px}</style>
<textarea id="plain" style="top:0">abcdef</textarea><div id="drawn" tabindex="0" style="top:50px"></div><p id="shown" style="top:100px">words to read</p>
<iframe src="http://frame.test/" style="top:150px;height:60px"></iframe>
<script>
  // The second draws its own words, and answers for them; the one frame says what is in it.
  var words = 'drawn here', heard = [], inside = 'nothing yet';
  for (const type of ['copy', 'cut', 'keydown']) addEventListener(type, (event) => heard.push(event.key ?? type), true);
  for (const type of ['copy', 'cut']) drawn.addEventListener(type, (event) => { event.clipboardData.setData('text/plain', words); if (type === 'cut') words = ''; event.preventDefault(); });
  shown.addEventListener('copy', (event) => event.preventDefault());
  addEventListener('message', (event) => { inside = event.data; });
</script>`,
      'frame.test/': `<style>*{margin:0}</style><textarea id="t">of another site</textarea><script>t.oninput = () => parent.postMessage(t.value, '*')</script>`,
    });
    await its.call('open', { url: 'http://edit.test/', page: 1 });
    const { browsing } = windowAt(its);
    browsing.take();
    const page = browsing.inHand(1)!;
    const press = (y: number, count = 1): void => {
      page.mouse({ type: 'down', x: 20, y, button: 'left', buttons: 1, count });
      page.mouse({ type: 'up', x: 20, y, button: 'left', count });
    };
    const all = (): void => page.key({ type: 'down', key: 'a', code: 'KeyA', keyCode: 65, modifiers: 4, commands: ['selectAll'] });
    const heard = async (): Promise<unknown> => page.run('heard.splice(0)');
    press(10);
    await page.selected();
    await page.run('plain.setSelectionRange(0, 0)');
    // Nothing is selected: nothing is cut.
    expect([await page.cut(), await page.run('plain.value')]).toEqual(['', 'abcdef']);
    all();
    expect(await page.selected()).toBe('abcdef');
    const cut = page.cut();
    page.insert('Z');
    expect([await cut, await page.selected(), await page.run('plain.value')]).toEqual(['abcdef', '', 'Z']);
    press(60);
    await page.selected();
    await heard();
    expect([await page.selected(), await page.run('words'), await page.cut(), await page.run('words'), await heard()]).toEqual(['drawn here', 'drawn here', 'drawn here', '', ['copy', 'cut']]);
    // Words that stand in no field: copied, also where the page would rather have them left, and nothing is pressed on the page for them.
    press(110, 1);
    press(110, 2);
    expect(await page.selected()).toMatch(/^words\s?$/);
    await heard();
    expect([await page.cut(), await heard()]).toEqual([expect.stringMatching(/^words/), ['cut']]);
    // A frame of another site runs apart: the press is there a moment after, and one that comes just as the frame is put in its place is lost. Pressed again then.
    const marked = (): Promise<string> => (press(160), all(), page.selected());
    for (const last = Date.now() + 8000; (await marked()) !== 'of another site' && Date.now() < last; ) await pause(50);
    expect(await page.cut()).toBe('of another site');
    for (const last = Date.now() + 8000; (await page.run('inside')) !== '' && Date.now() < last; ) await pause(50);
    expect([await page.run('inside'), await page.run(`heard.includes('Delete')`)]).toEqual(['', false]);
  }, 60_000);

  it('what the agent asks for waits; given back in time, a click is not done but the page is shown, and a reading goes on', async () => {
    const its = world();
    const base = await serve({ '/': '<title>Count</title><button onclick="out.textContent = 1 + Number(out.textContent)">Add</button><p id="out">0</p>' });
    const page = await its.call('open', { url: base });
    // Without a page there is nothing to take over.
    expect(page.ok, page.text).toBe(true);
    const { browsing } = windowAt(its);
    browsing.take();
    let said: string | undefined;
    const click = its.call('click', { ref: ref(page.text, 'button "Add"') }).then((result) => ((said = result.text ?? ''), result));
    const waits = await comes(() => browsing.view().held?.waiting === true);
    const read = its.call('snapshot');
    await pause(100);
    expect([waits, said]).toEqual([true, undefined]);
    browsing.giveBack();
    expect(await click).toMatchObject({ ok: false, text: expect.stringMatching(/^Not done: the page may have changed since it was asked\. The person used the browser themselves for \d+ s and gave it back\. Page 1, in front of them, is at .+\n[^]*\n0\n/) as unknown });
    expect(await read).toMatchObject({ ok: true, text: expect.stringMatching(/^The person used the browser/) as unknown });
    expect((await its.call('click', { ref: ref(page.text, 'button "Add"') })).text).toMatch(/\n1\n/);
  }, atLeast(30_000));

  it('kept longer, it is turned away with the fact, and the agent is told and woken when they give it back', async () => {
    const told: [string, boolean][] = [];
    const its = world({ patience: 300, tell: (words, wake) => told.push([words, wake]) });
    const base = await serve({ '/': '<title>x</title><button>Add</button>', '/account': '<title>Account</title>' });
    const page = await its.call('open', { url: base });
    const { browsing } = windowAt(its);
    browsing.take();
    expect(await its.call('click', { ref: ref(page.text, 'button "Add"') })).toMatchObject({ ok: false, text: 'Not done: the person has the browser in their own hands (for 0 s so far), and nothing else is done or read in it meanwhile. You are told when they give it back.' });
    // They go somewhere themselves.
    await browsing.visit(`${base}/account`, 1);
    await until(() => browsing.view().pages[0]?.title === 'Account');
    browsing.giveBack();
    expect(told.map(([words, wake]) => [words.replace(/for \d+ s/, 'for 1 s'), wake])).toEqual([[`The person used the browser themselves for 1 s and gave it back. Page 1, in front of them, is at ${base}/account`, true]]);
    // Nobody waited: told all the same, without a turn of its own.
    browsing.take();
    browsing.giveBack();
    expect(told[1]?.[1]).toBe(false);
  }, atLeast(30_000));

  it('a stopped call stops waiting; a notice that came meanwhile is theirs to read, and closed when they give it back', async () => {
    const its = world();
    const base = await serve({ '/': '<title>x</title><button onclick="setTimeout(() => alert(\'Saved\'), 0)">Save</button>' });
    await its.call('open', { url: base });
    const save = await middle(its, 'button');
    const { browsing } = windowAt(its);
    browsing.take();
    const stop = new AbortController();
    const waits = its.call('snapshot', {}, stop.signal);
    stop.abort();
    expect(await waits).toMatchObject({ ok: false, text: 'Not done: stopped.' });
    const page = browsing.inHand(1)!;
    page.mouse({ type: 'down', ...save, button: 'left', buttons: 1, count: 1 });
    page.mouse({ type: 'up', ...save, button: 'left', count: 1 });
    expect(await until(() => browsing.view().pages[0]?.dialog?.message === 'Saved')).toBe(true);
    browsing.giveBack();
    expect(await until(() => browsing.view().pages[0]?.dialog === undefined)).toBe(true);
    expect((await its.call('snapshot')).ok).toBe(true);
  }, atLeast(30_000));

  it('a page of theirs that fails stays, to be tried again; what they open is told apart from the agent\'s', async () => {
    const its = world();
    const { browsing } = windowAt(its);
    await browsing.visit('http://127.0.0.1:1/');
    expect(browsing.view().pages).toMatchObject([{ page: 1, by: 'person', state: 'failed', url: 'http://127.0.0.1:1/', error: 'net::ERR_UNSAFE_PORT' }]);
    expect((await its.call('pages')).text).toContain('1. http://127.0.0.1:1/ (opened by the person; in front of the person; not shown: net::ERR_UNSAFE_PORT)');
    expect(await its.call('close', { page: 1 })).toMatchObject({ ok: false, text: 'Page 1 was opened by the person; it is theirs to close.' });
    await expect(browsing.visit('two words')).rejects.toThrow('not an address');
    browsing.dismiss(1);
    expect(browsing.view().pages).toEqual([]);
  }, atLeast(30_000));
});

describe.skipIf(!works)('a page of the person\'s own', () => {
  it('is laid out in the room its window has and drawn as finely as the screen is; an agent that works on it gets the size it knows', async () => {
    const its = world();
    const base = await serve({ '/': '<title>Mine</title><p>text</p>' });
    const { browsing, pictures } = windowAt(its, { size: { width: 520, height: 640, scale: 2 } });
    await browsing.visit(base);
    expect(browsing.view().pages[0]!.size).toEqual({ width: 520, height: 640 });
    expect(await until(() => pictures.length > 0 && sizeOf(pictures.at(-1)!.jpeg).width === 1040)).toBe(true);
    expect(await browsing.page(1)!.run('innerWidth + "x" + innerHeight + "@" + devicePixelRatio')).toBe('520x640@2');
    browsing.look('window', { width: 700, height: 500, scale: 1 });
    expect(browsing.view().pages[0]!.size).toEqual({ width: 700, height: 500 });
    await its.call('snapshot', { page: 1 });
    expect(browsing.view().pages[0]!.size).toEqual({ width: 1280, height: 720 });
  }, atLeast(30_000));

  it('is used without taking the pages over; an agent\'s is not, while it works there', async () => {
    const its = world();
    const base = await serve({ '/mine': '<title>Mine</title><button onclick="document.title=\'pressed\'" style="position:fixed;left:0;top:0;width:200px;height:200px">b</button>', '/its': '<title>Its</title>' });
    const { browsing } = windowAt(its);
    await browsing.visit(`${base}/mine`);
    await browsing.page(1)!.settle();
    const page = browsing.inHand(1)!;
    page.mouse({ type: 'down', x: 50, y: 50, button: 'left', buttons: 1 });
    page.mouse({ type: 'up', x: 50, y: 50, button: 'left' });
    expect(await until(() => page.title === 'pressed')).toBe(true);
    expect(browsing.held).toBe(false);
    await its.call('open', { url: `${base}/its` });
    expect(browsing.inHand(2)).toBeUndefined();
    browsing.take();
    expect(browsing.inHand(2)?.number).toBe(2);
  }, atLeast(30_000));

  it('what an agent asks of it comes after the person\'s hands, and it is told that they were there', async () => {
    const its = world({ patience: 1200 });
    const base = await serve({ '/': '<title>Mine</title><button>go</button>' });
    const { browsing } = windowAt(its);
    await browsing.visit(base);
    const read = await its.call('snapshot', { page: 1 });
    // (Its own turn there is over once it has not worked on it for a while: here the hands are said to be there.)
    browsing.take();
    browsing.inHand(1);
    browsing.giveBack();
    const from = Date.now();
    await its.call('click', { page: 1, ref: ref(read.text, 'go') });
    expect(Date.now() - from).toBeGreaterThan(1000);
  }, atLeast(30_000));

  it('words that are no address are looked for where the window says; a file\'s name and a number are words', async () => {
    const its = world();
    const base = await serve({ '/look': '<title>Found</title>' });
    const { browsing } = windowAt(its);
    const search = `${base}/look?q=%s`;
    for (const [words, asked] of [['two words $& 二', 'two%20words%20%24%26%20%E4%BA%8C'], ['node.js', 'node.js'], ['3.14', '3.14'], ['http', 'http']] as const) {
      await browsing.visit(words, browsing.front, search);
      expect(await until(() => browsing.view().pages[0]!.url === `${base}/look?q=${asked}`), words).toBe(true);
    }
    await browsing.visit(`${base.replace('http://', '')}/look`, 1, search);
    expect(await until(() => browsing.view().pages[0]!.url === `${base}/look`)).toBe(true);
    await expect(browsing.visit('  ', undefined, search)).rejects.toThrow('not an address');
  }, atLeast(30_000));
});

describe.skipIf(!works)('what the person does to an agent\'s page without taking it over', () => {
  it('is told to that agent with its next result', async () => {
    const its = world();
    const base = await serve({ '/': '<title>One</title>', '/two': '<title>Two</title>', '/three': '<title>Three</title>' });
    await its.call('open', { url: base });
    const { browsing } = windowAt(its);
    await its.call('open', { url: `${base}/two`, page: 1 });
    await browsing.steer(1, 'back');
    expect(await until(() => browsing.view().pages[0]?.title === 'One')).toBe(true);
    expect((await its.call('snapshot')).text).toMatch(/^The person went back on page 1\.\n[^]*Title: One/);
    await browsing.visit(`${base}/three`, 1);
    await its.call('open', { url: base });
    browsing.dismissAgents();
    expect((await its.call('pages')).text).toBe('The person closed page 1.\nThe person closed page 2.\nNo page is open.');
  }, atLeast(30_000));
});

describe.skipIf(!works)('signed in', () => {
  it('stays so when the browser is started again; cleared, it is gone, and pages open then are said to be', async () => {
    const seen: string[] = [];
    const base = await serve({
      '/': (request, response) => {
        seen.push(request.headers.cookie ?? '');
        response.setHeader('set-cookie', 'who=me; Max-Age=86400');
        response.setHeader('content-type', 'text/html');
        response.end('<title>In</title><h1>In</h1>');
      },
    });
    const first = world();
    await first.call('open', { url: base });
    await first.browser.close();
    const again = world({ root: first.root });
    await again.call('open', { url: base });
    expect(seen).toEqual(['', 'who=me']);

    const { browsing } = windowAt(again);
    await browsing.clear();
    expect(readdirSync(again.profile)).toEqual([]);
    expect((await again.call('open', { url: base })).text).toContain('The pages (1) are gone: the person cleared the browser’s sign-ins and data.');
    expect(seen).toEqual(['', 'who=me', '']);
  }, atLeast(30_000));
});
