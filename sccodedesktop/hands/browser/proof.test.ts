/** A page that asks for proof that a person is there: the person is told, the agent waits, and never answers it itself. */

import { afterEach, describe, expect, it } from 'vitest';

import type { ShownPage } from '@sccode/home/format';

import { patience } from '../../limits.ts';
import { answered, browserWorks, cleanUp, ref, standing, until, world } from './testing.ts';

const works = await browserWorks();
afterEach(cleanUp);

/** The page is given time to go on by itself before the person is asked. */
const ASKED_MS = patience(25_000, 12_000);

/** A check as a search service puts it before its results: the box ticked by a person's own hand lets the browser on. */
const CHECK = `<title>One moment</title><h1>shop.example</h1><p>Verify you are human by completing the action below.</p><button onclick="location.href = '/list'">Verify</button>`;
const LIST = '<title>Results</title><h1>Three lamps</h1><p>129, 159 and 199</p>';
/** A sign-in with such a check in it. */
const FORM = '<title>Sign in</title><label>Name <input></label><label>Password <input type="password"></label><div class="captcha-box" style="width:300px;height:74px"><label><input type="checkbox"> I am a person</label></div><button>Go</button>';

/** What the person is told, and how they answer: `pass` passes over it. */
function person(): { readonly asked: ShownPage[]; readonly over: boolean[]; pass: (() => void) | undefined; readonly person: (page: ShownPage, signal: AbortSignal) => Promise<null | undefined> } {
  const its = {
    asked: [] as ShownPage[],
    over: [] as boolean[],
    pass: undefined as (() => void) | undefined,
    person: (page: ShownPage, signal: AbortSignal) =>
      new Promise<null | undefined>((done) => {
        const n = its.asked.push(page) - 1;
        its.over[n] = false;
        its.pass = () => done(null);
        signal.addEventListener('abort', () => ((its.over[n] = true), done(undefined)));
      }),
  };
  return its;
}

