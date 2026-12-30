/** The foot of the workbench, against a service that answers when the test says so: who the words go to, and what is left where. */

import { mkdirSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { openHost, type Request, type Response } from '@sccode/session';
import { createElement, useMemo, useRef, type ReactElement } from 'react';
import { describe, expect, it, onTestFinished, vi } from 'vitest';

import { atLeast } from '../../../../limits.ts';
import { posixShell, until } from '../../../../session/testing.ts';
import { openPage, PageElement } from './pagekit.ts';
import type { Fn } from './slash.ts';
import { answers, attach, eachAlone, heard, kept, type Asked } from './storekit.ts';

eachAlone();

const summary = (id: string, more: object = {}) => ({ id, project: '/work/shop', title: `the ${id}`, updated: '2026-12-26T01:00:00.000Z', last: 'words', running: false, turn: 1, ...more });
/** The window at its workbench with these sessions, and the foot open. */
async function begun(summaries: readonly object[], tabs: readonly string[] = []) {
  kept.set('sccode.window', JSON.stringify({ tabs, used: tabs }));
  const store = await import('./store.ts');
  // Only now: a document makes the settings dress it.
  vi.stubGlobal('document', { hasFocus: () => true, addEventListener: () => undefined });
  vi.doMock('./panels.tsx', () => ({ toggleSmallWindow: () => undefined }));
  const inputs = await import('./inputs.ts');
  const { staged } = await import('./staged.ts');
  const bar = await import('./benchbar.ts');
  const port = attach();
  /** All that was asked, answered or not. */
  const asked: Asked[] = [];
  const pass = port.postMessage.bind(port);
  port.postMessage = (message) => (asked.push(message), pass(message));
  const said = { sessions: { sessions: summaries } };
  await answers(port, { said });
  /** What was asked while `what` was done, as `kind session`. */
  const done = async <T>(what: Promise<T>, wrong?: (asked: Asked) => string | undefined): Promise<T> => {
    await answers(port, { said, ...(wrong === undefined ? {} : { wrong }) });
    return what;
  };
  const told = (kind: string): string[] => asked.filter((one) => one.kind === kind).map((one) => `${String(one.session)}: ${String((one as { text?: unknown }).text)}`);
  const others = () => bar.othersOf(bar.foot.get().ids, () => {});
  const say = (text: string) => others().say(text, [], { later: false, draft: { text }, files: [] });
  return { ...store, ...inputs, ...bar, staged, asked, done, told, others, say };
}

describe('who the words at the foot go to', () => {
  it('nobody is chosen: nothing is sent, and it is said that a session is missing', async () => {
    const { foot, raise, others, told } = await begun([summary('a'), summary('b')]);
    raise();
    expect(foot.get()).toMatchObject({ on: true, ids: [], lacks: false });
    expect(others().refuses()).toBe(true);
    expect(foot.get()).toMatchObject({ lacks: true, who: true });
    expect(told('send')).toEqual([]);
  });

  it('the one alone in sight is meant until another is chosen, and no more once the foot is a line again', async () => {
    const { foot, raise, lower, add, drop, staged } = await begun([summary('a'), summary('b')]);
    staged.set({ stood: ['a'], on: 'a' });
    raise();
    expect(foot.get()).toMatchObject({ ids: ['a'], itself: true });
    lower();
    expect(foot.get().ids).toEqual([]);
    raise();
    add('b');
    expect(foot.get()).toMatchObject({ ids: ['a', 'b'], itself: false });
    drop('a');
    drop('b');
    // Two presses of Backspace at once, and one more: there is nobody left to take away.
    drop('b');
    expect(foot.get().ids).toEqual([]);
  });

  it('what is written stays while one is elsewhere, with who it is for, also after the window was closed', async () => {
    const { foot, raise, lower, add, keepDraft, FOOT, written } = await begun([summary('a')]);
    raise();
    add('a');
    keepDraft(FOOT, { text: 'half a word' });
    expect(written()).toBe(true);
    lower();
    expect(foot.get()).toMatchObject({ on: false, ids: ['a'] });
    expect(JSON.parse(kept.get('sccode.foot') ?? 'null')).toEqual(['a']);
  });

  it('the list: those on the stage in their places, then those used last; one chosen already is not there; by name or folder', async () => {
    const { whoRows, staged } = await begun([
      summary('old', { updated: '2026-12-20T01:00:00.000Z' }),
      summary('new', { updated: '2026-12-26T01:00:00.000Z' }),
      summary('b', { running: true }),
      summary('a', { running: true, project: '/work/docs' }),
      summary('put away', { archived: '2026-12-01' }),
      summary('never', { last: undefined }),
    ]);
    staged.set({ stood: ['a', 'b'] });
    const names = (query: string, ids: readonly string[] = []) => whoRows(query, ids).map((row) => row.key);
    expect(names('')).toEqual(['a', 'b', 'new', 'old']);
    expect(whoRows('', []).map((row) => row.to?.under)).toEqual(['发送给', '发送给', '最近结束', '最近结束']);
    expect(names('', ['a'])).toEqual(['b', 'new', 'old']);
    expect(names('THE N')).toEqual(['new']);
    expect(names('docs')).toEqual(['a']);
  });

  it('one that is deleted meanwhile is written to no more', async () => {
    const { foot, raise, add, stillThere } = await begun([summary('a'), summary('b')]);
    raise();
    add('a');
    add('b');
    stillThere(['b']);
    expect(foot.get().ids).toEqual(['b']);
  });
});

describe('words sent from the foot', () => {
  it('go to each once, one after another, and those chosen stay chosen', async () => {
    const { foot, raise, add, say, done, told, getState, BENCH } = await begun([summary('a'), summary('b')]);
    raise();
    add('a');
    add('b');
    expect(await done(say('go on'))).toBe(true);
    expect(told('send')).toEqual(['a: go on', 'b: go on']);
    expect(foot.get().ids).toEqual(['a', 'b']);
    expect([getState().active, getState().tabs]).toEqual([BENCH, []]);
  });

  it('one that does not take them keeps none of the others from it: the words are back for it alone', async () => {
    const { foot, raise, add, say, done, told, getState } = await begun([summary('a'), summary('b'), summary('c')]);
    raise();
    for (const id of ['a', 'b', 'c']) add(id);
    const sent = say('go on');
    expect(await done(sent, ({ kind, session }) => (kind === 'send' && session === 'b' ? 'the disk is full' : undefined))).toBe(false);
    expect(told('send')).toEqual(['a: go on', 'b: go on', 'c: go on']);
    expect(foot.get()).toMatchObject({ on: true, ids: ['b'] });
    expect(getState().problem?.what).toBe('the b：消息未发送');
  });

  it('other words are written by then: these go into the input of the one they were for, and it is said', async () => {
    const { foot, raise, add, say, done, keepDraft, draftOf, FOOT, getState } = await begun([summary('a'), summary('b')]);
    raise();
    add('a');
    add('b');
    const sent = say('go on');
    keepDraft(FOOT, { text: 'something else' });
    expect(await done(sent, ({ kind, session }) => (kind === 'send' && session === 'b' ? 'the disk is full' : undefined))).toBe('kept');
    expect(draftOf('b').text).toBe('go on');
    expect(draftOf('a').text).toBe('');
    expect(draftOf(FOOT).text).toBe('something else');
    expect(foot.get().ids).toEqual(['a', 'b']);
    expect(getState().message?.text).toBe('未发送的文字已放入「the b」的输入框');
  });
});

describe('functions at the foot', () => {
  const fn = (id: string, more: Partial<Fn> = {}): Fn => ({ id, group: 'session', name: id, hint: '', icon: 'x', how: 'run', ...more }) as Fn;
  const ALL = ['stop', 'goal', 'compact', 'run', 'find', 'settings', 'mode'].map((id) => fn(id));

  it('a slash lists what is done without going there, the rest by its name; what takes one session cannot be chosen for two', async () => {
    const { listed } = await begun([summary('a', { running: true }), summary('b')]);
    const ids = (typed: string, who: readonly string[]) => listed(ALL, typed, who).map((item) => (item.off === true ? `(${item.id})` : item.id));
    expect(ids('', ['a'])).toEqual(['stop', 'goal', 'compact', 'run', 'mode']);
    expect(ids('', ['a', 'b'])).toEqual(['stop', '(goal)', 'compact', '(run)', 'mode']);
    expect(ids('', ['b'])).toEqual(['goal', 'compact', 'run', 'mode']);
    expect(ids('fi', ['a'])).toContain('find');
  });

  it('one chosen before a session waits for it; then it is done for that one, and only once', async () => {
    const { foot, raise, add, others, done, told } = await begun([summary('a', { running: true })]);
    raise();
    expect(others().does(fn('stop'), '')).toBe(true);
    expect(foot.get()).toMatchObject({ who: true, fn: { item: { id: 'stop' } } });
    add('a');
    expect(told('stop')).toEqual([]);
    expect(others().first()).toBe(true);
    await done(Promise.resolve());
    expect(told('stop')).toHaveLength(1);
    expect(foot.get().fn).toBeUndefined();
    expect(others().first()).toBe(false);
  });

  it('a value is set for each of them, whether they have a tab or not', async () => {
    const { raise, add, others, done, asked } = await begun([summary('a'), summary('b')], ['a']);
    raise();
    add('a');
    add('b');
    expect(others().does(fn('mode', { of: { id: 'mode', value: 'ask' } } as Partial<Fn>), '')).toBe(true);
    await done(Promise.resolve());
    expect(asked.filter((one) => one.kind === 'mode').map((one) => [one.session, (one as { mode?: unknown }).mode])).toEqual([
      ['a', 'ask'],
      ['b', 'ask'],
    ]);
  });
});

describe('words written on a session\'s own card', () => {
  const fn = (id: string, more: Partial<Fn> = {}): Fn => ({ id, group: 'session', name: id, hint: '', icon: 'x', how: 'run', ...more }) as Fn;
  /** The writing on the card of `a`, and how often it ended or was opened again. */
  const card = (all: Awaited<ReturnType<typeof begun>>) => {
    const went = { left: 0, back: 0 };
    const its = all.onlyTo('a', () => (went.left += 1), () => (went.back += 1));
    return { went, its, say: (text: string, later = false) => its.say(text, [], { later, draft: { text }, files: [] }) };
  };

  it('go to that one, whoever is chosen at the foot; no tab opens for it', async () => {
    const all = await begun([summary('a'), summary('b')]);
    all.raise();
    all.add('b');
    const { its, say } = card(all);
    expect(await all.done(say('go on'))).toBe(true);
    expect(all.told('send')).toEqual(['a: go on']);
    expect([its.refuses(), its.first(), all.foot.get().ids]).toEqual([false, false, ['b']]);
    expect([all.getState().active, all.getState().tabs]).toEqual([all.BENCH, []]);
  });

  it('it closes as they go, and opens again when they are not taken', async () => {
    const all = await begun([summary('a')]);
    const { its, went, say } = card(all);
    const taken = say('go on');
    its.went!(taken);
    expect(went).toEqual({ left: 1, back: 0 });
    expect(await all.done(taken, ({ kind }) => (kind === 'send' ? 'the disk is full' : undefined))).toBe(false);
    expect(went).toEqual({ left: 1, back: 1 });
    its.went!(Promise.resolve(true));
    await Promise.resolve();
    expect(went).toEqual({ left: 2, back: 1 });
  });

  it('a function is done for that one alone, and the writing ends', async () => {
    const all = await begun([summary('a', { running: true }), summary('b', { running: true })]);
    all.raise();
    all.add('b');
    const { its, went } = card(all);
    expect(its.does(fn('stop'), '')).toBe(true);
    await all.done(Promise.resolve());
    expect(all.asked.filter((one) => one.kind === 'stop').map((one) => one.session)).toEqual(['a']);
    expect(went.left).toBe(1);
    // A goal is written here first.
    expect(its.does(fn('goal'), '')).toBe(false);
    expect(went.left).toBe(1);
  });

  it('the lists are those of the foot for one session, without what opens it', async () => {
    const { its } = card(await begun([summary('a')]));
    const ids = (items: readonly Fn[]) => items.map((one) => one.id);
    const some = ['stop', 'goal', 'compact', 'find', 'settings', 'mode'].map((id) => fn(id));
    expect(ids(its.lists(some, ''))).toEqual(['goal', 'compact', 'mode']);
    expect(ids(its.adds(['mention', 'aside', 'compact', 'goal'].map((id) => fn(id))))).toEqual(['mention', 'goal']);
  });
});

describe('a session that is over, with the service itself', () => {
  it('another model chosen for it at the foot is the one its next words are asked of', async () => {
    const root = mkdtempSync(join(tmpdir(), 'sccode-benchbar-'));
    mkdirSync(join(root, 'project'));
    /** Which model answered, each time. */
    const of: string[] = [];
    /** The models its record says were chosen. */
    const chosen: unknown[] = [];
    let turns = 0;
    let tell: (message: unknown) => void = () => undefined;
    const host = openHost(
      {
        home: join(root, '.sccode'),
        confinement: { kind: 'none', working: false, why: 'test', wrap: (argv) => [...argv] },
        shell: posixShell,
        env: process.env,
        scheduleEveryMs: 0,
        connect: (_name, { model }) => ({ model: { ask: () => (of.push(model), Promise.resolve({ said: [{ type: 'text' as const, text: 'Done.' }], calls: [], cost: {}, finish: 'end' as const })) } }),
      },
      (notice) => {
        if (notice.notice === 'turn' && !notice.running) turns += 1;
        if (notice.notice === 'fact' && notice.line.kind === 'set' && notice.line.what === 'model') chosen.push(notice.line.to);
        tell(notice);
      },
    );
    let id = 1_000_000;
    const ask = (request: object): Promise<Response> => host.handle({ ...request, id: (id += 1) } as Request);
    try {
      await ask({ kind: 'save-settings', models: { default: 'main', models: { main: { protocol: 'openai', model: 'm' }, other: { protocol: 'openai', model: 'o' } } }, keys: { main: 'k', other: 'k' } });
      const { session } = (await ask({ kind: 'open', project: join(root, 'project') })) as Extract<Response, { lines: unknown }>;
      await ask({ kind: 'send', session, text: 'Tidy it.' });
      await until(() => turns >= 1);
      const closed = async (): Promise<boolean> => ((await ask({ kind: 'stop', session })) as { error?: string }).error === `session ${session} is not open`;
      await ask({ kind: 'close', session });
      expect(await until(closed)).toBe(true);

      const store = await import('./store.ts');
      vi.stubGlobal('document', { hasFocus: () => true, addEventListener: () => undefined });
      vi.doMock('./panels.tsx', () => ({ toggleSmallWindow: () => undefined }));
      const { foot, othersOf, raise, add } = await import('./benchbar.ts');
      const port = attach();
      /** What it is told besides requests, such as whether to stay, is the service's own. */
      const pass = (message: Asked): void => void (typeof message.id === 'number' && host.handle(message as unknown as Request).then((answer) => port.give(answer)));
      tell = (notice) => port.give(notice);
      for (const message of port.asked.splice(0)) pass(message);
      port.postMessage = pass;
      expect(await until(() => store.getState().summaries.some((one) => one.id === session) && store.getState().settings !== undefined)).toBe(true);

      raise();
      add(session);
      // It is looked at as it is chosen, and closed again.
      expect(await until(closed)).toBe(true);
      const others = () => othersOf(foot.get().ids, () => {});
      expect(others().does({ id: 'model', group: 'session', name: 'model', hint: '', icon: 'x', how: 'run', of: { id: 'model', value: 'other' } } as unknown as Fn, '')).toBe(true);
      expect(await until(() => chosen.at(-1) === 'other (o)' || store.getState().problem !== undefined)).toBe(true);
      expect(store.getState().problem).toBeUndefined();
      expect(await until(closed)).toBe(true);

      expect(await others().say('And the tests.', [], { later: false, draft: { text: 'And the tests.' }, files: [] })).toBe(true);
      expect(await until(() => turns >= 2)).toBe(true);
      expect(of).toEqual(['m', 'o']);
      expect(store.getState().tabs).toEqual([]);
    } finally {
      await host.close();
      rmSync(root, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 });
    }
  });
});

