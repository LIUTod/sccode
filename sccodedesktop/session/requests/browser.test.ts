/** Pointing at an element of a page through the protocol a window speaks, and what the model then gets with the person's words. */

import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';

import { afterAll, describe, expect, it } from 'vitest';

import { hashOf, real, type BrowserView, type Confinement } from '@sccode/hands';
import type { Line } from '@sccode/home/format';
import type { Answer, Model, Request as ModelRequest } from '@sccode/kernel';

import { browserWorks, cleanUp } from '../../hands/browser/testing.ts';
import { openHost, type Host } from '../host.ts';
import { posixShell, until as cameToBe } from '../testing.ts';
import type { Answers } from './browser.ts';
import type { Asked, Request, Response } from '../protocol.ts';

const works = await browserWorks();
const made: string[] = [];
const hosts: Host[] = [];
afterAll(async () => {
  for (const host of hosts) await host.close();
  await cleanUp();
  for (const dir of made) rmSync(dir, { recursive: true, force: true, maxRetries: 3 });
});

const notShutIn: Confinement = { kind: 'none', working: false, why: 'test', wrap: (argv) => [...argv] };

/** A session of a project with these files, talked to as a window does; `answer` is its model. */
async function setup(files: Readonly<Record<string, string>>, answer: (request: ModelRequest) => Answer | Promise<Answer>, face?: 'window') {
  const root = real(mkdtempSync(join(tmpdir(), 'sccode-point-')));
  made.push(root);
  const project = join(root, 'project');
  mkdirSync(project);
  mkdirSync(join(root, '.sccode'));
  writeFileSync(join(root, '.sccode', 'models.json'), JSON.stringify({ default: 'main', models: { main: { protocol: 'anthropic', model: 'm' } } }));
  for (const [name, text] of Object.entries(files)) writeFileSync(join(project, name), text);
  const model: Model = { ask: async (request) => answer(request) };
  const questions: Asked[] = [];
  const settled: number[] = [];
  const host = openHost({ home: join(root, '.sccode'), confinement: notShutIn, connect: () => ({ model }), ...(face === undefined ? {} : { face }), shell: posixShell, env: { ...process.env, HOME: root }, timeZone: 'UTC' }, (notice) => {
    if (notice.notice === 'question') questions.push(notice);
    if (notice.notice === 'settled') settled.push(notice.question);
  });
  hosts.push(host);
  let id = 0;
  const ask = async <R = Record<string, unknown>>(request: Record<string, unknown>): Promise<R> => {
    const answer = (await host.handle({ id: (id += 1), ...request } as Request)) as Response;
    if (!answer.ok) throw new Error(answer.error);
    return answer as R;
  };
  const { session } = await ask<{ session: string }>({ kind: 'open', project });
  const view = async (): Promise<BrowserView> => (await ask<{ browser: BrowserView }>({ kind: 'browser', session })).browser;
  const open = async (name: string): Promise<void> => {
    await ask({ kind: 'browser-do', session, deed: { what: 'open', address: pathToFileURL(join(project, name)).href } });
    await until(async () => (await view()).pages.at(-1)?.state === 'ready');
  };
  const lines = async (): Promise<readonly Line[]> => (await ask<{ lines: readonly Line[] }>({ kind: 'open', session })).lines;
  return { ask, session, project, view, open, lines, questions, settled };
}
const said = (text: string): Answer => ({ said: [{ type: 'text', text }], calls: [], cost: { in: 1, out: 1 }, finish: 'end' });
/** A browser starts in a second, and in twenty on a computer with much else to do. */
const until = (is: () => boolean | Promise<boolean>): Promise<true> => cameToBe(is, 45_000);