describe.skipIf(!works)('a page that asks for proof that a person is there', () => {
  it('is told to the person at once, and waited for: they take it, do it, give it back, and the agent has the page after it', async () => {
    const who = person();
    const its = world({ person: who.person });
    await answered(its, { 'shop.example/': CHECK, 'shop.example/list': LIST });
    const { browsing } = its.browser;
    const opened = its.call('open', { url: 'https://shop.example/', page: 1 });
    expect(await until(() => who.asked.length === 1, ASKED_MS)).toBe(true);
    expect(who.asked[0]).toEqual({ page: 1, url: 'https://shop.example/', title: 'One moment' });
    expect(browsing.view().pages[0]).toMatchObject({ page: 1, proof: true });
    browsing.take();
    expect(browsing.view().held).toMatchObject({ waiting: true });
    // By the person's own hand.
    await browsing.page(1)!.run("document.querySelector('button').click()", 5000);
    expect(await until(() => browsing.page(1)!.title === 'Results', patience(25_000, 8000))).toBe(true);
    await new Promise((done) => setTimeout(done, 1200));
    // Nothing is read while they have it.
    expect(who.over[0]).toBe(false);
    browsing.giveBack();
    const { ok, text } = await opened;
    expect([ok, who.over[0]]).toEqual([true, true]);
    expect(text).toMatch(/^Page 1 asked for proof that a person is there, and goes on now, after \d+ s\.$/m);
    expect(text).toContain('Three lamps');
    expect(browsing.view().pages[0]!.proof).toBeUndefined();
  }, 60_000);

  it('that passes by itself asks no one', async () => {
    const who = person();
    const its = world({ person: who.person });
    await answered(its, { 'shop.example/': `${CHECK}<script>setTimeout(() => { location.href = '/list'; }, 900)</script>`, 'shop.example/list': LIST });
    const { text } = await its.call('open', { url: 'https://shop.example/', page: 1 });
    expect(text).toContain('Three lamps');
    expect(who.asked).toEqual([]);
  }, 60_000);

  it('is not done by the agent: nothing is pressed, typed or run on it; passed over, it stays so and is not asked again', async () => {
    const who = person();
    const its = world({ person: who.person });
    await answered(its, { 'shop.example/': CHECK, 'shop.example/list': LIST });
    const opened = its.call('open', { url: 'https://shop.example/', page: 1 });
    expect(await until(() => who.asked.length === 1, ASKED_MS)).toBe(true);
    who.pass!();
    const { text } = await opened;
    expect(text).toContain('Page 1 asks for proof that a person is there; the person passed over it. Nothing is done on the page while it asks.');
    for (const [name, args] of [['click', { ref: ref(text, 'button "Verify"') }], ['press', { key: 'Enter' }], ['eval', { js: 'document.querySelector("button").click()' }]] as const) {
      const did = await its.call(name, args);
      expect(did.ok, name).toBe(false);
      expect(did.text, name).toContain('Page 1 asks for proof that a person is there');
    }
    expect(its.browser.browsing.page(1)!.title).toBe('One moment');
    expect(who.asked).toHaveLength(1);
    // Elsewhere it goes on as ever.
    expect((await its.call('open', { url: 'https://shop.example/list', page: 1 })).text).toContain('Three lamps');
  }, 60_000);

  it('that takes the person long: the call ends with the fact, and the agent is told and woken when it goes on', async () => {
    const who = person();
    const told: [string, boolean][] = [];
    const its = world({ person: who.person, patience: 3000, tell: (words, wake) => told.push([words, wake]) });
    await answered(its, { 'shop.example/': CHECK, 'shop.example/list': LIST, 'shop.example/again': CHECK });
    const { browsing } = its.browser;
    const { text } = await its.call('open', { url: 'https://shop.example/', page: 1 });
    expect(text).toContain('Page 1 asks for proof that a person is there. The person is told in their window and has not given it yet; you are told when it goes on.');
    expect([who.over[0], told]).toEqual([false, []]);
    await browsing.page(1)!.run("document.querySelector('button').click()", 5000);
    expect(await until(() => told.length === 1, patience(25_000, 8000))).toBe(true);
    expect(told[0]).toEqual([expect.stringMatching(/^Page 1 asked for proof that a person is there, and goes on now, after \d+ s\. It is at https:\/\/shop\.example\/list$/), true]);
    expect(who.over[0]).toBe(true);
  }, 60_000);

  it('where no one is there to give it, that is said', async () => {
    const alone = world({ person: () => Promise.resolve(undefined) });
    const stood = standing(alone.profile);
    await answered(alone, { 'shop.example/': CHECK });
    const { text } = await alone.call('open', { url: 'https://shop.example/', page: 1 });
    expect(text, stood()).toContain('Page 1 asks for proof that a person is there; no one is there to give it now.');
  }, 60_000);

  it('is no question any more once the turn is stopped; passed over after the call has ended, the agent is told and not woken', async () => {
    const who = person();
    const told: [string, boolean][] = [];
    const its = world({ person: who.person, patience: 2500, tell: (words, wake) => told.push([words, wake]) });
    await answered(its, { 'shop.example/': CHECK, 'shop.example/list': LIST });
    const { browsing } = its.browser;
    const turn = new AbortController();
    const opened = its.call('open', { url: 'https://shop.example/', page: 1 }, turn.signal);
    expect(await until(() => who.asked.length === 1, ASKED_MS)).toBe(true);
    turn.abort();
    await opened;
    expect(await until(() => who.over[0] === true)).toBe(true);

    // Read, it is as it stands. Something tried on it, it is put to them again: one question, whatever is tried meanwhile.
    expect((await its.call('snapshot', { page: 1 })).text).toContain('Page 1 asks for proof that a person is there.');
    expect(who.asked).toHaveLength(1);
    const tried = await its.call('press', { key: 'Enter' });
    expect([who.asked.length, who.over[1]]).toEqual([2, false]);
    expect(tried.text).toContain('has not given it yet');
    await its.call('press', { key: 'Enter' });
    expect(who.asked).toHaveLength(2);
    who.pass!();
    expect(await until(() => told.length > 0)).toBe(true);
    expect(told.every(([words, wake]) => words.includes('the person passed over it') && !wake)).toBe(true);
    // The site loads its check anew by itself: the same address, passed over already.
    await browsing.page(1)!.run('location.reload()', 5000);
    await new Promise((done) => setTimeout(done, 1500));
    expect((await its.call('press', { key: 'Enter' })).text).toContain('the person passed over it');
    expect(who.asked).toHaveLength(2);
  }, 60_000);

  it('in a form: the rest of it is filled in as ever, the check is the person\'s', async () => {
    const who = person();
    const its = world({ person: who.person });
    await answered(its, { 'shop.example/': FORM });
    const { browsing } = its.browser;
    const { text } = await its.call('open', { url: 'https://shop.example/', page: 1 });
    expect(text).not.toContain('proof');
    expect((await its.call('type', { ref: ref(text, 'textbox "Name"'), text: 'demo' })).ok).toBe(true);
    const box = ref(text, 'checkbox "I am a person"');
    const ticked = its.call('click', { ref: box });
    expect(await until(() => who.asked.length === 1, ASKED_MS)).toBe(true);
    browsing.take();
    await browsing.page(1)!.run("document.querySelector('[type=checkbox]').checked = true", 5000);
    browsing.giveBack();
    const did = await ticked;
    expect(did.ok).toBe(false);
    expect(did.text).toContain(`${box} on page 1 is a check that a person is there, and is left to them; they had the page and gave it back.`);
    expect(did.text).toContain('checked');
    // Nor by a key, once it has the focus.
    await browsing.page(1)!.run("document.querySelector('[type=checkbox]').focus()", 5000);
    const pressed = its.call('press', { key: 'Space' });
    expect(await until(() => who.asked.length === 2, ASKED_MS)).toBe(true);
    who.pass!();
    expect((await pressed).text).toContain('What has the focus on page 1 is a check that a person is there, and is left to them; they passed over it.');
    expect(await browsing.page(1)!.run("document.querySelector('[type=checkbox]').checked", 5000)).toBe(true);
  }, 60_000);
});
