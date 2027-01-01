/** Pages loaded from files of this computer, and the files changed since: when they are loaded again, and when they stay as they are. */

import { renameSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';

import { afterEach, describe, expect, it } from 'vitest';

import { atLeast } from '../../limits.ts';
import type { Page } from './page.ts';
import { browserWorks, cleanUp, ref, until, world, type World } from './testing.ts';

const works = await browserWorks();
afterEach(cleanUp);

const pause = (ms: number): Promise<void> => new Promise((done) => setTimeout(done, ms));
const SHOP = (words: string): string => `<!doctype html><title>${words}</title><link rel="stylesheet" href="shop.css"><h1>${words}</h1><p style="height:4000px"></p><input aria-label="Name"><button>Buy</button>`;

/** A page of the project, opened by the agent in a turn that is over, or by the person. */
async function shop(by: 'agent' | 'person' = 'agent'): Promise<World & { readonly page: Page; readonly text: string; readonly write: (name: string, text: string) => void; readonly address: string; readonly loads: () => number; readonly settled: () => Promise<void> }> {
  const its = world();
  const write = (name: string, text: string): void => writeFileSync(join(its.project, name), text);
  write('shop.html', SHOP('Lamps'));
  write('shop.css', 'h1 { color: rgb(1, 1, 1) }');
  const address = pathToFileURL(join(its.project, 'shop.html')).href;
  const { browsing } = its.browser;
  let text = '';
  if (by === 'agent') {
    its.browser.turn(true);
    text = (await its.call('open', { url: address })).text!;
    its.browser.turn(false);
  } else await browsing.visit(address);
  const page = browsing.page(1)!;
  await until(() => !page.loading && page.title === 'Lamps');
  /** Whatever was going to happen has. */
  const settled = async (): Promise<void> => {
    await pause(250);
    await until(() => !page.loading);
    await pause(50);
  };
  return { ...its, page, text, write, address, loads: () => page.document, settled };
}

describe.skipIf(!works)('a page whose files have changed', () => {
  it('is loaded again once the turn is over, where it was scrolled to; not while it runs, and not when nothing changed', async () => {
    const { browser, page, write, loads, settled } = await shop();
    await page.run('scrollTo(0, 900)');
    const first = loads();
    browser.turn(true);
    browser.turn(false);
    await settled();
    expect(loads()).toBe(first);

    browser.turn(true);
    write('shop.html', SHOP('Chairs'));
    browser.browsing.filesMoved();
    await settled();
    expect([loads(), page.title]).toEqual([first, 'Lamps']);
    browser.turn(false);
    await until(() => page.title === 'Chairs');
    await settled();
    expect([loads(), await page.run('scrollY')]).toEqual([first + 1, 900]);

    // What it is drawn with counts as the page does.
    browser.turn(true);
    write('shop.css', 'h1 { color: rgb(9, 9, 9) }');
    browser.turn(false);
    await until(() => loads() === first + 2);
    await settled();
    expect(await page.run('getComputedStyle(document.querySelector("h1")).color')).toBe('rgb(9, 9, 9)');
  }, atLeast(30_000));

  it('the agent is told, and a number it had from before is not taken for another thing', async () => {
    const { browser, call, page, text, write } = await shop();
    const buy = ref(text, 'button "Buy"');
    browser.turn(true);
    write('shop.html', SHOP('Chairs').replace('<button>Buy</button>', '<button>Sell</button>'));
    browser.turn(false);
    await until(() => page.title === 'Chairs');
    browser.turn(true);
    expect(await call('click', { ref: buy })).toEqual({ ok: false, text: `There is no ${buy} on page 1 now; browser.snapshot gives the numbers as they are.` });
    const read = (await call('snapshot')).text!;
    expect(read).toContain('Page 1 was loaded again: its files had changed.');
    expect(ref(read, 'button "Sell"')).not.toBe(buy);
    expect((await call('snapshot')).text).not.toContain('loaded again');
  }, atLeast(30_000));

  it('the agent that goes on at once waits for the page as it is now', async () => {
    const { browser, call, write } = await shop();
    browser.turn(true);
    write('shop.html', SHOP('Chairs'));
    browser.turn(false);
    browser.turn(true);
    expect((await call('snapshot')).text).toContain('Title: Chairs');
  }, atLeast(30_000));

  it('files put back and forth quickly: it ends with what stands there last', async () => {
    const { browser, page, write, settled } = await shop();
    for (const words of ['Chairs', 'Lamps', 'Chairs', 'Tables', 'Beds']) {
      write('shop.html', SHOP(words));
      browser.browsing.filesMoved();
      await pause(30);
    }
    await until(() => page.title === 'Beds');
    await settled();
    expect(page.title).toBe('Beds');
  }, atLeast(30_000));

  it('is looked at when a window begins to show it, and not again while it does', async () => {
    const { browser: { browsing }, page, write, loads, settled } = await shop('person');
    browsing.look('window', { width: 640, height: 450 });
    await settled();
    browsing.look('window', undefined);
    write('shop.html', SHOP('Chairs'));
    await settled();
    expect(page.title).toBe('Lamps');
    browsing.look('window', { width: 640, height: 450 });
    await until(() => page.title === 'Chairs');
    await settled();
    const now = loads();
    browsing.look('window', { width: 700, height: 450 });
    await settled();
    expect(loads()).toBe(now);
  }, atLeast(30_000));

  it('stays while the person has the pages, and is loaded again when they give them back', async () => {
    const { browser: { browsing }, page, write, settled } = await shop();
    browsing.take();
    write('shop.html', SHOP('Chairs'));
    browsing.filesMoved();
    await settled();
    expect(page.title).toBe('Lamps');
    browsing.giveBack();
    await until(() => page.title === 'Chairs');
  }, atLeast(30_000));

  it('stays with what the person put in on it, and says so; what an agent tried there is not kept', async () => {
    const { browser: { browsing }, call, page, text, write, loads, settled } = await shop();
    await call('type', { ref: ref(text, 'textbox "Name"'), text: 'Test' });
    write('shop.html', SHOP('Chairs'));
    browsing.filesMoved();
    await until(() => page.title === 'Chairs');
    await settled();

    await page.run('document.querySelector("input").focus()');
    // Their hands: the agent's own last act was long ago enough.
    browsing.take();
    browsing.inHand(1)!.insert('Lin');
    await until(async () => (await page.run('document.querySelector("input").value')) === 'Lin');
    browsing.giveBack();
    const before = loads();
    write('shop.html', SHOP('Tables'));
    browsing.filesMoved();
    await until(() => browsing.view().pages[0]!.behind === 'entered');
    expect([loads(), await page.run('document.querySelector("input").value')]).toEqual([before, 'Lin']);
    // By their own hand it is loaded, and what was said of it is over.
    await browsing.steer(1, 'reload');
    await until(() => page.title === 'Tables');
    expect(browsing.view().pages[0]!.behind).toBeUndefined();
  }, atLeast(30_000));

  it('a page that asks not to be left is not, and no question of it is put to anyone', async () => {
    const { browser: { browsing }, page, write, loads } = await shop();
    await page.run('onbeforeunload = (event) => event.preventDefault()');
    const before = loads();
    write('shop.html', SHOP('Chairs'));
    browsing.filesMoved();
    await until(() => browsing.view().pages[0]!.behind === 'entered');
    expect([loads(), page.title, page.dialog, page.loading]).toEqual([before, 'Lamps', undefined, false]);
  }, atLeast(30_000));

  it('whose file is gone stays as it was shown, and says so; there again, it is loaded', async () => {
    const { browser: { browsing }, page, project, write, loads, settled } = await shop();
    const before = loads();
    const [file, away] = [join(project, 'shop.html'), join(project, 'away.html')];
    renameSync(file, away);
    browsing.filesMoved();
    await until(() => browsing.view().pages[0]!.behind === 'gone');
    await settled();
    expect([loads(), page.error, page.title]).toEqual([before, undefined, 'Lamps']);
    // As it was: nothing to load, and nothing to say.
    renameSync(away, file);
    browsing.filesMoved();
    await until(() => browsing.view().pages[0]!.behind === undefined);
    expect(loads()).toBe(before);
    rmSync(file);
    browsing.filesMoved();
    await until(() => browsing.view().pages[0]!.behind === 'gone');
    write('shop.html', SHOP('Chairs'));
    browsing.filesMoved();
    await until(() => page.title === 'Chairs');
    expect(browsing.view().pages[0]!.behind).toBeUndefined();
  }, atLeast(30_000));

  it('that could not be shown, its file not being there, is shown once it is', async () => {
    const { browser: { browsing }, page, project, write } = await shop('person');
    await browsing.visit(pathToFileURL(join(project, 'later.html')).href, 1);
    expect(page.error).toContain('ERR_FILE_NOT_FOUND');
    browsing.filesMoved();
    await pause(300);
    expect(page.error).toContain('ERR_FILE_NOT_FOUND');
    write('later.html', SHOP('Later'));
    browsing.filesMoved();
    await until(() => page.title === 'Later');
    expect(page.error).toBeUndefined();
  }, atLeast(30_000));

  it('a member at work keeps its own pages as they are, and no one else\'s', async () => {
    const its = await shop();
    const member = its.member('Kim');
    const { browsing } = its.browser;
    member.hands.turn(true);
    await member.call('open', { url: its.address });
    its.write('shop.html', SHOP('Chairs'));
    browsing.filesMoved();
    await until(() => its.page.title === 'Chairs');
    await its.settled();
    expect(browsing.page(2)!.title).toBe('Lamps');
    member.hands.turn(false);
    await until(() => browsing.page(2)!.title === 'Chairs');
  }, atLeast(30_000));
});
