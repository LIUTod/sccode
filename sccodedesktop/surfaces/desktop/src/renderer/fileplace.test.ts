import { describe, expect, it } from 'vitest';

import { fenceInfo, fileOf, pictureAt, picturesIn, placeOf } from './fileplace.ts';

describe('a place in a file, as words name it', () => {
  it('reads the path, the line and the lines', () => {
    expect(placeOf('src/auth/session.ts', '/p')).toEqual({ path: 'src/auth/session.ts' });
    expect(placeOf('src/auth/session.ts:42', '/p')).toEqual({ path: 'src/auth/session.ts', line: 42 });
    expect(placeOf('src/auth/session.ts:12-20', '/p')).toEqual({ path: 'src/auth/session.ts', line: 12, to: 20 });
    expect(placeOf('src/auth/session.ts:12:7', '/p')).toEqual({ path: 'src/auth/session.ts', line: 12 });
    expect(placeOf('./src/a.ts#L42-L50', '/p')).toEqual({ path: 'src/a.ts', line: 42, to: 50 });
    expect(placeOf('/p/docs/超时设置 说明.md', '/p')).toEqual({ path: 'docs/超时设置 说明.md' });
    expect(placeOf('C:\\work\\app\\src\\a.ts:3', 'C:\\work\\app')).toEqual({ path: 'src/a.ts', line: 3 });
    expect(placeOf('package.json', '/p')).toEqual({ path: 'package.json' });
    expect(placeOf('.gitignore', '/p')).toEqual({ path: '.gitignore' });
  });

  it('leaves alone what names no file of the project', () => {
    for (const words of ['withTimeout', '/etc/hosts', '~/.zshrc', '../other/a.ts', 'https://example.com/a.ts', 'src/', '*.ts', 'a\nb.ts', '1.5', '5_000', 'v1.2.3', '']) expect(placeOf(words, '/p'), words).toBeUndefined();
  });

  it('reads an address as a file: encoded, by its whole path, with a drive', () => {
    expect(fileOf('docs/a%20b.md#L42')).toEqual({ path: 'docs/a b.md', after: '#L42' });
    expect(fileOf('file:///p/docs/%E5%9B%BE.png')).toEqual({ path: '/p/docs/图.png', after: '' });
    expect(fileOf('file:///C:/work/app/a.png')).toEqual({ path: 'C:/work/app/a.png', after: '' });
    expect(fileOf('C:%5Cwork%5Capp%5Ca.png')).toEqual({ path: 'C:\\work\\app\\a.png', after: '' });
    expect(fileOf('100%.png')).toEqual({ path: '100%.png', after: '' });
    for (const address of ['https://example.com/a.png', '//example.com/a.png', 'data:image/png;base64,AA', 'mailto:a@example.com', '#top', '']) expect(fileOf(address), address).toBeUndefined();
  });

  it('a picture of the project by its address; none of another place, or of another kind', () => {
    expect(pictureAt('./docs/%E8%B6%85%E6%97%B6.png', '/p')).toBe('docs/超时.png');
    expect(pictureAt('/p/out/chart.svg?raw=true', '/p')).toBe('out/chart.svg');
    expect(pictureAt('C:%5Cwork%5Capp%5Cout%5Ca.PNG', 'C:\\work\\app')).toBe('out/a.PNG');
    expect(pictureAt('file:///C:/work/app/a.jpg', 'C:\\work\\app')).toBe('a.jpg');
    for (const address of ['/etc/a.png', '../a.png', '~/a.png', 'https://example.com/a.png', 'docs/a.pdf', 'keys.json', '']) expect(pictureAt(address, '/p'), address).toBeUndefined();
  });

  it('the pictures an answer shows itself: by path, encoded or in brackets, each as the file it is; a link to one shows none', () => {
    expect(picturesIn('![](out/a.png) and ![二](<out/图 1.png>)\n![c](/p/out/c%20d.png "title") ![web](https://example.com/w.png)', '/p')).toEqual(['out/a.png', 'out/图 1.png', 'out/c d.png']);
    expect(picturesIn('Made `out/a.png`, see [it](out/a.png).', '/p')).toEqual([]);
  });

  it('reads a fence’s language and file', () => {
    expect(fenceInfo('ts')).toEqual({ language: 'ts' });
    expect(fenceInfo('')).toEqual({});
    expect(fenceInfo('ts src/auth/session.ts')).toEqual({ language: 'ts', file: 'src/auth/session.ts' });
    expect(fenceInfo('ts:src/auth/session.ts')).toEqual({ language: 'ts', file: 'src/auth/session.ts' });
    expect(fenceInfo('python title="a b.py"')).toEqual({ language: 'python', file: 'a b.py' });
    expect(fenceInfo('js {1,3}')).toEqual({ language: 'js' });
  });
});
