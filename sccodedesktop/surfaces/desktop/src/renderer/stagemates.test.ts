/**
 * The members of a session under its line on the workbench (`stageopen.tsx`): a light for each thing that happens in one,
 * once, and none for what had happened before the workbench was looked at. The lights themselves are `stagelines.ts`.
 */

import type { MemberView } from '@sccode/session/protocol';
import { createElement, useMemo, useRef } from 'react';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';

import { openPage, type Page, type PageElement } from './pagekit.ts';
import { answers, attach, heard, type Port } from './storekit.ts';

/** The lights that were asked for on the lines of the members: whose, why they come back, and in how many ms. */
const { lit } = vi.hoisted(() => ({ lit: [] as string[] }));
vi.mock('./stagelines.ts', async (original) => ({
  ...(await original<object>()),
  stageLines: (_: unknown, shape?: { readonly node: string }) => ({
    draw: () => undefined,
    close: () => undefined,
    light: (node: string, back = '', after = 0) => void (shape?.node === 'mate' && lit.push(`${node} ${back}${back !== '' && after === 0 ? '' : ` ${String(Math.round(after))}`}`.replace('  ', ' '))),
  }),
}));
const lights = (): readonly string[] => lit.splice(0);

let page: Page;
let port: Port;
let act: (does: () => Promise<void>) => Promise<void>;
let draw: (sessions?: readonly string[]) => Promise<void>;
let leave: () => Promise<void>;

const now = (): string => new Date().toISOString();
const later = (ms: number): Promise<void> => act(async () => void vi.advanceTimersByTime(ms));
const member = (name: string, more: Partial<MemberView> = {}): MemberView => ({ session: name, name, call: `c-${name}`, task: `Look at ${name}.`, working: true, began: now(), steps: 0, tokens: 0, cached: 0, edited: [], lately: [], ...more });
const step = (id: string, path: string, ok?: boolean): MemberView['lately'][number] => ({ id, tool: 'read', args: { path }, nested: [], began: now(), ...(ok === undefined ? {} : { result: { ok } }) });
const over = (one: MemberView, more: Partial<MemberView> = {}): MemberView => ({ ...one, working: false, ended: 'done', over: now(), ...more });
let crew: readonly MemberView[] = [];
let since = '';
let doing: object = {};
/** The service tells of the members, and of what the session does. */
const told = (next: readonly MemberView[], more: object = {}): Promise<void> =>
  act(async () => {
    crew = next;
    doing = { ...doing, ...more };
    port.give({ notice: 'doing', session: 'a', doing: { turn: { n: 1, by: 'person', since }, ...(crew.length === 0 ? {} : { members: { working: crew.filter((one) => one.working).length, all: crew.length } }), ...doing } });
    port.give({ notice: 'members', session: 'a', members: crew, beside: 0 });
  });
const all = (selector: string): PageElement[] => page.root.querySelectorAll(selector);
const rows = (): readonly string[] => all('.st-mate').map((row) => row.children.map((one) => one.textContent).filter((text) => text !== '').join(' | '));
const press = (selector: string): Promise<void> => act(async () => all(selector)[0]!.click());

