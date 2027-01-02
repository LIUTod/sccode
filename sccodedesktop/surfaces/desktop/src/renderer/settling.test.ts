/**
 * What a change looks like in its place (`settling.ts`): the mark of something at work settles into how it ended, and other
 * words come up; each once, as it happens, and never for what was so already or belongs to another.
 */

import { createElement, useRef } from 'react';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';

import { openPage, PageElement, type Page } from './pagekit.ts';

let page: Page;
let moves: string[] = [];
let draw: (state: string, words: string, of: string) => Promise<void>;
let empty: () => Promise<void>;

beforeAll(async () => {
  page = openPage();
  vi.spyOn(PageElement.prototype, 'animate').mockImplementation(function (this: PageElement) {
    moves.push(this.getAttribute('class') ?? this.tagName.toLowerCase());
  });
  const { act } = await import('react');
  const { createRoot } = await import('react-dom/client');
  const { useSettles, useSwaps } = await import('./settling.ts');
  function Row({ state, words, of }: { readonly state: string; readonly words: string; readonly of: string }) {
    const mark = useRef<HTMLSpanElement>(null);
    const said = useRef<HTMLSpanElement>(null);
    useSettles(mark, state, of);
    useSwaps(said, words, of);
    return createElement('p', null, createElement('span', { ref: mark }, createElement('i', { className: `dot ${state}` })), createElement('span', { ref: said, className: 'words' }, words));
  }
  let root = createRoot(page.root as never);
  draw = (state, words, of) => act(async () => root.render(createElement(Row, { state, words, of })));
  empty = async () => {
    await act(async () => root.unmount());
    root = createRoot(page.root as never);
  };
});
beforeEach(async () => {
  await empty();
  moves = [];
});
afterAll(async () => {
  await empty();
  page.end();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe('a change in its place', () => {
  it('the mark of what was at work settles as it ends, once', async () => {
    await draw('running', 'a', 'one');
    await draw('done', 'a', 'one');
    await draw('done', 'a', 'one');
    expect(moves).toEqual(['dot done']);
  });

  it('what had ended before it was looked at stands still', async () => {
    await draw('done', 'a', 'one');
    await draw('failed', 'a', 'one');
    expect(moves).toEqual([]);
  });

  it('other words come up; those of another stand there at once', async () => {
    await draw('done', 'a', 'one');
    await draw('done', 'b', 'one');
    expect(moves.splice(0)).toEqual(['words']);
    await draw('running', 'c', 'two');
    await draw('done', 'd', 'three');
    expect(moves).toEqual([]);
  });
});
