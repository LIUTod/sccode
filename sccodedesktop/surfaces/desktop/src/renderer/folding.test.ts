/**
 * When a turn becomes one line (`course.tsx`, `conversation.tsx`): read from the record it is one from the first; one that
 * ran in view keeps what was said on the way until the next begins, for here nothing is as tall as the view; and what is
 * not folded. The line stands under the person's words the whole time, over whatever the agent says.
 */

import { createElement } from 'react';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';

import { goalNews, type Goal } from '@sccode/session/goal';

import { laid, openPage, type Page, type PageElement, type PageMark } from './pagekit.ts';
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
/** A step that is a script, and the calls it made. */
const script = (id: string, ...inner: readonly string[]): object[] => [{ kind: 'call', id, tool: 'python', args: { code: 'look()' } }, ...inner.flatMap((one) => [{ kind: 'call', id: one, parent: id, tool: 'read', args: { path: `${one}.ts` } }, { kind: 'result', call: one, ok: true, text: 'a', ms: 5 }]), { kind: 'result', call: id, ok: true, text: 'looked', ms: 9 }];
const ends = (n: number, reason = 'done'): object => ({ kind: 'turn-end', n, reason });
const recorded = (...some: readonly object[]): Promise<void> => act(async () => facts(...some).forEach((one) => void port.give({ session: 'a', notice: 'fact', line: one })));
const goes = (running: boolean): Promise<void> => act(async () => void port.give({ session: 'a', notice: 'turn', running }));
const press = (target: PageElement): Promise<void> => act(async () => target.click());
async function settled(): Promise<void> {
  await act(async () => void vi.advanceTimersByTime(2000));
  for (let n = 0; page.waiting() > 0 && n < 100; n += 1) await act(async () => void (vi.advanceTimersByTime(16), page.frame()));
}
/** Another session, read from its record and drawn beside the first; it takes the count of the lines over. */
async function beside(session: string, more: object, ...some: readonly object[]): Promise<PageElement> {
  const [{ createRoot }, { actions }, { Conversation }] = [await import('react-dom/client'), await import('./store.ts'), await import('./conversation.tsx')];
  line = -1;
  const lines = facts({ kind: 'session', project: '/work' }, ...some);
  const opened = actions.open(session);
  await answers(port, { said: { open: { session, ...more, lines, running: false, mode: 'careful', model: 'main (m)', window: 1000 } } });
  await opened;
  const place = document.createElement('div') as unknown as PageElement;
  page.root.appendChild(place);
  await act(async () => createRoot(place as never).render(createElement(Conversation, { id: session })));
  await settled();
  return place;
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
    expect(kinds('question 2').slice(0, 5)).toEqual(['person', 'work', 'agent along', 'agent', 'ended']);
    expect(kinds('question 3')).toEqual(['person', 'work course-row', 'agent', 'work', 'ended']);
    expect(rows().at(-1)!.text).toContain('4 步');
  });

  it('is not folded while it runs, nor at its end where the answer would move; it is once the next begins', async () => {
    await goes(true);
    await recorded(...begins(4), ...says('Looking.'), ...does('i', 'j'), ...says('Changing.'), ...does('k'));
    await settled();
    expect(kinds('question 4')).toEqual(['person', 'work live', 'agent along', 'agent', 'ended']);
    await recorded(...says('answer 4'), ends(4));
    // Its end is in the record, and the project as it is now still being kept: the line stands where it was, and once.
    expect(kinds('question 4')).toEqual(['person', 'work live', 'agent along', 'agent along', 'agent', 'ended']);
    expect(page.root.querySelector('.turn-line')!.querySelectorAll('.course-cell')).toHaveLength(3);
    await goes(false);
    expect(kinds('question 4')).toEqual(['person', 'work live', 'agent along', 'agent along', 'agent', 'ended']);
    await settled();
    expect(kinds('question 4')).toEqual(['person', 'work course-row', 'agent along', 'agent along', 'agent', 'ended']);
    expect(rows().at(-5)!.text).toContain('3 步');
    expect(rows().at(-1)!.text).not.toContain('3 步');
    await goes(true);
    await recorded(...begins(5));
    await settled();
    expect(kinds('question 4').slice(0, 4)).toEqual(['person', 'work course-row', 'agent', 'ended']);
  });
});

describe('a step that failed in a turn under way', () => {
  const output = (id: string): string => `why ${id} failed`;
  const fails = (id: string): object[] => [{ kind: 'call', id, tool: 'read', args: { path: `${id}.ts` } }, { kind: 'result', call: id, ok: false, text: output(id), ms: 5 }];
  /** Whether it is on the page once what goes has gone. */
  const there = async (id: string): Promise<boolean> => (await settled(), page.root.textContent.includes(output(id)));
  const live = (): PageElement => page.root.querySelector('.turn-line')!;

  it('is said in the line and opens nothing, whatever follows it', async () => {
    await recorded(...says('One.'), ...does('l'), ...fails('m'));
    expect(await there('m')).toBe(false);
    expect(live().textContent).toContain('1 步失败');
    await recorded(...says('Two.'), ...fails('n'), ...says('Three.'), ...does('o'));
    expect(await there('n')).toBe(false);
    expect(live().textContent).toContain('2 步失败');
    expect(live().querySelectorAll('.course-cell.bad')).toHaveLength(2);
    expect(kinds('question 5')).toEqual(['person', 'work live', 'agent along', 'agent along', 'agent', 'ended']);
  });

  it('is read where its line is opened by hand, all the turn\'s steps in it, and goes when that is closed', async () => {
    await press(live().querySelector('.stretch-line')!);
    expect(live().querySelectorAll('.step')).toHaveLength(4);
    await press(live().querySelectorAll('.step-line').find((one) => one.textContent.includes('n.ts'))!);
    expect(await there('n')).toBe(true);
    // Opened by hand it stays, whatever goes through after it.
    await recorded(...says('Four.'), ...does('r'));
    expect(await there('n')).toBe(true);
    await press(live().querySelector('.stretch-line')!);
    expect(await there('n')).toBe(false);
  });
});

describe('where the line of a turn stands', () => {
  it('is over a short answer from the first to the last, and never under it', async () => {
    const place = await beside('over', {}, ...begins(1), ...says('said 1'), ends(1));
    const seen = (): readonly string[] => {
      const its = place.querySelectorAll('[data-entry]').map((row) => (row.getAttribute('class') ?? '').replace('msg ', '').replace(/ (?:tail|enter)/g, ''));
      return its.slice(its.lastIndexOf('person'));
    };
    const tell = (notice: object): Promise<void> => act(async () => void port.give({ session: 'over', ...notice }));
    await tell({ notice: 'turn', running: true });
    for (const one of facts(...begins(2))) await tell({ notice: 'fact', line: one });
    await settled();
    expect(seen()).toEqual(['person', 'work live', 'ended']);
    for (const one of facts({ kind: 'model', in: 1, out: 1, finish: 'stop' }, { kind: 'said', who: 'agent', parts: [{ type: 'think', text: 'A greeting.' }, { type: 'text', text: 'Good evening.' }] }, ends(2))) await tell({ notice: 'fact', line: one });
    // The room under the answer is that of its last line, which says nothing yet: at the end nothing moves.
    expect(seen()).toEqual(['person', 'work live', 'agent', 'ended']);
    await tell({ notice: 'turn', running: false });
    await settled();
    // What was thought is in its place, and the answer under it.
    expect(seen()).toHaveLength(4);
    expect(seen().slice(2)).toEqual(['agent', 'ended']);
    const rows = place.querySelectorAll('[data-entry]');
    expect(rows.at(-2)!.textContent).toContain('Good evening.');
    page.root.removeChild(place);
  });

  it('goes under what the person adds while it runs', async () => {
    const place = await beside('added', {}, ...begins(1), ...says('said 1'), ends(1));
    const tell = (notice: object): Promise<void> => act(async () => void port.give({ session: 'added', ...notice }));
    await tell({ notice: 'turn', running: true });
    for (const one of facts(...begins(2), ...says('Looking.'), ...does('g1', 'g2'), { kind: 'said', who: 'person', text: 'and that' }, ...says('Both.'))) await tell({ notice: 'fact', line: one });
    await settled();
    const its = place.querySelectorAll('[data-entry]').map((row) => (row.getAttribute('class') ?? '').replace('msg ', '').replace(/ (?:tail|enter)/g, ''));
    expect(its.slice(-4)).toEqual(['person', 'work live', 'agent', 'ended']);
    page.root.removeChild(place);
  });
});