/** The same drawn by the real components: the writing on the card of a session, or the foot. `models`: those in the settings; `said`: how the service answers. */
async function drawn(summaries: readonly object[], { models = ['main'], tabs = [], said = {} }: { readonly models?: readonly string[]; readonly tabs?: readonly string[]; readonly said?: Readonly<Record<string, object>> } = {}) {
  vi.doUnmock('./panels.tsx');
  const { root, end } = openPage();
  // What it keeps is written a moment later, which may be after the last test.
  onTestFinished(end);
  // React asks whether the page tells of input and of writing with an input method by itself; else it reads the keys as that.
  Object.assign(document, { oninput: null });
  Object.assign(window, { CompositionEvent: class {}, addEventListener: (type: string, listener: (event: unknown) => void) => heard.set(type, (heard.get(type) ?? new Set()).add(listener)) });
  const react = await import('react');
  const act = react.act as <T>(does: () => Promise<T>) => Promise<T>;
  const { createRoot } = await import('react-dom/client');
  const store = await import('./store.ts');
  const inputs = await import('./inputs.ts');
  const { staged } = await import('./staged.ts');
  const bar = await import('./benchbar.ts');
  const { Say } = await import('./stagesay.tsx');
  const { BenchBar } = await import('./benchbar.tsx');
  const port = attach();
  const asked: Asked[] = [];
  const pass = port.postMessage.bind(port);
  port.postMessage = (message) => (asked.push(message), pass(message));
  const all = { sessions: { sessions: summaries }, settings: { settings: { default: models[0], models: Object.fromEntries(models.map((name) => [name, { protocol: 'openai', model: `m-${name}`, hasKey: true }])) } }, ...said };
  /** As the service refuses it (`session/host.ts`). */
  const wrong = ({ kind }: Asked): string | undefined => (kind === 'send' && !models.includes('main') ? 'the model "main" is no longer in the settings' : undefined);
  const settled = (): Promise<void> => act(async () => answers(port, { said: all, wrong }));
  await answers(port, { said: all });
  for (const id of tabs) {
    const opened = store.actions.open(id);
    await answers(port, { said: all });
    await opened;
  }
  store.actions.activate(store.BENCH);
  const page = createRoot(root as never);
  const draw = async (what?: string | ReactElement): Promise<void> => {
    await act(async () => page.render(what === undefined ? createElement(BenchBar) : typeof what !== 'string' ? what : createElement(Say, { session: what, asks: undefined, leave: () => undefined, back: () => undefined })));
    await settled();
  };
  const $ = (selector: string): PageElement | null => root.querySelector(selector);
  const press = async (selector: string): Promise<void> => {
    await act(async () => $(selector)!.click());
    await settled();
  };
  /** Heard by the page as React hears it: the way down, which it asked for second, then the way up, unless it was stopped. */
  const hears = (type: string, target: PageElement, more: object = {}): { readonly defaultPrevented: boolean } => {
    let stopped = false;
    const event = { type, target, bubbles: true, isComposing: false, defaultPrevented: false, timeStamp: performance.now(), preventDefault: () => void (event.defaultPrevented = true), stopPropagation: () => void (stopped = true), ...more };
    for (const listener of [...(root.listeners.get(type) ?? [])].reverse()) if (!stopped) listener(event);
    return event;
  };
  const happens = async (...what: Parameters<typeof hears>): Promise<ReturnType<typeof hears>> => {
    const event = await act(async () => hears(...what));
    await settled();
    return event;
  };
  /** Typed whole, and Enter. */
  const type = async (text: string): Promise<void> => {
    const field = Object.assign($('textarea')!, { value: text, selectionStart: text.length, selectionEnd: text.length, setSelectionRange: () => undefined });
    await happens('input', field);
    await happens('keydown', field, { key: 'Enter', keyCode: 13 });
  };
  const tells = (notice: object): Promise<void> => act(async () => port.give(notice));
  /** The service tells of what was set in the record of a session. */
  const fact = (session: string, what: string, to: unknown): Promise<void> => tells({ notice: 'fact', session, line: { line: 9, at: '2026-12-26T02:00:00.000Z', kind: 'set', what, to, by: 'person' } });
  const told = (kind: string): Asked[] => asked.filter((one) => one.kind === kind);
  /** How the page stands, for a check that is not met now and then: what is in the input, what the service was asked, what the page says. */
  const stands = (): string => JSON.stringify({ input: root.querySelectorAll('textarea').map((one) => ({ value: one['value'], off: one['disabled'] })), asked: asked.map((one) => one.kind), says: root.textContent.slice(0, 400), drafts: inputs.draftOf(summaries.length === 0 ? '' : (summaries[0] as { id: string }).id) });
  /** The service went away and is there again, on a line of its own. */
  const back = async (): Promise<void> => {
    const next = attach();
    for (let round = 0; round < 4; round += 1) await act(async () => answers(next, { said: all, wrong }));
  };
  return { ...store, ...inputs, ...bar, staged, draw, act, settled, press, hears, happens, type, tells, fact, told, stands, back, $ };
}
/** Drawing loads the whole input. */
const LONG = atLeast(20_000);

