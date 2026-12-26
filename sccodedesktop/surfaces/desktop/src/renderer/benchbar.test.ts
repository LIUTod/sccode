/** The foot of the workbench, against a service that answers when the test says so: who the words go to, and what is left where. */

import { describe, expect, it, vi } from 'vitest';

import type { Fn } from './slash.ts';
import { answers, attach, eachAlone, kept, type Asked } from './storekit.ts';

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