describe('what is in the line of a turn that is over', () => {
  const its = (kind: string, says: string): PageElement => page.root.querySelectorAll(kind).find((one) => one.textContent.includes(says))!;

  it('is what was said and each step, also what a script called', async () => {
    const course = page.root.querySelectorAll('.course').find((one) => one.textContent.includes('1 步失败'))!;
    await press(course.querySelector('.course-button')!);
    await press(its('.step-line', 'First look.'));
    expect(its('.course-said', 'First look.').querySelectorAll('button').map((one) => one.textContent)).toEqual(['引用', '单独问', '复制']);
    expect(course.textContent).toContain('inner.ts');
    await press(course.querySelector('.course-button')!);
    await settled();
    expect(course.querySelectorAll('[data-step]')).toHaveLength(0);
  });

  it('is there in a member\'s own session too', async () => {
    const place = await beside('b', { member: { lead: 'a', name: 'api' } }, ...begins(1), ...says('Look.'), ...does('s', 't'), ...says('found'), ends(1));
    expect(place.querySelectorAll('.course-cell')).toHaveLength(2);
    page.root.removeChild(place);
  });
});

describe('how many steps a turn had', () => {
  it('is said once, and is how many of them are shown: its list of what is to be done is over the input', async () => {
    const plan = (id: string): object[] => [{ kind: 'call', id, tool: 'todo', args: { items: [{ text: 'look', state: 'doing' }] } }, { kind: 'result', call: id, ok: true, text: 'kept', ms: 1 }];
    const place = await beside('d', {}, ...begins(1), ...says('Look.'), ...plan('t1'), ...does('a', 'b'), ...says('Change.'), ...plan('t2'), ...does('c'), ...says('all done'), ends(1), ...begins(2), ...plan('t3'), ...does('d'), ends(2, 'stopped'),
      { kind: 'turn-start', n: 3, after: 2, by: 'app' }, { kind: 'said', who: 'app', text: goalNews({ text: 'Make the tests pass.', budget: { turns: 4 }, state: 'active' } as Goal, { turns: 0, minutes: 0, tokens: 0 }) }, ...says('Look again.'), ...plan('t4'), ...does('e', 'f'), ...says('they pass'), ends(3));
    const told = (kind: string): readonly string[] => place.querySelectorAll(kind).map((one) => one.textContent);
    expect(told('.course-facts')[0]).toMatch(/3 步18 秒$/);
    expect(told('.foot-line')[0]).toBe('');
    expect(told('.foot-line')[1]).toMatch(/ · 1 步/);
    // A turn of a goal: its words stand as the person's, over the line.
    expect(told('[data-of="3"]').slice(0, 3).map((one) => one.replace(/[\d :-]+复制$/, ''))).toEqual(['目标Make the tests pass.', '目标 · 第 1/4 轮', '已读取 2 个文件2 步12 秒']);
    expect(told('.foot-line')[2]).toBe('');
    page.root.removeChild(place);
  });
});

describe('a goal that ended with the last turn', () => {
  const goal = (more: object): object => ({ kind: 'set', what: 'goal', to: { text: 'Make the tests pass.', budget: { turns: 4 }, state: 'active', from: 0, ...more }, by: 'app' });
  const feet = (place: PageElement): readonly string[] => place.querySelectorAll('.foot-line').map((one) => one.textContent);

  it('is said at the foot of that turn, folded or not; gone once the person goes on with something else', async () => {
    const its = { kind: 'turn-start', n: 2, after: 1, by: 'app' };
    const place = await beside('goal-done', {}, goal({}), ...begins(1), ...does('a'), ...says('one'), ends(1), its, ...does('b', 'c'), ...says('two'), ends(2), goal({ state: 'done', check: 'npm test', checked: { how: 'passed', times: 2, at: '2026-12-30T08:00:00.000Z' } }));
    expect(feet(place)).toEqual([expect.stringMatching(/· 1 步$/), '目标已完成，检查已通过']);
    await act(async () => facts(...begins(3), ...says('three'), ends(3)).forEach((one) => void port.give({ session: 'goal-done', notice: 'fact', line: one })));
    await settled();
    expect(feet(place).join()).not.toContain('目标');
    page.root.removeChild(place);
  });

  it('stopped for want of a step it says why there; at a turn the person stopped, or that failed, only how it stands', async () => {
    const paused = (why: string): object => goal({ state: 'paused', why });
    const idle = await beside('goal-idle', {}, goal({}), { kind: 'turn-start', n: 1, after: 0, by: 'app' }, ...says('Soon.'), ends(1), paused('three turns in a row took no step, now waiting for the person'));
    expect(feet(idle)[0]).toMatch(/目标已暂停，尚未完成连续 3 轮没有执行任何步骤，等待处理$/);
    const stopped = await beside('goal-stopped', {}, goal({}), { kind: 'turn-start', n: 1, after: 0, by: 'app' }, ...says('Look.'), ends(1, 'stopped'), paused('the person stopped it'));
    expect(feet(stopped)[0]).toMatch(/已停止.*目标已暂停，尚未完成$/);
    const failed = await beside('goal-failed', {}, goal({}), { kind: 'turn-start', n: 1, after: 0, by: 'app' }, ...says('Look.'), { ...ends(1, 'failed'), error: 'overloaded' }, paused('the last turn failed: overloaded'));
    expect(failed.querySelector('.failure')?.textContent).toContain('目标已暂停，尚未完成。');
    // Said to be done, and then the turn failed: it is done all the same.
    const done = await beside('goal-done-failed', {}, goal({}), { kind: 'turn-start', n: 1, after: 0, by: 'app' }, ...does('a'), { ...ends(1, 'failed'), error: 'overloaded' }, goal({ state: 'done' }));
    expect(done.querySelector('.failure')?.textContent).toContain('目标已完成（由 Agent 判断）。');
    for (const place of [idle, stopped, failed, done]) page.root.removeChild(place);
  });
});

