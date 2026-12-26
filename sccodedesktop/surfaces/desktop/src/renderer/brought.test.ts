/** What a drop or the clipboard brings into the input. */

import { afterAll, expect, it, vi } from 'vitest';

import { openPage } from './pagekit.ts';

interface Brought {
  readonly name: string;
  readonly place?: string;
  readonly folder?: true;
}
openPage();
const { bridge } = await import('./bridge.ts');
vi.spyOn(bridge, 'pathOf').mockImplementation((file) => (file as unknown as Brought).place ?? '');
afterAll(() => vi.unstubAllGlobals());
const { broughtBy, isOfWords } = await import('./attach.tsx');

const brings = (files: readonly Brought[], text = '', html = ''): DataTransfer =>
  ({
    files,
    items: [{ kind: 'string' }, ...files.map((file) => ({ kind: 'file', webkitGetAsEntry: () => ({ isDirectory: file.folder === true }) }))],
    getData: (type: string) => (type === 'text/plain' ? text : type === 'text/html' ? html : ''),
  }) as unknown as DataTransfer;
const picture = { name: 'image.png' };

it('folders are told from files, by where they are', () => {
  const file = { name: 'a.txt', place: '/work/a.txt' };
  expect(broughtBy(brings([{ name: 'src', place: '/work/src', folder: true }, file, { name: 'nowhere', folder: true }]))).toEqual({ files: [file], folders: ['/work/src'] });
});

it.each([
  ['cells copied with a picture of them', brings([picture], '名称\t数量\nA\t3', '<table><tr><td>名称</td></tr></table>'), true],
  ['a cell that holds an address', brings([picture], 'https://example.com/a', '<table><tr><td>https://example.com/a</td></tr></table>'), true],
  ['a picture', brings([picture]), false],
  ['a picture copied from a page', brings([picture], 'https://example.com/a.png', '<img src="https://example.com/a.png">'), false],
  ['a file, named in the words beside it', brings([{ name: 'a.txt', place: '/work/a.txt' }], 'a.txt'), false],
])('%s', (_, data, words) => expect(isOfWords(data)).toBe(words));
