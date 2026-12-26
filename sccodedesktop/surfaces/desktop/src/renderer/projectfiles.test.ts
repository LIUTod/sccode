/** Every name in a project, as the window keeps them for finding one. */

import { afterAll, expect, it, vi } from 'vitest';

import { openPage } from './pagekit.ts';

openPage();
const { bridge } = await import('./bridge.ts');
let answer: unknown;
const asked = vi.spyOn(bridge, 'call').mockImplementation(() => (answer instanceof Error ? Promise.reject(answer) : Promise.resolve(answer)));
afterAll(() => vi.unstubAllGlobals());
const { askNames, namesIn } = await import('./projectfiles.ts');

const paths = ['src/list.ts', 'README.md'].join('\0');

it('read again and the same, they are the same object, in whatever order their times were read', async () => {
  answer = { paths, recent: [['src/list.ts', 200], ['README.md', 100]] };
  expect(namesIn('/work/a')).toBeUndefined();
  const first = await askNames('/work/a');
  expect(first?.paths).toEqual(['src/list.ts', 'README.md']);
  expect(namesIn('/work/a')).toBe(first);
  answer = { paths, recent: [['README.md', 100], ['src/list.ts', 200]] };
  expect(await askNames('/work/a')).toBe(first);
  expect(asked.mock.calls.filter(([what]) => what === 'changes.index')).toHaveLength(2);
  expect(namesIn('/work/b')).toBeUndefined();
});

it('a file touched since, one more or one less: they are read anew', async () => {
  answer = { paths, recent: [['README.md', 100]] };
  const first = await askNames('/work/c');
  answer = { paths, recent: [['README.md', 300]] };
  const touched = await askNames('/work/c');
  expect(touched).not.toBe(first);
  expect(touched?.recent.get('README.md')).toBe(300);
  answer = { paths, recent: [['src/list.ts', 300]] };
  expect((await askNames('/work/c'))?.recent.has('README.md')).toBe(false);
  answer = { paths: 'README.md', recent: [['README.md', 300]] };
  expect((await askNames('/work/c'))?.paths).toEqual(['README.md']);
  expect(namesIn('/work/c')?.paths).toEqual(['README.md']);
});

it('where they cannot be read, what was known stays', async () => {
  answer = { paths, recent: [] };
  const first = await askNames('/work/d');
  answer = new Error('not a project');
  expect(await askNames('/work/d')).toBeUndefined();
  answer = undefined;
  expect(await askNames('/work/d')).toBeUndefined();
  expect(namesIn('/work/d')).toBe(first);
});