describe('words selected in what was said on the way', () => {
  it('are of one answer however many pieces it is drawn in, and not of two', async () => {
    const long = Array.from({ length: 40 }, (_, n) => `${String(n)} ${'word '.repeat(100)}`).join('\n\n');
    const place = await beside('f', {}, ...begins(1), ...says(long), ...does('a', 'b'), ...says('Changing.'), ...does('c'), ...says('answer'), ends(1));
    await press(place.querySelector('.course-button')!);
    for (const line of place.querySelectorAll('.course-chapters .step-line')) await press(line);
    await settled();
    const pieces = place.querySelectorAll('.course-said .md');
    expect(pieces.length).toBeGreaterThan(2);
    const select = async (from: PageElement, to: PageElement): Promise<boolean> => {
      const range = { startContainer: from.texts()[0], endContainer: to.texts()[0], commonAncestorContainer: from === to ? from : place, getBoundingClientRect: () => from.getBoundingClientRect() };
      Object.assign(document, { getSelection: () => ({ isCollapsed: false, rangeCount: 1, anchorNode: range.startContainer, toString: () => 'word', getRangeAt: () => range }) });
      await act(async () => (document as unknown as PageElement).listeners.get('selectionchange')!.forEach((heard) => heard({})));
      return place.querySelector('.over-words') !== null;
    };
    expect(await select(pieces[0]!, pieces[0]!)).toBe(true);
    expect(await select(pieces[0]!, pieces[1]!)).toBe(true);
    expect(await select(pieces[0]!, pieces.at(-1)!)).toBe(false);
    Object.assign(document, { getSelection: () => null });
    page.root.removeChild(place);
  });
});

describe('the way from the line of a turn to the question that waits', () => {
  it('is there once the question can be answered, and leads to the session\'s own, not to a member\'s in the same words', async () => {
    const [{ createRoot }, { getState }, { cardsOf }, { useLookedAt }] = [await import('react-dom/client'), await import('./store.ts'), await import('./answering.ts'), await import('./approve.tsx')];
    const place = await beside('g', {}, ...begins(1));
    const tell = (notice: object): Promise<void> => act(async () => void port.give({ session: 'g', ...notice }));
    const way = (): PageElement | null => place.querySelector('.asked-go');
    await tell({ notice: 'turn', running: true });
    for (const one of facts(...says('One thing first.'), { kind: 'call', id: 'q', tool: 'ask', args: { question: 'Which?' } })) await tell({ notice: 'fact', line: one });
    expect(way() === null).toBe(true);
    await tell({ notice: 'question', question: 7, kind: 'answer', text: 'Which?', member: 'api' });
    expect(way() === null).toBe(true);
    await tell({ notice: 'question', question: 8, kind: 'answer', text: 'Which?' });
    await press(way()!);
    const shown = document.createElement('div') as unknown as PageElement;
    page.root.appendChild(shown);
    await act(async () => createRoot(shown as never).render(createElement(() => String(useLookedAt(cardsOf(getState().questions))?.id))));
    expect(shown.textContent).toBe('8');
    page.root.removeChild(shown);
    page.root.removeChild(place);
  });
});

describe('the files a turn changed', () => {
  it('come as its line is put in place, not before the line is', async () => {
    const place = await beside('files', {}, ...begins(1), ...says('answer 1'), ends(1));
    const tell = (notice: object): Promise<void> => act(async () => void port.give({ session: 'files', ...notice }));
    const its = async (...some: readonly object[]): Promise<void> => {
      for (const one of facts(...some)) await tell({ notice: 'fact', line: one });
    };
    const taken = (edge: string, tree: string): object => ({ kind: 'snapshot', turn: 2, edge, tree });
    const kinds = (): readonly string[] => place.querySelectorAll('[data-entry]').map((row) => (row.getAttribute('class') ?? '').replace('msg ', '').replace(/ (?:tail|enter)/g, '')).slice(-6);
    await its(taken('start', 'a'));
    await tell({ notice: 'turn', running: true });
    await its(...begins(2), ...says('Looking.'), ...does('m', 'n'), ...says('answer 2'));
    await settled();
    await its(ends(2));
    const running = kinds();
    expect(running.slice(-4)).toEqual(['work live', 'agent along', 'agent', 'ended']);
    // The project as it is now is kept, however long after the last word that is.
    await its(taken('end', 'b'));
    expect(kinds()).toEqual(running);
    await tell({ notice: 'turn', running: false });
    expect(kinds()).toEqual(running);
    await settled();
    expect(kinds().slice(-4)).toEqual(['agent along', 'agent', 'changes', 'ended']);
    page.root.removeChild(place);
  });
});

describe('what was done between turns', () => {
  it('is told in the order it was done: a model chosen after an undo stands under it', async () => {
    const model = (to: string): object => ({ kind: 'set', what: 'model', to });
    const turn = (n: number): object[] => [...begins(n), ...says(`said ${String(n)}`), ends(n)];
    const order = (place: PageElement): readonly string[] => place.querySelectorAll('[data-entry]').map(({ textContent }) => /question|said|用时|撤销|已切换模型/.exec(textContent)?.[0] ?? '').filter((one) => one !== '');
    const place = await beside('undone', {}, model('quick (q)'), ...turn(1), ...turn(2), { kind: 'undo', to: 1, restored: [], kept: [] }, model('main (m)'));
    expect(order(place)).toEqual(['question', 'said', '用时', '撤销', '已切换模型']);
    page.root.removeChild(place);
    // Chosen before it, in the turn that stays: over it.
    const first = await beside('undone-after', {}, model('quick (q)'), ...turn(1), model('main (m)'), ...turn(2), { kind: 'undo', to: 1, restored: [], kept: [] });
    expect(order(first)).toEqual(['question', 'said', '用时', '已切换模型', '撤销']);
    page.root.removeChild(first);
  });
});

describe('a session whose tab was closed', () => {
  it('is back at the line that holds the row it was left at, where that is folded by now', async () => {
    const [{ createRoot }, { actions, getState }, { Conversation }] = [await import('react-dom/client'), await import('./store.ts'), await import('./conversation.tsx')];
    line = -1;
    const before = facts({ kind: 'session', project: '/work' }, ...begins(1), ...says('said 1'), ends(1), ...begins(2));
    const tell = (notice: object): Promise<void> => act(async () => void port.give({ session: 'e', ...notice }));
    const open = async (lines: readonly object[]): Promise<{ readonly place: PageElement; readonly leave: () => Promise<void> }> => {
      const opened = actions.open('e');
      await answers(port, { said: { open: { session: 'e', lines, running: false, mode: 'careful', model: 'main (m)', window: 1000 } } });
      await opened;
      const place = document.createElement('div') as unknown as PageElement;
      page.root.appendChild(place);
      const root = createRoot(place as never);
      await act(async () => root.render(createElement(Conversation, { id: 'e' })));
      await settled();
      return { place, leave: async () => (await act(async () => root.unmount()), page.root.removeChild(place), undefined) };
    };
    const { place, leave } = await open(before);
    await tell({ notice: 'turn', running: true });
    const its = facts(...says('Looking.'), ...does('a', 'b'), ...says('Changing.'), ...does('c', 'd'), ...says('said 2'), ends(2));
    for (const one of its) await tell({ notice: 'fact', line: one });
    await tell({ notice: 'turn', running: false });
    await settled();
    const rowsIn = (where: PageElement): PageElement[] => where.querySelectorAll('[data-entry]');
    /** A row is 100 high, and the view begins in the middle of the one that says `Changing.`. */
    let from = 0;
    laid.by = (element) => {
      if (element.classList.contains('chat')) return { top: 0, height: 300, scrollHeight: 5000 };
      const at = element.hasAttribute('data-entry') ? rowsIn(element.closest('.chat')!).indexOf(element) : -1;
      return at < 0 ? undefined : { top: at * 100 - from, height: 100 };
    };
    const at = rowsIn(place).findIndex((row) => row.textContent.includes('Changing.'));
    expect(at).toBeGreaterThan(3);
    from = at * 100 + 50;
    const { openFind, closeFind } = await import('./findbar.tsx');
    await act(async () => openFind('e', 'Looking'));
    await act(async () => void closeFind('e'));
    await leave();
    actions.close('e');
    expect(getState().tabs).not.toContain('e');
    from = 0;
    const back = await open([...before, ...its]);
    const course = rowsIn(back.place).findIndex((row) => row.classList.contains('course-row'));
    expect(course).toBeGreaterThan(0);
    // Not under the bar that lies over the view's top.
    expect(back.place.querySelector('.chat')!['scrollTop']).toBe(course * 100 - 14);
    await back.leave();
    delete laid.by;
  });
});

