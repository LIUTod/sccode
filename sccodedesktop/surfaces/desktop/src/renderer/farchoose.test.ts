/** A project's folder chosen on a server: what is asked there, what is said when it cannot be, and what comes of it. */

import { expect, it } from 'vitest';

import { answers, attach, eachAlone, type Asked } from './storekit.ts';

eachAlone();
async function opened(said: Readonly<Record<string, object>> = {}) {
  Object.assign(window, { sccode: { platform: 'linux', prefs: { language: 'zh' }, about: { person: '/home/me' }, call: async () => undefined, on: () => () => undefined, drafts: {} } });
  const all = { ...(await import('./farchoose.ts')), ...(await import('./store.ts')), ...(await import('./foldername.ts')) };
  const port = attach();
  const asked: Asked[] = [];
  const serve = (): Promise<void> => answers(port, { held: (request) => (asked.push(request), false), said });
  await serve();
  return { ...all, asked, serve };
}
const SHOP = '/home/me/.sccode/far/web-1.3f2a/root/srv/shop';
const FOLDER = { path: '/srv/shop', up: '/srv', folders: [], files: 2, repository: '/srv/shop', starts: ['/home/deploy', '/srv'] };

it('one at a time: another that opens ends the first with nothing chosen', async () => {
  const { chooseThere, choosing } = await opened();
  const first = chooseThere();
  const second = chooseThere(undefined, 'web-1');
  expect(await first).toBeUndefined();
  expect(choosing.get().now?.server).toBe('web-1');
  choosing.get().now!.done(SHOP);
  expect(await second).toBe(SHOP);
  expect(choosing.get().now).toBeUndefined();
});

it('the folder that is taken is a project, and the next is looked for beside it', async () => {
  const { takeThere, leftAt, asked, getState, serve } = await opened({ 'far-project': { project: SHOP }, 'keep-project': { projects: [{ path: SHOP, there: true, sessions: 0 }], project: SHOP } });
  const taken = takeThere('web-1', FOLDER);
  await serve();
  expect(await taken).toEqual({ project: SHOP });
  expect(asked.filter(({ kind }) => kind === 'far-project')).toMatchObject([{ server: 'web-1', folder: '/srv/shop' }]);
  expect(getState().projectViews.map(({ path }) => path)).toEqual([SHOP]);
  expect(leftAt('web-1')).toBe('/srv');
  expect(leftAt('web-2')).toBeUndefined();
});

it('where the last was left is gone by now: it begins at the account\'s own folder', async () => {
  const found: object[] = [{ not: { why: 'missing', said: '/srv' } }, { folder: { ...FOLDER, path: '/home/deploy' } }];
  const { takeThere, beginThere, leftAt, asked, serve } = await opened({
    'far-project': { project: SHOP },
    get 'far-folder'() {
      return found.shift()!;
    },
  });
  const taken = takeThere('web-1', FOLDER);
  await serve();
  await taken;
  const begins = beginThere('web-1');
  await serve();
  expect(await begins).toMatchObject({ folder: { path: '/home/deploy' } });
  expect(asked.filter(({ kind }) => kind === 'far-folder').map((one) => 'path' in one ? one.path : undefined)).toEqual(['/srv', undefined]);
  expect(leftAt('web-1')).toBeUndefined();
});

it('why not, in the words of the window', async () => {
  const { notWords, startName, projectName } = await opened();
  expect(notWords({ why: 'missing', said: '/srv/shoop' })).toBe('文件夹不存在：/srv/shoop');
  expect(notWords({ why: 'rights', said: '/root' })).toBe('当前账户没有权限');
  expect(notWords({ why: 'other', said: 'web-1 cannot be reached: ssh: connect to host web-1 port 22: Operation timed out' })).toBe('无法连接 web-1：连接超时');
  expect(startName('/home/deploy', '/home/deploy')).toBe('主目录');
  expect(startName('/srv', '/home/deploy')).toBe('/srv');
  expect([projectName(SHOP), projectName('/home/me/shop')]).toEqual(['shop — web-1', 'shop']);
});

it('a name that is begun narrows the list, and Enter goes to the first of it', async () => {
  const { begun, goesTo } = await opened();
  const folder = { ...FOLDER, path: '/srv', folders: ['api', 'shop', 'web-shop', 'Shoes'].map((name) => ({ name })) };
  const names = (typed?: string): string[] => begun(folder, typed).map(({ name }) => name);
  expect(names('/srv/sho')).toEqual(['shop', 'Shoes', 'web-shop']);
  expect(names('/srv/')).toEqual(names());
  expect(names('/srv/shop/src')).toEqual(names());
  expect(names('/var')).toEqual(names());
  expect(goesTo(folder, '/srv/sho')).toBe('/srv/shop');
  expect(goesTo(folder, '/srv/api')).toBe('/srv/api');
  expect(goesTo(folder, '/srv/none')).toBe('/srv/none');
  expect(goesTo(folder, '~/x')).toBe('~/x');
  expect(goesTo({ ...folder, path: '/' }, '/ap')).toBe('/api');
  expect(goesTo(undefined, '/x')).toBe('/x');
});