describe('a session whose model was removed from the settings', () => {
  it.each([
    ['a tab has read', ['a']],
    ['no tab has read', []],
  ])('one that %s: words on its card stay there, and it is said why, by the name of the session', async (_, tabs) => {
    const { draw, press, keepDraft, draftOf, getState, BENCH } = await drawn([summary('a')], { models: ['other'], tabs });
    keepDraft('a', { text: 'go on' });
    await draw('a');
    await press('.round.go');
    const { problem, pop, active } = getState();
    expect({ what: problem?.what, why: problem?.why, pop, active }).toEqual({ what: 'the a：消息未发送', why: '模型「main」已移除', pop: undefined, active: BENCH });
    expect(draftOf('a').text).toBe('go on');
  }, LONG);
});

describe('files let go over the foot', () => {
  const brought = async (all: Awaited<ReturnType<typeof drawn>>, where: string) => {
    const { bridge } = await import('./bridge.ts');
    vi.spyOn(bridge, 'pathOf').mockImplementation((file) => (file as unknown as { readonly place: string }).place);
    const files = [{ name: 'notes.txt', place: '/desk/notes.txt', size: 3 }, { name: 'src', place: '/work/shop/src' }];
    const items = files.map(({ name }) => ({ kind: 'file', webkitGetAsEntry: () => ({ isDirectory: name === 'src' }) }));
    return all.happens('drop', all.$(where)!, { dataTransfer: { types: ['Files'], files, items } });
  };

  it('go into what is written there, a folder by its name in the words; no session begins with them', async () => {
    const all = await drawn([summary('a')]);
    all.raise();
    all.add('a');
    all.keepDraft(all.FOOT, { text: 'see' });
    await all.draw();
    expect((await brought(all, 'textarea')).defaultPrevented).toBe(true);
    expect(all.filesOf(all.FOOT).map((one) => one.name)).toEqual(['notes.txt']);
    expect(all.draftOf(all.FOOT).text).toBe('see @src/ ');
    expect([all.getState().active, all.getState().tabs]).toEqual([all.BENCH, []]);
  }, LONG);

  it('a line still, it opens with them', async () => {
    const all = await drawn([summary('a')]);
    await all.draw();
    await brought(all, '.bar-call');
    expect(all.foot.get()).toMatchObject({ on: true, who: true, ids: [] });
    expect(all.filesOf(all.FOOT).map((one) => one.name)).toEqual(['notes.txt']);
    expect(all.$('textarea')).not.toBeNull();
  }, LONG);
});

