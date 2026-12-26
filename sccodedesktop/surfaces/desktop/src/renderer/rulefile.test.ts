/** What of the person's rules file cannot be used, said at the top of the page: found while a session works or when the window connects, and gone once it is mended. */

import { expect, it } from 'vitest';

import { answers, attach, eachAlone } from './storekit.ts';

eachAlone();

const path = '/home/.sccode/rules.json';
const problem = `${path} is not valid JSON: Expected ',' or ']' after array element in JSON at position 40 (line 1 column 41)`;

it('found as the window connects, then mended', async () => {
  const { getState } = await import('./store.ts');
  await import('./rulefile.ts');
  const port = attach();
  await answers(port, { said: { rules: { rules: [], path, problem } } });
  expect(getState().problem).toMatchObject({ what: '规则文件无法读取', why: 'rules.json 不是有效的 JSON（第 1 行第 41 列）', raw: [problem], note: expect.stringContaining('每一步都请求批准') as string });
  port.give({ notice: 'rules' });
  expect(getState().problem).toBeUndefined();
});

it('found as a session works: which entries hold nothing, and why; one of a later version too', async () => {
  const { getState } = await import('./store.ts');
  await import('./rulefile.ts');
  const port = attach();
  await answers(port, { said: { rules: { rules: [] } } });
  expect(getState().problem).toBeUndefined();
  const bad = [{ place: 2, why: 'it needs the command it is about' }, { place: 5, why: 'computer is not one of run, write' }];
  port.give({ notice: 'rules', path, bad });
  expect(getState().problem).toMatchObject({ what: '部分规则未生效', why: 'rules.json 第 2 条：缺少 command；rules.json 第 5 条：不支持 computer，可用：run, write', note: expect.stringContaining(path) as string });
  // What else goes wrong with the file is another thing, and the first is not said any more.
  port.give({ notice: 'rules', path, problem });
  expect(getState().problem).toMatchObject({ what: '规则文件无法读取' });
  port.give({ notice: 'rules' });
  expect(getState().problem).toBeUndefined();
});
