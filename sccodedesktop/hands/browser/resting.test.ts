/** Pages at rest: which are let go of and when, and what a page is afterwards when it is wanted again. */

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { atLeast } from '../../limits.ts';
import { Resting, restingOn } from './resting.ts';
import { answered, browserWorks, cleanUp, ref, until, world } from './testing.ts';

const works = await browserWorks();

describe('which pages at rest are let go of', () => {
  beforeEach(() => void vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'performance'] }));
  afterEach(() => void vi.useRealTimers());
  const MINUTE = 60_000;

  it('the ones at rest longest, once there are more than there is room for, and any after half an hour', () => {
    const gone: string[] = [];
    const page = (name: string) => ({ letGo: async () => (gone.push(name), true) });
    const all = ['a', 'b', 'c', 'd'].map(page);
    const resting = new Resting(2);
    for (const one of all) resting.rests(one);
    // Wanted again, and at rest again: the last in line.
    resting.over(all[0]!);
    resting.rests(all[0]!);
    vi.advanceTimersByTime(MINUTE);
    expect(gone).toEqual([]);
    vi.advanceTimersByTime(MINUTE + 1000);
    expect(gone).toEqual(['b', 'c']);
    resting.over(all[3]!);
    vi.advanceTimersByTime(40 * MINUTE);
    expect(gone).toEqual(['b', 'c', 'a']);
  });

  it('room for one to each two GiB', () => {
    const GB = 2 ** 30;
    expect([restingOn(4 * GB), restingOn(7.7 * GB), restingOn(16 * GB), restingOn(128 * GB)]).toEqual([2, 4, 8, 12]);
  });
});

describe.skipIf(!works)('a page let go of', () => {
  afterEach(cleanUp);
  const LONG = (name: string, more = ''): string => `<title>${name}</title><body style="height:5000px"><h1>${name}</h1><a href="/two">Two</a><input aria-label="Name">${more}<script>began = Math.random()</script>`;
  const setup = async () => {
    const its = world();
    await answered(its, { 'site.test/': LONG('One'), 'site.test/two': LONG('Two'), 'site.test/stay': LONG('Stay', '<script>addEventListener("beforeunload", (e) => e.preventDefault())</script>') });
    const { browsing } = its.browser;
    const page = browsing.page(1)!;
    return { its, browsing, page, began: () => page.run('began') as Promise<number> };
  };

  it('keeps its address, title and history, and is there again as it stood when it is next worked on; the agent is told once', async () => {
    const { its, browsing, page } = await setup();
    await its.call('open', { url: 'https://site.test/', page: 1 });
    await its.call('open', { url: 'https://site.test/two', page: 1 });
    await page.run('scrollTo(0, 1200)');
    // Wanted, it stays.
    expect(await page.letGo()).toBe(false);
    page.awake(false);
    expect(await page.letGo()).toBe(true);
    expect(browsing.view().pages[0]).toMatchObject({ url: 'https://site.test/two', title: 'Two', state: 'ready', back: true, forward: false });
    const { text } = await its.call('snapshot', { page: 1 });
    expect(text).toContain('Two');
    expect(text).toContain('Page 1 was not used for a while and was let go of; it has been loaded again.');
    expect(await until(() => browsing.view().pages[0]?.state === 'ready')).toBe(true);
    expect(await page.run('scrollY')).toBe(1200);
    expect(browsing.view().pages[0]).toMatchObject({ url: 'https://site.test/two', title: 'Two', back: true, forward: false });
    expect((await its.call('snapshot', { page: 1 })).text).not.toContain('let go of');
    expect(await page.move(1)).toBe(false);
    expect(await page.move(-1)).toBe(true);
    expect(await until(() => page.title === 'One')).toBe(true);
  }, atLeast(30_000));

  it('is seen again when the person goes to it', async () => {
    const { its, browsing, page } = await setup();
    await its.call('open', { url: 'https://site.test/', page: 1 });
    page.awake(false);
    expect(await page.letGo()).toBe(true);
    const pictures: string[] = [];
    browsing.on((event) => void (event.kind === 'picture' && (pictures.push(event.jpeg), browsing.drawn(event.frame))));
    browsing.look('window', { width: 640, height: 450 });
    expect(await until(() => pictures.length > 0)).toBe(true);
    expect(await page.run('document.title')).toBe('One');
  }, atLeast(30_000));

  it('stays when something would be lost: words put in, a page to go forward to, one that asks not to be left', async () => {
    const { its, page, began } = await setup();
    const { text } = await its.call('open', { url: 'https://site.test/', page: 1 });
    await its.call('type', { ref: ref(text, 'textbox "Name"'), text: 'Lin' });
    const first = await began();
    page.awake(false);
    expect(await page.letGo()).toBe(false);
    expect([await began(), await page.run('document.querySelector("input").value')]).toEqual([first, 'Lin']);
    await its.call('open', { url: 'https://site.test/two', page: 1 });
    await its.call('back', { page: 1 });
    page.awake(false);
    expect(await page.letGo()).toBe(false);
    const { text: stay } = await its.call('open', { url: 'https://site.test/stay', page: 1 });
    // It may ask only once it was pressed.
    await its.call('click', { ref: ref(stay, 'textbox "Name"') });
    const there = await began();
    page.awake(false);
    expect(await page.letGo()).toBe(false);
    expect(page.dialog).toBeUndefined();
    expect([await began(), page.url]).toEqual([there, 'https://site.test/stay']);
  }, atLeast(30_000));
});