describe('finding in the line of a turn that is over', () => {
  const FAR = 'said before it '.repeat(16);
  const MANY = 40;
  let place: PageElement;
  const parts = (n: number): readonly PageElement[] => place.querySelectorAll('.course')[n]!.querySelectorAll('.course-chapters .step').filter((one) => one.parentNode!.parentNode!.parentNode === place.querySelectorAll('.course')[n]!.querySelector('.step-fold'));
  const opened = (n: number): readonly number[] => parts(n).flatMap((one, at) => (one.classList.contains('open') ? [at] : []));
  const count = (): string => place.querySelector('.cnt')!.textContent;
  /** What was opened for a hit is read once it is there: the line of the turn, then a part of it. */
  const read = async (): Promise<void> => (await settled(), await settled(), settled());
  /** What the hit it is at stands in. */
  const here = (): PageElement | null => (page.marks.get('find-now') as PageMark | undefined)?.ranges[0]!.startContainer!.parentNode as PageElement | null;
  const find = async (words: string): Promise<void> => {
    const { openFind, closeFind } = await import('./findbar.tsx');
    await act(async () => void closeFind('c'));
    await act(async () => openFind('c', words));
    await read();
  };
  const go = async (name: string): Promise<void> => (await press(place.querySelectorAll('.findbar .icon').find((one) => one.getAttribute('aria-label') === name)!), read());

  beforeAll(async () => {
    const chapters = (of: number, word: string): object[] => Array.from({ length: of }, (_, at) => [...says(`${FAR}${word} ${String(at)}`), ...does(`${word.slice(0, 2)}${String(at)}`)]).flat();
    const code = ['```', ...Array.from({ length: 30 }, (_, at) => (at === 2 || at === 28 ? `wren ${String(at)}` : 'line')), '```'].join('\n');
    place = await beside('c', {}, ...begins(1), ...chapters(3, 'kestrel'), ...says('done 1'), ends(1), ...begins(2), ...chapters(MANY, 'plover'), ...says('done 2'), ends(2),
      ...begins(3), ...says(`One wren.\n\n${code}`), ...script('look', ...Array.from({ length: 9 }, (_, at) => (at === 1 || at === 8 ? `wren${String(at)}` : `i${String(at)}`))), ...says('Two wrens.'), ...does('u'), ...says('done 3'), ends(3));
  });

  it('opens the part a hit is in where its line does not show it, each as it is gone to', async () => {
    await press(place.querySelectorAll('.course-button')[0]!);
    await settled();
    await find('kestrel');
    for (const at of [0, 1, 2]) {
      if (at > 0) await go('下一处');
      else while (count() !== '1/3') await go('下一处');
      expect(count()).toBe(`${String(at + 1)}/3`);
      expect(opened(0)).toContain(at);
      expect(here()?.closest('.course-said')?.textContent).toContain(`kestrel ${String(at)}`);
    }
  });

  it('opens that part only, however many hold the words before it', async () => {
    await find('plover');
    while (count() !== `1/${String(MANY)}`) await go('下一处');
    const before = opened(1);
    await go('上一处');
    expect(count()).toBe(`${String(MANY)}/${String(MANY)}`);
    expect(here()?.closest('.course-said')?.textContent).toContain(`plover ${String(MANY - 1)}`);
    expect(opened(1)).toEqual([...new Set([...before, MANY - 1])]);
  });

  it('takes nothing for a hit in what is on its way out', async () => {
    const before = opened(1);
    await press(place.querySelectorAll('.course-button')[1]!);
    await find('plover');
    expect(count()).toBe(`1/${String(MANY)}`);
    expect(here()?.closest('.course-said')?.textContent).toContain('plover 0');
    expect(opened(1)).toEqual([...new Set([0, ...before])]);
  });

  it('goes through all that a part holds: the rest of a long piece of code, a script\'s own steps', async () => {
    const all = ['One wren.', 'wren 2\n', 'wren 28', 'wren1.ts', 'wren8.ts', 'Two wrens.'];
    const at = (n: number): void => {
      expect(count()).toBe(`${String(n + 1)}/${String(all.length)}`);
      expect((page.marks.get('find-now') as PageMark).ranges[0]!.startContainer!.nodeValue).toContain(all[n]!);
    };
    await find('wren');
    while (count() !== `1/${String(all.length)}`) await go('下一处');
    for (const n of all.keys()) (at(n), await go('下一处'));
    // Closed again, and gone through from the end.
    await press(parts(2)[0]!.querySelector('.step-line')!);
    await read();
    for (const n of [...all.keys()].reverse()) (await go('上一处'), at(n));
  });
});

describe('finding in a row that is not drawn yet', () => {
  const PARTS = 12;
  /** The view of the session of this name: its first turn far above what is drawn, whose steps hold the word. */
  const far = async (session: string, ...first: readonly object[]): Promise<{ readonly place: PageElement; readonly find: (words: string) => Promise<void>; readonly go: (name: string) => Promise<void> }> => {
    const place = await beside(session, {}, ...begins(1), ...first, ends(1), ...Array.from({ length: 40 }, (_, at) => [...begins(at + 2), ...says('Long words on something else.\n\n'.repeat(40)), ends(at + 2)]).flat());
    const { openFind, closeFind } = await import('./findbar.tsx');
    const read = async (): Promise<void> => (await settled(), await settled(), settled());
    return {
      place,
      find: async (words) => (await act(async () => void closeFind(session)), await act(async () => openFind(session, words)), read()),
      go: async (name) => (await press(place.querySelectorAll('.findbar .icon').find((one) => one.getAttribute('aria-label') === name)!), read()),
    };
  };
  const here = (): PageElement | null => (page.marks.get('find-now') as PageMark | undefined)?.ranges[0]!.startContainer!.parentNode as PageElement | null;
  const count = (place: PageElement): string => place.querySelector('.cnt')!.textContent;
  /** Which parts of the first turn's line are open. */
  const opened = (place: PageElement): readonly number[] => (place.querySelector('.course-chapters')?.childNodes ?? []).flatMap((one, at) => ((one as PageElement).classList.contains('open') ? [at] : []));

  it('draws it, opens what the word is in, and marks the word', async () => {
    const { place, find } = await far('far', ...says('Looking.'), ...does('a'), ...says('Changing.'), ...does('heron'), ...says('done 1'));
    expect(place.querySelector('.course') === null).toBe(true);
    await find('heron');
    expect(count(place)).toBe('1/1');
    expect(opened(place)).toEqual([1]);
    expect(here()?.textContent).toBe('heron.ts');
    page.root.removeChild(place);
  });

  it('brings the word into view where the row it is in is taller than the view', async () => {
    const { place, find } = await far('tall', ...says(`${'Other words.\n\n'.repeat(60)}The heron.`));
    const TOP = 5000;
    laid.by = (element) => {
      if (element.classList.contains('chat')) return { top: 0, height: 900, scrollHeight: 90_000 };
      const word = element.tagName === 'P' && element.textContent === 'The heron.';
      return word || element.dataset['entry'] !== undefined ? { top: (word ? TOP : 0) - (place.querySelector('.chat')!['scrollTop'] as number), height: 20 } : undefined;
    };
    await find('heron');
    expect(count(place)).toBe('1/1');
    expect(here()?.textContent).toBe('The heron.');
    const seen = TOP - (place.querySelector('.chat')!['scrollTop'] as number);
    expect(seen > 0 && seen < 900).toBe(true);
    delete laid.by;
    page.root.removeChild(place);
  });

  it('opens of its parts that one only, come to from after it or from before', async () => {
    const parts = Array.from({ length: PARTS }, (_, at) => [...says('Going on.'), ...does(`heron${String(at)}`)]).flat();
    const { place, find, go } = await far('farther', ...parts, ...says('done 1'));
    await find('heron');
    expect(count(place)).toBe(`1/${String(PARTS)}`);
    expect(opened(place)).toEqual([0]);
    await go('上一处');
    expect(count(place)).toBe(`${String(PARTS)}/${String(PARTS)}`);
    expect(opened(place)).toEqual([0, PARTS - 1]);
    expect(here()?.textContent).toBe(`heron${String(PARTS - 1)}.ts`);
    page.root.removeChild(place);
  });
});

