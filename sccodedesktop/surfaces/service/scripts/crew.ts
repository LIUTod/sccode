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

/** Fifteen of them: the first fails at once, the next waits for the person, and more than any computer has places for work until they are stopped. */
const MANY = '并行：十五件事';
const PART = /^并行：第 (\d+) 件。$/;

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
