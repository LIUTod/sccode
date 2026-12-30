/** The fake model's part of one area: members given tasks at the same time (`selftest/crew.ts`). */

import type { Outcome, Script } from './kit.ts';

type Call = { readonly tool: string; readonly args: unknown };

/** What each member does, a step at a time, and what it says at the end; without a word: the service fails it. */
const WORK: Readonly<Record<string, { readonly steps: readonly Call[]; readonly says?: string }>> = {
  '并行：核对接口的超时设置。': {
    steps: [
      { tool: 'read', args: { path: 'README.md' } },
      { tool: 'write', args: { path: 'crew/timeouts.md', content: '# 超时\n\n- 刷新：5 秒\n- 登录：10 秒\n' } },
      { tool: 'read', args: { path: 'crew/timeouts.md' } },
      { tool: 'write', args: { path: 'crew/retries.md', content: '# 重试\n\n- 只重试 GET\n' } },
      { tool: 'read', args: { path: 'crew/retries.md' } },
    ],
    says: '两处请求没有设超时，已按 5 秒和 10 秒补上。\n\n| 请求 | 原来 | 现在 |\n|---|---|---|\n| 刷新令牌 | 无 | 5 秒 |\n| 登录 | 无 | 10 秒 |',
  },
  '并行：核对文档里的说明。': { steps: [{ tool: 'read', args: { path: 'README.md' } }, { tool: 'shell', args: { command: 'git log --oneline -5 -- README.md', unconfined: true } }], says: '文档写的是 30 秒，与代码不一致，已列出两处。' },
  '并行：补一个超时的测试。': { steps: [{ tool: 'read', args: { path: 'crew/missing.test.ts' } }, { tool: 'write', args: { path: 'crew/timeout.test.ts', content: "it('times out', () => {});\n" } }, { tool: 'read', args: { path: 'crew/timeout.test.ts' } }], says: '已补一个测试，覆盖刷新令牌超时后重试一次。' },
  '并行：检查依赖的版本。': { steps: [{ tool: 'read', args: { path: 'README.md' } }] },
};

/** One, told more as it works, which comes back with a question and is sent on with the answer (`selftest/crew.ts`). */
const ONE = '单个成员：补充后继续';
const ONE_TASK = '单个成员：核对接口的超时设置。';
const ANSWER = '以 10 秒为准，改完后列出文件。';

/** Fifteen of them: the first fails at once, the next waits for the person, and more than any computer has places for work until they are stopped. */
const MANY = '并行：十五件事';
const PART = /^并行：第 (\d+) 件。$/;

/**
 * Three, a step at a time, far enough apart that the light for each is over before the next. The first is done after
 * two; the others only think then, for a good while, and end one after the other; their lead takes its time to sum it
 * up (`selftest/limbs.ts`).
 */
const THREE = '分工：';
const BEAT_MS = 1500;
const SHARES: Readonly<Record<string, { readonly paths: readonly string[]; readonly beats: number; readonly says: string }>> = {
  '页面': { paths: ['README.md', 'tools/frame.mjs'], beats: 1, says: '按钮和进度条已接上导出接口。' },
  '接口': { paths: ['package.json', 'tools/review.mjs', 'README.md'], beats: 3, says: '导出改为分批写入，内存占用不再随订单数增长。' },
  '测试': { paths: ['tools/keys.mjs', 'package.json', 'tools/colours.mjs'], beats: 4, says: '新增 4 个测试，全部通过。' },
};
const SHARE = /^分工的一份：(.+)。$/;

/**
 * Members that go on in the background after their turn is over, and end there each in its own way (`selftest/limbs.ts`):
 * two are done at the same moment, one the service fails, one waits for the person before it is done, one works until it
 * is stopped. What their lead says of each is short: its line and theirs stay in view.
 */
const APART = '分工到后台：五件事';
/** A computer lent by a test farm takes seconds to come to where they are looked at: there they work that much longer. */
const APART_MS = process.platform === 'win32' || process.env['CI'] === 'true' ? 3 * BEAT_MS : BEAT_MS;
/** For how many beats each works; without a number until it is stopped. */
const PARTS: Readonly<Record<string, number | undefined>> = { 文档: 3, 核对: 3, 依赖: 5, 发布: 7, 构建: undefined };
const ONE_OF = /^分工到后台的一份：(.+)。$/;

