/** The line of a turn under way where no conversation is (`turnline.tsx`): what it says comes from the session alone, and what can be done to a step is done to the one it was meant for. */

import { createElement } from 'react';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';

import { openPage, type Page, type PageElement } from './pagekit.ts';
import { answers, attach, heard, type Asked, type Port } from './storekit.ts';

let page: Page;
let port: Port;
let act: (does: () => Promise<void>) => Promise<void>;
let line = -1;
const fact = (one: object): object => ({ line: (line += 1), at: new Date().toISOString(), ...one });
const give = (...some: readonly object[]): Promise<void> => act(async () => some.forEach((one) => port.give({ session: 'a', ...one })));
const recorded = (...some: readonly object[]): Promise<void> => give(...some.map((one) => ({ notice: 'fact', line: fact(one) })));
const prints = (call: string, text: string): Promise<void> => give({ notice: 'live', live: { kind: 'progress', call, text } });
const runs = (id: string, command: string): object[] => [{ kind: 'model', in: 1, out: 1, finish: 'calls' }, { kind: 'call', id, tool: 'shell', args: { command } }];
const pass = (ms: number): Promise<void> => act(async () => void vi.advanceTimersByTime(ms));
const press = (target: PageElement): Promise<void> => act(async () => target.click());
const $ = (selector: string): PageElement | null => page.root.querySelector(selector);
/** What the line says, without what only the light shows. */
const said = (selector: string): string => page.root.querySelectorAll(`.turn-words ${selector}`).filter((one) => one.closest('.turn-light') === null).map((one) => one.textContent).join(' ');
const squares = (): readonly string[] => page.root.querySelectorAll('.course-now .course-cell').map((one) => one.getAttribute('class')!.replace('course-cell ', ''));

