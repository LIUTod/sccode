/** What a window is told of an agent's acts on a page: where, what is acted on, the button down and up, and when it is over. */

import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

import { afterEach, describe, expect, it } from 'vitest';

import type { ActView, BrowserView } from './browsing.ts';
import { VIEW } from './page.ts';
import { answered, browserWorks, cleanUp, ref, until, world, type Answer, type World } from './testing.ts';

const works = await browserWorks();
afterEach(cleanUp, 30_000);

const SHOP = `<title>Shop</title><style>*{margin:0;box-sizing:border-box}body{height:3000px}.at{position:absolute;width:120px;height:40px}</style>
<button class="at" style="left:200px;top:300px" onclick="document.title = 'bought'">Buy</button>
<input class="at" style="left:400px;top:100px" aria-label="Mail"><input class="at" type="password" style="left:400px;top:200px" aria-label="Password">
<select class="at" style="left:400px;top:300px" aria-label="Size"><option>Small</option><option>Large</option></select>
<input class="at" type="file" style="left:400px;top:400px" aria-label="Photo"><a class="at" style="left:600px;top:100px" href="/next">Next</a>
<a class="at" style="left:600px;top:200px" href="#part" onclick="history.pushState(null, '', '/other'); return false">Other</a>
<div class="at" id="card" role="button" style="left:100px;top:400px">Card</div>
<ul class="at" style="left:700px;top:300px;overflow:auto;list-style:none">${Array.from({ length: 20 }, (_, n) => `<li><button>Row ${String(n)}</button></li>`).join('')}</ul>
<input class="at" style="left:400px;top:2500px" type="range" min="0" max="100" value="5" aria-label="Far">
<script>window.at = []; addEventListener('mousedown', () => at.push(Date.now()), true); addEventListener('keydown', () => at.push(Date.now()), true)</script>`;

/** A page of a site opened by the agent, and a window looking at it, with when each telling came. */
async function shop(answers: Readonly<Record<string, Answer>> = {}): Promise<{ its: World; views: BrowserView[]; came: number[]; acts: () => ActView[]; n: (what: string) => string }> {
  const its = world();
  await answered(its, { 'shop.test/': SHOP, 'shop.test/next': '<title>Next</title><p>Next', ...answers });
  const page = await its.call('open', { url: 'http://shop.test/', page: 1 });
  const { browsing } = its.browser;
  const views: BrowserView[] = [];
  const came: number[] = [];
  browsing.on((event) => {
    if (event.kind === 'picture') browsing.drawn(event.frame);
    if (event.kind !== 'view') return;
    views.push(event.view);
    came.push(Date.now());
  });
  browsing.look('window', { width: 640, height: 450 });
  return { its, views, came, acts: () => views.flatMap((view) => (view.act === undefined ? [] : [view.act])), n: (what) => ref(page.text, what) };
}
const over = (views: readonly BrowserView[]): Promise<boolean> => until(() => views.at(-1)?.working?.now === false);
/** The step an act belongs to, as the list has it. */
const stepOf = (view: BrowserView | undefined) => view?.steps.find((step) => step.id === view.act?.step);

