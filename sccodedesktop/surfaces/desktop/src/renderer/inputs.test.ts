import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import type { Pending } from './attach.tsx';
import { NEW_GOAL } from './goaldraft.ts';
import { addFiles, backIn, drafted, draftOf, DRAFT_CHARACTERS, DRAFTS, earlier, enterMeans, filesOf, handedOver, isLong, lasting, leaveGoal, pasteNames, pressOf, saidIn, saidMore, setDraft, setFiles, splitQuotes, takeOver, withQuotes, type Draft, type Said } from './inputs.ts';
import { onDraftsKept } from './keeping.ts';

describe('drafts', () => {
  it('one a session; an empty one is not kept; the oldest go when there are too many', () => {
    let all: Readonly<Record<string, Draft>> = drafted({}, 'a', { text: 'half a sentence' });
    all = drafted(all, 'b', { text: '  ', chip: { kind: 'aside', name: '' } });
    expect(Object.keys(all)).toEqual(['a', 'b']);
    expect(drafted(all, 'a', { text: ' ' })).not.toHaveProperty('a');
    for (let i = 0; i < DRAFTS + 5; i += 1) all = drafted(all, `s${String(i)}`, { text: 'x' });
    expect(Object.keys(all)).toHaveLength(DRAFTS);
    expect(Object.keys(all).at(-1)).toBe(`s${String(DRAFTS + 4)}`);
    // Very long, it is there while the window is, and not written down.
    const long = drafted({}, 'a', { text: '', pastes: [{ key: '1', text: 'x'.repeat(DRAFT_CHARACTERS + 1) }] });
    expect(Object.keys(long)).toEqual(['a']);
    expect(lasting({ ...long, b: { text: 'short' } })).toEqual({ b: { text: 'short' } });
  });
});

describe('a draft that cannot be written down', () => {
  beforeEach(() => void vi.useFakeTimers());
  afterEach(() => (vi.useRealTimers(), vi.unstubAllGlobals()));
  it('stays in the window, and is said once until one is kept again', () => {
    let full = true;
    const kept: string[] = [];
    vi.stubGlobal('localStorage', {
      setItem: (_key: string, value: string) => {
        if (full) throw new DOMException("Failed to execute 'setItem' on 'Storage': Setting the value of 'sccode.drafts' exceeded the quota.", 'QuotaExceededError');
        kept.push(value);
      },
    });
    const told: (string | undefined)[] = [];
    onDraftsKept((why) => void told.push(why));
    const type = (text: string): void => (setDraft('a', { text }), void vi.advanceTimersByTime(400));
    type('half');
    type('half a');
    type('half a sentence');
    expect(told).toEqual([expect.stringContaining('exceeded the quota')]);
    expect(draftOf('a').text).toBe('half a sentence');
    full = false;
    type('half a sentence, kept');
    type('half a sentence, kept again');
    expect(told.slice(1)).toEqual([undefined]);
    expect(kept.at(-1)).toContain('half a sentence, kept again');
    // Full another time, it is said another time.
    full = true;
    type('more');
    expect(told).toHaveLength(3);
    setDraft('a', { text: '' });
  });
});

describe('files that go with the next words', () => {
  const file = (key: string): Pending => ({ key, name: key, attachment: { path: key } });
  const names = (id: string): readonly string[] => filesOf(id).map((one) => one.key);
  it('are kept by session, each once, and go with the draft to the session opened in its place', () => {
    addFiles('a', [file('/p/one.png')]);
    addFiles('a', [file('/p/one.png'), file('/p/two.pdf')]);
    addFiles('b', [file('/p/three.md')]);
    expect([names('a'), names('b'), names('c')]).toEqual([['/p/one.png', '/p/two.pdf'], ['/p/three.md'], []]);
    // The same none at all each time: nothing is drawn again for it.
    expect(filesOf('c')).toBe(filesOf('d'));
    setDraft('a', { text: 'look at these' });
    takeOver('a', 'c');
    expect([names('a'), names('c'), draftOf('a').text, draftOf('c').text]).toEqual([[], ['/p/one.png', '/p/two.pdf'], '', 'look at these']);
    setFiles('c', []);
    expect(filesOf('c')).toBe(filesOf('d'));
  });
});

describe('a message that was not taken', () => {
  const was: Draft = { text: 'fix the build', quotes: [{ text: 'line 3' }], pastes: [{ key: 'p', text: 'log' }], mentions: [{ text: '@a.ts', kind: 'file' }], chip: { kind: 'remember', name: '' } };
  it('nothing written since: as it was', () => {
    expect(backIn({ text: ' ' }, was)).toEqual(was);
  });
  it('other words written since stay, before it, with what goes with both', () => {
    expect(backIn({ text: 'and the docs\n', quotes: [{ text: 'line 9' }], mentions: [{ text: '@b.md', kind: 'file' }] }, was)).toEqual({
      text: 'and the docs\nfix the build',
      quotes: [{ text: 'line 9' }, { text: 'line 3' }],
      pastes: [{ key: 'p', text: 'log' }],
      mentions: [{ text: '@b.md', kind: 'file' }, { text: '@a.ts', kind: 'file' }],
      chip: { kind: 'remember', name: '' },
    });
  });
  it('what goes with no words leaves those there as they are; one name stands for one thing', () => {
    expect(backIn({ text: 'fix the ' }, { text: '', quotes: [{ text: 'line 3' }] })).toMatchObject({ text: 'fix the ', quotes: [{ text: 'line 3' }] });
    expect(backIn({ text: 'see @a.ts', mentions: [{ text: '@a.ts', kind: 'file' }] }, { text: '@a.ts ', mentions: [{ text: '@a.ts', kind: 'file' }] }, ' ')).toMatchObject({ text: 'see @a.ts @a.ts ', mentions: [{ text: '@a.ts', kind: 'file' }] });
  });
});

