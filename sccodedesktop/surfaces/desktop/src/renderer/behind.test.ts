/** What a turn waits for can go on without it, and what goes on after it is said in its last line: of members and commands, as the service tells of them. */

import type { MemberView } from '@sccode/session/protocol';
import { createElement } from 'react';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';

import { openPage, type Page, type PageElement } from './pagekit.ts';
import { answers, attach, heard, type Asked, type Port } from './storekit.ts';

let page: Page;
let port: Port;
let act: (does: () => Promise<void>) => Promise<void>;
let line = -1;
const facts = (...some: readonly object[]): object[] => some.map((one) => ({ line: (line += 1), at: new Date().toISOString(), ...one }));
const give = (...some: readonly object[]): Promise<void> => act(async () => some.forEach((one) => port.give({ session: 'a', ...one })));
const recorded = (...some: readonly object[]): Promise<void> => give(...facts(...some).map((one) => ({ notice: 'fact', line: one })));
const press = (target: PageElement): Promise<void> => act(async () => target.click());
/** Long enough that a press is of what is there by then, and what goes has gone. */
async function settled(): Promise<void> {
  await act(async () => void vi.advanceTimersByTime(2000));
  for (let n = 0; page.waiting() > 0 && n < 100; n += 1) await act(async () => void (vi.advanceTimersByTime(16), page.frame()));
}
const all = (selector: string): readonly PageElement[] => page.root.querySelectorAll(selector);
const last = (selector: string): PageElement | undefined => all(selector).at(-1);
const asked = (): readonly Asked[] => port.asked.filter((one) => one.kind === 'background-step');

const says = (text: string): object[] => [{ kind: 'model', in: 1, out: 1, finish: 'calls' }, { kind: 'said', who: 'agent', text }];
const begins = async (n: number): Promise<void> => {
  await give({ notice: 'turn', running: true });
  await recorded({ kind: 'turn-start', n, after: n - 1, by: 'person' }, { kind: 'said', who: 'person', text: `question ${String(n)}` });
};
const ends = async (n: number, reason = 'done'): Promise<void> => {
  await recorded(...says(`answer ${String(n)}`), { kind: 'turn-end', n, reason });
  await give({ notice: 'turn', running: false });
  await settled();
};
const gives = (id: string, name: string, more: object = {}): object => ({ kind: 'call', id, tool: 'member', args: { name, task: `Look at ${name}` }, ...more });
const member = (call: string, name: string, more: Partial<MemberView> = {}): MemberView => ({ session: `s-${name}`, name, call, task: `Look at ${name}`, working: true, began: new Date().toISOString(), steps: 1, tokens: 1, cached: 0, edited: [], lately: [], ...more });
const members = (...some: readonly MemberView[]): Promise<void> => give({ notice: 'members', members: some, spent: 0, beside: 0 });
const moved = (call: string, name: string): object => ({ kind: 'result', call, ok: true, text: `Member ${name} is working on it; you are told when it ends. So far: 1 step.`, ms: 120_000, session: `s-${name}` });
/** What the session does, as the workbench is told of it. */
const doing = (awaits?: { readonly members: number; readonly jobs: number }): Promise<void> => give({ notice: 'doing', doing: { ...(awaits === undefined ? {} : { awaits }) } });