beforeAll(async () => {
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'setInterval', 'clearInterval', 'Date', 'performance'], now: Date.UTC(2026, 0, 2) });
  page = openPage();
  heard.clear();
  Object.assign(window, { addEventListener: (type: string, listener: (event: unknown) => void) => heard.set(type, (heard.get(type) ?? new Set()).add(listener)) });
  ({ act } = await import('react'));
  const { createRoot } = await import('react-dom/client');
  const { StageAll } = await import('./stageall.tsx');
  const { useSaying } = await import('./stagesay.tsx');
  const { waitingRows } = await import('./benchrows.ts');
  const { useStore } = await import('./store.ts');
  port = attach();
  const summaries = ['a', 'b'].map((id) => ({ id, project: '/work', title: `the ${id}`, updated: now(), running: true, turn: 1 }));
  const says = { sessions: { sessions: summaries }, get members() { return { members: crew, beside: 0 }; } };
  await answers(port, { said: says });
  const Stage = ({ sessions }: { readonly sessions: readonly string[] }) => {
    const [questions, known] = [useStore((state) => state.questions), useStore((state) => state.summaries)];
    const waiting = useMemo(() => waitingRows({ questions, summaries: known, owed: [] }), [questions, known]);
    const root = useRef<HTMLDivElement>(null);
    const saying = useSaying(root);
    return createElement('div', { ref: root }, createElement(StageAll, { sessions, waiting, held: false, look: () => undefined, saying }));
  };
  let root: ReturnType<typeof createRoot> | undefined;
  leave = async () => {
    await act(async () => root?.unmount());
    root = undefined;
  };
  draw = async (sessions = ['a']) => {
    root ??= createRoot(page.root as never);
    await act(async () => root!.render(createElement(Stage, { sessions })));
    await act(() => answers(port, { said: says }));
  };
}, 60_000);
beforeEach(async () => {
  [since, doing] = [now(), {}];
  await later(1000);
});
afterEach(async () => {
  await leave();
  await told([]);
  const { staged } = await import('./staged.ts');
  staged.set({ open: undefined });
  await later(1000);
  lights();
});
afterAll(() => {
  page.end();
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe('the members of a session, under its line', () => {
  it('each has a line: what it is at and for how long; in line, that; ended, how long it took, and how where that was not well', async () => {
    const [ada, bo, cy, di] = [member('Ada', { lately: [step('1', '/work/a.ts', true), step('2', '/work/src/b.ts')] }), member('Bo', { inLine: true }), member('Cy'), member('Di')];
    await told([ada, bo, cy, di]);
    await draw();
    await later(3000);
    expect(rows()).toEqual(['Ada | 读取 src/b.ts | 3 秒', 'Bo | 排队中', 'Cy | 正在开始 | 3 秒', 'Di | 正在开始 | 3 秒']);
    await told([ada, bo, over(cy), over(di, { ended: 'stopped' })]);
    await later(3000);
    expect(rows().slice(2)).toEqual(['Cy | 3 秒', 'Di | 已停止 | 3 秒']);
    expect(all('.st-mate').map((row) => row.querySelector('.dot')!.getAttribute('class'))).toEqual(['dot running', 'dot unread', 'dot ok', 'dot unread']);
  });

  it('those at work before it is looked at stand there, and as its line is closed and opened again', async () => {
    await told([member('Ada', { lately: [step('1', '/work/a.ts')] }), member('Bo')]);
    await later(50);
    await draw();
    expect(rows()).toHaveLength(2);
    await press('.st-name[data-act="fold"]');
    await later(1000);
    expect(rows()).toHaveLength(0);
    await press('.st-name[data-act="fold"]');
    expect(rows()).toHaveLength(2);
    expect(lights()).toEqual([]);
  });

  it('given their tasks while it is looked at: a light to each, one after another, whether they are told of together or not', async () => {
    await told([]);
    await draw();
    await later(500);
    const [ada, bo, cy] = [member('Ada'), member('Bo'), member('Cy')];
    await told([ada, bo]);
    expect(lights()).toEqual(['Ada 0', 'Bo 140']);
    await told([ada, bo, cy]);
    expect(lights()).toEqual(['Cy 280']);
    await told([ada, bo, cy]);
    await press('.st-name[data-act="fold"]');
    await later(1000);
    await press('.st-name[data-act="fold"]');
    expect(rows()).toHaveLength(3);
    expect(lights()).toEqual([]);
  });

  it('one that is given its task while the line is closed is no news once it is opened', async () => {
    await told([]);
    await draw();
    await press('.st-name[data-act="fold"]');
    await later(500);
    await told([member('Ada')]);
    await later(20);
    await press('.st-name[data-act="fold"]');
    expect([rows().length, lights()]).toEqual([1, []]);
  });

  it('told of late: one that was at work before the line was there', async () => {
    const [ada, bo] = [member('Ada'), member('Bo')];
    await told([ada]);
    await later(1000);
    await draw();
    await told([ada, bo]);
    expect([rows().length, lights()]).toEqual([2, []]);
  });

  it('a light for each step, once however often it is told; one as more is said to it; one back as it ends, and one to it with its next task', async () => {
    const ada = member('Ada');
    await told([ada, member('Bo')]);
    await later(100);
    await draw();
    const [one, two] = [step('1', '/work/a.ts'), step('2', '/work/b.ts')];
    await told([{ ...ada, lately: [one] }, member('Bo')]);
    await told([{ ...ada, lately: [one], tokens: 9 }, member('Bo')]);
    expect(lights()).toEqual(['Ada 0']);
    await told([{ ...ada, lately: [{ ...one, result: { ok: true } }, two] }, member('Bo')]);
    expect(lights()).toEqual(['Ada 0']);
    await told([{ ...ada, lately: [one, two], latest: { who: 'lead', text: 'The retries too.', joins: true } }, member('Bo')]);
    expect(lights()).toEqual(['Ada 0']);
    await told([over({ ...ada, lately: [one, two] }), member('Bo')]);
    await told([over({ ...ada, lately: [one, two] }), member('Bo')]);
    expect(lights()).toEqual(['Ada done']);
    await later(1000);
    await told([member('Ada', { task: 'Again.' }), member('Bo')]);
    expect(lights()).toEqual(['Ada 0']);
  });

  it('those in the background that end once a turn is over: they stand there until their lights are back, the last of them too', async () => {
    const [ada, bo] = [member('Ada'), member('Bo')];
    await told([ada, bo]);
    await later(1000);
    await draw();
    // The turn that gave them their tasks is over, and the next has begun.
    since = now();
    await told([ada, bo]);
    lights();
    await told([over(ada), over(bo, { ended: 'failed' })]);
    expect([rows(), lights()]).toEqual([['Ada | 1 秒', 'Bo | 未完成 | 1 秒'], ['Ada done', 'Bo failed 140']]);
    await later(1300);
    expect(rows()).toHaveLength(2);
    await later(200);
    expect([rows(), lights()]).toEqual([[], []]);
  });

  it('what waits for the person takes their place; answered, they stand there again', async () => {
    await told([member('Ada'), member('Bo')]);
    await later(100);
    await draw();
    await act(async () => port.give({ notice: 'question', question: 1, session: 'a', member: 'Ada', kind: 'key', text: 'run: npm publish', at: now() }));
    expect([rows().length, all('.st-asked').length > 0]).toEqual([0, true]);
    await act(async () => port.give({ notice: 'settled', session: 'a', question: 1 }));
    expect([rows().length, lights()]).toEqual([2, []]);
  });

  it('what the session does itself since then stands under them, in the room of its five steps, and two at the least', async () => {
    const members = (many: number): MemberView[] => Array.from({ length: many }, (_, n) => member(`m${String(n)}`));
    const crewed = members(2);
    await told(crewed);
    await later(1000);
    const lately = ['1', '2', '3', '4'].map((id) => ({ id, tool: 'shell', args: { command: `node ${id}.mjs` }, began: now(), ok: true, ms: 5 }));
    await told(crewed.map((one) => over(one)), { lately });
    await draw();
    const steps = (): readonly string[] => all('.st-open .st-steps li').map((one) => one.querySelector('em')!.textContent);
    expect([rows().length, steps()]).toEqual([2, ['node 2.mjs', 'node 3.mjs', 'node 4.mjs']]);
    const many = [...crewed, ...members(9).slice(2)].map((one) => over({ ...one, began: crewed[0]!.began! }));
    await told(many);
    expect([rows().length, steps()]).toEqual([9, ['node 3.mjs', 'node 4.mjs']]);
  });

  it('more than there is room for are told by their number, with a way to all of them', async () => {
    await told([...Array.from({ length: 4 }, (_, n) => over(member(`e${String(n)}`))), ...Array.from({ length: 10 }, (_, n) => member(`w${String(n)}`)), member('l', { inLine: true })]);
    await draw();
    expect([rows().length, rows()[0]!.split(' ')[0]]).toEqual([12, 'e3']);
    expect(all('.st-mates [data-act="members"]').map((one) => one.textContent)).toEqual(['另有 3 个成员已结束']);
  });
});

describe('the members of a session whose line is closed', () => {
  // With another at work none is open by itself.
  beforeEach(() => act(async () => port.give({ notice: 'doing', session: 'b', doing: { turn: { n: 1, by: 'person', since: now() } } })));
  afterEach(() => act(async () => port.give({ notice: 'doing', session: 'b', doing: null })));
  const dots = (): readonly (readonly string[])[] => all('.st-card').map((card) => card.querySelectorAll('.st-heads i').map((one) => one.getAttribute('class')!));
  it('a dot for each beside their number, in their order and none of them moving; none where something else is said there', async () => {
    await told([over(member('Ada')), member('Bo'), over(member('Cy'), { ended: 'failed' })]);
    await draw(['a', 'b']);
    expect([rows().length, all('.st-far')[0]!.textContent]).toEqual([0, '3 个成员']);
    expect(dots()[0]).toEqual(['dot ok still', 'dot running still', 'dot bad still']);
    await told(crew, { todo: { done: 1, all: 4, near: [] } });
    expect([dots()[0], all('.st-far')[0]!.textContent]).toEqual([[], '待办 1/4 · 3 个成员']);
  });
  it('of more than six those that have ended are left out first', async () => {
    await told([over(member('e1')), member('w1'), over(member('e2')), ...['2', '3', '4', '5'].map((n) => member(`w${n}`))]);
    await draw(['a', 'b']);
    expect(dots()[0]).toEqual(['dot running still', 'dot ok still', ...Array.from({ length: 4 }, () => 'dot running still')]);
  });
});