describe('finding words that colours, bold or a link run through', () => {
  /** What a conversation of these turns has for the words, asked for them one after another. */
  const finding = async (session: string, ...some: readonly object[]) => {
    const place = await beside(session, {}, ...some);
    const { openFind, closeFind } = await import('./findbar.tsx');
    const read = async (): Promise<void> => (await settled(), await settled(), settled());
    const count = (): string => place.querySelector('.cnt')!.textContent;
    /** What it says at once, before what is drawn for it is read. */
    const first = async (words: string): Promise<string> => (await act(async () => void closeFind(session)), await act(async () => openFind(session, words)), count());
    return {
      place,
      count,
      first,
      find: async (words: string, soon: (count: string) => void = () => {}): Promise<string> => (soon(await first(words)), await read(), count()),
      next: async (): Promise<string> => (await press(place.querySelectorAll('.findbar .icon').find((one) => one.getAttribute('aria-label') === '下一处')!), await read(), count()),
    };
  };
  const now = (): string | undefined => (page.marks.get('find-now') as PageMark | undefined)?.ranges[0]!.toString();
  const code = (at: number): string => `\`\`\`ts\nconst needle${String(at)} = read("a");\n\`\`\``;

  it('counts as many however often it goes on, through code in parts that open as they are gone to', async () => {
    const PARTS = 5;
    const { place, count, find, next } = await finding('i', ...begins(1), ...Array.from({ length: PARTS }, (_, at) => [...says(`Going on.\n\n${code(at)}`), ...does(`h${String(at)}`)]).flat(), ...says('done 1'), ends(1));
    await find('const needle');
    for (let n = 0; n < PARTS && !count().startsWith('1/'); n += 1) await next();
    for (let n = 0; n < PARTS * 2 + 1; n += 1) {
      expect(count()).toBe(`${String((n % PARTS) + 1)}/${String(PARTS)}`);
      expect(now()).toBe('const needle');
      await next();
    }
    // Its first word stands in an element of its own.
    expect(place.querySelectorAll('.course-chapters .hljs-keyword').length).toBe(PARTS);
    page.root.removeChild(place);
  });

  it('has as many in a long conversation before its rows are drawn as after', async () => {
    const TURNS = 60;
    const { place, find, next } = await finding('j', ...Array.from({ length: TURNS }, (_, at) => [...begins(at + 1), ...says(`${'Other words.\n\n'.repeat(30)}The **last** \`one\` of __all__ is in \`__init__.py\`.\n\n${code(at)}`), ends(at + 1)]).flat());
    for (const words of ['The last one of all', 'in __init__.py', 'const needle']) {
      expect((await find(words)).split('/')[1]).toBe(String(TURNS));
      for (let n = 0; n < 4; n += 1) {
        expect((await next()).split('/')[1]).toBe(String(TURNS));
        expect(now()).toBe(words);
      }
    }
    page.root.removeChild(place);
  });

  it('has as many of what is shown in part or closed: what a command printed, members, once they are drawn', async () => {
    const printed = Array.from({ length: 30 }, (_, at) => (at % 10 === 0 || at === 29 ? `teal ${String(at)}` : 'line')).join('\n');
    const member = (id: string, name: string): object[] => [{ kind: 'call', id, tool: 'member', args: { name, task: `Look at the wigeon of ${name}` } }, { kind: 'result', call: id, ok: true, text: 'Member done.', ms: 5 }];
    for (const [session, words, n] of [['l', 'wigeon', 2], ['m', 'teal', 3]] as const) {
      const { place, find } = await finding(session, ...begins(1), ...member('m1', 'api'), ...member('m2', 'web'), ...says('done 1'), ends(1), { kind: 'command', id: 'r1', command: 'make teal' }, { kind: 'command-end', id: 'r1', ok: true, text: printed, ms: 5 },
        ...Array.from({ length: 40 }, (_, at) => [...begins(at + 2), ...says('Other words.\n\n'.repeat(40)), ends(at + 2)]).flat());
      expect(place.querySelector('.own-run') === null && place.querySelector('.crew') === null).toBe(true);
      let soon = '';
      const then = await find(words, (one) => (soon = one));
      expect([soon, then].map((one) => one.split('/')[1])).toEqual([String(n), String(n)]);
      page.root.removeChild(place);
    }
  });

  it('takes no words together that stand in two blocks, cells or items, in a step and what it was done to, or beside a button', async () => {
    const { place, find } = await finding('k', ...begins(1), ...says('First **heron**\n\ncrane last\n\n| heron | crane |\n|---|---|\n| a | b |\n\n- one heron\n- crane two\n\n```ts\nconst heron = 1;\n```\n\ncrane'), ends(1), ...begins(2), ...does('crane'), ...says('answer'), ends(2));
    for (const [words, n] of [['heron', 4], ['crane', 5], ['heroncrane', 0], ['heron crane', 0], ['读取crane', 0], ['tscrane', 0], ['tsconst', 0], ['First heron', 1], ['const heron = 1', 1]] as const) expect([words, (await find(words)).split('/')[1] ?? '0']).toEqual([words, String(n)]);
    page.root.removeChild(place);
  });

  it('counts what was said and done, and not how a turn ended or what is noted beside it, drawn or not', async () => {
    const TURNS = 24;
    const noted = (at: number): object[] => (at === 20 ? [{ kind: 'set', what: 'model', to: 'other (o)', by: 'person' }, { kind: 'restore', by: 'person', changed: [{ path: '/work/x.ts', before: 'files/a', after: 'files/b' }] }] : []);
    const { place, find, next } = await finding('q', ...Array.from({ length: TURNS }, (_, at) => [...begins(at + 1), ...says(`${'Other words.\n\n'.repeat(30)}${at % 8 === 0 ? 'The token.' : 'The end.'}`), ends(at + 1), ...noted(at)]).flat());
    expect(place.textContent).toContain('2 token');
    let soon = '';
    let at = Number((await find('token', (one) => (soon = one))).split('/')[0]);
    expect(soon.split('/')[1]).toBe('3');
    for (let n = 0; n < 7; n += 1) expect(await next()).toBe(`${String((at = (at % 3) + 1))}/3`);
    await find('question 21');
    for (const words of ['已切换模型', '已还原', '复制']) expect([words, place.querySelectorAll('.note, .ended').some((one) => one.textContent.includes(words)), await find(words)]).toEqual([words, true, '无结果']);
    page.root.removeChild(place);
  });

  it('finds what the service returned of a turn that failed, drawn or not, and closed; not the words it is told in', async () => {
    const failed = (n: number): object[] => [...begins(n), { ...(ends(n, 'failed') as object), error: 'HTTP 429: too many (sora)', failure: 'rate' }];
    const { place, first, next } = await finding('w', ...failed(1), ...Array.from({ length: 22 }, (_, at) => [...begins(at + 2), ...says('Other words.\n\n'.repeat(30)), ends(at + 2)]).flat(), ...failed(24));
    const card = place.querySelector('.failure')!;
    const [text, own] = [card.textContent, [card.querySelector('b')!.textContent, card.querySelector('.btn')!.textContent]];
    for (const words of ['失败', ...own]) expect([words, text.includes(words), await first(words)]).toEqual([words, true, '无结果']);
    expect((await first('sora')).split('/')[1]).toBe('2');
    for (let n = 0; n < 3; n += 1) expect((await next()).split('/')[1]).toBe('2');
    page.root.removeChild(place);
  });

  it('finds the task a run was given, words on their way and those that stream', async () => {
    const tell = (notice: object): Promise<void> => act(async () => void port.give({ session: 'r', ...notice }));
    const { place, find } = await finding('r', { kind: 'turn-start', n: 1, after: 0, by: 'schedule' }, { kind: 'said', who: 'app', text: 'A scheduled task (daily). No one is watching this run. Count the plovers' }, ...says('Other words.\n\n'.repeat(400)), ends(1));
    let soon = '';
    expect([await find('plovers', (one) => (soon = one)), soon]).toEqual(['1/1', '1/1']);
    await tell({ notice: 'spoken', spoken: [{ parts: [{ type: 'text', text: 'Now the dunlins' }], who: 'person', at: '1' }] });
    expect(await find('the dunlins')).toBe('1/1');
    await tell({ notice: 'turn', running: true });
    for (const one of facts(...begins(2))) await tell({ notice: 'fact', line: one });
    await tell({ notice: 'live', live: { kind: 'delta', part: { type: 'text', text: 'There are **two** curlews' } } });
    expect(await find('two curlews')).toBe('1/1');
    page.root.removeChild(place);
  });

  it('counts steps, not how many they were, how long they took or how they went, nor what a button does', async () => {
    const { addComments } = await import('./comments.ts');
    const comments = Array.from({ length: 6 }, (_, at) => ({ path: 'x.ts', side: 'new' as const, from: at + 1, to: at + 1, code: 'a', words: `an egret ${String(at)}` }));
    const PARTS = [{ type: 'text', text: addComments('see these', comments) }, { type: 'text', name: 'pasted', text: 'a long text' }, { type: 'file', path: '/work/teal.txt', name: 'teal.txt', bytes: 1000 }];
    const thinks = (text: string, more: string): object[] => [{ kind: 'model', in: 1, out: 1, finish: 'calls', thinkMs: 3000 }, { kind: 'said', who: 'agent', parts: [{ type: 'think', text }, { type: 'text', text: more }] }];
    const { place, first } = await finding('s',
      { kind: 'turn-start', n: 1, after: 0, by: 'person' }, { kind: 'said', who: 'person', parts: PARTS }, ...thinks('hm', 'Looking.'), ...does('a', 'b', 'c'), ...thinks('hm', 'Then.'), ...does('bad-d', 'e'), ...says('done 1'), ends(1),
      ...begins(2), { kind: 'said', who: 'person', text: 'and that', typedAt: new Date(Date.UTC(2026, 0, 1)).toISOString() }, ...does('f'), ...thinks('hm', 'done 2'), ends(2),
      ...begins(3), ...['api', 'web'].flatMap((name) => [{ kind: 'call', id: name, tool: 'member', args: { name, task: 'Look at the wigeon' } }, { kind: 'result', call: name, ok: true, text: 'Member over.', ms: 5000 }]), ...says('done 3'), ends(3),
      ...Array.from({ length: 24 }, (_, at) => [...begins(at + 4), ...says('Other words.\n\n'.repeat(30)), ends(at + 4)]).flat());
    for (const drawn of [false, true]) {
      if (drawn) await first('Look at the wigeon');
      expect(place.querySelector('.crew') !== null).toBe(drawn);
      for (const [words, n] of [['已读取', 0], ['步', 0], ['秒', 0], ['已完成', 0], ['已思考', 0], ['补充', 0], ['粘贴', 0], ['还有', 0], ['x.ts', 0], ['teal.txt', 1], ['egret', 6], ['读取', 6]] as const) expect([drawn, words, Number((await first(words)).split('/')[1] ?? 0)]).toEqual([drawn, words, n]);
    }
    page.root.removeChild(place);
  });

  it('counts a long conversation also on a page that is never idle', async () => {
    const TURNS = 60;
    vi.stubGlobal('requestIdleCallback', () => 0);
    const { place, count, first } = await finding('busy', ...Array.from({ length: TURNS }, (_, at) => [...begins(at + 1), ...says(`${'Other words.\n\n'.repeat(10)}A shrike.`), ends(at + 1)]).flat());
    let now = 0;
    const clock = vi.spyOn(performance, 'now').mockImplementation(() => (now += 1));
    await first('shrike');
    clock.mockRestore();
    await settled();
    expect(count().split('/')[1]).toBe(String(TURNS));
    page.root.removeChild(place);
  });

  it('leaves a key typed as the bar is opened no wait for a long conversation to be counted: the number is there once it is', async () => {
    const TURNS = 60;
    const { place, count, first, next } = await finding('t', ...Array.from({ length: TURNS }, (_, at) => [...begins(at + 1), ...says(`${'Other words.\n\n'.repeat(10)}A shrike.`), ends(at + 1)]).flat());
    let now = 0;
    // Each entry takes a while to be made ready.
    const clock = vi.spyOn(performance, 'now').mockImplementation(() => (now += 1));
    const typed = await first('shrike');
    clock.mockRestore();
    expect([(place.querySelector('.findbar input') as unknown as HTMLInputElement).value, typed]).toEqual(['shrike', '']);
    await settled();
    expect(count().split('/')[1]).toBe(String(TURNS));
    expect((await next()).split('/')[1]).toBe(String(TURNS));
    // By now it takes no time.
    expect((await first('shr')).split('/')[1]).toBe(String(TURNS));
    page.root.removeChild(place);
  });
});

