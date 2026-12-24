/** How the window writes an address (`address.ts`). */

import { describe, expect, it } from 'vitest';

import { hostOf, partsOf } from './address.ts';

describe('an address as it is read', () => {
  it('a page of the web: where it is, whole, its beginning and its way apart', () => {
    expect(partsOf('https://docs.example/a/b?c#d')).toEqual({ before: 'https://', host: 'docs.example', after: '/a/b?c#d' });
    expect(partsOf('http://127.0.0.1:5173/')).toEqual({ before: 'http://', host: '127.0.0.1:5173', after: '' });
    expect(partsOf('about:blank')).toEqual({ before: '', host: 'about:blank', after: '' });
  });

  it('a file: by its name, after its folders; within the project, from there', () => {
    expect(partsOf('file:///Users/me/shop/pages/index.html?a=1#top', '/Users/me/shop')).toEqual({ before: 'pages/', host: 'index.html', after: '?a=1#top' });
    expect(partsOf('file:///Users/me/shop/index.html', '/Users/me/shop')).toEqual({ before: '', host: 'index.html', after: '' });
    expect(partsOf('file:///Users/me/else/%E8%B4%A6.html', '/Users/me/shop')).toEqual({ before: '/Users/me/else/', host: '账.html', after: '' });
    expect(partsOf('file:///C:/work/shop/pages/index.html', 'C:\\work\\shop')).toEqual({ before: 'pages\\', host: 'index.html', after: '' });
    expect(partsOf('file:///Users/me/shop/')).toEqual({ before: '/Users/me/', host: 'shop/', after: '' });
    expect(hostOf('file:///Users/me/shop/index.html')).toBe('index.html');
  });
});
