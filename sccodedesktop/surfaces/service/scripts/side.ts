/** The fake model's part of one area: the side question, commands, finding in a session, dangerous commands. */

import type { Asked, Script } from './kit.ts';

type Said = Extract<Asked['messages'][number], { readonly role: 'user' }>;

const wordsOf = (message: Said | undefined): string => message?.parts.flatMap((part) => (part.type === 'text' ? [part.text] : [])).join('\n') ?? '';

const SURVEY = [
  '## 登录模块的超时',
  '刷新令牌的请求**没有设超时**：上游变慢时，页面会一直等待。其余接口的超时在 `config.ts` 里统一设置。',
  '| 接口 | 超时 | 重试 |\n|---|---:|---:|\n| `/api/login` | 5 秒 | 2 次 |\n| `/api/refresh` | 无 | 3 次 |',
  '### 影响\n\n- 登录页在上游变慢时没有反馈\n- 超时之后的重试会重复写入登录记录\n- 日志里没有记录超时，只能看到请求变少',
  '### 建议\n\n1. 刷新请求加 5 秒超时\n2. 超时后只重试一次\n3. 超时写入日志，带上请求的编号',
  '以上改动集中在 `server/refresh.ts`，约 20 行。',
].join('\n\n');

export const script: Script = (request, kit) => {
  const at = request.messages.findLastIndex((message) => message.role === 'user' && message.who === 'person');
  const words = wordsOf(request.messages[at] as Said | undefined);
  const step = request.messages.slice(at + 1).filter((message) => message.role === 'assistant').length;

  if (words.includes('side: survey')) return kit.say(SURVEY);
  // Work long enough to ask beside it and to queue words behind it.
  if (words.includes('side: long work'))
    return (async () => {
      await kit.wait(1500);
      if (kit.signal.aborted) return { said: [], calls: [], cost: kit.cost(0), finish: 'stopped' as const };
      return step < 9 ? kit.call([{ tool: 'read', args: { path: ['server/refresh.ts', 'server/config.ts', 'server/login.ts'][step % 3] } }]) : kit.say('三个文件都已读完，没有其他需要改的地方。');
    })();
  // A command, and an answer, long enough for words to wait for the end of either.
  if (words.includes('side: slow command')) return Promise.resolve(step === 0 ? kit.call([{ tool: 'shell', args: { command: 'sleep 20' } }], '运行完整的测试。') : kit.say('测试已运行完。'));
  if (words.includes('side: slow answer')) {
    const said = kit.say(Array.from({ length: 700 }, (_, n) => `第 ${String(n + 1)} 处调用没有设超时，上游变慢时页面会一直等待。`).join('\n\n'));
    // A service that takes a moment to end an answer that was broken off.
    return words.includes('slow to end') ? said.then((outcome) => new Promise((done) => setTimeout(() => done(outcome), 1500))) : said;
  }
  // The side question: it reads a file, then says.
  if (words.includes('现在等多久'))
    return (async () => {
      await kit.wait(step === 0 ? 500 : 1800);
      return step === 0
        ? kit.call([{ tool: 'read', args: { path: 'server/refresh.ts' } }])
        : kit.say('没有设超时：`server/refresh.ts` 第 5 行直接等待 `request` 返回，由上游决定多久。\n\n- 登录接口是 5 秒，在 `config.ts` 里设置\n- 重试次数是 3，重试之间没有间隔');
    })();
  if (words.includes('改成多少')) return kit.say('其余接口用 5 秒，刷新用同样的值即可；上游的 P99 是 4.2 秒，低于 4.2 秒会误判。');
  if (words.includes('side: change files'))
    return (async () => {
      await kit.wait(400);
      if (step > 0) return kit.say('两个文件已修改。');
      return kit.call(
        [
          { tool: 'edit', args: { path: 'server/refresh.ts', old_string: "  const answer = await request('/api/refresh', { token });\n  if (answer.status === 401) throw new Error('signed out');", new_string: "  const answer = await withTimeout(request('/api/refresh', { token }), config.refreshTimeoutMs);\n  if (answer === undefined) throw new Error('refresh timed out');\n  if (answer.status === 401) throw new Error('signed out');" } },
          { tool: 'edit', args: { path: 'server/config.ts', old_string: '  retries: 3,', new_string: '  retries: 1,\n  refreshTimeoutMs: 5000,' } },
        ],
        '改这两个文件。',
      );
    })();
  // Three commands at the same time, or as many as it is asked for: their questions wait together. None only looks: such a one is not asked about where it can be shut in.
  if (words.includes('side: check'))
    return (async () => {
      await kit.wait(400);
      if (step > 0) return kit.say('类型和格式都没有问题。');
      const many = Number(/side: check (\d+)/.exec(words)?.[1] ?? 0);
      if (many > 0) return kit.call(Array.from({ length: many }, (_, n) => ({ tool: 'shell', args: { command: `mkdir -p out && node --test server/part-${String(n + 1)}.test.ts --test-reporter=spec` } })), '分开核对。');
      return kit.call([{ tool: 'shell', args: { command: 'node --test server' } }, { tool: 'shell', args: { command: 'mkdir -p out && git log --oneline -3' } }, { tool: 'shell', args: { command: 'mkdir -p out && wc -l server/refresh.ts server/config.ts' } }], '核对环境和文件。');
    })();
  // A file, a command, one that cannot be taken back and a question at the same time: each waits in its own way.
  if (words.includes('side: all kinds'))
    return (async () => {
      await kit.wait(400);
      if (step > 0) return kit.say('按各自的回答继续。');
      return kit.call(
        [
          { tool: 'shell', args: { command: 'git push origin main' } },
          { tool: 'shell', args: { command: 'mkdir -p out && node --test server --test-reporter=spec --test-name-pattern="refresh token|login timeout|retry after 401"' } },
          { tool: 'shell', args: { command: 'du -sh server/uploads && rm -rf server/uploads' } },
          { tool: 'ask', args: { question: '超时之后重试几次？', options: ['一次', '不重试'] } },
        ],
        '一起处理。',
      );
    })();
  if (words.includes('side: clean up'))
    return (async () => {
      await kit.wait(400);
      if (step === 0) return kit.call([{ tool: 'shell', args: { command: 'cp server/refresh.ts server/refresh.bak && git push origin main' } }], '先备份，再推送。');
      if (step === 1) return kit.call([{ tool: 'shell', args: { command: 'du -sh server/uploads && rm -rf server/uploads' } }], '上传目录占用的空间最多。');
      return kit.say('上传目录保留。备份在 `server/refresh.bak`。');
    })();
  return undefined;
};