describe('the list of sessions, open while something is written', () => {
  // What Chromium says of the first key an input method takes: its letter on macOS, `Process` on Windows; 229 on both.
  it.each([
    ['macOS', 'n'],
    ['Windows', 'Process'],
  ])('with an input method on %s: it shuts as the writing begins, so Enter sends the words and chooses no one', async (_, first) => {
    const { draw, press, happens, told, raise, add, foot, staged, $ } = await drawn([summary('a', { running: true }), summary('b', { running: true })]);
    staged.set({ stood: ['a', 'b'] });
    raise();
    add('b');
    await draw();
    await press('[data-act="who"]');
    expect(foot.get().who).toBe(true);
    const field = Object.assign($('textarea')!, { value: '', selectionStart: 0, selectionEnd: 0, setSelectionRange: () => undefined });
    await happens('keydown', field, { key: first, keyCode: 229 });
    await happens('compositionstart', field);
    expect(foot.get().who).toBe(false);
    // The one that ends the writing is the input method's.
    await happens('keydown', field, { key: 'Enter', keyCode: 229, isComposing: true });
    field.value = '你好';
    await happens('input', field);
    expect(told('send')).toEqual([]);
    await happens('keydown', field, { key: 'Enter', keyCode: 13 });
    expect(foot.get().ids).toEqual(['b']);
    expect(told('send')).toMatchObject([{ session: 'b', text: '你好' }]);
  }, LONG);

  it('words that come in by any other way shut it too; a key that writes nothing does not', async () => {
    const { draw, press, happens, raise, foot, $ } = await drawn([summary('a')]);
    raise();
    await draw();
    await press('[data-act="who"]');
    const field = Object.assign($('textarea')!, { value: '', selectionStart: 0, selectionEnd: 0, setSelectionRange: () => undefined });
    await happens('keydown', field, { key: 'c', metaKey: true });
    expect(foot.get().who).toBe(true);
    field.value = 'pasted';
    await happens('input', field);
    expect(foot.get().who).toBe(false);
  }, LONG);
});