describe.skipIf(!works)('pointing at a page, through the protocol', () => {
  it('what is there; taken, it goes with the words as facts and a picture; the page is not taken over and hears nothing', async () => {
    const index = '<!doctype html><title>Shop</title><style>*{margin:0}button{position:absolute;left:20px;top:30px;width:120px;height:40px}</style><button class="buy" onclick="document.title=\'clicked\'">Buy</button>';
    const asked: ModelRequest[] = [];
    const { ask, session, view, open } = await setup({ 'index.html': index }, (request) => {
      asked.push(request);
      return said('Done.');
    });
    await open('index.html');
    const { page } = (await view()).pages[0]!;

    type At = Extract<Answers, { pointed?: unknown }>;
    expect((await ask<At>({ kind: 'browser-point', session, page, x: 40, y: 50 })).pointed).toEqual({ tag: 'button', box: { x: 20, y: 30, width: 120, height: 40 } });
    expect((await ask<At>({ kind: 'browser-point', session, page, x: -5, y: 50 })).pointed).toBeUndefined();
    expect((await ask<At>({ kind: 'browser-point', session, page: 99, x: 40, y: 50 })).pointed).toBeUndefined();
    const { element } = await ask<At>({ kind: 'browser-point', session, page, x: 40, y: 50, take: true });
    expect(element).toMatchObject({ tag: 'button', role: 'button', words: 'Buy', picture: { name: 'element.png' } });
    const now = await view();
    expect([now.held, now.pages[0]?.title]).toEqual([undefined, 'Shop']);

    await ask({ kind: 'send', session, text: 'Make this wider.', attachments: [{ name: 'element:button Buy', text: element!.text }, element!.picture!] });
    await until(() => asked.length > 0);
    const last = asked[0]!.messages.at(-1)!;
    expect(last.parts).toMatchObject([
      { type: 'text', text: 'Make this wider.' },
      { type: 'text', name: 'element:button Buy', text: expect.stringContaining('Selector: button.buy') as unknown },
      { type: 'image', mime: 'image/png' },
    ]);
  }, 120_000);
});

describe.skipIf(!works)('a page the person asks for', () => {
  it('comes to the front at once, though they had kept another there; kept after they spoke, it stays', async () => {
    const told: string[] = [];
    /** What the person does while the model is asked. */
    let hold: (() => Promise<unknown>) | undefined;
    const { ask, session, view, open } = await setup({ 'one.html': '<title>One</title>', 'two.html': '<title>Two</title>', 'three.html': '<title>Three</title>' }, async ({ messages }) => {
      const does = hold;
      hold = undefined;
      await does?.();
      const last = messages.at(-1)!;
      const text = last.parts.map((part) => ('text' in part ? part.text : '')).join('');
      const page = /page (\d)/.exec(text)?.[1];
      if (last.role !== 'tool' && page !== undefined) return { said: [], calls: [{ tool: 'shell', args: { command: `sccode call browser.show '{"page":${page}}'` } }], cost: {}, finish: 'calls' };
      told.push(text);
      return said('Done.');
    });
    for (const name of ['one.html', 'two.html', 'three.html']) await open(name);
    await ask({ kind: 'browser-do', session, deed: { what: 'pin', on: true } });
    expect(await view()).toMatchObject({ front: 3, pinned: true });
    await ask({ kind: 'send', session, text: 'Show me page 1.' });
    await until(() => told.length > 0);
    expect(told[0]).toContain('Page 1 is in front.');
    const now = await view();
    expect(now).toMatchObject({ front: 1, pinned: true });
    expect(now.asked).toBeUndefined();

    // Words added while it works are as new as those that began it; a pin after them is newer.
    hold = () => ask({ kind: 'send', session, text: 'No, show me page 2.' });
    await ask({ kind: 'send', session, text: 'Show me page 3.' });
    await until(() => told.length >= 2);
    expect(told[1]).toContain('Page 2 is in front.');
    hold = async () => {
      await ask({ kind: 'browser-do', session, deed: { what: 'pin', on: false } });
      await ask({ kind: 'browser-do', session, deed: { what: 'pin', on: true } });
    };
    await ask({ kind: 'send', session, text: 'Show me page 1.' });
    await until(() => told.length >= 3);
    expect(told[2]).toContain('The person keeps page 2 in front');
    expect(await view()).toMatchObject({ front: 2, asked: 1 });
  }, 120_000);

  it('with its window closed: the agent is told so and how it is opened, its mark lights, and the record says which page it was', async () => {
    const told: string[] = [];
    const asks = ({ messages }: ModelRequest): Answer => {
      const last = messages.at(-1)!;
      const text = last.parts.map((part) => ('text' in part ? part.text : '')).join('');
      if (last.role !== 'tool' && text.includes('Show me')) return { said: [], calls: [{ tool: 'shell', args: { command: `sccode call browser.show '{"page":1}'` } }], cost: {}, finish: 'calls' };
      told.push(text);
      return said('Done.');
    };
    const { ask, session, view, open, lines } = await setup({ 'one.html': '<title>One</title>' }, asks, 'window');
    await open('one.html');
    const look = (size?: object): Promise<unknown> => ask({ kind: 'browser-watch', session, view: 'v', ...(size === undefined ? {} : { size }) });
    const show = async (): Promise<string> => {
      const before = told.length;
      await ask({ kind: 'send', session, text: 'Show me the page.' });
      await until(() => told.length > before);
      return told.at(-1)!;
    };
    // Seen, and the window closed again.
    await look({ width: 600, height: 400, scale: 1 });
    expect((await view()).pages[0]!.unseen).toBeUndefined();
    const open_ = await show();
    expect(open_).toContain('Page 1 is in front.');
    expect(open_).not.toContain('closed');
    await look();
    expect(await show()).toContain('Page 1 is in front. The browser window is closed on their side and does not open by itself: a row for the page under your answer, and mark 1 at the right edge of their window, open it with one press.');
    expect((await view()).pages[0]!.unseen).toBe(true);
    const shown = (await lines()).flatMap((line) => (line.kind === 'result' && line.shown !== undefined ? [line.shown] : []));
    expect(shown).toEqual([1, 2].map(() => ({ page: 1, url: expect.stringMatching(/^file:.*\/one\.html$/) as unknown, title: 'One' })));
  }, 120_000);
});

