/** The column of the side question as it is drawn, against a service that answers when the test says so. */

import { createElement } from 'react';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';

import { atLeast } from '../../../../limits.ts';
import { openPage, PageElement, type Page } from './pagekit.ts';
import { answers, attach, heard, type Asked, type Port } from './storekit.ts';

type Aside = Asked & { readonly text?: string };

let page: Page;
let port: Port;
/** Told that the page changed size, as the browser does. */
let sized: (() => void) | undefined;
let act: typeof import('react').act;
let app: Awaited<ReturnType<typeof modules>>;
const modules = async () => ({ ...(await import('./store.ts')), ...(await import('./asides.ts')), ...(await import('./inputs.ts')) });
const around = (): PageElement => page.root as unknown as PageElement;
const asked: Aside[] = [];
let named = 0;
let line = 0;

beforeAll(async () => {
  page = openPage();
  heard.clear();
  Object.assign(window, { addEventListener: (type: string, listener: (event: unknown) => void) => heard.set(type, (heard.get(type) ?? new Set()).add(listener)) });
  vi.stubGlobal('ResizeObserver', class {
    readonly tell: () => void;
    constructor(tell: () => void) {
      this.tell = tell;
    }
    observe(on: PageElement): void {
      if (on.classList.contains('page')) sized = this.tell;
    }
    disconnect(): void {}
  });
  act = (await import('react')).act;
  const { createRoot } = await import('react-dom/client');
  app = await modules();
  const { SideDock } = await import('./sidedock.tsx');
  around().setAttribute('class', 'page');
  around()['offsetWidth'] = 1200;
  port = attach();
  await answers(port);
  await act(async () => createRoot(page.root as never).render(createElement(SideDock)));
}, atLeast(20_000));
afterAll(() => vi.unstubAllGlobals());

const service = async (): Promise<void> =>
  answers(port, {
    says: (request: Aside) => {
      if (request.kind === 'aside') asked.push(request);
      return request.kind === 'aside' ? { aside: `q${String((named += 1))}` } : request.kind === 'asides' ? { asides: [] } : request.kind === 'open' ? { session: request.session, lines: [{ line: 0, at: '2026-01-01T00:00:00Z', kind: 'session', project: '/work' }], running: false, mode: 'careful', model: 'main (m)', window: 1000 } : {};
    },
  });
/** At a session of its own, with the column open. */
async function at(session: string): Promise<void> {
  around()['offsetWidth'] = 1200;
  await act(async () => {
    const opened = app.actions.open(session);
    await service();
    await opened;
    app.actions.placeAside(session, 'right', true);
    await service();
  });
}
/** Asks beside it; the name the service gives. */
async function ask(session: string, text: string): Promise<string> {
  await act(async () => {
    void app.asides.ask(session, text);
    await service();
  });
  return `q${String(named)}`;
}
const tell = async (session: string, aside: string, ...facts: readonly object[]): Promise<void> =>
  act(async () => facts.forEach((fact) => port.give({ notice: 'aside', session, aside, line: { line: (line += 1), at: new Date().toISOString(), ...fact } })));
const begun = (n: number, text: string): readonly object[] => [{ kind: 'turn-start', n, after: n - 1, by: 'person' }, { kind: 'said', who: 'person', text }];
const all = (what: string): PageElement[] => page.root.querySelectorAll(what) as unknown as PageElement[];

describe('the column of the side question', () => {
  it('重试 asks the question it stands under', async () => {
    await at('again');
    const aside = await ask('again', 'One?');
    await tell('again', aside, ...begun(1, 'One?'), { kind: 'turn-end', n: 1, reason: 'stopped' });
    await ask('again', 'Two?');
    await tell('again', aside, ...begun(2, 'Two?'), { kind: 'said', who: 'agent', text: 'Second.' }, { kind: 'turn-end', n: 2, reason: 'done' });
    const [button, ...others] = all('.aside-end button');
    expect([button?.textContent, others.length]).toEqual(['重试', 0]);
    await act(async () => {
      button!.click();
      await service();
    });
    expect(asked.at(-1)?.text).toBe('One?');
  });

  it('how long it has been answered counts from when it was asked, whichever is looked at meanwhile', async () => {
    const { asides, talkOf } = app;
    await at('clock');
    const start = Date.now();
    let now = start;
    vi.useFakeTimers({ toFake: ['Date'], now });
    const after = async (seconds: number, then: () => void = () => {}): Promise<string> => {
      vi.setSystemTime((now += seconds * 1000));
      await act(async () => then());
      return all('.aside-doing').map((one) => one.textContent).join(' | ');
    };
    const look = (key: string) => (): void => asides.pick('clock', key);
    try {
      const first = await ask('clock', 'One?');
      const one = talkOf('clock')!.key;
      await tell('clock', first, ...begun(1, 'One?'));
      await after(30, () => asides.fresh('clock'));
      const second = await ask('clock', 'Two?');
      const two = talkOf('clock')!.key;
      await tell('clock', second, ...begun(1, 'Two?'));
      expect([await after(2, look(one)), await after(60, look(two))]).toEqual(['正在回答32 秒', '正在回答62 秒']);

      // Said while the one before is being answered, it waits, and is a turn of its own after that: its time goes on.
      await ask('clock', 'More to it.');
      await after(5);
      await tell('clock', second, { kind: 'said', who: 'agent', text: 'Second.' }, { kind: 'turn-end', n: 1, reason: 'done' });
      expect(await after(0)).toBe('正在回答5 秒');
      await tell('clock', second, ...begun(2, 'More to it.'));
      await after(0, look(one));
      expect(await after(4, look(two))).toBe('正在回答9 秒');

      // Asked again, from then on.
      await tell('clock', second, { kind: 'turn-end', n: 2, reason: 'stopped' });
      await after(20);
      await ask('clock', 'More to it.');
      await after(3, look(one));
      expect(await after(0, look(two))).toBe('正在回答3 秒');
    } finally {
      vi.useRealTimers();
    }
  });

  it('without room for it any more, nothing written in it: it is on the card, and the input stays the conversation’s', async () => {
    const { getState, draftOf } = app;
    await at('narrow');
    await ask('narrow', 'One?');
    expect(getState().docks['narrow']?.open).toBe('aside');
    around()['offsetWidth'] = 700;
    await act(async () => sized!());
    expect([getState().docks['narrow']?.open, getState().asideCards['narrow'], draftOf('narrow').chip]).toEqual([undefined, true, undefined]);
  });
});