describe('a new session asked for on a card', () => {
  it.each([
    ['one with a tab', ['a'], '/work'],
    ['one no tab has read', [], '/work/shop'],
  ])('of %s: it is in the same project, whichever was used last', async (_, tabs, project) => {
    const its = (path: string, last: string) => ({ path, there: true, last, sessions: 1 });
    const { draw, type, told, getState } = await drawn([summary('a'), summary('b', { project: '/work/site', updated: '2026-12-26T02:00:00.000Z' })], { tabs, said: { projects: { projects: [its('/work/site', '2026-12-26T02:00:00.000Z'), its('/work/shop', '2026-12-26T01:00:00.000Z')] } } });
    await draw('a');
    expect(getState().projects[0]).toBe('/work/site');
    await type('/new');
    expect(told('open').at(-1)).toMatchObject({ project });
  }, LONG);
});

describe('a goal for a session no tab has read', () => {
  const goal = (more: object = {}) => ({ text: 'pass the tests', budget: { turns: 4 }, state: 'paused', from: 0, ...more });
  const opens = (mode: string, ...its: readonly object[]) => ({ open: { lines: its.map((to, line) => ({ line, at: '2026-12-26T01:00:00.000Z', kind: 'set', what: 'goal', to, by: 'person' })), running: false, mode, model: 'main (m-main)', window: 1000 } });
  const draft = (auto: boolean) => ({ text: 'no warnings', chip: { kind: 'goal' as const, name: '', goal: { turns: '10', tokens: '', minutes: '', auto } } });
  const line = (all: Awaited<ReturnType<typeof drawn>>): string => all.$('.goal-line')!.textContent;

  it.each([
    ['on its card', 'a'],
    ['at the foot', undefined],
  ])('%s: it is said that it stops where a yes is needed, and going on by itself is offered and set', async (_, card) => {
    const all = await drawn([summary('a')], { said: opens('careful') });
    if (card === undefined) all.raise();
    if (card === undefined) all.add('a');
    all.keepDraft(card ?? all.FOOT, draft(false));
    await all.draw(card);
    expect(line(all)).toContain('需要批准时暂停');
    await all.press('.goal-alone [role="switch"]');
    expect(line(all)).toContain('目标停止后恢复「默认」');
    await all.press('.round.go');
    expect(all.told('goal')).toMatchObject([{ session: 'a', set: { text: 'no warnings', auto: true } }]);
  }, LONG);

  it('with a part at 0 it is set without that limit, with all of them at 0 without any', async () => {
    const all = await drawn([summary('a')], { said: opens('ask') });
    const goes = async (turns: string, tokens: string): Promise<void> => {
      all.keepDraft('a', { text: 'no warnings', chip: { kind: 'goal' as const, name: '', goal: { turns, tokens, minutes: '0', auto: false } } });
      await all.draw('a');
      expect(line(all).match(/不限/g)).toHaveLength(turns === '0' ? 3 : 2);
      await all.press('.round.go');
    };
    await goes('10', '0');
    await goes('0', '0');
    expect(all.told('goal').map((one) => (one as unknown as { set: { budget: object } }).set.budget)).toEqual([{ turns: 10 }, {}]);
  }, LONG);

  it('what is changed elsewhere after it was looked at holds: its permission, its goal', async () => {
    const all = await drawn([summary('a')], { said: opens('careful', goal()) });
    all.keepDraft('a', draft(false));
    await all.draw('a');
    expect(line(all)).toContain('需要批准时暂停');
    await all.fact('a', 'permission', 'ask');
    expect(line(all)).not.toContain('需要批准时暂停');
    await all.fact('a', 'permission', 'careful');
    expect(line(all)).toContain('需要批准时暂停');
    all.setDraft('a', { text: '' });
    await all.fact('a', 'goal', goal({ text: 'pass the lint' }));
    await all.type('/goal');
    expect(all.draftOf('a')).toMatchObject({ text: 'pass the lint', chip: { goal: { turns: '4' } } });
  }, LONG);

  it('one that has a goal opens that to be changed, and begins no other', async () => {
    const all = await drawn([summary('a')], { said: opens('ask', goal()) });
    await all.draw('a');
    await all.type('/goal');
    expect(all.draftOf('a')).toMatchObject({ text: 'pass the tests', chip: { goal: { turns: '4' } } });
  }, LONG);

  it.each([
    ['on its card', 'a'],
    ['at the foot', undefined],
  ])('%s, the service having come back meanwhile: it still opens that to be changed', async (_, card) => {
    const all = await drawn([summary('a')], { said: opens('ask', goal()) });
    if (card === undefined) await all.act(async () => all.add('a'));
    await all.draw(card);
    await all.back();
    await all.type('/goal');
    expect(all.draftOf(card ?? all.FOOT)).toMatchObject({ text: 'pass the tests', chip: { goal: { turns: '4' } } });
  }, LONG);

  it('chosen again it is asked for again: another program may have written its record', async () => {
    const all = await begun([summary('a')]);
    all.add('a');
    await all.done(Promise.resolve());
    all.drop('a');
    const times = all.told('open').length;
    all.add('a');
    await all.done(Promise.resolve());
    expect([times, all.told('open').length]).toEqual([1, 2]);
  });
});