const TREE = '.crew [data-act="background"]';
const LINE = '.turn-line .step-acts [data-act="background"]';
const WORDS = '转到后台 · 成员继续工作，本轮不再等待';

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
  const opened = actions.open('a');
  await answers(port, { said: { open: { session: 'a', lines: facts({ kind: 'session', project: '/work' }), running: false, mode: 'careful', model: 'main (m)', window: 1000 } } });
  await opened;
  await act(async () => createRoot(page.root as never).render(createElement(Conversation, { id: 'a' })));
  await settled();
}, 60_000);
afterAll(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe('a member the turn waits for', () => {
  it('can be sent to the background from its branch and from the line of the turn; pressed twice, it is asked for once', async () => {
    await begins(1);
    await recorded(...says('To one.'), gives('m1', 'api'));
    await members(member('m1', 'api', { awaited: true }));
    await settled();
    expect(all(TREE).map((one) => [one.textContent, one.getAttribute('title'), one.hasAttribute('hidden')])).toEqual([['转到后台', WORDS, false]]);
    expect(all(LINE).map((one) => [one.getAttribute('title'), one.hasAttribute('hidden')])).toEqual([[WORDS, false]]);
    await press(last(TREE)!);
    await press(last(TREE)!);
    expect(asked()).toMatchObject([{ session: 'a', call: 'm1' }]);
    // It was just ending, and nothing came of it: it can be pressed again.
    await act(async () => answers(port, { said: { 'background-step': { done: false } } }));
    await press(last(TREE)!);
    expect(asked()).toHaveLength(1);
    await act(async () => answers(port, { said: { 'background-step': { done: true } } }));
    expect(last('.limb .branch-meta')!.textContent).not.toContain('在后台运行');
  });

  it('there, its branch says so; the key that was pressed is gone and its room stays, so that nothing comes under another press', async () => {
    await recorded(moved('m1', 'api'));
    await members(member('m1', 'api'));
    await settled();
    expect(last('.limb')!.getAttribute('data-state')).toBe('running');
    expect(last('.limb .branch-meta')!.textContent).toContain('在后台运行');
    const room = (): readonly boolean[] => all(TREE).map((one) => one.hasAttribute('data-gone'));
    expect(room()).toEqual([true]);
    await press(last(TREE)!);
    expect(asked()).toEqual([]);
    // The turn may end before the second press of a double click has come.
    await recorded(...says('answer 1'), { kind: 'turn-end', n: 1, reason: 'done' });
    await give({ notice: 'turn', running: false });
    await act(async () => void vi.advanceTimersByTime(300));
    expect(room()).toEqual([true]);
    await settled();
    expect(room()).toEqual([]);
    expect(last('.limb .branch-meta')!.textContent).toContain('在后台运行');
  });

  it('several have one key, for those of them that the turn waits for', async () => {
    await begins(2);
    await recorded(...says('To three.'), gives('m2', 'web'), gives('m3', 'docs'), gives('m4', 'ops'), { kind: 'result', call: 'm4', ok: true, text: 'Member ops is working on it; you are told when it ends.', ms: 5, session: 's-ops' });
    await members(member('m2', 'web', { awaited: true }), member('m3', 'docs', { awaited: true, inLine: true }), member('m4', 'ops'));
    await settled();
    expect(all('.crew').at(-1)!.querySelectorAll('[data-act="background"]')).toHaveLength(1);
    await press(last(TREE)!);
    await press(last(TREE)!);
    expect(asked()).toMatchObject([{ call: 'm2' }, { call: 'm3' }]);
    await act(async () => answers(port, { said: { 'background-step': { done: true } } }));
    // One of them is back: the other has been asked for already.
    await recorded(moved('m2', 'web'));
    await press(last(TREE)!);
    expect(asked()).toEqual([]);
    await recorded(moved('m3', 'docs'));
    await members(member('m2', 'web'), member('m3', 'docs', { inLine: true }), member('m4', 'ops'));
    await settled();
    expect(all('.crew').at(-1)!.querySelectorAll('.branch-meta').map((one) => /在后台运行|排队中/.exec(one.textContent)?.[0])).toEqual(['在后台运行', '排队中', '在后台运行']);
    await ends(2);
  });

  it('one that ended by itself, its key not pressed, leaves neither the key nor its room', async () => {
    await begins(3);
    await recorded(...says('To one.'), gives('m0', 'tests'));
    await members(member('m0', 'tests', { awaited: true }));
    await settled();
    expect(all(TREE).length).toBe(1);
    await recorded({ kind: 'result', call: 'm0', ok: true, text: 'Member tests: done, 1 step.\n\nFine.', ms: 5, session: 's-tests' });
    await settled();
    expect(all(TREE).length).toBe(0);
    await ends(3);
  });

  it('has none where the service does not say that it is waited for, an older one never; nor one that a script waits for', async () => {
    await begins(4);
    await recorded(...says('To one.'), gives('m5', 'older'));
    await members(member('m5', 'older'));
    await settled();
    expect(all(TREE).length).toBe(0);
    expect(last(LINE)!.hasAttribute('hidden')).toBe(true);
    await recorded({ kind: 'result', call: 'm5', ok: true, text: 'Member older: done, 1 step.\n\nFine.', ms: 5, session: 's-older' });
    await members(member('m5', 'older', { working: false, ended: 'done' }));
    await recorded(...says('By a script.'), { kind: 'call', id: 'p1', tool: 'python', args: { code: 'ask()' } }, gives('p1.1', 'inner', { parent: 'p1' }));
    await members(member('p1.1', 'inner', { awaited: true }));
    await settled();
    await press(last('.turn-line .stretch-line')!);
    await settled();
    const row = last('.steps-in .step[data-step="p1.1"] .step-acts')!;
    expect(row.querySelectorAll('[data-act]').map((one) => [one.getAttribute('data-act'), one.hasAttribute('hidden')])).toEqual([['background', true], ['stop', false]]);
    expect(all(TREE).length).toBe(0);
    await recorded({ kind: 'result', call: 'p1.1', ok: true, text: 'Member inner: done, 1 step.\n\nFine.', ms: 5, session: 's-inner' }, { kind: 'result', call: 'p1', ok: true, text: 'Fine.', ms: 9 });
    await ends(4);
  });
});

describe('the last line of a turn', () => {
  const BEHIND = '.foot-behind';
  it.each([
    [{ members: 1, jobs: 0 }, '后台还有 1 个成员，结束后自动继续'],
    [{ members: 0, jobs: 2 }, '后台还有 2 条命令，结束后自动继续'],
    [{ members: 1, jobs: 1 }, '后台还有 1 个成员、1 条命令，结束后自动继续'],
  ])('says what goes on after it: %o', async (awaits, words) => {
    await doing(awaits);
    expect(all(BEHIND).map((one) => one.textContent)).toEqual([words]);
    expect(last('.foot')!.contains(last(BEHIND)!)).toBe(true);
  });

  it('and nothing once nothing does, whatever else still runs there; nor while a turn is under way, or of one before the last', async () => {
    await give({ notice: 'doing', doing: { jobs: 1, behind: { command: 'pnpm dev', began: new Date().toISOString() } } });
    expect(all(BEHIND).length).toBe(0);
    await doing({ members: 0, jobs: 1 });
    expect(all(BEHIND).length).toBe(1);
    await begins(5);
    await settled();
    expect(all(BEHIND).length).toBe(0);
    await doing();
    await ends(5, 'stopped');
    expect([all(BEHIND).length, last('.foot')!.textContent.includes('后台')]).toEqual([0, false]);
  });
});
