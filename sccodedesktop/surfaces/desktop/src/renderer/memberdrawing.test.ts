/** What of the members' columns is drawn again while they work, counted as React does it: words that come draw the end of their own column, once a frame however many pieces come in it. */

import type { MemberView } from '@sccode/session/protocol';
import { createElement } from 'react';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';

import { drawnSince, openPage, type Page } from './pagekit.ts';
import { answers, attach, heard, type Port } from './storekit.ts';

let page: Page;
let port: Port;
let act: (does: () => Promise<void>) => Promise<void>;
/** The last line of each member's record. */
const at = new Map<string, number>();
const fact = (session: string, one: object): object => {
  at.set(session, (at.get(session) ?? -1) + 1);
  return { line: at.get(session), at: new Date().toISOString(), ...one };
};
const STEPS = 20;
const recordOf = (session: string): object[] =>
  [
    { kind: 'session', project: '/work' },
    { kind: 'turn-start', n: 1, after: 0, by: 'agent' },
    { kind: 'said', who: 'person', text: `task of ${session}` },
    ...Array.from({ length: STEPS }, (_, n) => [
      { kind: 'said', who: 'agent', text: `Part ${String(n)}.` },
      { kind: 'call', id: `c${String(n)}`, tool: 'read', args: { path: `src/${String(n)}.ts` } },
      { kind: 'result', call: `c${String(n)}`, ok: true, text: 'a', ms: 5 },
    ]).flat(),
  ].map((one) => fact(session, one));
const member = (name: string): MemberView => ({ name, session: name, task: `task of ${name}`, working: true, began: new Date().toISOString(), steps: STEPS, tokens: 100, cached: 0, edited: [], lately: [] }) as unknown as MemberView;
const given = (...some: readonly object[]): Promise<void> => act(async () => some.forEach((one) => port.give(one)));
const words = (session: string, text: string): object => ({ notice: 'live', session, live: { kind: 'delta', part: { type: 'text', text } } });
const frame = (): Promise<void> => act(async () => void page.frame());
/** Until every word is out: they come by the clock, however fast the frames do. */
const settled = async (): Promise<void> => {
  while (page.waiting() > 0) await act(async () => (await new Promise((done) => setTimeout(done, 10)), void page.frame()));
  drawnSince();
};
const count = (name: string): number => drawnSince().filter((one) => one.name === name).length;

beforeAll(async () => {
  page = openPage();
  heard.clear();
  Object.assign(window, { addEventListener: (type: string, listener: (event: unknown) => void) => heard.set(type, (heard.get(type) ?? new Set()).add(listener)) });
  ({ act } = await import('react'));
  const { createRoot } = await import('react-dom/client');
  const { actions, getState } = await import('./store.ts');
  const { MemberColumns } = await import('./membercolumns.tsx');
  port = attach();
  await answers(port);
  const opened = actions.open('lead');
  await answers(port);
  await opened;
  const lead = getState().sessions['lead']!;
  await act(async () => createRoot(page.root as never).render(createElement(MemberColumns, { session: lead, members: ['a', 'b'].map(member), asking: () => undefined })));
  for (const one of ['a', 'b']) await act(() => answers(port, { held: (asked) => asked.session !== one, said: { open: { session: one, lines: recordOf(one), running: true, mode: 'careful', model: 'main (m)', window: 1000 } } }));
  await settled();
}, 60_000);
afterAll(() => vi.unstubAllGlobals());

describe('members side by side while they write', () => {
  it('begins with the whole of each record', () => {
    expect(page.root.textContent).toContain('task of a');
    expect(page.root.textContent).toContain(`Part ${String(STEPS - 1)}.`);
  });

  it('draws a column once a frame for all that came in it, and none of its rows before', async () => {
    for (let n = 0; n < 30; n += 1) await given(words('a', `${String(n)} `), words('b', `${String(n)} `));
    expect(drawnSince()).toEqual([]);
    await frame();
    const drawn = drawnSince();
    expect(drawn.filter((one) => one.name === 'Rows')).toHaveLength(2);
    expect(drawn.filter((one) => one.name === 'Said')).toHaveLength(2);
    expect(drawn.filter((one) => ['StepRow', 'Column', 'Tell'].includes(one.name))).toEqual([]);
    await settled();
    await given(words('a', 'more'));
    await frame();
    // The other column writes nothing: nothing of it is gone through, but the seconds it has been at work when one is over.
    expect(new Set(drawnSince().flatMap((one) => (one.name === 'Took' ? [] : [one.under[0]])))).toEqual(new Set(['a']));
  });

  it('keeps the words where they are as they reach the record, and draws the new row alone', async () => {
    await settled();
    const last = (): unknown => page.root.querySelectorAll('.mc-record')[0]!.querySelectorAll('li').at(-1);
    const row = last();
    await given({ notice: 'fact', session: 'a', line: fact('a', { kind: 'said', who: 'agent', text: `${Array.from({ length: 30 }, (_, n) => `${String(n)} `).join('')}more` }) });
    await frame();
    expect(last()).not.toBe(row);
    expect(page.root.querySelectorAll('.mc-record')[0]!.querySelectorAll('li').at(-2)).toBe(row);
    expect(count('Said')).toBeLessThanOrEqual(1);
    await given({ notice: 'fact', session: 'a', line: fact('a', { kind: 'call', id: 'next', tool: 'read', args: { path: 'next.ts' } }) });
    await frame();
    expect(count('StepRow')).toBe(1);
  });

  it('asks once for a record of which a line was missed', async () => {
    await settled();
    port.asked.length = 0;
    at.set('b', at.get('b')! + 1);
    for (let n = 0; n < 5; n += 1) await given({ notice: 'fact', session: 'b', line: fact('b', { kind: 'model', in: 1, out: 1 }) });
    expect(port.asked.filter((one) => one.kind === 'open')).toHaveLength(1);
  });
});