describe.skipIf(!works)('a page of the project, its files changed', () => {
  it('shows what a turn made of them, what an undo and a redo put back, and what the person saved or took back themselves', async () => {
    const page = (words: string): string => `<!doctype html><title>${words}</title><link rel="stylesheet" href="style.css"><h1>${words}</h1>`;
    let during = '';
    const its = await setup({ 'index.html': page('Lamps'), 'style.css': 'h1 { color: red }' }, async ({ messages }) => {
      const answered = messages.filter((message) => message.role === 'tool').length;
      const call = [{ tool: 'read', args: { path: 'index.html' } }, { tool: 'write', args: { path: 'index.html', content: page('Chairs') } }][answered];
      if (call !== undefined) return { said: [], calls: [call], cost: {}, finish: 'calls' };
      // It is still at work: the page is not touched under its hands.
      await new Promise((done) => setTimeout(done, 300));
      during = await title();
      return said('Done.');
    });
    const { ask, session, view, open } = its;
    const title = async (): Promise<string> => (await view()).pages[0]!.title;
    const shows = (words: string): Promise<true> => until(async () => (await title()) === words);
    await open('index.html');
    await shows('Lamps');
    await ask({ kind: 'send', session, text: 'Make them chairs.' });
    await shows('Chairs');
    expect(during).toBe('Lamps');
    await ask({ kind: 'undo', session, to: 0 });
    await shows('Lamps');
    await ask({ kind: 'undo', session, to: 1 });
    await shows('Chairs');
    const { edited } = await ask<{ edited: { why?: string } }>({ kind: 'save-file', session, path: 'index.html', text: page('Tables'), was: hashOf(Buffer.from(page('Chairs'))) });
    expect(edited.why).toBeUndefined();
    await shows('Tables');
    await ask({ kind: 'take-back', session, what: { path: 'index.html', to: 'before', force: true } });
    await shows('Lamps');
  }, 120_000);
});

describe.skipIf(!works)('a page as on a phone', () => {
  it('is one page to the person and the agent, whoever lays it out so; the agent reads of it with the first page it opens', async () => {
    const told: string[] = [];
    let project = '';
    const calls = (): string[] => [`browser.open '{"url":"${pathToFileURL(join(project, 'index.html')).href}"}'`, `browser.size '{"width":390}'`, 'browser.screenshot'];
    const its = await setup({ 'index.html': '<!doctype html><meta name="viewport" content="width=device-width"><title>Shop</title>' }, ({ messages }) => {
      const last = messages.at(-1)!;
      told.push(last.parts.map((part) => ('text' in part ? part.text : '')).join(''));
      const call = calls()[messages.filter((message) => message.role === 'tool').length];
      return call === undefined ? said('Done.') : { said: [], calls: [{ tool: 'shell', args: { command: `sccode call ${call}` } }], cost: {}, finish: 'calls' };
    });
    ({ project } = its);
    const { ask, session, view } = its;
    await ask({ kind: 'send', session, text: 'How is the page on a phone?' });
    await until(() => told.length === 4);
    const line = (name: string): string => told[1]!.split('\n').find((one) => one.startsWith(`- ${name} {`)) ?? '';
    expect(line('browser.size')).toMatch(/as on a phone \(width 390\)/);
    expect(line('browser.open')).toContain('or with page in that one in place of what is there');
    expect(told[2]).toContain('It is laid out at 390 × 844, with a touch screen, as on a phone.');
    expect(told[3]).toContain('in view; laid out at 390 × 844');
    const first = async (): Promise<BrowserView['pages'][number]> => (await view()).pages[0]!;
    expect(await first()).toMatchObject({ phone: true, size: { width: 390, height: 844 } });
    const phone = (on: boolean): Promise<unknown> => ask({ kind: 'browser-do', session, deed: { what: 'phone', page: 1, on } });
    await phone(false);
    expect((await first()).phone).toBeUndefined();
    await Promise.all([true, false, true, false, true].map(phone));
    expect(await first()).toMatchObject({ phone: true });
  }, 120_000);
});

