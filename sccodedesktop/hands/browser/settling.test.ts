/**
 * Pages whose content comes after them: opened or clicked, a page comes back once it stands there, within a limit, and
 * without what was read of it before.
 */

import { afterEach, describe, expect, it } from 'vitest';

import { atLeast } from '../../limits.ts';
import { answered, browserWorks, cleanUp, ref, world, type Answer } from './testing.ts';

const works = await browserWorks();
afterEach(cleanUp);

const html = (body: string, after = 0): Answer => ({ body: `<!doctype html><meta charset="utf-8">${body}`, after });
const json = (value: unknown, after: number): Answer => ({ type: 'application/json', body: JSON.stringify(value), after });
const MENU = `<nav>${Array.from({ length: 60 }, (_, at) => `<a href="/c/${String(at)}">Category ${String(at)}</a>`).join(' ')}</nav>`;
/** What a page fetches, put into an element of it. */
const into = (id: string, path: string): string => `fetch('${path}').then((it) => it.json()).then((text) => { document.getElementById('${id}').textContent = text; })`;

const timed = async <T>(what: Promise<T>): Promise<readonly [T, number]> => {
  const from = performance.now();
  return [await what, performance.now() - from];
};

describe.skipIf(!works)('a page whose content comes later', () => {
  it('goes on to another by itself, then asks for its list, then for the prices: read once, all is there', async () => {
    const its = world();
    await answered(its, {
      'shop.example/': '<title></title><script>setTimeout(() => location.replace("/search"), 400)</script>',
      'shop.example/search': html(`<title>Kettles</title><h1>Kettles</h1><ul id="list"></ul><script>
        fetch('/list').then((it) => it.json()).then((all) => {
          list.innerHTML = all.map((name) => '<li>' + name + ' <b>asking for the price…</b></li>').join('');
          return fetch('/prices');
        }).then((it) => it.json()).then((all) => document.querySelectorAll('b').forEach((one, at) => { one.textContent = all[at]; }));
      </script>`, 300),
      'shop.example/list': json(['Steel kettle', 'Glass kettle'], 700),
      'shop.example/prices': json(['117', '240'], 700),
    });
    const { text } = await its.call('open', { url: 'https://shop.example/', page: 1 });
    expect(text).toContain('Page 1: https://shop.example/search');
    expect(text).toContain('- Steel kettle 117\n- Glass kettle 240');
    expect(text).not.toContain('has not come yet');
  }, atLeast(30_000));

  it('a click that fetches comes back with what it fetched, without the rest of the page; one that does nothing says so', async () => {
    const its = world();
    await answered(its, {
      'shop.example/item': `<title>Kettle</title>${MENU}<h1>Kettle</h1><button onclick="${into('panel', '/weight')}">Weight</button><button>Nothing</button><p id="panel">All about it.</p>`,
      'shop.example/weight': json('820 g', 600),
    });
    const open = await its.call('open', { url: 'https://shop.example/item', page: 1 });
    const { text } = await its.call('click', { ref: ref(open.text, 'button "Weight"') });
    expect(text).toMatch(/\nWhat is new on it since it was last read \(browser\.snapshot has all of it, [\d,]+ characters\):\n/);
    expect(text).toMatch(/\n820 g\n\[gone from it:\]\n- All about it\.\n/);
    expect(text).not.toContain('Category 1"');
    await its.call('click', { ref: ref(open.text, 'button "Nothing"') });
    const again = await its.call('click', { ref: ref(open.text, 'button "Nothing"') });
    expect(again.text).toMatch(/\nNothing on it has changed since it was last read \(browser\.snapshot has all of it, [\d,]+ characters\)\.$/);
    // Asked for, all of it is there.
    expect((await its.call('snapshot')).text).toContain('Category 1"');
  }, atLeast(30_000));

  it('the next page of a site comes without the menus of the one before it', async () => {
    const its = world();
    await answered(its, { 'shop.example/a': `<title>A</title>${MENU}<h1>First</h1><a href="/b">Next</a>`, 'shop.example/b': `<title>B</title>${MENU}<h1>Second</h1><p>820 g</p>` });
    const open = await its.call('open', { url: 'https://shop.example/a', page: 1 });
    const { text } = await its.call('click', { ref: ref(open.text, 'link "Next"') });
    expect(text).toMatch(/\nWithout what it has in common with the page read before it \(browser\.snapshot has all of it, [\d,]+ characters\):\n/);
    expect(text).toMatch(/\n# Second\n820 g\n/);
    expect(text).not.toContain('Category 1"');
  }, atLeast(30_000));

  it('what never comes is waited for once and said; the next thing done does not wait for it', async () => {
    const its = world();
    await answered(its, {
      'shop.example/item': `<title>Kettle</title><h1>Kettle</h1><button onclick="this.textContent = 'Bought'">Buy</button><p id="price">Asking…</p><script>${into('price', '/price')}; fetch('https://counts.example/hit')</script>`,
      'shop.example/price': json('117', 60_000),
      'counts.example/hit': json('', 60_000),
    });
    const [open, took] = await timed(its.call('open', { url: 'https://shop.example/item', page: 1 }));
    expect(open.text).toContain('Some of what it asked its site for has not come yet; this is what is there so far.');
    // Once, and not the minute it would take: a slow computer's own time is in it too.
    expect(took).toBeGreaterThan(4000);
    expect(took).toBeLessThan(20_000);
    const [click, then] = await timed(its.call('click', { ref: ref(open.text, 'button "Buy"') }));
    expect(click.text).toContain('button "Bought"');
    expect(click.text).not.toContain('has not come yet');
    expect(then).toBeLessThan(2500);
  }, atLeast(40_000));

  it('a page that keeps asking for news, and one of nothing but scripts, are not waited for long', async () => {
    const its = world();
    await answered(its, {
      'news.example/': `<title>News</title><h1>The news of the day, as it comes</h1><p id="out"></p><script>setInterval(() => ${into('out', '/latest')}, 300)</script>`,
      'news.example/latest': json('Nothing yet', 40),
      'news.example/blank': '<title>Blank</title><script>window.x = 1</script>',
    });
    const [open, took] = await timed(its.call('open', { url: 'https://news.example/', page: 1 }));
    expect(open.text).toContain('The news of the day');
    expect(took).toBeLessThan(5000);
    const [blank, then] = await timed(its.call('open', { url: 'https://news.example/blank', page: 1 }));
    expect(blank.text).toContain('(nothing to read on it)');
    expect(then).toBeLessThan(5000);
  }, atLeast(40_000));

  it('a page that says it goes on is not the one that is read', async () => {
    const its = world();
    await answered(its, { 'shop.example/': '<title>Moved</title><meta http-equiv="refresh" content="1;url=/new"><h1>The shop has moved, and you are taken there in a moment.</h1>', 'shop.example/new': '<title>New</title><h1>The new shop</h1>' });
    expect((await its.call('open', { url: 'https://shop.example/', page: 1 })).text).toContain('# The new shop');
  }, atLeast(30_000));

  it('waiting for it to be still takes no longer than it is', async () => {
    const its = world();
    await answered(its, { 'shop.example/': `<title>Shop</title><h1>A shop with a clock that stops after two seconds</h1><p id="out"></p><script>let n = 0; const t = setInterval(() => { out.textContent = String(n += 1); if (n === 20) clearInterval(t); }, 100)</script>` });
    await its.call('open', { url: 'https://shop.example/', page: 1 });
    const [still, took] = await timed(its.call('wait', { until: 'quiet', quiet: 1 }));
    expect(still.text).toMatch(/^Nothing changed on it for 1 s\./);
    expect(still.text).toContain('20');
    expect(took).toBeLessThan(4500);
  }, atLeast(30_000));
});
