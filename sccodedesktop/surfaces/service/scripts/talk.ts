/** The fake model's part of one area: answers as documents, and a long one to read while it comes. */

import type { Script } from './kit.ts';

const DOCUMENT = [
  '## 登录超时的原因',
  '刷新令牌的请求没有设超时，见 `src/timeout.ts:4`。超时值取 5 秒[^p99]，比上游多留一些余量；重试只做一次[^once]。',
  '| 接口 | 状态 | 用时 | 时间 |\n|---|---|---|---|\n| `/api/login` | 500 | 5003 ms | 14:32:11 |\n| `/api/list` | 200 | 21 ms | 14:32:15 |',
  '| 时间 | 接口 | 状态 | 用时 | 上游节点 | 请求编号 | 区域 | 客户端版本 | 备注 |\n|---|---|---|---|---|---|---|---|---|\n| 14:32:11 | `/api/login` | 500 | 5003 ms | auth-2.internal | 7f3a-91c2 | 华东一区 | 4.12.0 (build 8812) | 刷新超时，已由客户端重试 |\n| 14:32:15 | `/api/list` | 200 | 21 ms | api-1.internal | 7f3a-91d0 | 华东一区 | 4.12.0 (build 8812) | |',
  '```ts src/timeout.ts\nconst fresh = await withTimeout(refresh(token), 5_000);\n```',
  '```diff src/timeout.ts\n@@ -38,4 +38,6 @@\n-  const fresh = await refresh(token);\n+  const ms = config.refreshTimeoutMs ?? 5_000;\n+  const fresh = await withTimeout(refresh(token), ms)\n+    .catch(() => withTimeout(refresh(token), ms));\n   if (!fresh) throw new Unauthorized();\n```',
  '<details>\n<summary>完整日志（3 行）</summary>\n\n```\n14:32:11 POST /api/login 500\n\n14:32:15 GET /api/list 200\n```\n\n两次请求来自同一客户端。\n\n</details>',
  '> [!NOTE]\n> 重试只做一次，避免把上游压垮。',
  '```mermaid\nflowchart TD\n  A[请求接口] --> B{令牌过期？}\n  B -- 否 --> C[返回数据]\n  B -- 是 --> D[刷新令牌（5 秒超时）]\n  D --> E{刷新成功？}\n  E -- 是 --> F[重试原请求]\n  E -- 否 --> G[返回 401]\n```',
  '```mermaid\nflowchart TD\n  A[请求接口 --> B{令牌过期？\n  B --> C[返回数据]\n```',
  '其余接口不变。',
  '[^p99]: 上游文档建议客户端超时不低于 P99 的 1.2 倍。\n[^once]: 只重试 `GET` 和 `HEAD`。',
].join('\n\n');

/** Tables with whole sentences in them, and tables of short words and numbers alone; Chinese, then English. */
const TABLES = [
  '| 接口 | 现在的情况 | 影响 | 处理 |\n|---|---|---|---|\n| `/api/login` | 超时 5 秒；上游变慢时先返回错误，再由客户端重试一次 | 登录页没有反馈，用户会重复点击，日志里出现几条相同的记录 | 两次重试之间间隔 200 ms |\n| `/api/refresh` | 没有设超时，由上游决定等待多久 | 页面一直等待 | 加 5 秒超时，超时后只重试一次；仍然失败就返回 401，由登录页重新登录 |\n| `/api/list` | 正常 | 无 | 不变 |',
  '| 接口 | 状态 | 用时 | 次数 | 时间 |\n|---|---|---|---|---|\n| `/api/login` | 500 | 5003 ms | 12 | 2026-12-27 14:32:11 |\n| `/api/list` | 200 | 21 ms | 1,204 | 2026-12-27 14:32:15 |',
  '| Endpoint | What happens now | Effect | Change |\n|---|---|---|---|\n| `/api/login` | Times out after 5 seconds; when the upstream is slow, an error comes first and the client retries once | The sign-in page shows nothing, so people press the button again and the log has several equal lines | Wait 200 ms between retries |\n| `/api/refresh` | No timeout; the upstream decides how long it takes | The page keeps waiting | Time out after 5 seconds and retry once; return 401 when that fails too, and let the sign-in page start again |\n| `/api/list` | Fine | None | None |',
  '| Endpoint | Status | Time | Count | At |\n|---|---|---|---|---|\n| `/api/login` | 500 | 5003 ms | 12 | 2026-12-27 14:32:11 |\n| `/api/list` | 200 | 21 ms | 1,204 | 2026-12-27 14:32:15 |',
].join('\n\n');

