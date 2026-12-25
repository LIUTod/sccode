/** The fake model's part of one area: changes, undo, review, project files. */

import { MESSAGE_ASKED } from '@sccode/session/draftmessage';

import type { Script } from './kit.ts';

/** Turns of changes for the self-test, each a list of steps; the last words end it. */
const TURNS: readonly { readonly when: RegExp; readonly steps: readonly (readonly { readonly tool: string; readonly args: unknown }[])[]; readonly said: string; /** How long the model takes before each step, for others to change files meanwhile. */ readonly slow?: number }[] = [
  {
    when: /self-test changes: one/,
    steps: [
      [
        { tool: 'edit', args: { path: 'src/auth/session.ts', old_string: "import { refresh } from './refresh';\n", new_string: "import { refresh } from './refresh';\nimport { withTimeout } from '../http/timeout';\nimport { config } from '../config';\n" } },
        { tool: 'edit', args: { path: 'src/auth/session.ts', old_string: '  const fresh = await refresh(token);\n', new_string: '  const ms = config.refreshTimeoutMs;\n  const fresh = await withTimeout(refresh(token), ms)\n    .catch(() => withTimeout(refresh(token), ms));\n' } },
        { tool: 'write', args: { path: 'src/http/timeout.ts', content: '/** 等待一个请求，最多 `ms` 毫秒。 */\nexport async function withTimeout<T>(work: Promise<T>, ms: number): Promise<T> {\n  let timer: NodeJS.Timeout | undefined;\n  const late = new Promise<never>((_, fail) => {\n    timer = setTimeout(() => fail(new Error(`no answer in ${ms} ms`)), ms);\n  });\n  try {\n    return await Promise.race([work, late]);\n  } finally {\n    clearTimeout(timer);\n  }\n}\n' } },
        { tool: 'edit', args: { path: 'test/auth/refresh.test.ts', old_string: "  it('returns the fresh token', async () => {\n    expect(await renew('old')).toBe('new');\n  });\n", new_string: "  it('returns the fresh token', async () => {\n    expect(await renew('old')).toBe('new');\n  });\n\n  it('retries once after a timeout', async () => {\n    api.refresh.failOnce();\n    expect(await renew('old')).toBe('new');\n    expect(api.refresh.calls).toBe(2);\n  });\n" } },
      ],
      [{ tool: 'shell', args: { command: "rm src/auth/legacy-retry.ts && git mv docs/long.txt docs/rows.txt && printf 'REFRESH_TIMEOUT_MS=5000\\n' > .env.example" } }],
    ],
    said: '刷新令牌现在有 5 秒超时，超时后重试一次；旧的重试逻辑已删除。入口在 `src/auth/session.ts:18`，超时的实现在 `src/http/timeout.ts`；`src/none.ts` 不存在。',
  },
  {
    when: /self-test changes: two/,
    steps: [[{ tool: 'edit', args: { path: 'src/config.ts', old_string: '  retries: 1,\n', new_string: '  retries: 1,\n  refreshTimeoutMs: Number(process.env.REFRESH_TIMEOUT_MS ?? 5000),\n' } }], [{ tool: 'shell', args: { command: "printf '\\n刷新请求默认 5 秒超时，可以配置。' >> 'docs/超时设置 说明.md'" } }]],
    said: '超时时间改成可配置，默认 5 秒。',
  },
  {
    // Thousands of lines changed at once, by a command.
    when: /self-test changes: rows/,
    steps: [[{ tool: 'shell', args: { command: "awk '{ if (NR % 3 == 0) print $0 \" and jumps\"; else print }' docs/rows.txt > docs/rows.new && mv docs/rows.new docs/rows.txt" } }]],
    said: '每三行加了一句。',
  },
  {
    // Things kept in the session's folder: two pictures looked at, and an output too long for the conversation.
    when: /self-test changes: kept/,
    steps: [[{ tool: 'read', args: { path: 'assets/logo.png' } }, { tool: 'read', args: { path: 'assets/chart.png' } }], [{ tool: 'shell', args: { command: 'seq 1 60000' } }]],
    said: '两张图片和一段长输出已保存。\n\n```ts src/auth/session.ts\nexport const expired = (session: Session): boolean => session.expires < Date.now() + SOON;\n```\n\n说明见 [超时设置](docs/超时设置%20说明.md)，`withTimeout` 不是文件。',
  },
  {
    // A command left running that writes a file of its own, while files are written by others beside it.
    when: /self-test changes: beside/,
    steps: [[{ tool: 'shell', args: { command: "echo '预览服务已启动' > docs/preview.txt; sleep 300", background: true } }]],
    said: '预览服务已在后台启动，说明写在 `docs/preview.txt`。',
    slow: 2500,
  },
  { when: /self-test changes: notes/, steps: [], said: '收到，按意见修改。' },
  {
    // Finished files: beside the project, in it, and one line of code.
    when: /self-test changes: finished/,
    steps: [[{ tool: 'shell', args: { command: "mkdir -p ../交付 && printf 'a report' > '../交付/季度报告 2026.docx' && awk 'BEGIN { for (i = 0; i < 3000; i += 1) print i \",\" i * i }' > 销售数据.xlsx && cp assets/chart.png 趋势图.png" } }, { tool: 'edit', args: { path: 'src/config.ts', old_string: '  retries: 1,\n', new_string: '  retries: 2,\n' } }]],
    said: '季度报告已写好，保存在 `../交付/季度报告 2026.docx`；数据和趋势图在项目根目录。重试次数改为 2。',
  },
  {
    when: /self-test changes: only a page/,
    steps: [[{ tool: 'shell', args: { command: "printf '<h1>Summary</h1>' > ../交付/摘要.html && rm '../交付/季度报告 2026.docx'" } }]],
    said: '摘要已导出为网页：`../交付/摘要.html`。',
  },
];

export const script: Script = (request, kit) => {
  // Words for a commit, or for a request to merge a branch.
  if (MESSAGE_ASKED.includes(request.system ?? '')) {
    const text = request.system === MESSAGE_ASKED[0] ? 'fix: 刷新令牌加 5 秒超时\n\n上游不返回时请求会一直等待；超时后重试一次。' : '刷新令牌加超时\n\n上游不返回时，刷新请求会一直等待。现在 5 秒后超时，重试一次；时间可以配置。';
    return kit.wait(600).then(() => ({ said: [{ type: 'text' as const, text }], calls: [], cost: kit.cost(40, 500), finish: 'end' as const }));
  }
  // One turn of many: a file of so many lines, or only words.
  const size = /self-test turn: (\d+)/.exec(kit.last)?.[1];
  if (size !== undefined)
    return kit.wait(60).then(() => (kit.step > 0 || size === '0' ? kit.say('完成。') : kit.call([{ tool: 'write', args: { path: `src/parts/part-${String(Number(size) % 7)}.ts`, content: Array.from({ length: Number(size) }, (_, at) => `export const part${String(at)} = ${size};\n`).join('') } }])));
  const turn = TURNS.find((one) => one.when.test(kit.last));
  if (turn === undefined) return undefined;
  const calls = turn.steps[kit.step];
  return (async () => {
    await kit.wait(turn.slow ?? 200);
    return calls === undefined ? kit.say(turn.said) : kit.call(calls);
  })();
};
