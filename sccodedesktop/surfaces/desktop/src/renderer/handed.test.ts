import { describe, expect, it } from 'vitest';

import { sentAgain } from './handed.ts';

describe('what went with words, for the input again', () => {
  const kept = { picture: async (_: string, path: string) => (path === 'files/1.png' || path === 'files/3.png' ? 'data:image/png;base64,AA==' : undefined), there: async (_: string, path: string) => path === 'files/4.pdf' };

  it('pictures and files go by the copies the session keeps, elements with their pictures', async () => {
    const again = await sentAgain('s1', { pictures: [{ path: 'files/1.png', name: 'shot.png' }], files: [{ path: 'files/4.pdf', name: 'plan.pdf', bytes: 1200 }], elements: [{ name: 'element:button Buy', text: 'facts', picture: 'files/3.png' }] }, kept);
    expect(again).toEqual({
      items: [
        { name: 'shot.png', session: 's1', kept: 'files/1.png', source: 'data:image/png;base64,AA==' },
        { name: 'plan.pdf', session: 's1', kept: 'files/4.pdf', bytes: 1200 },
        { name: 'element:button Buy', text: 'facts', picture: { name: 'element.png', base64: 'AA==' } },
      ],
      missing: [],
    });
  });

  it('one no longer kept is named, and the others go all the same', async () => {
    const again = await sentAgain('s1', { pictures: [{ path: 'files/2.png' }, { path: 'files/1.png', name: 'shot.png' }], files: [{ path: 'files/5.zip', name: 'logs.zip' }], elements: [] }, kept);
    expect(again.items.map((item) => item.name)).toEqual(['shot.png']);
    expect(again.missing).toEqual(['2.png', 'logs.zip']);
  });
});
