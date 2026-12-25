/** What changes in its place: what of it rolls, which way, and what of it is in the page. */

import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';

import { Rolled, shapeOf, turnedTo } from './rolled.tsx';

const grows = (was: string, now: string): boolean => now.startsWith(was);
const words = (html: string): string => html.replace(/<[^>]*>/g, '');

describe('what changes in its place', () => {
  it('rolls each time it is another, and knows what it was', () => {
    const one = turnedTo({ now: 'src/a.ts', turn: 0 }, 'src/b.ts', grows);
    expect(one).toEqual({ now: 'src/b.ts', was: 'src/a.ts', turn: 1 });
    expect(turnedTo(one, 'src/a.ts', grows)).toEqual({ now: 'src/a.ts', was: 'src/b.ts', turn: 2 });
  });

  it('stands while the same thing is said anew: words still being written, a count that goes on', () => {
    const at = { now: 'read the', was: 'x', turn: 3 };
    expect(turnedTo(at, 'read the files', grows)).toEqual({ now: 'read the files', was: 'x', turn: 3 });
    expect(turnedTo(at, 'read the', grows)).toBe(at);
    expect(shapeOf('Running 20 steps')).toBe(shapeOf('Running 9 steps'));
    expect(shapeOf('1,240 of 2,000')).toBe('# of #');
    expect(shapeOf('Running 9 steps')).not.toBe(shapeOf('9 done'));
  });

  it('is in the page as it is read, digit by digit or not; not at all where the style writes it', () => {
    expect(words(renderToStaticMarkup(createElement(Rolled, { text: '1,240 of 2,000', counts: true })))).toBe('1,240 of 2,000');
    expect(words(renderToStaticMarkup(createElement(Rolled, { text: 'src/a.ts' })))).toBe('src/a.ts');
    const lit = renderToStaticMarkup(createElement(Rolled, { text: '40 lines', counts: true, lit: true }));
    expect(words(lit)).toBe('');
    expect([...lit.matchAll(/data-said="([^"]*)"/g)].map(([, one]) => one).join('')).toBe('40 lines');
  });
});