describe('words a session is opened at', () => {
  /** The session of this name drawn, and gone to in its first turn at these words; what is marked of them, in order. */
  const opened = async (session: string, words: readonly string[], ...some: readonly object[]): Promise<{ readonly place: PageElement; readonly marked: readonly string[] }> => {
    const place = await beside(session, {}, ...some);
    const { actions } = await import('./store.ts');
    let marked: readonly string[] = [];
    // Read as they are marked: nothing stands anywhere here, so other rows are drawn as soon as the view has moved.
    const marks = page.marks as Map<string, unknown>;
    const marking = vi.spyOn(marks, 'set').mockImplementation((name, mark) => (name === 'found' ? ((marked = (mark as PageMark).ranges.map(String)), marks) : Map.prototype.set.call(marks, name, mark) as typeof marks));
    await act(async () => void actions.openAt(session, 1, words));
    await settled();
    marking.mockRestore();
    return { place, marked };
  };
  const code = '```ts\nconst needle = read("a");\n```';

  it('are marked where colours, bold, code or a link run through them, each of several, and none over two blocks', async () => {
    const { place, marked } = await opened('n', ['the last one', 'const needle', 'needle', 'heroncrane'], ...begins(1), ...says(`See the **last** [\`one\`](a.ts), a needle.\n\nheron\n\ncrane\n\n${code}`), ends(1));
    expect(marked).toEqual(['the last one', 'needle', 'const needle']);
    page.root.removeChild(place);
  });

  it('are marked in the part that holds them, which alone is opened, code in it coloured', async () => {
    const { place, marked } = await opened('o', ['const needle'], ...begins(1), ...says('Looking.'), ...does('a'), ...says(`Changing.\n\n${code}`), ...does('b'), ...says('Going on.'), ...does('c'), ...says('done 1'), ends(1));
    expect(place.querySelector('.course-chapters')!.childNodes.map((one) => (one as PageElement).classList.contains('open'))).toEqual([false, true, false]);
    expect(marked).toEqual(['const needle']);
    page.root.removeChild(place);
  });

  it('are gone to in the piece of a long answer that says them, bold as they are, whether or not that is drawn', async () => {
    const long = Array.from({ length: 60 }, (_, at) => (at === 45 ? 'The **last** heron.' : `Other words ${String(at)}. ${'More of them. '.repeat(40)}`)).join('\n\n');
    const { place, marked } = await opened('p', ['the last heron'], ...begins(1), ...says(long), ends(1), ...Array.from({ length: 40 }, (_, at) => [...begins(at + 2), ...says('Long words on something else.\n\n'.repeat(40)), ends(at + 2)]).flat());
    expect(marked).toEqual(['The last heron']);
    page.root.removeChild(place);
  });
});

