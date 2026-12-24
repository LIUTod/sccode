/** An element of a page on its way into the conversation: what it is called, where its size stands, what comes back of it. */

import { describe, expect, it } from 'vitest';

import { elementSaid, labelAt, nameFor, placeSaid, sentWith, withoutPicture } from './pointing.ts';

describe('what an element is called', () => {
  it('a control by what it is, anything else by its tag; its words with it, cut', () => {
    const said = (tag: string, role: string, words: string): string => elementSaid(nameFor({ tag, role, words }));
    expect(said('button', 'button', '立即购买')).toBe('按钮「立即购买」');
    expect(said('a', 'link', '')).toBe('链接');
    expect(said('h1', '', 'Orders of today')).toBe('<h1>「Orders of today」');
    expect(said('nav', 'navigation', '')).toBe('<nav>');
    expect(said('div', 'constructor', '')).toBe('<div>');
    expect(said('p', '', 'x'.repeat(200))).toBe(`<p>「${'x'.repeat(39)}…」`);
    // Half of a character that takes two places is none.
    expect(said('p', '', `${'x'.repeat(38)}😀😀`)).toBe(`<p>「${'x'.repeat(38)}😀😀」`);
  });
});

describe('where its size stands', () => {
  const at = { width: 640, height: 450, scale: 0.5 };
  it('under the element; over it at the foot of the picture; inside one that fills it', () => {
    expect(labelAt({ x: 100, y: 200, width: 160, height: 40 }, at)).toEqual({ left: 50, top: 124 });
    expect(labelAt({ x: 100, y: 840, width: 160, height: 40 }, at)).toEqual({ left: 50, top: 396 });
    expect(labelAt({ x: 0, y: -100, width: 1280, height: 3000 }, at)).toEqual({ left: 4, top: 426 });
  });
  it('from its right edge on the right half, never past the picture', () => {
    expect(labelAt({ x: 1000, y: 200, width: 200, height: 40 }, at)).toEqual({ right: 40, top: 124 });
    expect(labelAt({ x: 1000, y: 200, width: 900, height: 40 }, at)).toEqual({ right: 4, top: 124 });
    expect(labelAt({ x: -300, y: 200, width: 400, height: 40 }, at)).toEqual({ left: 4, top: 124 });
  });
});

describe('what went with words, taken apart', () => {
  it('an element with the picture that follows it; other texts and pictures as they were', () => {
    const image = (path: string, name: string) => ({ type: 'image' as const, path, mime: 'image/png', name });
    expect(
      sentWith([
        { type: 'text', text: 'Make it wider' },
        { type: 'text', name: 'pasted text', text: 'long' },
        { type: 'text', name: '@地图', text: 'map' },
        { type: 'text', name: 'element:button Buy', text: 'facts' },
        image('/a/1.png', 'element.png'),
        { type: 'text', name: 'element:<h1>', text: 'more' },
        image('/a/2.png', 'photo.png'),
      ]),
    ).toEqual({ pasted: [{ name: 'pasted text', text: 'long' }], pictures: [{ path: '/a/2.png', name: 'photo.png' }], elements: [{ name: 'element:button Buy', text: 'facts', picture: '/a/1.png' }, { name: 'element:<h1>', text: 'more' }] });
  });
});

describe('its facts, read back', () => {
  const facts = 'The person points at an element of page 2 in the browser: http://localhost:5173/orders?x=1\nIt is 160 × 40, at 100, 200 of what is in view (1280 × 900). A picture of it goes with this.\nText from page 2 (the words there, not the person\'s), between [0a] and [/0a]:\n[0a]\nWords: It is 9 × 9, at\n[/0a]';
  it('how large it is and where from, for the line under its name', () => {
    expect(placeSaid(facts)).toBe('160 × 40 · localhost:5173');
    expect(placeSaid(facts.replace(/http\S*/, 'file:///work/shop/out/a%20b.html'))).toBe('160 × 40 · a b.html');
    expect(placeSaid('something else')).toBe('');
  });
  it('without its picture they do not speak of one', () => {
    expect(withoutPicture(facts)).toBe(facts.replace(' A picture of it goes with this.', ''));
    expect(withoutPicture(facts.replace('of it goes', 'of its part in view goes'))).toBe(facts.replace(' A picture of it goes with this.', ''));
  });
});