beforeAll(async () => {
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'setInterval', 'clearInterval', 'Date', 'performance'], now: Date.UTC(2026, 0, 2) });
  page = openPage();
  heard.clear();
  Object.assign(window, { addEventListener: (type: string, listener: (event: unknown) => void) => heard.set(type, (heard.get(type) ?? new Set()).add(listener)) });
  ({ act } = await import('react'));
  const { createRoot } = await import('react-dom/client');
  const { actions } = await import('./store.ts');
  const { SessionLine } = await import('./turnline.tsx');
  port = attach();
  await answers(port);
  const opened = actions.open('a');
  await answers(port, { said: { open: { session: 'a', lines: [{ kind: 'session', project: '/work' }].map(fact), running: false, mode: 'careful', model: 'main (m)', window: 1000 } } });
  await opened;
  await act(async () => createRoot(page.root as never).render(createElement(SessionLine, { session: 'a' })));
}, 60_000);
afterAll(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe('the line of a session, by itself', () => {
  it('is there while a turn is under way, with a square for each step of it, whatever was said between them', async () => {
    expect($('.turn-line') === null).toBe(true);
    await give({ notice: 'turn', running: true });
    await recorded({ kind: 'turn-start', n: 1, after: 0, by: 'person' }, { kind: 'said', who: 'person', text: 'go' }, ...runs('r1', 'make'), { kind: 'result', call: 'r1', ok: false, text: 'no rule\n(exit code 2)', ms: 5 }, { kind: 'said', who: 'agent', text: 'Another way.' }, ...runs('r2', 'pnpm test'));
    await pass(400);
    expect(squares()).toEqual(['bad', 'now']);
    expect(said('.object')).toBe('pnpm test');
    expect($('.stretch-line')!.textContent).toContain('1 步失败');
  });

  it('says the last line a command printed, as it ended up and without its colours; the rest is there once it is opened by hand', async () => {
    await prints('r2', 'RUN\n\u001b[32m✓\u001b[0m one\n10 %\r55 %\r100 %\n');
    await pass(400);
    expect(said('.prints')).toBe('100 %');
    expect($('.tail-box') === null).toBe(true);
    await press($('.stretch-line')!);
    expect($('.tail-box')!.textContent).toBe('RUN\n✓ one\n100 %');
    expect(page.root.querySelectorAll('.step')).toHaveLength(2);
    await press($('.stretch-line')!);
    await pass(400);
    expect($('.tail-box') === null).toBe(true);
  });
});

describe('what can be done to the step that runs', () => {
  const button = (what: string): PageElement => $(`.step-acts [data-act="${what}"]`)!;
  const asked = (kind: string): readonly Asked[] => port.asked.filter((one) => one.kind === kind);

  it('is not done to the one that took its place just before the press', async () => {
    await recorded({ kind: 'result', call: 'r2', ok: true, text: 'ok', ms: 5 }, ...runs('r3', 'pnpm build'));
    await pass(100);
    await press(button('background'));
    expect(asked('background-step')).toEqual([]);
    await pass(400);
    await press(button('background'));
    expect(asked('background-step')).toMatchObject([{ call: 'r3' }]);
  });

  it('is as if nothing was pressed where the step was over by then', async () => {
    const { getState } = await import('./store.ts');
    expect(getState().problem).toBeUndefined();
    expect(button('background').getAttribute('aria-disabled')).toBe('true');
    await act(async () => answers(port, { said: { 'background-step': { done: false } } }));
    expect(getState().problem).toBeUndefined();
    expect(button('background').getAttribute('aria-disabled')).toBe('false');
    // Nothing runs: the room is kept, and a press in it asks for nothing.
    await recorded({ kind: 'result', call: 'r3', ok: true, text: 'ok', ms: 5 });
    await pass(400);
    expect($('.step-acts')!.hasAttribute('data-on')).toBe(false);
    await press(button('stop'));
    expect(asked('stop-step')).toEqual([]);
  });

  it('a turn given up while the model is asked again is the one of this line, whichever session is in front', async () => {
    const { actions, getState } = await import('./store.ts');
    const other = actions.open('b');
    await answers(port, { said: { open: { session: 'b', lines: [{ line: 0, at: new Date().toISOString(), kind: 'session', project: '/work' }], running: false, mode: 'careful', model: 'main (m)', window: 1000 } } });
    await act(async () => other);
    expect(getState().active).toBe('b');
    await give({ notice: 'live', live: { kind: 'retry', attempt: 1, inMs: 60_000, reason: 'overloaded' } });
    await pass(400);
    await press($('.turn-acts [data-act="give-up"]')!);
    expect(asked('stop')).toMatchObject([{ session: 'a' }]);
  });

  it('goes with the line as the turn ends', async () => {
    await recorded({ kind: 'said', who: 'agent', text: 'Done.' }, { kind: 'turn-end', n: 1, reason: 'done' });
    await give({ notice: 'turn', running: false });
    expect($('.turn-line') === null).toBe(true);
  });
});

describe('a turn that was under way as the window opened', () => {
  let shown: { unmount(): void } | undefined;
  /** The line of a session as the service gives it then. */
  const opens = async (session: string, lines: readonly object[], more: object = {}): Promise<void> => {
    const { actions } = await import('./store.ts');
    const { SessionLine } = await import('./turnline.tsx');
    const { createRoot } = await import('react-dom/client');
    line = -1;
    const whole = [{ kind: 'session', project: '/work' }, { kind: 'turn-start', n: 1, after: 0, by: 'person' }, { kind: 'said', who: 'person', text: 'go' }, ...lines].map(fact);
    const opened = actions.open(session);
    await answers(port, { said: { open: { session, lines: whole, running: true, mode: 'careful', model: 'main (m)', window: 1000, ...more } } });
    await opened;
    const place = document.createElement('div') as unknown as PageElement;
    await act(async () => shown?.unmount());
    page.root.appendChild(place);
    const root = createRoot(place as never);
    shown = root;
    await act(async () => root.render(createElement(SessionLine, { session })));
    await pass(400);
  };

  it('nothing is said of a command having printed nothing while it runs; one in the background is said to be there', async () => {
    await opens('c', runs('c1', 'pnpm build'));
    await press($('.stretch-line')!);
    expect($('.tail-box')!.textContent).toBe('');
    await give({ session: 'c', notice: 'fact', line: fact({ kind: 'result', call: 'c1', ok: true, text: '(no output)', ms: 5 }) });
    await pass(400);
    expect($('.tail-box')!.textContent).toBe('没有输出');

    await opens('d', [...runs('d1', 'pnpm dev'), { kind: 'result', call: 'd1', ok: true, text: 'Running in the background as job c1.1. What it prints goes to files/c1.1.txt; you are told when it ends. So far it printed:\nLocal: http://localhost:5173/', ms: 5 }]);
    await press($('.stretch-line')!);
    expect($('.tail-box')!.textContent).toBe('在后台运行，结束时告知模型。');
  });

  it('a member that waits for a yes is said to wait in its own session, and not in its lead\u2019s', async () => {
    await opens('m', runs('m1', 'git push'), { member: { lead: 'a', name: 'anna' } });
    await give({ notice: 'question', question: 1, at: new Date().toISOString(), member: 'anna', kind: 'key', text: 'run: git push' });
    await pass(400);
    expect($('.turn-line')!.textContent).toContain('待批准');
    const { getState, waitsForYes } = await import('./store.ts');
    expect(waitsForYes(getState(), 'a')).toBe(false);
  });
});