describe('a turn that gave members their tasks', () => {
  const thinks = (text: string, more = ''): object[] => [{ kind: 'model', in: 1, out: 1, finish: 'calls', thinkMs: 3000 }, { kind: 'said', who: 'agent', parts: [{ type: 'think', text }, ...(more === '' ? [] : [{ type: 'text', text: more }])] }];
  const names = ['api', 'web', 'docs'];
  const calls = names.map((name) => ({ kind: 'call', id: `m-${name}`, tool: 'member', args: { name, task: `Look at ${name}` } }));
  const came = (name: string, text = `Member ${name}: done, 2 steps.\n\n${name} is fine.`): object => ({ kind: 'result', call: `m-${name}`, ok: true, text, ms: 5000, session: `s-${name}` });
  const shown = (place: PageElement): string[] => place.querySelectorAll('[data-entry]').map((row) => (row.getAttribute('class') ?? '').replace('msg ', '').replace(/ (?:tail|enter)/g, ''));

  it('is one line, and their branches are in it', async () => {
    const place = await beside('crewed', {}, ...begins(1), ...thinks('Three parts.'), ...calls, ...names.map((name) => came(name)), ...thinks('All came back.', 'All three are fine.'), ends(1));
    expect(shown(place)).toEqual(['person', 'work course-row', 'agent', 'ended']);
    expect(place.querySelectorAll('.course-cell')).toHaveLength(3);
    expect(place.querySelector('.course-line')!.textContent).toContain('3 个成员');
    await press(place.querySelector('.course-button')!);
    expect(place.querySelectorAll('.course .crew .limb')).toHaveLength(3);
    expect(place.querySelectorAll('.course .step.thinks')).toHaveLength(2);
    expect(place.querySelectorAll('.course .crew [data-act="view"]')).toHaveLength(3);
    // A square goes to its member, also with the branches closed.
    await press(place.querySelector('.crew-head')!);
    await settled();
    expect(place.querySelectorAll('.limb')).toHaveLength(0);
    await press(place.querySelectorAll('.course-cell')[1]!);
    await settled();
    expect(place.querySelector('.arrived')!.getAttribute('data-step')).toBe('m-web');
    page.root.removeChild(place);
  });

  it('keeps those it did not wait for in view while it is the last, and what was thought in one row', async () => {
    const works = (name: string): object => came(name, `Member ${name} is working on it; you are told when it ends.`);
    const given = [...begins(1), ...thinks('Three parts.'), ...calls, ...names.map(works), ...thinks('They go on.', 'Given to three.'), ends(1)];
    const place = await beside('given', {}, ...given);
    expect(shown(place)).toEqual(['person', 'agent', 'work crew-on', 'agent', 'ended']);
    expect(place.querySelectorAll('.limb')).toHaveLength(3);
    const working = (now: boolean): object => ({ notice: 'members', session: 'given', members: names.map((name) => ({ session: `s-${name}`, name, call: `m-${name}`, task: `Look at ${name}`, working: now && name === 'web', steps: 1, tokens: 1, cached: 0, edited: [], lately: [], ...(now && name === 'web' ? {} : { ended: 'done' }) })) });
    await act(async () => void port.give(working(true)));
    // The next turn begins while one of them still works.
    for (const one of facts(...begins(2), ...says('Not yet.'), ends(2))) await act(async () => void port.give({ session: 'given', notice: 'fact', line: one }));
    await settled();
    expect(shown(place).slice(0, 4)).toEqual(['person', 'agent', 'work crew-on', 'agent']);
    // Ended, it stands there until the light from it is back.
    await act(async () => void port.give(working(false)));
    await act(async () => void vi.advanceTimersByTime(1300));
    expect(shown(place).slice(0, 4)).toEqual(['person', 'agent', 'work crew-on', 'agent']);
    expect(place.querySelectorAll('.limb').map((one) => one.dataset['state'])).toEqual(['done', 'done', 'done']);
    await settled();
    expect(shown(place).slice(0, 3)).toEqual(['person', 'work course-row', 'agent']);
    page.root.removeChild(place);
  });

  describe('and did not wait for them', () => {
    const works = (name: string): object => came(name, `Member ${name} is working on it; you are told when it ends.`);
    const stand = (session: string, web: 'working' | 'done' | 'failed'): Promise<void> =>
      act(async () => void port.give({ notice: 'members', session, members: names.map((name) => ({ session: `s-${name}`, name, call: `m-${name}`, task: `Look at ${name}`, working: name === 'web' && web === 'working', steps: 4, tokens: 1, cached: 0, edited: [], lately: [], ...(name === 'web' && web === 'working' ? {} : { ended: name === 'web' ? web : 'done', last: `${name} said this` }) })) }));

    it('keeps the branch that is read when the program\'s own turn tells of the last of them, until that is closed', async () => {
      const place = await beside('read', {}, ...begins(1), ...thinks('Three parts.', 'I give them out.'), ...calls, ...names.map(works), ...says('Given to three.'), ends(1));
      await stand('read', 'working');
      await settled();
      await press(place.querySelectorAll('.branch-line')[0]!);
      await settled();
      await stand('read', 'done');
      for (const one of facts({ kind: 'turn-start', n: 2, after: 1, by: 'app' }, { kind: 'said', who: 'app', text: 'Member web: done, 4 steps.' })) await act(async () => void port.give({ session: 'read', notice: 'fact', line: one }));
      await act(async () => void port.give({ session: 'read', notice: 'turn', running: true }));
      await settled();
      expect(place.querySelectorAll('.branch-line[aria-expanded="true"]')).toHaveLength(1);
      await press(place.querySelector('.branch-line[aria-expanded="true"]')!);
      for (const one of facts(...says('It is over.'), ends(2))) await act(async () => void port.give({ session: 'read', notice: 'fact', line: one }));
      await act(async () => void port.give({ session: 'read', notice: 'turn', running: false }));
      await settled();
      expect(shown(place)).not.toContain('work crew-on');
      page.root.removeChild(place);
    });

    it('says on its line of one that failed later what it says of one that was waited for', async () => {
      const place = await beside('later', {}, ...begins(1), ...thinks('Three parts.', 'I give them out.'), ...calls, ...names.map(works), ...says('Given to three.'), ends(1), { kind: 'turn-start', n: 2, after: 1, by: 'app' }, { kind: 'said', who: 'app', text: 'Member web: failed, 4 steps.' }, ...says('It is over.'), ends(2));
      await stand('later', 'failed');
      await settled();
      expect(place.querySelectorAll('.course-cell').map((cell) => (cell.getAttribute('class') ?? '').replace('course-cell ', ''))).toEqual(['ran', 'bad', 'ran']);
      expect(place.querySelectorAll('.course-cell')[1]!.getAttribute('aria-label')).toContain('未完成');
      expect(place.querySelector('.course-line')!.textContent).toContain('1 步失败');
      page.root.removeChild(place);
    });

    it('says so from the record: opened again with nobody asked about the members, and when that one was given more since', async () => {
      const given = [...begins(1), ...thinks('Three parts.', 'I give them out.'), ...calls, ...names.map(works), ...says('Given to three.'), ends(1)];
      const reports = ['api: done', 'web: failed (401 Unauthorized)', 'docs: done'].map((one) => ({ kind: 'said', who: 'app', text: `Member ${one}, 4 steps. It took 2 min.\n\nWhat it came to` }));
      const again = [{ kind: 'call', id: 'again', tool: 'member', args: { to: 'web', task: 'Look at web' } }, { kind: 'result', call: 'again', ok: true, text: 'Member web goes on with it; you are told when it ends.', ms: 5, session: 's-web' }];
      const place = await beside('told', {}, ...given, { kind: 'turn-start', n: 2, after: 1, by: 'app' }, ...reports, ...says('Once more.'), ...again, ...says('Given again.'), ends(2), { kind: 'turn-start', n: 3, after: 2, by: 'app' }, { kind: 'said', who: 'app', text: 'Member web: done, 2 steps.' }, ...says('All done.'), ends(3));
      const line = (): string => place.querySelector('.course-line')!.textContent;
      expect(line()).toContain('1 步失败');
      // The member as the service tells of it, which knows its last task only, in the same words.
      await stand('told', 'done');
      await settled();
      expect(line()).toContain('1 步失败');
      await press(place.querySelector('.course-button')!);
      await settled();
      expect(place.querySelectorAll('.limb').map((limb) => limb.getAttribute('data-state'))).toEqual(['done', 'failed', 'done']);
      page.root.removeChild(place);
    });
  });
});

