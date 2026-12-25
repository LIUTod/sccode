import { afterEach, describe, expect, it, vi } from 'vitest';

import { copyAndSay } from './copied.ts';
import { copiedWords, copyText } from './copying.tsx';

const said: string[] = [];
vi.mock('./store.ts', () => ({ actions: { done: (text: string) => said.push(`done: ${text}`), say: (text: string) => said.push(text) } }));

/** The page as copying meets it: whether the clipboard takes words, and whether the page's own way does. */
function page(clipboard: 'takes' | 'refuses' | 'absent', own: boolean) {
  const [asked, focused]: [string[], number[]] = [[], []];
  const box = { value: '', select: () => undefined, remove: () => undefined };
  vi.stubGlobal('navigator', clipboard === 'absent' ? {} : { clipboard: { writeText: async (text: string) => (clipboard === 'takes' ? void asked.push(text) : Promise.reject(new Error('not allowed'))) } });
  vi.stubGlobal('getSelection', () => null);
  vi.stubGlobal('document', { activeElement: { focus: () => void focused.push(1) }, body: { append: () => undefined }, createElement: () => box, execCommand: () => (own ? asked.push(box.value) : 0, own) });
  return { asked, focused };
}

describe('putting words on the clipboard', () => {
  afterEach(() => vi.unstubAllGlobals());

  it('gives whether they are there: by the clipboard, else by the page\'s own way, and then the focus is where it was', async () => {
    const taken = page('takes', false);
    expect([await copyText('a'), taken.asked, taken.focused.length]).toEqual([true, ['a'], 0]);
    for (const clipboard of ['refuses', 'absent'] as const) {
      const own = page(clipboard, true);
      expect([await copyText('b'), own.asked, own.focused.length]).toEqual([true, ['b'], 1]);
      const none = page(clipboard, false);
      expect([await copyText('c'), none.asked, none.focused.length]).toEqual([false, [], 1]);
    }
  });

  it('a menu\'s says that it is there only when it is', async () => {
    page('refuses', false);
    await copyAndSay('/p', '已复制路径');
    page('takes', false);
    await copyAndSay('/p', '已复制路径');
    expect(said).toEqual(['未能复制', 'done: 已复制路径']);
  });

  it('the words of a key: its own, or how it went', () => {
    expect([undefined, 'copied' as const, 'failed' as const].map((how) => copiedWords(how, '复制'))).toEqual(['复制', '已复制', '未能复制']);
  });
});