describe.skipIf(!works)('an act on a page, as it is told', () => {
  it('a click: where and on what as it begins, the button down once, over with its step; nothing waits for it to be drawn', async () => {
    const { its, views, came, acts, n } = await shop();
    await its.call('click', { ref: n('button "Buy"') });
    await over(views);
    const first = views.find((view) => view.act !== undefined);
    expect(first?.act).toMatchObject({ page: 1, ref: n('button "Buy"'), box: { x: 200, y: 300, width: 120, height: 40 }, x: 260, y: 320, now: true });
    expect(stepOf(first)).toMatchObject({ what: 'click', name: 'Buy', state: 'running' });
    expect(acts().at(-1)).toMatchObject({ x: 260, y: 320, presses: 1, down: false, now: false });
    expect(new Set(acts().map((act) => act.n)).size).toBe(1);
    // From its place told to the press on the page; the quickest of a few, as the computer may be busy.
    const took: number[] = [];
    for (let turn = 0; turn < 4; turn += 1) {
      const from = views.length;
      await its.call('click', { ref: n('button "Buy"') });
      await over(views);
      const told = came[views.findIndex((view, at) => at >= from && view.act?.now === true)]!;
      took.push(((await its.browser.browsing.page(1)!.run('at.at(-1)')) as number) - told);
    }
    expect(Math.min(...took)).toBeLessThan(200);
  }, 60_000);

  it('resting the pointer presses nothing; dragging tells the way, the button held until it is let go of', async () => {
    const { its, views, acts, n } = await shop();
    await its.call('hover', { ref: n('button "Buy"') });
    await over(views);
    expect(stepOf(views.find((view) => view.act !== undefined))).toMatchObject({ what: 'hover' });
    expect(acts().every((act) => act.presses === 0 && !act.down)).toBe(true);
    const from = acts().length;
    await its.call('drag', { ref: n('button "Card"'), right: 300, down: -100 });
    await over(views);
    const way = acts().slice(from).filter((act) => act.n !== acts()[from - 1]!.n);
    // Brought to the middle of what is in view first.
    expect(way[0]).toMatchObject({ x: 160, y: VIEW.height / 2, box: { x: 100, y: VIEW.height / 2 - 20, width: 120, height: 40 } });
    const held = way.filter((act) => act.down);
    expect(held.length).toBeGreaterThan(2);
    expect(held.every((act) => act.presses === 1)).toBe(true);
    for (const [at, act] of held.entries()) if (at > 0) expect(act.x).toBeGreaterThanOrEqual(held[at - 1]!.x);
    expect(way.at(-1)).toMatchObject({ x: 460, y: VIEW.height / 2 - 100, presses: 1, down: false, now: false });
  }, 60_000);

  it('typing, choosing, keys, files and the wheel have their places too; the place of a list is all of it', async () => {
    const { its, views, acts, n } = await shop();
    const last = async (name: string, args: unknown): Promise<{ act: ActView | undefined; what: string | undefined; ok: boolean }> => {
      const { ok } = await its.call(name, args);
      await over(views);
      return { act: acts().at(-1), what: stepOf(views.at(-1))?.what, ok };
    };
    expect(await last('type', { ref: n('textbox "Mail"'), text: 'a@b.test' })).toMatchObject({ ok: true, what: 'type', act: { box: { x: 400, y: 100, width: 120, height: 40 }, presses: 1 } });
    // A key goes to what has the keys.
    expect(await last('press', { key: 'a' })).toMatchObject({ ok: true, what: 'press', act: { box: { x: 400, y: 100 }, presses: 0 } });
    expect(await last('choose', { ref: n('select "Size"'), choices: ['Large'] })).toMatchObject({ ok: true, what: 'choose', act: { box: { x: 400, y: 300 }, x: 460, y: 320, presses: 0 } });
    const file = join(its.project, 'photo.png');
    mkdirSync(its.project, { recursive: true });
    writeFileSync(file, 'x');
    expect(await last('upload', { ref: n('file "Photo"'), files: [file] })).toMatchObject({ ok: true, what: 'files', act: { box: { x: 400, y: 400 }, presses: 0 } });
    expect(await last('scroll', { ref: n('button "Row 1"'), down: 60 })).toMatchObject({ ok: true, what: 'scroll', act: { box: { x: 700, y: 300, width: 120, height: 40 }, presses: 0 } });
    // The page itself: its middle, and no outline round all of it.
    const whole = await last('scroll', { down: 400 });
    expect(whole).toMatchObject({ ok: true, what: 'scroll' });
    expect(whole.act?.box).toBeUndefined();
    expect(whole.act?.x).toBeGreaterThan(100);
    // A field further down is brought into view as it is set: told where it stands then.
    const { act } = await last('type', { ref: n('range "Far"'), text: '40' });
    expect(act?.box?.y).toBeGreaterThan(0);
    expect(act?.box?.y).toBeLessThan(its.browser.browsing.page(1)!.layout.height);
  }, 60_000);

  it('what is typed in a field that hides it is in nothing a window is told', async () => {
    const { its, views, acts, n } = await shop();
    await its.call('type', { ref: n('textbox "Password"'), text: 'hunter2-secret' });
    await over(views);
    expect(acts().at(-1)).toMatchObject({ box: { x: 400, y: 200 } });
    expect(stepOf(views.at(-1))).toMatchObject({ what: 'type', name: 'Password', text: '' });
    expect(JSON.stringify(views)).not.toContain('hunter2');
  }, 60_000);

  it('a page at another address, or loaded again, has none of the acts before that', async () => {
    const { its, views, n } = await shop({ 'shop.test/other': '<title>Other</title>' });
    await its.call('click', { ref: n('link "Next"') });
    await until(() => views.at(-1)?.pages[0]?.title === 'Next');
    await over(views);
    expect(views.some((view) => view.act?.now === true)).toBe(true);
    expect(views.at(-1)?.act).toBeUndefined();
    await its.call('back');
    const again = await its.call('snapshot');
    await its.call('click', { ref: ref(again.text, 'button "Buy"') });
    await over(views);
    expect(views.at(-1)?.act).toBeDefined();
    await its.call('reload');
    await over(views);
    expect(views.at(-1)?.act).toBeUndefined();
    const once = await its.call('snapshot');
    await its.call('click', { ref: ref(once.text, 'link "Other"') });
    await over(views);
    expect(views.at(-1)?.pages[0]?.url).toBe('http://shop.test/other');
    expect(views.at(-1)?.act).toBeUndefined();
  }, 60_000);

  it('a member\'s act is told by its step; it is over when that step is, not when another\'s is', async () => {
    const { its, views } = await shop({ 'shop.test/slow': '<title>Slow</title><button style="width:120px;height:40px" onclick="const end = Date.now() + 1; fetch(\'/none\')">Go</button>' });
    const member = its.member('Reader');
    const theirs = await member.call('open', { url: `data:text/html,${encodeURIComponent('<title>M</title><style>*{margin:0}</style><button style="width:120px;height:40px">Go</button>')}` });
    await member.call('click', { ref: ref(theirs.text, 'button "Go"') });
    await until(() => views.at(-1)?.act?.now === false);
    const seen = views.find((view) => view.act?.now === true);
    expect(seen?.act).toMatchObject({ page: 2, x: 60, y: 20 });
    expect(stepOf(seen)).toMatchObject({ member: 'Reader', what: 'click', name: 'Go' });
    // Another agent's step that ends meanwhile leaves the act as it is.
    const { browsing } = its.browser;
    const lead = browsing.agent({ lock: undefined as never, files: its.files });
    const long = browsing.step(lead, 'click', { page: 1 });
    browsing.mark(lead, browsing.page(1)!, { x: 5, y: 6 });
    browsing.step(lead, 'read', { page: 1 })({ ok: true });
    expect(browsing.view().act).toMatchObject({ x: 5, now: true });
    long({ ok: true });
    expect(browsing.view().act).toMatchObject({ x: 5, now: false });
  }, 60_000);
});