export const script: Script = (request, kit) => {
  const first = request.messages[0];
  const task = first?.role === 'user' && first.who === 'lead' ? first.parts.flatMap((part) => (part.type === 'text' ? [part.text] : [])).join('\n') : undefined;
  const work = task === undefined ? undefined : WORK[task];
  if (work !== undefined) {
    const at = request.messages.filter((message) => message.role === 'assistant').length;
    const next = work.steps[at];
    return kit.wait(1100).then(() => {
      if (kit.signal.aborted) return { said: [], calls: [], cost: kit.cost(0), finish: 'stopped' } satisfies Outcome;
      if (next !== undefined) return kit.call([next]);
      return work.says === undefined ? ({ failure: 'unavailable', kind: 'key', message: '401 Incorrect API key provided: sk-…a1f3.', cost: kit.cost(0) } as Outcome) : kit.say(work.says);
    });
  }
  const share = SHARES[SHARE.exec(task ?? '')?.[1] ?? ''];
  if (share !== undefined) {
    const at = request.messages.filter((message) => message.role === 'assistant').length;
    const path = share.paths[at];
    return kit.wait(path === undefined ? share.beats * BEAT_MS : BEAT_MS).then(() => (path === undefined ? kit.say(share.says) : kit.call([{ tool: 'read', args: { path } }])));
  }
  if (kit.last.startsWith(THREE)) return kit.wait(kit.step === 0 ? BEAT_MS : 2 * BEAT_MS).then(() => (kit.step === 0 ? kit.call(Object.keys(SHARES).map((name) => ({ tool: 'member', args: { name, task: `分工的一份：${name}。` } }))) : kit.say('导出已分批写入，页面和测试都已接上。')));
  const own = ONE_OF.exec(task ?? '')?.[1];
  if (own !== undefined) {
    const at = request.messages.filter((message) => message.role === 'assistant').length;
    if (at === 0) return kit.wait(BEAT_MS).then(() => kit.call([{ tool: 'read', args: { path: 'README.md' } }]));
    return kit.wait(APART_MS * (at > 1 ? 1 : (PARTS[own] ?? 400))).then((): Outcome | Promise<Outcome> => {
      if (kit.signal.aborted) return { said: [], calls: [], cost: kit.cost(0), finish: 'stopped' };
      if (own === '依赖') return { failure: 'unavailable', kind: 'key', message: '401 Incorrect API key provided: sk-…a1f3.', cost: kit.cost(0) };
      return own === '发布' && at === 1 ? kit.call([{ tool: 'shell', args: { command: 'git log --oneline -5 -- README.md', unconfined: true } }]) : kit.say(`${own}已完成。`);
    });
  }
  // The turns their reports begin come from the program: how far it is counts from the person's words.
  const asked = request.messages.findLastIndex((message) => message.role === 'user' && message.who === 'person');
  if (asked >= 0 && request.messages[asked]!.parts.some((one) => one.type === 'text' && one.text === APART)) {
    const said = request.messages.slice(asked).filter((message) => message.role === 'assistant').length;
    if (said > 0) return kit.say(said === 1 ? '五件事在后台进行。' : '已收到。');
    return kit.wait(BEAT_MS).then(() => kit.call(Object.keys(PARTS).map((name) => ({ tool: 'member', args: { name, task: `分工到后台的一份：${name}。` } }))));
  }
  if (task === ONE_TASK) {
    const at = request.messages.filter((message) => message.role === 'assistant').length;
    return kit.wait(1100).then(() => {
      if (kit.signal.aborted) return { said: [], calls: [], cost: kit.cost(0), finish: 'stopped' } satisfies Outcome;
      if (at < 5) return kit.call([{ tool: 'read', args: { path: 'README.md' } }]);
      if (at === 5) return kit.say('接口写的是 5 秒，文档写的是 10 秒。以哪一个为准？');
      return at < 8 ? kit.call([{ tool: 'write', args: { path: 'crew/one.md', content: `# 超时\n\n- 登录：10 秒\n- 第 ${String(at)} 次核对\n` } }]) : kit.say('已统一为 10 秒，修改了 crew/one.md。');
    });
  }
  if (kit.last.includes(ONE)) {
    if (kit.step === 0) return kit.wait(300).then(() => kit.call([{ tool: 'member', args: { name: '接口', task: ONE_TASK, wait: false } }]));
    if (kit.step === 1) return kit.wait(2600).then(() => kit.call([{ tool: 'member', args: { to: '接口', task: '重试的上限也一起核对。' } }]));
    if (kit.step === 2) return kit.wait(600).then(() => kit.call([{ tool: 'member', args: { to: '接口', task: ANSWER } }]));
    return kit.say('超时已统一为 10 秒。');
  }
  const part = task === undefined ? undefined : PART.exec(task)?.[1];
  if (part === '1') return kit.wait(300).then((): Outcome => ({ failure: 'unavailable', kind: 'key', message: '401 Incorrect API key provided: sk-…a1f3.', cost: kit.cost(0) }));
  if (part === '2') return kit.wait(300).then(() => kit.call([{ tool: 'shell', args: { command: 'git log --oneline -5 -- README.md', unconfined: true } }]));
  if (part !== undefined) return kit.wait(600_000).then((): Outcome => ({ said: [], calls: [], cost: kit.cost(0), finish: 'stopped' }));
  if (kit.last.includes(MANY)) return kit.wait(400).then(() => kit.call(Array.from({ length: 15 }, (_, n) => ({ tool: 'member', args: { name: `第 ${String(n + 1)} 件`, task: `并行：第 ${String(n + 1)} 件。` } })), '拆成十五件，同时进行。'));
  if (!kit.last.includes('并行：四件事')) return undefined;
  if (kit.step > 0) return kit.say('四件事里三件已完成，依赖检查因密钥无效没有做成。');
  const [api, docs, tests, deps] = Object.keys(WORK);
  return kit.wait(400).then(() =>
    kit.call(
      [
        { tool: 'member', args: { name: '接口', task: api } },
        { tool: 'member', args: { name: '文档', task: docs } },
        { tool: 'member', args: { task: tests } },
        { tool: 'member', args: { name: '依赖', task: deps } },
      ],
      '拆成四件，同时进行。',
    ),
  );
};