describe('the foot, a line again', () => {
  it.each([
    ['words', { text: 'half a word' }, '草稿half a word'],
    ['a long text pasted alone', { text: '', pastes: [{ key: '1', text: 'the whole log\nand more' }] }, '草稿the whole log\nand more'],
    ['a quote alone', { text: '', quotes: [{ text: 'as was said' }] }, '草稿as was said'],
    ['a goal begun', { text: '', chip: { kind: 'goal' as const, name: '', goal: { turns: '10', tokens: '', minutes: '', auto: false } } }, '草稿'],
    ['nothing', { text: '' }, '输入 @ 快速发送指令，/ 使用功能'],
  ])('says what is left there: %s', async (_, draft, says) => {
    const { draw, keepDraft, FOOT, $ } = await drawn([summary('a')]);
    keepDraft(FOOT, draft);
    await draw();
    expect($('.bar-call')!.textContent).toBe(says);
  }, LONG);
});

describe('the arrow in an empty input brings back what was said', () => {
  const up = async (all: Awaited<ReturnType<typeof drawn>>): Promise<unknown> => {
    const field = Object.assign(all.$('textarea')!, { selectionStart: 0, selectionEnd: 0, setSelectionRange: () => undefined });
    await all.happens('keydown', field, { key: 'ArrowUp' });
    return all.$('textarea')!['value'];
  };
  const copy = { project: '/copies/a', belongs: '/work/shop' };

  it.each([
    ['the project itself', {}],
    ['a copy of it', copy],
  ])('on the card of a session that works in %s', async (_, where) => {
    const all = await drawn([summary('a', where)]);
    await all.draw('a');
    await all.type('go on');
    expect(all.told('send'), all.stands()).toHaveLength(1);
    expect(await up(all)).toBe('go on');
  }, LONG);

  it('what was said on the card of one in a copy, in its conversation too', async () => {
    const all = await drawn([summary('a', copy)], { tabs: ['a'], said: { open: { lines: [{ line: 0, at: '2026-12-26T01:00:00.000Z', kind: 'session', project: copy.project, copy: { of: copy.belongs } }], running: false, mode: 'careful', model: 'main (m-main)', window: 1000 } } });
    await all.draw('a');
    await all.type('go on');
    const { InputWords, useInput, usePlace } = await import('./input.tsx');
    const Conversation = () => createElement(InputWords, { now: useInput(usePlace('a')), says: '', blind: false });
    await all.draw(createElement(Conversation));
    expect(await up(all)).toBe('go on');
  }, LONG);

  it('at the foot, what went to several of different projects', async () => {
    const all = await drawn([summary('a'), summary('b', { project: '/work/docs' })]);
    all.raise();
    all.add('a');
    all.add('b');
    await all.draw();
    await all.type('go on');
    expect(all.told('send')).toHaveLength(2);
    expect(await up(all)).toBe('go on');
  }, LONG);
});