describe.skipIf(!works)('a page that asks for proof that a person is there', () => {
  const files = {
    // A page of this computer is taken for a check by the box laid over it, not by its words.
    'check.html': '<title>One moment</title><main class="captcha" style="position:absolute;left:40px;top:40px;width:400px;height:260px"><h1>shop.example</h1><p>Verify you are human by completing the action below.</p><button onclick="location.href = \'list.html\'">Verify</button></main>',
    'list.html': '<title>Results</title><h1>Three lamps</h1><p>129, 159 and 199</p>',
  };
  /** Opens the check on the person's words, and says what it was told. */
  const opens = (told: string[], at: () => string) => ({ messages }: ModelRequest): Answer => {
    const last = messages.at(-1)!;
    const text = last.parts.map((part) => ('text' in part ? part.text : '')).join('');
    if (last.role !== 'tool' && text.includes('Look up')) return { said: [], calls: [{ tool: 'shell', args: { command: `sccode call browser.open '${JSON.stringify({ url: pathToFileURL(join(at(), 'check.html')).href })}'` } }], cost: {}, finish: 'calls' };
    told.push(text);
    return said('Done.');
  };

  it('is a question of its own kind to the person, with the page; over once the page goes on, and passed over with null', async () => {
    const told: string[] = [];
    let project = '';
    const its = await setup(files, opens(told, () => project), 'window');
    ({ project } = its);
    const { ask, session, view, questions, settled } = its;
    await ask({ kind: 'send', session, text: 'Look up the lamps.' });
    await until(() => questions.length > 0);
    expect(questions).toEqual([{ notice: 'question', question: expect.any(Number) as unknown, session, at: expect.any(String) as unknown, kind: 'page', text: 'One moment', page: { page: 1, url: expect.stringMatching(/\/check\.html$/) as unknown, title: 'One moment' } }]);
    expect((await view()).pages[0]!.proof).toBe(true);
    // Taken, done by the person's own hand, given back.
    await ask({ kind: 'browser-do', session, deed: { what: 'take' } });
    expect((await view()).held).toMatchObject({ waiting: true });
    await ask({ kind: 'browser-do', session, deed: { what: 'open', page: 1, address: pathToFileURL(join(project, 'list.html')).href } });
    await until(async () => (await view()).pages[0]!.title === 'Results');
    expect(settled).toEqual([]);
    await ask({ kind: 'browser-do', session, deed: { what: 'give-back' } });
    await until(() => told.length > 0);
    expect(settled).toEqual([questions[0]!.question]);
    expect(told[0]).toContain('Page 1 asked for proof that a person is there, and goes on now');
    expect(told[0]).toContain('Three lamps');

    await ask({ kind: 'send', session, text: 'Look up the lamps once more.' });
    await until(() => questions.length > 1);
    await ask({ kind: 'answer', question: questions[1]!.question, value: null });
    await until(() => told.length > 1);
    expect(told[1]).toContain('asks for proof that a person is there; the person passed over it.');
  }, 120_000);

  it('with the person away: the agent is told that no one is there, and nothing is asked', async () => {
    const told: string[] = [];
    let project = '';
    const its = await setup(files, opens(told, () => project), 'window');
    ({ project } = its);
    await its.ask({ kind: 'presence', away: true });
    await its.ask({ kind: 'send', session: its.session, text: 'Look up the lamps.' });
    await until(() => told.length > 0);
    expect(told[0]).toContain('asks for proof that a person is there; no one is there to give it now.');
    expect(its.questions).toEqual([]);
  }, 120_000);
});
