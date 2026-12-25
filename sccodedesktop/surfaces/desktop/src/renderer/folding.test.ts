/**
 * When a turn becomes one line (`course.tsx`, `conversation.tsx`): read from the record it is one from the first; one that
 * ran in view stands as it did until the next begins, for here nothing is as tall as the view; and what is not folded.
 */

import { createElement } from 'react';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';

import { openPage, type Page, type PageElement } from './pagekit.ts';
import { answers, attach, heard, type Port } from './storekit.ts';

const LOADED_MS = 60_000;
let page: Page;
let port: Port;
let act: (does: () => Promise<void>) => Promise<void>;
let line = -1;
const facts = (...some: readonly object[]): object[] => some.map((one) => ({ line: (line += 1), at: new Date(Date.UTC(2026, 0, 1) + line * 1000).toISOString(), ...one }));
const begins = (n: number): object[] => [{ kind: 'turn-start', n, after: n - 1, by: 'person' }, { kind: 'said', who: 'person', text: `question ${String(n)}` }];
const says = (text: string): object[] => [{ kind: 'model', in: 1, out: 1, finish: 'calls' }, { kind: 'said', who: 'agent', text }];
const does = (...ids: readonly string[]): object[] => ids.flatMap((id) => [{ kind: 'call', id, tool: 'read', args: { path: `${id}.ts` } }, { kind: 'result', call: id, ok: !id.startsWith('bad'), text: 'a', ms: 5 }]);
/** A step that is a script, and the call it made. */
const script = (id: string, inner: string): object[] => [{ kind: 'call', id, tool: 'python', args: { code: 'look()' } }, { kind: 'call', id: inner, parent: id, tool: 'read', args: { path: `${inner}.ts` } }, { kind: 'result', call: inner, ok: true, text: 'a', ms: 5 }, { kind: 'result', call: id, ok: true, text: 'looked', ms: 9 }];
const ends = (n: number, reason = 'done'): object => ({ kind: 'turn-end', n, reason });
const recorded = (...some: readonly object[]): Promise<void> => act(async () => facts(...some).forEach((one) => void port.give({ session: 'a', notice: 'fact', line: one })));
const goes = (running: boolean): Promise<void> => act(async () => void port.give({ session: 'a', notice: 'turn', running }));
const press = (target: PageElement): Promise<void> =>
  act(async () => page.root.listeners.get('click')?.forEach((heard) => heard({ type: 'click', target, button: 0, bubbles: true, timeStamp: performance.now(), preventDefault: () => {}, stopPropagation: () => {} })));
async function settled(): Promise<void> {
  await act(async () => void vi.advanceTimersByTime(2000));
  for (let n = 0; page.waiting() > 0 && n < 100; n += 1) await act(async () => void (vi.advanceTimersByTime(16), page.frame()));
}
/** The rows drawn, in order: their kind, and what they say. */
const rows = (): readonly { readonly kind: string; readonly text: string }[] =>
  page.root.querySelectorAll('[data-entry]').map((row) => ({ kind: (row.getAttribute('class') ?? '').replace('msg ', '').replace(/ (?:tail|enter)/g, ''), text: row.textContent }));
const kinds = (from: string): readonly string[] => rows().slice(rows().findIndex(({ text }) => text.includes(from))).map(({ kind }) => kind);