describe('only the sessions of one kind are looked at on the stage, and the one that has the keys is not of it any more', () => {
  const waits = { goal: { text: 'pass', state: 'blocked' } };
  /** `a`, `b` and `d` wait for the person, `c` is over; those that wait are looked at. */
  const sifted = async (behind = false) => {
    const all = await drawn(['a', 'b', 'c', 'd'].map((id) => summary(id, { last: { n: 1, by: 'person', state: 'done', at: '2026-12-26T01:00:00.000Z' }, ...(id === 'c' ? {} : waits) })));
    const { StageAll } = await import('./stageall.tsx');
    const { useSaying } = await import('./stagesay.tsx');
    const { waitingRows } = await import('./benchrows.ts');
    const Stage = () => {
      const summaries = all.useStore((state) => state.summaries);
      const waiting = useMemo(() => waitingRows({ questions: [], summaries, owed: [] }), [summaries]);
      const root = useRef<HTMLDivElement>(null);
      const saying = useSaying(root);
      return createElement('div', { ref: root }, createElement(StageAll, { sessions: ['a', 'b', 'c', 'd'], waiting, held: false, look: () => undefined, saying }));
    };
    /** What has the keys: its class, and the session of its card. An element that is not shown does not take them, and one that is gone has them no more. */
    let keys: PageElement | undefined;
    Object.defineProperty(document, 'activeElement', { configurable: true, get: () => (keys?.isConnected === true ? keys : document.body) });
    // A window behind others tells of no focus.
    document.hasFocus = () => !behind;
    vi.spyOn(PageElement.prototype, 'focus').mockImplementation(function (this: PageElement) {
      if (this.closest('[hidden]') !== null) return;
      keys = this;
      if (!behind) all.hears('focusin', this);
    });
    const at = (): string => `${keys?.closest('.st-card')?.dataset['node'] ?? ''} ${keys?.getAttribute('class') ?? keys?.tagName ?? ''}`;
    await all.draw(createElement(Stage));
    const focus = (its: string): Promise<void> => all.act(async () => all.$(its)!.focus());
    const name = (id: string): string => `[data-node="${id}"] .st-name`;
    const goesOn = (id: string): Promise<void> => all.tells({ notice: 'listed', session: id, summary: summary(id, { running: true }) });
    return { ...all, at, focus, name, goesOn };
  };
  const shown = ({ $ }: Awaited<ReturnType<typeof sifted>>): string[] => ['a', 'b', 'c', 'd'].filter((id) => !$(`[data-node="${id}"]`)!.hasAttribute('hidden'));

  it.each([
    ['in front', false],
    ['behind others', true],
  ])('the next one that is seen has them, after the last the one before; none left, all are seen: the window %s', async (_, behind) => {
    const all = await sifted(behind);
    await all.press('[data-kind="waiting"]');
    expect(shown(all)).toEqual(['a', 'b', 'd']);
    await all.focus(all.name('b'));
    await all.goesOn('b');
    expect([shown(all), all.at()]).toEqual([['a', 'd'], 'd st-name']);
    await all.goesOn('d');
    expect([shown(all), all.at()]).toEqual([['a'], 'a st-name']);
    await all.goesOn('a');
    expect([shown(all), all.at()]).toEqual([['a', 'b', 'c', 'd'], 'a st-name']);
  }, LONG);

  it('also as the writing on a card of another kind ends', async () => {
    const all = await sifted();
    await all.press('[data-act="write"][data-of="c"]');
    await all.press('[data-kind="waiting"]');
    expect(shown(all)).toEqual(['a', 'b', 'c', 'd']);
    await all.focus('textarea');
    await all.press('[data-act="leave"]');
    expect([shown(all), all.at()]).toEqual([['a', 'b', 'd'], 'd st-name']);
  }, LONG);

  it('the window goes behind others, which is told as if something else had them, and then the one that has them ends', async () => {
    const all = await sifted();
    await all.press('[data-kind="waiting"]');
    await all.focus(all.name('b'));
    document.hasFocus = () => false;
    await all.happens('focusout', all.$(all.name('b'))!);
    await all.goesOn('b');
    expect([shown(all), all.at()]).toEqual([['a', 'd'], 'd st-name']);
  }, LONG);

  it('keys that are elsewhere stay there', async () => {
    const all = await sifted();
    await all.press('[data-kind="waiting"]');
    await all.focus(all.name('b'));
    await all.happens('focusout', all.$(all.name('b'))!);
    await all.focus('[data-kind="waiting"]');
    await all.goesOn('b');
    expect(all.at()).toBe(' BUTTON');
  }, LONG);
});

describe('how a session that is over stands, where one is chosen', () => {
  it.each([
    ['done', undefined, 'ok'],
    ['done', 'written', 'unread'],
    ['stopped', undefined, 'unread'],
    ['cut', undefined, 'unread'],
    ['budget', undefined, 'unread'],
    ['failed', undefined, 'bad'],
  ])('%s (left undone: %s): %s, in the list and before the words', async (state, left, dot) => {
    const all = await drawn([summary('a', { last: { n: 1, by: 'person', state, at: '2026-12-26T01:00:00.000Z', ...(left === undefined ? {} : { left }) } })]);
    expect(all.whoRows('', []).map((row) => row.to?.dot)).toEqual([dot]);
    all.raise();
    all.add('a');
    await all.draw();
    expect(all.$('.bar-one')!.querySelector('i')!.getAttribute('class')).toBe(`dot ${dot}`);
  }, LONG);
});