describe('a turn that is over', () => {
  const built = (id: string): object => ({ kind: 'said', who: 'app', text: `Background job ${id} ended with exit code 0 after 12 s: pnpm build\nIts output (9 bytes) is in /home/ann/${id}.txt.\nIt ended with:\nall done` });
  const names = (of: PageElement): readonly (string | null)[] => of.querySelectorAll('[data-entry]').map((row) => row.getAttribute('data-entry'));

  it('with what ended in the background meanwhile: that is told once it is over too, whatever else was done', async () => {
    const thought = { kind: 'said', who: 'agent', parts: [{ type: 'think', text: 'Which of them?', opaque: 'o' }, { type: 'text', text: '' }] };
    const place = await beside('meanwhile', {});
    const give = (running: boolean | undefined, ...some: readonly object[]): Promise<void> =>
      act(async () => {
        if (running === true) port.give({ session: 'meanwhile', notice: 'turn', running });
        facts(...some).forEach((one) => void port.give({ session: 'meanwhile', notice: 'fact', line: one }));
        if (running === false) port.give({ session: 'meanwhile', notice: 'turn', running });
      });
    await give(true, ...begins(1), { kind: 'model', in: 1, out: 1, finish: 'calls' }, thought, built('c0.1'));
    await settled();
    await give(false, ...says('answer 1'), ends(1));
    await settled();
    expect(place.textContent).toContain('answer 1');
    expect(place.textContent).toContain('后台命令已结束 pnpm build');
    expect(place.textContent).not.toContain('0 步');
    page.root.removeChild(place);
  });

  it('has names of its own for its rows, also for what ended at the same line of the record it was forked from', async () => {
    const record = (): object[] => [...begins(1), built('c0.1'), ...does('a', 'b'), ...says('answer 1'), ends(1)];
    line = -1;
    const before = facts({ kind: 'session', project: '/work' }, ...record());
    const place = await beside('forked', { carried: [{ session: 'z', title: 'Before', turn: 1, lines: before }] }, ...record(), ...begins(2), ...says('answer 2'), ends(2));
    const its = names(place);
    page.root.removeChild(place);
    expect(its.filter((name, at) => its.indexOf(name) !== at)).toEqual([]);
  });

  it('that went on with what it had begun in the background counts both together, however its record came', async () => {
    const used = { kind: 'model', in: 4000, out: 500, finish: 'end' };
    const record = [...begins(1), used, ...does('a', 'b'), ...says('It builds.'), ends(1), { kind: 'turn-start', n: 2, after: 1, by: 'app' }, built('c0.1'), used, ...does('c', 'd'), ...says('answer 2'), ends(2), ...begins(3), ...says('answer 3'), ends(3)];
    const first = await beside('built-whole', {}, ...record);
    const whole = first.textContent;
    page.root.removeChild(first);
    const { openInParts } = await import('./opening.ts');
    // What `beside` makes of them: the same facts, read before it opens them.
    const [{ createRoot }, { actions }, { Conversation }] = [await import('react-dom/client'), await import('./store.ts'), await import('./conversation.tsx')];
    line = -1;
    const lines = facts({ kind: 'session', project: '/work' }, ...record);
    await openInParts('built-parts', async (request) => ({ id: 1, ok: true, ...('part' in request ? { part: lines, more: false } : 'inParts' in request ? { glance: { project: '/work', lines: [] } } : { session: 'built-parts', lines: [], had: lines.length }) }) as never, () => true, async () => undefined);
    const opened = actions.open('built-parts');
    await answers(port, { said: { open: { session: 'built-parts', lines, running: false, mode: 'careful', model: 'main (m)', window: 1000 } } });
    await opened;
    const place = document.createElement('div') as unknown as PageElement;
    page.root.appendChild(place);
    await act(async () => createRoot(place as never).render(createElement(Conversation, { id: 'built-parts' })));
    await settled();
    page.root.removeChild(place);
    expect(place.textContent).toBe(whole);
  });
});
