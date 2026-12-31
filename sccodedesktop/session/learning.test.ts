/** Learning by itself: its switches. */

import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { afterAll, describe, expect, it } from 'vitest';

import { changeSettings, openHome, type Home } from '@sccode/home/store';

import { TOPICS } from './about.ts';
import { DAY_TOKENS, learningSettings, privateIn } from './learning.ts';

const made: string[] = [];
afterAll(() => {
  for (const dir of made) rmSync(dir, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 });
});
function room(): Home {
  const root = mkdtempSync(join(tmpdir(), 'sccode-learning-'));
  made.push(root);
  return openHome(join(root, '.sccode'), '');
}

describe('the switches', () => {
  it('without a choice it is on, looks at no pages, and has the program\'s own measure for a day', () => {
    expect(learningSettings(room())).toEqual({ on: true, web: false, cap: DAY_TOKENS });
  });

  it('what the person chose holds; while the settings cannot be read nothing is learnt', () => {
    const home = room();
    changeSettings(home, { learning: { on: false, web: true, cap: 90_000 } });
    expect(learningSettings(home)).toEqual({ on: false, web: true, cap: 90_000 });
    writeFileSync(join(home.root, 'settings.json'), '{ "learning": ');
    expect(learningSettings(home)).toEqual({ on: false, web: false, cap: DAY_TOKENS });
  });

  it('what sccode tells of itself says how they stand', () => {
    const home = room();
    const said = (): string => TOPICS.find((topic) => topic.name === 'learning')!.lines({ home, mode: () => 'ask' }).join('\n');
    expect(said()).toContain('It is on now, without the web, with up to 400,000 tokens a day.');
    changeSettings(home, { learning: { web: true, cap: 90_000 } });
    expect(said()).toContain('It is on now, with the web, with up to 90,000 tokens a day.');
    changeSettings(home, { learning: { on: false } });
    expect(said()).toContain('It is off now.');
  });
});

describe('what is not sent to the web', () => {
  const known = ['not', 'a', 'real', 'one', '0001'].join('-');
  const mac = { folders: ['/Users/ada/work/shop', '/Users/ada'], keys: [known] };
  const windows = { folders: ['D:\\shop', 'C:\\Users\\ada'], keys: [] };
  const linux = { folders: ['/srv/www/shop', '/home/ann'], keys: [] };
  const PATH = "a path of the project or of a person's folder";

  it('paths of the project and of the person, as each system writes them; addresses of mail; keys, and links that sign in', () => {
    const token = ['gh', 'p_', 'a1B2c3D4e5F6g7H8', 'i9J0k1L2m3N4o5P6q7R8'].join('');
    for (const [text, its, kinds] of [
      ["Cannot find module '/Users/ada/work/shop/src/index.ts'", mac, [PATH]],
      ['https://search.example/?q=%2FUsers%2Fada%2Fnotes.txt', mac, [PATH]],
      ['ENOENT /srv/www/shop/package.json', linux, [PATH]],
      // One whose name is as random as a key, in an address; what is no code stays as it is.
      [`https://search.example/?q=${encodeURIComponent('/srv/x7Qm2Zk9Lp4Rt8Wv3Yb6/数据')}%zz%ff`, { folders: ['/srv/x7Qm2Zk9Lp4Rt8Wv3Yb6/数据'], keys: [] }, [PATH]],
      ['cp: /home/ann/.bashrc', linux, [PATH]],
      // Someone else's, of a log they were given.
      ['error in /home/deploy/api/server.js', mac, [PATH]],
      ['C:\\Users\\mei\\api\\server.js:3', linux, [PATH]],
      ['D:\\shop\\src\\a.ts(3,1): error', windows, [PATH]],
      ['"D:\\\\shop\\\\src"', windows, [PATH]],
      ['/d/shop/src/a.ts', windows, [PATH]],
      ['file:///C:/Users/ada/shop', windows, [PATH]],
      ['C:/Users/ada/shop', windows, [PATH]],
      ['who is ann.lee@acme-corp.cn', mac, ['an email address']],
      ['https://lists.example/find?from=ann.lee%40acme-corp.cn', mac, ['an email address']],
      [`401 with ${token}`, mac, ['a key or a password']],
      [`401 with ${known}`, mac, ['a key or a password']],
      [`https://app.example/login?token=${token.slice(4)}`, mac, ['a link that signs someone in']],
      ['/Users/ada/work/shop, mail ann.lee@acme-corp.cn', mac, [PATH, 'an email address']],
    ] as const)
      expect([text, privateIn(text, its)]).toEqual([text, kinds]);
  });

  it('what is commonly searched for and opened is sent, the names of the project and of the account in it too', () => {
    for (const text of [
      "TypeError: Cannot read properties of undefined (reading 'map') react 19",
      'git@github.com: Permission denied (publickey)',
      "EACCES: permission denied, mkdir '/usr/local/lib/node_modules'",
      'C:\\Windows\\System32\\drivers\\etc\\hosts 权限',
      'npm ERR! code E401 Unable to authenticate, need: Basic realm',
      'password reset token expiry best practice',
      'shop release notes ada ann, users/settings and the home page',
      'vue@3.5.0-rc.next peer dependency',
      'https://github.com/nodejs/node/issues/52871?page=2#issuecomment-2101234567',
      'https://github.com/git/git/commit/e83c5163316f89bfbde7d9ab23ca2e25604af290',
      'https://unpkg.com/react@18.2.0/umd/react.production.min.js',
      'https://www.npmjs.com/package/@types/node?activeTab=versions',
      'https://developer.mozilla.org/en-US/docs/Web/API/Window/localStorage',
      'https://docs.python.org/3/library/os.path.html#os.path.expanduser',
      'https://stackoverflow.com/questions/11227809/why-is-processing-a-sorted-array-faster?rq=1&lq=1',
      'https://api.github.com/repos/vitejs/vite/releases?per_page=5&page=2',
      'https://git.example/ann/shop/blob/main/home/x/index.ts',
      'https://docs.example/Users/ada/shop',
    ])
      for (const its of [mac, windows, linux]) expect([text, privateIn(text, its)]).toEqual([text, []]);
  });

  it('a folder that says nothing of anyone is no such path', () => {
    expect(privateIn('COPY . /app and /root/.npm', { folders: ['/app', '/root', '/'], keys: [] })).toEqual([]);
  });
});