describe('a goal being changed that is left', () => {
  const changed = (session: string, text: string): void => setDraft(session, { text, chip: { kind: 'goal', name: '', goal: { ...NEW_GOAL, stood: { draft: { text: 'half a sentence' }, files: [], text: 'pass the tests' } } } });
  it('gives the input back what stood there; words of it that were changed are among those said', () => {
    changed('a', 'pass the tests, all of them');
    leaveGoal('a', '/work');
    expect(draftOf('a')).toEqual({ text: 'half a sentence' });
    expect(saidIn('/work')).toEqual([{ session: 'a', text: 'pass the tests, all of them' }]);
    changed('a', 'pass the tests');
    leaveGoal('a', '/work');
    expect(draftOf('a')).toEqual({ text: 'half a sentence' });
    expect(saidIn('/work')).toHaveLength(1);
  });
});

describe('words said before', () => {
  it('↑ brings this session’s first, the latest first, then the project’s; each once', () => {
    let said: readonly Said[] = [];
    for (const [session, text] of [['a', 'one'], ['b', 'two'], ['a', 'three'], ['b', 'two'], ['a', 'one']] as const) said = saidMore(said, { session, text });
    expect(earlier(said, 'a', [])).toEqual(['one', 'three', 'two']);
    expect(earlier(said, 'b', ['from the record', 'two'])).toEqual(['two', 'from the record', 'one', 'three']);
    expect(earlier([], 'c', ['old', 'older', ' '])).toEqual(['older', 'old']);
  });
});

describe('a long paste', () => {
  it('by its lines or its length', () => {
    expect(isLong('a line\nand another')).toBe(false);
    expect(isLong(Array.from({ length: 21 }, () => 'x').join('\n'))).toBe(true);
    expect(isLong('x'.repeat(2001))).toBe(true);
  });

  it('one handed over goes by its own name, and the next of that name takes its place', () => {
    const one = { key: '1', text: 'a' };
    expect(pasteNames([one])).toEqual(['pasted text']);
    const both = handedOver([one, { key: '2', text: 'b' }], 'failed checks #7', 'old');
    expect(pasteNames(both)).toEqual(['pasted text 1', 'pasted text 2', 'failed checks #7']);
    const again = handedOver(both, 'failed checks #7', 'new');
    expect(again.map((each) => each.text)).toEqual(['a', 'b', 'new']);
    expect(pasteNames(handedOver([one], 'review comments #7', 'c'))).toEqual(['pasted text', 'review comments #7']);
  });
});

describe('quotes', () => {
  it('go before the words as Markdown quotes them, and are read back', () => {
    const sent = withQuotes([{ text: '刷新令牌时没有设超时\n\n第二段', turn: 3 }, { text: 'two' }], '有日志能证明吗？');
    expect(sent).toBe('> 刷新令牌时没有设超时\n>\n> 第二段\n\n> two\n\n有日志能证明吗？');
    expect(splitQuotes(sent)).toEqual({ quotes: ['刷新令牌时没有设超时\n\n第二段', 'two'], rest: '有日志能证明吗？' });
    expect(withQuotes([{ text: 'only this' }], '')).toBe('> only this');
  });

  it('words that only have a quote in them later are not split', () => {
    expect(splitQuotes('see this:\n> not a quote of an answer')).toEqual({ quotes: [], rest: 'see this:\n> not a quote of an answer' });
    expect(splitQuotes('a > b')).toEqual({ quotes: [], rest: 'a > b' });
  });
});

describe('what Enter means', () => {
  const key = { kind: 'key' as const, rule: true, danger: false };
  const plain = { text: '', command: false, writing: false, aside: false };

  it('with nothing waiting it sends; on a card it approves, and words are why not', () => {
    expect(enterMeans({ ...plain, text: 'go on' })).toBe('send');
    expect(enterMeans({ ...plain, waiting: key })).toBe('approve');
    expect(enterMeans({ ...plain, waiting: key, command: true })).toBe('approve-session');
    expect(enterMeans({ ...plain, waiting: { ...key, rule: false }, command: true })).toBe('approve');
    expect(enterMeans({ ...plain, waiting: key, text: 'use pnpm' })).toBe('refuse');
    // A page that asks for a person is taken; words are for the agent.
    expect(enterMeans({ ...plain, waiting: { ...key, kind: 'page' } })).toBe('take');
    expect(enterMeans({ ...plain, waiting: { ...key, kind: 'page' }, text: 'try another site' })).toBe('send');
  });

  it('which presses send, as the person set it: Enter alone, or with the command key', () => {
    const presses = (sends: 'enter' | 'command') => [[false, false], [false, true], [true, false], [true, true]].map(([command, shift]) => pressOf(sends, command!, shift!));
    expect(presses('enter')).toEqual(['send', 'line', 'later', 'line']);
    expect(presses('command')).toEqual(['line', 'line', 'send', 'later']);
  });

  it('what cannot be taken back is not approved by Enter', () => {
    expect(enterMeans({ ...plain, waiting: { ...key, danger: true } })).toBe('nothing');
    expect(enterMeans({ ...plain, waiting: { ...key, danger: true }, text: 'no' })).toBe('refuse');
  });

  it('words being written as the card came up, and a question asked aside, go where they were going', () => {
    expect(enterMeans({ ...plain, waiting: key, text: 'and the docs', writing: true })).toBe('send');
    expect(enterMeans({ ...plain, waiting: key, text: 'what is this for', aside: true })).toBe('send');
    // Cleared again, the card has the key.
    expect(enterMeans({ ...plain, waiting: key, writing: true })).toBe('approve');
  });
});