beforeAll(async () => {
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'setInterval', 'clearInterval', 'Date', 'performance'], now: Date.UTC(2026, 0, 2) });
  page = openPage();
  heard.clear();
  Object.assign(window, { addEventListener: (type: string, listener: (event: unknown) => void) => heard.set(type, (heard.get(type) ?? new Set()).add(listener)) });
  ({ act } = await import('react'));
  const { createRoot } = await import('react-dom/client');
  const { actions } = await import('./store.ts');
  const { Conversation } = await import('./conversation.tsx');
  port = attach();
  await answers(port);
  const before = facts({ kind: 'session', project: '/work' }, { kind: 'turn-start', n: 1, after: 0, by: 'person' }, { kind: 'said', who: 'person', text: 'asked before' }, ...says('Old look.'), ...does('p', 'q'), ...says('old answer'), ends(1));
  line = -1;
  const lines = facts(
    { kind: 'session', project: '/work' },
    ...begins(1), ...says('First look.'), ...script('a', 'inner'), ...does('b'), ...says('Then change.'), ...does('bad-c'), ...says('answer 1'), ends(1),
    ...begins(2), ...says('Only one.'), ...does('d'), ...says('answer 2'), ends(2),
    ...begins(3), ...does('e', 'f'), ...says('Half done.'), ...does('g', 'h'), ends(3, 'stopped'),
  );
  const opened = actions.open('a');
  await answers(port, { said: { open: { session: 'a', carried: [{ session: 'z', title: 'Before', turn: 1, lines: before }], lines, running: false, mode: 'careful', model: 'main (m)', window: 1000 } } });
  await opened;
  await act(async () => createRoot(page.root as never).render(createElement(Conversation, { id: 'a' })));
  await settled();
}, LOADED_MS);
afterAll(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe('a turn that is over', () => {
  it('is one line and its last words when it is read from the record', () => {
    expect(kinds('question 1').slice(0, 4)).toEqual(['person', 'work course-row', 'agent', 'ended']);
    const its = rows().slice(rows().findIndex(({ text }) => text.includes('question 1')));
    expect(its[1]!.text).toContain('1 步失败');
    expect(its[1]!.text).toContain('3 步');
    // Its line has said how many they were and how long they took.
    expect(its[3]!.text).not.toContain('3 步');
  });

  it('is one line in what came over from another session too', () => {
    const over = rows().findIndex(({ text }) => text.includes('以上来自「Before」'));
    expect(rows().slice(0, over).map(({ kind }) => kind)).toEqual(['person', 'work course-row', 'agent']);
  });

  it('stands as it is with a step alone, and keeps the last words of one that was stopped, with what came after them', () => {
    expect(kinds('question 2').slice(0, 5)).toEqual(['person', 'agent', 'work', 'agent', 'ended']);
    expect(kinds('question 3')).toEqual(['person', 'work course-row', 'agent', 'work', 'ended']);
    expect(rows().at(-1)!.text).toContain('4 步');
  });

  it('is not folded while it runs, nor at its end where the answer would move; it is once the next begins', async () => {
    await goes(true);
    await recorded(...begins(4), ...says('Looking.'), ...does('i', 'j'), ...says('Changing.'), ...does('k'));
    await settled();
    expect(kinds('question 4').filter((kind) => kind === 'work course-row')).toEqual([]);
    await recorded(...says('answer 4'), ends(4));
    await goes(false);
    await settled();
    expect(kinds('question 4')).toEqual(['person', 'agent', 'work', 'agent', 'work', 'agent', 'ended']);
    expect(rows().at(-1)!.text).toContain('3 步');
    await goes(true);
    await recorded(...begins(5));
    await settled();
    expect(kinds('question 4').slice(0, 4)).toEqual(['person', 'work course-row', 'agent', 'ended']);
  });
});

describe('the output of a step that failed, opened by itself', () => {
  const output = (id: string): string => `why ${id} failed`;
  const fails = (id: string): object[] => [{ kind: 'call', id, tool: 'read', args: { path: `${id}.ts` } }, { kind: 'result', call: id, ok: false, text: output(id), ms: 5 }];
  /** Whether it is on the page once what goes has gone. */
  const there = async (id: string): Promise<boolean> => (await settled(), page.root.textContent.includes(output(id)));

  it('is put away once a later step of the turn went through, whatever was said between them', async () => {
    await recorded(...says('One.'), ...does('l'), ...fails('m'));
    expect(await there('m')).toBe(true);
    await recorded(...says('Two.'), ...fails('n'));
    expect(await there('m')).toBe(true);
    expect(await there('n')).toBe(true);
    await recorded(...says('Three.'), { kind: 'call', id: 'o', tool: 'read', args: { path: 'o.ts' } });
    expect(await there('m')).toBe(true);
    await recorded({ kind: 'result', call: 'o', ok: true, text: 'a', ms: 5 });
    expect(await there('m')).toBe(false);
    expect(await there('n')).toBe(false);
  });

  it('is said to have failed all the same, and is there again when its line is pressed', async () => {
    const line = (says: string): PageElement => page.root.querySelectorAll('.stretch-line').findLast((one) => one.textContent.includes(says))!;
    expect(line('步失败').textContent).toContain('1 步失败');
    expect(line('n.ts').querySelector('.step-what')?.classList.contains('bad')).toBe(true);
    await press(line('n.ts'));
    expect(await there('n')).toBe(true);
    // Opened by hand it stays, whatever goes through after it.
    await recorded(...says('Four.'), ...does('r'));
    expect(await there('n')).toBe(true);
    await press(line('n.ts'));
    expect(await there('n')).toBe(false);
  });
});

describe('what is in the line of a turn that is over', () => {
  const its = (kind: string, says: string): PageElement => page.root.querySelectorAll(kind).find((one) => one.textContent.includes(says))!;

  it('is what was said and each step, also what a script called', async () => {
    const course = page.root.querySelectorAll('.course').find((one) => one.textContent.includes('1 步失败'))!;
    await press(course.querySelector('.course-button')!);
    await press(its('.step-line', 'First look.'));
    expect(its('.course-said', 'First look.').querySelectorAll('button').map((one) => one.textContent)).toEqual(['引用', '顺便问', '复制']);
    expect(course.textContent).toContain('inner.ts');
    await press(course.querySelector('.course-button')!);
    await settled();
    expect(course.querySelectorAll('[data-step]')).toHaveLength(0);
  });

  it('is there in a member\'s own session too', async () => {
    const [{ createRoot }, { actions }, { Conversation }] = [await import('react-dom/client'), await import('./store.ts'), await import('./conversation.tsx')];
    line = -1;
    const lines = facts({ kind: 'session', project: '/work' }, ...begins(1), ...says('Look.'), ...does('s', 't'), ...says('found'), ends(1));
    const opened = actions.open('b');
    await answers(port, { said: { open: { session: 'b', member: { lead: 'a', name: 'api' }, lines, running: false, mode: 'careful', model: 'main (m)', window: 1000 } } });
    await opened;
    const place = document.createElement('div') as unknown as PageElement;
    page.root.appendChild(place);
    await act(async () => createRoot(place as never).render(createElement(Conversation, { id: 'b' })));
    await settled();
    expect(place.querySelectorAll('.course-cell')).toHaveLength(2);
    page.root.removeChild(place);
  });
});