const PICTURES = [
  '改动后的登录页如下，表单居中，错误提示移到按钮上方。',
  '![登录页](screen.png)',
  '用时集中在 `/api/login`：',
  '![各接口的用时](<out/用时 分布.svg>)',
  '原始录屏：![录屏](out/recording.png)',
  '上一版的截图：![上一版](out/gone.png)，另一处：![](out/elsewhere.png)',
  '线上参考：![线上的登录页](https://example.com/login.png)',
].join('\n\n');

const QUESTIONS = [
  { tool: 'ask', args: { question: '发布说明是否包含内部改动？', options: ['仅包含用户可见的改动', '全部包含，内部改动单列一节'] } },
  { tool: 'ask', args: { question: '自上个版本以来有 2 项新功能、5 项修复。按语义化版本应为 0.4.0。确认使用 0.4.0，还是改为其他版本号？' } },
];

/** Four in one step: one answer, several, one, and in the person's own words. */
const TOGETHER = [
  { tool: 'ask', args: { question: '数据保存在哪里？', options: ['本机文件', 'SQLite', 'PostgreSQL'] } },
  { tool: 'ask', args: { question: '需要支持哪些系统？', options: ['macOS', 'Windows', 'Linux'], multiple: true } },
  { tool: 'ask', args: { question: '是否现在补充自动化测试？现有代码没有测试，补充后每次提交约多运行 40 秒。', options: ['现在补充', '以后再说'] } },
  { tool: 'ask', args: { question: '项目使用什么名称？' } },
];
const SEVERAL = { tool: 'ask', args: { question: '本次发布包含哪些内容？', options: ['新的登录页', '导出为 CSV', '深色外观', '修复 5 处错误'], multiple: true } };

export const script: Script = (_request, kit) => {
  if (kit.last.includes('回答：文档')) return kit.say(DOCUMENT);
  if (kit.last.includes('回答：表格')) return kit.say(TABLES);
  if (kit.last.includes('回答：文件')) return kit.say(['超时的设置在 `src/config.ts:1`。', ...Array.from({ length: 40 }, (_, n) => `${String(n + 1)}. 刷新令牌的请求没有设超时，上游变慢时一直等待。`)].join('\n\n'));
  if (kit.last.includes('回答：图片')) return kit.say(PICTURES);
  if (kit.last.includes('回答：链接')) return kit.say('接口由平台组维护：[platform@example.com](mailto:platform@example.com)，说明在[这里](https://example.com/api)。');
  if (kit.last.includes('回答：很长'))
    return kit.say(Array.from({ length: 45 }, (_, n) => `### 第 ${String(n + 1)} 处\n\n刷新令牌的请求在 \`src/auth/session-${String(n + 1)}.ts\` 里，没有设超时；上游变慢时一直等待，登录接口随之卡住。\n\n- 加 5 秒超时\n- 超时后重试一次\n- 仍失败则返回 \`401\``).join('\n\n'));
  if (kit.last.includes('提问：两个')) return kit.step < QUESTIONS.length ? Promise.resolve(kit.call([QUESTIONS[kit.step]!], kit.step === 0 ? '开始之前需要确认两件事。' : undefined)) : kit.say('按 0.4.0 发布，说明只写用户可见的改动。');
  if (kit.last.includes('提问：四个')) return kit.step === 0 ? Promise.resolve(kit.call(TOGETHER, '开始之前需要确认四件事。')) : kit.say('按以上选择开始。');
  if (kit.last.includes('提问：多选')) return kit.step === 0 ? Promise.resolve(kit.call([SEVERAL])) : kit.say('发布内容已确认。');
  if (kit.last.includes('提问：成员发问')) return kit.step === 0 ? Promise.resolve(kit.call([{ tool: 'member', args: { name: '接口', task: '成员：确认范围' } }])) : kit.say('已交给成员。');
  if (kit.last.includes('成员：确认范围')) return kit.step === 0 ? Promise.resolve(kit.call(TOGETHER.slice(0, 2))) : kit.say('范围已确认。');
  if (kit.last.includes('提问：成员')) return kit.step === 0 ? Promise.resolve(kit.call([{ tool: 'member', args: { name: '测试', task: '成员：安装依赖' } }])) : kit.say('已交给成员。');
  if (kit.last.includes('成员：安装依赖')) return kit.step === 0 ? Promise.resolve(kit.call([{ tool: 'shell', args: { command: 'npm install left-pad' } }])) : kit.say('依赖没有安装。');
  return undefined;
};
