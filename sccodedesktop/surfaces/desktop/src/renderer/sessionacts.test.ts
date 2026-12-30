/** What is done to a session from a list. */

import { expect, it } from 'vitest';

import { attach, eachAlone, settle } from './storekit.ts';

eachAlone();

it('an exported session is saved under what its text is called, without what is the person\'s alone; a service of earlier code says no title', async () => {
  const saved: unknown[][] = [];
  const save = async (...given: unknown[]): Promise<string> => {
    saved.push(given);
    return '/home/me/a.md';
  };
  Object.assign(window, { sccode: { platform: 'linux', prefs: {}, about: { person: '/home/me' }, on: () => () => {}, saveText: save, call: async (name: string, ...given: unknown[]) => (name === 'sessions.export-to' ? '/home/me' : save(...given)) } });
  const { actions } = await import('./store.ts');
  const { exportOne } = await import('./sessionacts.ts');
  const { exportSessions } = await import('./several.ts');
  let title: string | undefined = 'Deploy with •••';
  actions.ask = (async () => ({ id: 1, ok: true, markdown: '# …', ...(title === undefined ? {} : { title }) })) as unknown as typeof actions.ask;
  const listed = { id: 's-1', title: 'Deploy with Abc12345' } as unknown as Parameters<typeof exportSessions>[0][number];
  await exportOne('s-1', listed.title);
  await exportSessions([listed]);
  title = undefined;
  await exportOne('s-1', listed.title);
  await exportOne('s-1', '');
  await exportSessions([{ ...listed, title: '' }]);
  await settle();
  expect(saved.map(([name]) => name)).toEqual(['Deploy with •••.md', 'Deploy with •••', 'Deploy with Abc12345.md', 's-1.md', '新会话']);
});
