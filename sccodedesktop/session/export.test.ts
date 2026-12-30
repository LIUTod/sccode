/** A session as a person reads it and hands it on: what it was done with, what did not get done and why, the words, a line for each step; no thinking, no program's words, and nothing that is theirs alone. */

import type { ChildProcess } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { fenced, Jobs, type JobView } from '@sccode/hands';
import type { Fact, FailureKind, GateFact, Line, ModelFact, Part, ResultFact, TurnEndFact, TurnLeft, TurnReason } from '@sccode/home/format';
import { afterAll, describe, expect, it } from 'vitest';

import { goOnNews } from './cutoff.ts';
import { exportInSlices, exportMarkdown, type ExportAbout } from './export.ts';
import { WORDS } from './exportwords.ts';
import { goalNews, type Goal } from './goal.ts';
import { MODE_NAMES } from './prompt.ts';
import { transcript } from './transcript.ts';
import { ASK_NO_ONE, ASK_SKIPPED } from './words.ts';

/** Two minutes past an hour, or a half or a quarter: what follows within ten minutes is of the same hour and day wherever this runs. */
const at = (s: number): string => new Date(Date.UTC(2026, 11, 22, 8, 2, 0) + Math.round(s * 1000)).toISOString();
const two = (n: number): string => String(n).padStart(2, '0');
const clock = (s: number): string => ((then) => `${two(then.getHours())}:${two(then.getMinutes())}`)(new Date(at(s)));
const day = (s: number): string => ((then) => `${String(then.getFullYear())}-${two(then.getMonth() + 1)}-${two(then.getDate())}`)(new Date(at(s)));
/** Expected lines, in which `@5` is the time five seconds in, and `@day` that of the beginning. */
const text = (...lines: string[]): string => lines.join('\n').replaceAll('@day', day(0)).replace(/@(\d+)/g, (_all, s: string) => clock(Number(s)));

const record = (...facts: Fact[]): Line[] => facts.map((fact, line) => ({ ...fact, line }) as Line);
const session = (more: object = {}): Fact => ({ kind: 'session', at: at(0), format: 1, id: 's-1', project: '/code/shop', app: 'sccode', parent: null, from: null, ...more }) as Fact;
const begins = (s: number, n = 1, after = n - 1): Fact => ({ kind: 'turn-start', at: at(s), n, after, by: 'person' });
const ends = (s: number, n = 1, how: Partial<TurnEndFact> = {}): Fact => ({ kind: 'turn-end', at: at(s), n, reason: 'done', ...how });
const says = (s: number, who: 'person' | 'agent' | 'lead' | 'app', words: string, more: object = {}): Fact => ({ kind: 'said', at: at(s), who, text: words, ...more });
const asks = (s: number, more: Partial<ModelFact> = {}): Fact => ({ kind: 'model', at: at(s), finish: 'end', ...more });
type Did = Partial<Omit<ResultFact, 'kind' | 'at' | 'call'>>;
/** A step let through, or as `gate` says, and what came of it `ms` later; none: nothing did. */
const did = (id: string, s: number, tool: string, args: unknown, result?: Did, gate: Partial<GateFact> = {}, more: object = {}): Fact[] => [
  { kind: 'call', at: at(s), id, tool, args, ...more },
  { kind: 'gate', at: at(s), call: id, allow: true, by: 'rule', ...gate },
  ...(result === undefined ? [] : [{ kind: 'result', at: at(s + (result.ms ?? 100) / 1000), call: id, ok: true, ...result } as Fact]),
];
/** One turn with these in it. */
const turn = (...facts: readonly (Fact | readonly Fact[])[]): Line[] => record(session(), begins(1), says(1, 'person', 'Go.'), ...facts.flat(), ends(9));

const kept: string[] = [];
afterAll(() => {
  for (const dir of kept) rmSync(dir, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 });
});
const files = (): string => {
  const dir = mkdtempSync(join(tmpdir(), 'sccode-export-'));
  kept.push(dir);
  mkdirSync(join(dir, 'jobs'));
  return dir;
};
/** What the model is told of the end of a background command, in the words it is really told: of one that went there ten seconds in, and ended two minutes and four seconds later. */
const news = (id: string, ended: Partial<NonNullable<JobView['ended']>>, printed = ''): string => {
  const dir = files();
  writeFileSync(join(dir, 'jobs', `${id}.txt`), printed);
  writeFileSync(join(dir, 'jobs', `${id}.json`), JSON.stringify({ id, command: 'npm run build', began: at(8), started: at(10), bytes: 0, wake: true, ended: { at: at(134), code: null, signal: null, ...ended } }));
  return new Jobs(dir, () => undefined).news(id)!;
};

/** The steps of an export, the line of each; and the rows of what did not get done. */
const steps = (markdown: string): string[] => markdown.split('\n').filter((line) => /^- \d+\.\d+ /.test(line));
const undone = (markdown: string): string[] => markdown.split('\n').filter((line) => line.startsWith('| ') && !/^\| (?:位置|Where|---) \|/.test(line));

/** Made up, and put together here: a whole one in a file is taken for a real one by what looks through repositories. */
const made = (...parts: string[]): string => parts.join('');
const keyed = (n: number): string => made('sk-demo-', `7Qm2vT9xLr4Kd8Wb1Zp${two(n)}`);
const LOGIN = 'https://login.shop.test/authorize?client_id=shop-cli&state=9f2c71ab&code_challenge=Yx81kQ';
const ADA: ExportAbout = { person: { folder: '/Users/ada' } };

// ─── The whole ───

const SHOP = '/Users/ada/Projects/shop';
/** Two turns that went well, one undone; one that did not; one that ended before its work was done; a command of the person's own. */
const WHOLE = record(
  session({ id: '20261222T080200Z-7c31', project: SHOP }),
  begins(2),
  says(2, 'person', '订单页加一个导出 CSV 的按钮，然后跑测试。'),
  says(3, 'app', 'Working memory: about 52% in use.'),
  asks(5, { asked: 'main (large-2026) thinking=high', in: 14200, cacheRead: 0, out: 180 }),
  { kind: 'said', at: at(5), who: 'agent', parts: [{ type: 'think', text: 'Hmm, the separator.', opaque: 'sig' }] },
  ...did('c1.1', 5, 'todo', { items: [{ text: '看现有的订单接口', state: 'doing' }, { text: '加导出按钮', state: 'todo' }, { text: '跑测试', state: 'todo' }] }, { text: 'Shown: 0 of 3 done.' }),
  ...did('c1.2', 6, 'read', { path: `${SHOP}/src/orders.ts` }, { text: "export async function orders(page: number) {\n  return db.query('select * from orders limit 20 offset $1', [page * 20]);\n}" }),
  asks(11, { asked: 'main (large-2026) thinking=high', in: 900, cacheRead: 14080, out: 420 }),
  ...did('c1.3', 12, 'edit', { path: `${SHOP}/src/orders.ts` }, { text: 'Edited src/orders.ts: 14 lines added.' }),
  asks(20, { asked: 'main (large-2026) thinking=high', in: 1300, cacheRead: 14848, out: 160 }),
  ...did('c1.4', 21, 'shell', { command: 'pnpm test' }, { ok: false, ms: 11_400, text: ' ✓ orders › 分页 (3)\n ✗ orders › 导出 CSV\n   AssertionError: expected "id,total" to equal "id;total"\n\n 1 failed, 12 passed\n(exit code 1)' }),
  asks(36, { asked: 'main (large-2026) thinking=high', in: 1100, cacheRead: 16128, out: 210 }),
  ...did('c1.5', 37, 'ask', { question: '分隔符用哪种？', options: ['逗号', '分号'] }, { ms: 13_000, text: '分号' }),
  ...did('c1.6', 51, 'edit', { path: `${SHOP}/src/orders.ts` }, { text: 'Edited src/orders.ts: 1 line changed.' }),
  asks(56, { asked: 'main (large-2026) thinking=high', in: 700, cacheRead: 17152, out: 120 }),
  ...did('c1.7', 57, 'shell', { command: 'pnpm test' }, { ms: 10_900, text: ' 13 passed' }),
  ...did('c1.8', 69, 'todo', { items: [{ text: '看现有的订单接口', state: 'done' }, { text: '加导出按钮', state: 'done' }, { text: '跑测试', state: 'done' }] }, { text: 'Shown: 3 of 3 done.' }),
  asks(72, { asked: 'main (large-2026) thinking=high', in: 600, cacheRead: 17920, out: 90 }),
  says(72, 'agent', '导出按钮已加好，13 项测试全部通过。'),
  ends(72),
  begins(90, 2),
  says(90, 'person', '全部改成 PDF。'),
  asks(95, { asked: 'main (large-2026) thinking=high', in: 900, cacheRead: 18000, out: 60 }),
  says(95, 'agent', '已改成 PDF。'),
  ends(96, 2),
  { kind: 'undo', at: at(100), to: 1, by: 'person' },
  { kind: 'command', at: at(110), id: 'p1', command: 'npm run build', cwd: SHOP, by: 'person' },
  { kind: 'command-end', at: at(112), id: 'p1', ok: true, text: 'built in 1.9 s', ms: 2000 },
  begins(240, 3, 1),
  says(240, 'person', '部署到测试环境，接口要能打开。'),
  asks(243, { asked: 'mini (small-2026)', in: 800, cacheRead: 18432, out: 260 }),
  ...did('c3.1', 244, 'shell', { command: 'ssh deploy@11.22.33.44 "node --version"' }, { ok: false, ms: 75_000, text: 'ssh: connect to host 11.22.33.44 port 22: Operation timed out\nidentity file /Users/ada/.ssh/id_ed25519 not used\n(exit code 255)' }),
  asks(322, { asked: 'mini (small-2026)', in: 900, cacheRead: 19200, out: 240 }),
  ...did('c3.2', 323, 'shell', { command: `curl -sS -H "Authorization: Bearer ${keyed(1)}" http://192.168.1.20:8080/deploy` }, { ok: false, ms: 1900, text: `{"error":"login required","open":"${LOGIN}"}\n(exit code 22)` }),
  asks(331, { asked: 'mini (small-2026)', in: 1200, cacheRead: 20096, out: 300 }),
  ...did('c3.3', 332, 'shell', { command: `cp -R ${SHOP}/dist /Volumes/release` }, { ok: false, text: 'Not run. The person said no: run a command: cp\nThey said: 先不要动发布盘' }, { allow: false, by: 'person', note: 'The person said no: run a command: cp\nThey said: 先不要动发布盘', words: '先不要动发布盘' }),
  ends(640, 3, { reason: 'failed', failure: 'unreachable', error: 'connect ETIMEDOUT 11.22.33.44:443', since: at(340) }),
  begins(700, 4),
  says(700, 'person', '继续。'),
  asks(706, { asked: 'mini (small-2026)', in: 1500, cacheRead: 21376, out: 70 }),
  says(706, 'agent', '先确认测试环境的登录状态，再重新部署。'),
  ends(706, 4, { left: 'named' }),
);
const ABOUT: ExportAbout = {
  version: '1.0.6',
  machine: { system: 'macOS 26.5', arch: 'arm64', model: 'Mac16,8', chip: 'Apple M4 Pro', memory: 24 },
  model: 'mini (small-2026)',
  host: 'model.test',
  mode: 'ask',
  running: false,
  person: { folder: '/Users/ada' },
};

describe('a session, whole', () => {
  it('in Chinese', () => {
    expect(exportMarkdown(WHOLE, '', 'zh', ABOUT)).toBe(
      text(
        '# 订单页加一个导出 CSV 的按钮，然后跑测试。',
        '',
        '- 版本：sccode 1.0.6',
        '- 系统：macOS 26.5（arm64），Mac16,8，Apple M4 Pro，24 GB 内存',
        '- 模型：mini（small-2026）· model.test',
        '- 权限：自动',
        '- 项目：`~/Projects/shop`',
        '- 时间：@day @0 – @706，共 11 分 46 秒',
        '- 用量：3 轮，11 步，18.4 万 token，缓存命中 87%（不含已撤销的 1 轮）',
        '- 会话编号：20261222T080200Z-7c31',
        '- 已隐去：密钥 2 处，登录链接 2 处，IP 地址 6 处，用户名 7 处（按固定样式识别，可能有遗漏）',
        '',
        '## 没有完成的',
        '',
        '| 位置 | 时间 | 做什么 | 结果 | 原因 |',
        '| --- | --- | --- | --- | --- |',
        '| 第 1 轮第 4 步 | @21 | 运行命令 `pnpm test` | 失败 | 退出码 1：1 failed, 12 passed |',
        '| 第 3 轮第 1 步 | @244 | 运行命令 `ssh deploy@••• "node --version"` | 失败 | 退出码 255：ssh: connect to host ••• port 22: Operation timed out |',
        '| 第 3 轮第 2 步 | @323 | 运行命令 `curl -sS -H "Authorization: Bearer •••" http://192.168.1.20:8080/deploy` | 失败 | 退出码 22：{"error":"login required","open":"https://login.shop.test/authorize?•••"} |',
        '| 第 3 轮第 3 步 | @332 | 运行命令 `cp -R ~/Projects/shop/dist /Volumes/release` | 未批准 | 用户拒绝（先不要动发布盘） |',
        '| 第 3 轮 | @640 | 整轮 | 失败 | 无法连接模型服务（connect ETIMEDOUT •••:443） |',
        '| 第 4 轮 | @706 | 整轮 | 未完成 | 只说了下一步，没有执行 |',
        '',
        '## 第 1 轮 · @2 · 1 分 10 秒',
        '',
        '**用户：** 订单页加一个导出 CSV 的按钮，然后跑测试。',
        '',
        '- 1.1 @5 更新待办',
        '  - [ ] 看现有的订单接口（进行中）',
        '  - [ ] 加导出按钮',
        '  - [ ] 跑测试',
        '- 1.2 @6 读取 `~/Projects/shop/src/orders.ts`',
        '',
        '  ```',
        '  export async function orders(page: number) {',
        "    return db.query('select * from orders limit 20 offset $1', [page * 20]);",
        '  }',
        '  ```',
        '- 1.3 @12 修改 `~/Projects/shop/src/orders.ts` — Edited src/orders.ts: 14 lines added.',
        '- 1.4 @21 运行命令 `pnpm test` — 失败',
        '',
        '  ```',
        '   ✓ orders › 分页 (3)',
        '   ✗ orders › 导出 CSV',
        '     AssertionError: expected "id,total" to equal "id;total"',
        '',
        '   1 failed, 12 passed',
        '  (exit code 1)',
        '  ```',
        '- 1.5 @37 向用户提问 `分隔符用哪种？` — 分号',
        '- 1.6 @51 修改 `~/Projects/shop/src/orders.ts` — Edited src/orders.ts: 1 line changed.',
        '- 1.7 @57 运行命令 `pnpm test` — 13 passed',
        '- 1.8 @69 更新待办',
        '  - [x] 看现有的订单接口',
        '  - [x] 加导出按钮',
        '  - [x] 跑测试',
        '',
        '**Agent：** 导出按钮已加好，13 项测试全部通过。',
        '',
        '*已完成。6 次请求，读取 9.9 万 token（81% 来自缓存），写出 1180*',
        '',
        '**用户运行的命令：** `npm run build` — built in 1.9 s',
        '',
        '## 第 3 轮 · @240 · 6 分 40 秒',
        '',
        '**用户：** 部署到测试环境，接口要能打开。',
        '',
        '*模型由 main（large-2026）改为 mini（small-2026）*',
        '',
        '- 3.1 @244 运行命令 `ssh deploy@••• "node --version"` — 失败',
        '',
        '  ```',
        '  ssh: connect to host ••• port 22: Operation timed out',
        '  identity file ~/.ssh/id_ed25519 not used',
        '  (exit code 255)',
        '  ```',
        '- 3.2 @323 运行命令 `curl -sS -H "Authorization: Bearer •••" http://192.168.1.20:8080/deploy` — 失败',
        '',
        '  ```',
        '  {"error":"login required","open":"https://login.shop.test/authorize?•••"}',
        '  (exit code 22)',
        '  ```',
        '- 3.3 @332 运行命令 `cp -R ~/Projects/shop/dist /Volumes/release` — 未批准：用户拒绝（先不要动发布盘）',
        '',
        '*失败：无法连接模型服务（connect ETIMEDOUT •••:443）。3 次请求，读取 6.1 万 token（95% 来自缓存），写出 800*',
        '',
        '## 第 4 轮 · @700 · 6 秒',
        '',
        '**用户：** 继续。',
        '',
        '**Agent：** 先确认测试环境的登录状态，再重新部署。',
        '',
        '*未完成：只说了下一步，没有执行。1 次请求，读取 2.3 万 token（93% 来自缓存），写出 70*',
        '',
      ),
    );
  });

  it('in English', () => {
    expect(exportMarkdown(WHOLE, 'CSV export for the orders page', 'en', ABOUT)).toBe(
      text(
        '# CSV export for the orders page',
        '',
        '- Version: sccode 1.0.6',
        '- System: macOS 26.5 (arm64), Mac16,8, Apple M4 Pro, 24 GB of memory',
        '- Model: mini (small-2026) · model.test',
        '- Permission: Auto',
        '- Project: `~/Projects/shop`',
        '- Time: @day @0 – @706, 11m 46s in all',
        '- Usage: 3 turns, 11 steps, 184.5K tokens, cache hit 87% (1 undone turn not included)',
        '- Session: 20261222T080200Z-7c31',
        '- Hidden: keys ×2, sign-in links ×2, IP addresses ×6, user names ×7 (recognized by their form; some may be missed)',
        '',
        '## Not completed',
        '',
        '| Where | Time | What | Result | Reason |',
        '| --- | --- | --- | --- | --- |',
        '| Turn 1, step 4 | @21 | Run command `pnpm test` | Failed | Exit code 1: 1 failed, 12 passed |',
        '| Turn 3, step 1 | @244 | Run command `ssh deploy@••• "node --version"` | Failed | Exit code 255: ssh: connect to host ••• port 22: Operation timed out |',
        '| Turn 3, step 2 | @323 | Run command `curl -sS -H "Authorization: Bearer •••" http://192.168.1.20:8080/deploy` | Failed | Exit code 22: {"error":"login required","open":"https://login.shop.test/authorize?•••"} |',
        '| Turn 3, step 3 | @332 | Run command `cp -R ~/Projects/shop/dist /Volumes/release` | Not approved | Refused by the user (先不要动发布盘) |',
        '| Turn 3 | @640 | The whole turn | Failed | The model service could not be reached (connect ETIMEDOUT •••:443) |',
        '| Turn 4 | @706 | The whole turn | Not finished | Next step named, not carried out |',
        '',
        '## Turn 1 · @2 · 1m 10s',
        '',
        '**User:** 订单页加一个导出 CSV 的按钮，然后跑测试。',
        '',
        '- 1.1 @5 Update the to-do list',
        '  - [ ] 看现有的订单接口 (in progress)',
        '  - [ ] 加导出按钮',
        '  - [ ] 跑测试',
        '- 1.2 @6 Read `~/Projects/shop/src/orders.ts`',
        '',
        '  ```',
        '  export async function orders(page: number) {',
        "    return db.query('select * from orders limit 20 offset $1', [page * 20]);",
        '  }',
        '  ```',
        '- 1.3 @12 Edit `~/Projects/shop/src/orders.ts` — Edited src/orders.ts: 14 lines added.',
        '- 1.4 @21 Run command `pnpm test` — failed',
        '',
        '  ```',
        '   ✓ orders › 分页 (3)',
        '   ✗ orders › 导出 CSV',
        '     AssertionError: expected "id,total" to equal "id;total"',
        '',
        '   1 failed, 12 passed',
        '  (exit code 1)',
        '  ```',
        '- 1.5 @37 Ask the user `分隔符用哪种？` — 分号',
        '- 1.6 @51 Edit `~/Projects/shop/src/orders.ts` — Edited src/orders.ts: 1 line changed.',
        '- 1.7 @57 Run command `pnpm test` — 13 passed',
        '- 1.8 @69 Update the to-do list',
        '  - [x] 看现有的订单接口',
        '  - [x] 加导出按钮',
        '  - [x] 跑测试',
        '',
        '**Agent:** 导出按钮已加好，13 项测试全部通过。',
        '',
        '*Done. 6 requests, 98.9K tokens read (81% from the cache), 1180 written*',
        '',
        '**Command run by the user:** `npm run build` — built in 1.9 s',
        '',
        '## Turn 3 · @240 · 6m 40s',
        '',
        '**User:** 部署到测试环境，接口要能打开。',
        '',
        '*Model changed from main (large-2026) to mini (small-2026)*',
        '',
        '- 3.1 @244 Run command `ssh deploy@••• "node --version"` — failed',
        '',
        '  ```',
        '  ssh: connect to host ••• port 22: Operation timed out',
        '  identity file ~/.ssh/id_ed25519 not used',
        '  (exit code 255)',
        '  ```',
        '- 3.2 @323 Run command `curl -sS -H "Authorization: Bearer •••" http://192.168.1.20:8080/deploy` — failed',
        '',
        '  ```',
        '  {"error":"login required","open":"https://login.shop.test/authorize?•••"}',
        '  (exit code 22)',
        '  ```',
        '- 3.3 @332 Run command `cp -R ~/Projects/shop/dist /Volumes/release` — not approved: Refused by the user (先不要动发布盘)',
        '',
        '*Failed: The model service could not be reached (connect ETIMEDOUT •••:443). 3 requests, 60.6K tokens read (95% from the cache), 800 written*',
        '',
        '## Turn 4 · @700 · 6s',
        '',
        '**User:** 继续。',
        '',
        '**Agent:** 先确认测试环境的登录状态，再重新部署。',
        '',
        '*Not finished: Next step named, not carried out. 1 request, 22.9K tokens read (93% from the cache), 70 written*',
        '',
      ),
    );
  });

  it('the turns as they stand (an undone one left out), words and steps; no thinking, no program\'s words', () => {
    const lines = record(
      session(),
      begins(1),
      says(1, 'person', 'Fix the price display.'),
      says(2, 'app', 'Working memory: about 52% in use.'),
      { kind: 'said', at: at(2), who: 'agent', parts: [{ type: 'think', text: 'Hmm, the rounding.', opaque: 'sig' }, { type: 'text', text: 'Looking at it.' }] },
      ...did('c1.1', 3, 'shell', { command: 'grep -n price src/cart.ts' }, { text: '12: const price = total / 100;\n13: return price;' }),
      says(5, 'agent', 'Fixed: prices are rounded to cents now.'),
      ends(5),
      begins(6, 2),
      says(6, 'person', 'Now break everything.'),
      ends(7, 2),
      { kind: 'undo', at: at(8), to: 1, by: 'person' },
      { kind: 'command', at: at(9), id: 'p1', command: 'npm test', cwd: '/code/shop', by: 'person' },
      { kind: 'command-end', at: at(10), id: 'p1', ok: false, text: '1 failed\n(exit code 1)', ms: 900 },
    );
    expect(exportMarkdown(lines)).toBe(
      text(
        '# Fix the price display.',
        '',
        '- Project: `/code/shop`',
        '- Time: @day @0 – @10, 10s in all',
        '- Usage: 1 turn, 1 step (1 undone turn not included)',
        '- Session: s-1',
        '- Hidden: nothing (keys, sign-in links, public IP addresses and user names were looked for; they are recognized by their form, and some may be missed)',
        '',
        '## Turn 1 · @1 · 4s',
        '',
        '**User:** Fix the price display.',
        '',
        '**Agent:** Looking at it.',
        '',
        '- 1.1 @3 Run command `grep -n price src/cart.ts`',
        '',
        '  ```',
        '  12: const price = total / 100;',
        '  13: return price;',
        '  ```',
        '',
        '**Agent:** Fixed: prices are rounded to cents now.',
        '',
        '*Done*',
        '',
        '**Command run by the user:** `npm test` — failed',
        '',
        '```',
        '1 failed',
        '(exit code 1)',
        '```',
        '',
      ),
    );
  });
});

// ─── The head ───

describe('what is said of the session', () => {
  const head = (lines: readonly Line[], about?: ExportAbout, title?: string): string[] => exportMarkdown(lines, title, 'zh', about).split('\n\n')[1]!.split('\n');

  it('only what is known: an item there is nothing for is left out, not said to be unknown', () => {
    expect(head(turn())).toEqual([text('- 项目：`/code/shop`'), text('- 时间：@day @0 – @9，共 9 秒'), '- 用量：1 轮，0 步', '- 会话编号：s-1', '- 已隐去：0 处（已查找密钥、登录链接、公网 IP 地址、用户名；按固定样式识别，可能有遗漏）']);
    expect(head(turn(), { machine: { arch: 'x64', memory: 16 } })[0]).toBe('- 系统：x64，16 GB 内存');
    expect(head(turn(), { machine: { system: 'Windows 11 专业版 24H2（26100）' } })[0]).toBe('- 系统：Windows 11 专业版 24H2（26100）');
    expect(head(turn(), { machine: {}, model: '', version: '1.0.6' }).slice(0, 2)).toEqual(['- 版本：sccode 1.0.6', '- 项目：`/code/shop`']);
    expect(head(turn(), { model: 'main (large-2026) thinking=high' })[0]).toBe('- 模型：main（large-2026）');
    expect(head(turn(), { model: 'large-2026 (large-2026)', host: 'model.test' })[0]).toBe('- 模型：large-2026 · model.test');
  });

  it('the permission by the name the window has for it', () => {
    for (const [mode, names] of Object.entries(MODE_NAMES)) {
      const about = { mode } as ExportAbout;
      expect([exportMarkdown(turn(), '', 'zh', about), exportMarkdown(turn(), '', 'en', about)].map((markdown) => /^- (?:权限：|Permission: )(.*)$/m.exec(markdown)?.[1])).toEqual(names.split(' / '));
    }
  });

  it('a session that goes on into another day: its end, its turns and what did not get done with their dates', () => {
    const DAY = 24 * 3600;
    const [first, later] = [new Date(at(0)), new Date(at(DAY))];
    const date = (of: Date): string => `${two(of.getMonth() + 1)}-${two(of.getDate())}`;
    const lines = record(session(), begins(1), says(1, 'person', 'Go.'), ends(9), begins(DAY, 2), says(DAY, 'person', 'On.'), ...did('c2.1', DAY + 1, 'shell', { command: 'false' }, { ok: false, text: '(exit code 1)' }), ends(DAY + 9, 2));
    const said = exportMarkdown(lines, '', 'zh');
    expect(said).toContain(`- 时间：${day(0)} ${clock(0)} – ${String(later.getFullYear())}-${date(later)} ${clock(DAY)}，共 24 小时\n`);
    expect(said).toContain(`| 第 2 轮第 1 步 | ${date(later)} ${clock(DAY)} | 运行命令 \`false\` | 失败 | 退出码 1 |`);
    expect(said).toContain(`## 第 1 轮 · ${clock(1)} · 8 秒`);
    expect(said).toContain(`## 第 2 轮 · ${date(later)} ${clock(DAY)} · 9 秒`);
    // Within a turn the date is its own.
    expect(said).toContain(`- 2.1 ${clock(DAY)} 运行命令`);
    expect(date(first)).not.toBe(date(later));
  });

  it('what it used: a question asked again counts, and what it cost; counted by length, it says about; the cache is not all of it before it is', () => {
    const used = (...questions: Partial<ModelFact>[]): string[] => {
      const said = exportMarkdown(turn(...questions.map((more, n) => asks(2 + n, more)), says(8, 'agent', 'Done.')), '', 'zh');
      return [/^- 用量：(.*)$/m.exec(said)![1]!, /^\*已完成(.*)\*$/m.exec(said)![1]!];
    };
    expect(used()).toEqual(['1 轮，0 步', '']);
    expect(used({ finish: 'end' })).toEqual(['1 轮，0 步', '。1 次请求']);
    expect(used({ in: 100, out: 20 })).toEqual(['1 轮，0 步，120 token', '。1 次请求，读取 100 token，写出 20']);
    expect(used({ in: 100, out: 20, before: { tries: 2, ms: 900, why: 'overloaded', in: 50 } }, { in: 200, out: 10 })).toEqual(['1 轮，0 步，380 token', '。4 次请求，读取 350 token，写出 30']);
    expect(used({ in: 100, out: 20, estimated: true })).toEqual(['1 轮，0 步，约 120 token', '。1 次请求，读取约 100 token，写出约 20']);
    expect(used({ in: 1, cacheRead: 999, out: 20 })).toEqual(['1 轮，0 步，1020 token，缓存命中 99%', '。1 次请求，读取 1000 token（99% 来自缓存），写出 20']);
    expect(used({ in: 0, cacheRead: 1000 })).toEqual(['1 轮，0 步，1000 token，缓存命中 100%', '。1 次请求，读取 1000 token（100% 来自缓存）']);
    expect(used({ in: 12_345, cacheRead: 0, out: 20 })).toEqual(['1 轮，0 步，1.2 万 token，缓存命中 0%', '。1 次请求，读取 1.2 万 token（0% 来自缓存），写出 20']);
  });

  it('no turn at all, only a command of the person\'s own, a record without its first line', () => {
    expect(exportMarkdown(record(session()), '', 'zh')).toBe(text('# 未命名会话', '', '- 项目：`/code/shop`', '- 时间：@day @0', '- 会话编号：s-1', '- 已隐去：0 处（已查找密钥、登录链接、公网 IP 地址、用户名；按固定样式识别，可能有遗漏）', '', ''));
    const own = record(session(), { kind: 'command', at: at(5), id: 'p1', command: 'npm test', cwd: '/code/shop', by: 'person' });
    expect(exportMarkdown(own, '!npm test', 'zh')).toContain('\n\n**用户运行的命令：** `npm test` — 没有结果\n');
    expect(exportMarkdown([], '', 'zh')).toMatch(/^# 未命名会话\n\n- 已隐去：0 处/);
  });

  it('another it was forked from, or the application it was imported from: what is there is not here', () => {
    const forked = record(session({ from: { session: 's-0', turn: 3 } }), begins(1), says(1, 'person', 'Go.'), ends(2));
    expect(exportMarkdown(forked, '', 'zh')).toContain('- 会话编号：s-1\n- 来源：由会话 s-0 第 3 轮继续而来，此前的内容不在此文件中\n');
    const imported = record(session({ from: { imported: 'Another Agent', title: `Deploy with ${keyed(1)}` } }));
    const said = exportMarkdown(imported, '', 'en');
    expect(said).toContain('- Origin: imported from Another Agent; the imported conversation is not in this file\n');
    expect(said).toMatch(/^# Deploy with •••\n/);
  });

  it('a member\'s session: the words of the session that gave it the task', () => {
    const lines = record(session({ parent: { session: 's-0', call: 'c1.1', name: 'tests' } }), { ...begins(1), by: 'lead' } as Fact, says(1, 'lead', 'Write the tests.'), says(2, 'agent', 'Written.'), ends(3));
    expect(exportMarkdown(lines, 'tests', 'zh')).toMatch(/^# tests\n/);
    expect(exportMarkdown(lines, '', 'zh')).toMatch(/^# Write the tests\.\n[\s\S]*\*\*主会话：\*\* Write the tests\.\n\n\*\*Agent：\*\* Written\.\n/);
  });
});

// ─── How it ended ───

describe('how each turn ended', () => {
  const both = (how: Partial<TurnEndFact>): string[][] =>
    (['zh', 'en'] as const).map((language) => {
      const said = exportMarkdown(record(session(), begins(1), says(1, 'person', 'Go.'), ends(9, 1, how)), '', language);
      return [/^\*(.*)\*$/m.exec(said)![1]!, ...undone(said).map((row) => row.replace(clock(9), 'then'))];
    });

  it('done: nothing is missing, and no table says so', () => {
    expect(both({})).toEqual([['已完成'], ['Done']]);
    expect(exportMarkdown(turn(), '', 'zh')).not.toContain('没有完成的');
  });

  const OTHERWISE: Readonly<Record<Exclude<TurnReason, 'done' | 'failed'> | 'app', readonly [how: Partial<TurnEndFact>, zh: string, en: string]>> = {
    cut: [{ reason: 'cut' }, '未完成：回复达到模型的输出上限', 'Not finished: The reply reached the model’s output limit'],
    stopped: [{ reason: 'stopped', by: 'person' }, '已停止：用户停止', 'Stopped: The user stopped it'],
    app: [{ reason: 'stopped', by: 'app' }, '中断：sccode 关闭', 'Interrupted: sccode was closed'],
    budget: [{ reason: 'budget' }, '已停止：已达到用量上限', 'Stopped: The usage limit is reached'],
    lost: [{ reason: 'lost' }, '中断：运行时程序停止', 'Interrupted: sccode stopped while it ran'],
  };
  const LEFT: Readonly<Record<TurnLeft, readonly [zh: string, en: string]>> = {
    named: ['未完成：只说了下一步，没有执行', 'Not finished: Next step named, not carried out'],
    written: ['未完成：工具调用写成了文字，没有执行', 'Not finished: Tool call written as text, not run'],
    empty: ['未完成：没有最终回复', 'Not finished: No final reply'],
    commentary: ['未完成：只有中途说明，没有最终回复', 'Not finished: Only a note on the way, no final reply'],
  };
  it.each([
    ...Object.entries(OTHERWISE).map(([name, [how, zh, en]]) => [name, how, zh, en] as const),
    ...Object.entries(LEFT).map(([left, [zh, en]]) => [`left ${left}`, { left: left as TurnLeft }, zh, en] as const),
  ])('%s', (_name, how, zh, en) => {
    const [result, reason] = zh.split('：');
    const [what, why] = en.split(': ');
    expect(both(how)).toEqual([
      [zh, `| 第 1 轮 | then | 整轮 | ${result!} | ${reason!} |`],
      [en, `| Turn 1 | then | The whole turn | ${what!} | ${why!} |`],
    ]);
  });

  it('failed: why the model did not answer, and what its service said; what was not its doing by that alone', () => {
    const said = (how: Partial<TurnEndFact>): string[] => both({ reason: 'failed', ...how }).map(([end]) => end!);
    expect(said({ failure: 'unreachable', error: 'connect ETIMEDOUT 10.0.0.8:443' })).toEqual(['失败：无法连接模型服务（connect ETIMEDOUT 10.0.0.8:443）', 'Failed: The model service could not be reached (connect ETIMEDOUT 10.0.0.8:443)']);
    expect(said({ failure: 'key' })).toEqual(['失败：密钥无效', 'Failed: Invalid API key']);
    expect(said({ failure: 'other', error: 'HTTP 418' })).toEqual(['失败：HTTP 418', 'Failed: HTTP 418']);
    expect(said({ error: 'EMFILE: too many open files\n  at open' })).toEqual(['失败：EMFILE: too many open files at open', 'Failed: EMFILE: too many open files at open']);
    expect(said({ error: 'the record could not be written (ENOSPC: no space left on device)' })).toEqual(['失败：会话记录无法写入（the record could not be written (ENOSPC: no space left on device)）', 'Failed: The session’s record could not be written (the record could not be written (ENOSPC: no space left on device))']);
    expect(said({})).toEqual(['失败', 'Failed']);
    // One for every kind there is.
    for (const kind of Object.keys(WORDS.zh.failures) as Exclude<FailureKind, 'other'>[]) expect(said({ failure: kind, error: 'x' })).toEqual([`失败：${WORDS.zh.failures[kind]}（x）`, `Failed: ${WORDS.en.failures[kind]} (x)`]);
  });

  it('without an end: it goes on where the session is at work; else it was cut off, as one before the last always was', () => {
    const open = record(session(), begins(1), says(1, 'person', 'Go.'), ...did('c1.1', 2, 'shell', { command: 'pnpm build' }));
    const going = exportMarkdown(open, '', 'zh', { running: true });
    expect(going).toMatch(/- 1\.1 \S+ 运行命令 `pnpm build` — 进行中\n\n\*进行中\*/);
    expect(undone(going)).toEqual([]);
    expect(exportMarkdown(open, '', 'zh')).toBe(going);
    const over = exportMarkdown(open, '', 'zh', { running: false });
    expect(over).toMatch(/- 1\.1 \S+ 运行命令 `pnpm build` — 中断：是否完成不明\n\n\*中断：运行时程序停止\*/);
    expect(undone(over)).toEqual([`| 第 1 轮第 1 步 | ${clock(2)} | 运行命令 \`pnpm build\` | 中断 | 是否完成不明 |`, `| 第 1 轮 | ${clock(1)} | 整轮 | 中断 | 运行时程序停止 |`]);
    const next = exportMarkdown(record(...open, begins(20, 2), says(20, 'person', 'On.')), '', 'en', { running: true });
    expect([...next.matchAll(/^\*(.*)\*$/gm)].map((found) => found[1])).toEqual(['Interrupted: sccode stopped while it ran', 'In progress']);
    expect(undone(next).map((row) => row.split(' | ')[0])).toEqual(['| Turn 1, step 1', '| Turn 1']);
  });

  it('a session with nothing but a failed turn says all of it', () => {
    const lines = record(session(), begins(1), says(1, 'person', '你好'), asks(3, { finish: 'refused' }), ends(3, 1, { reason: 'failed', failure: 'key', error: 'HTTP 401 invalid key' }));
    const said = exportMarkdown(lines, '', 'zh');
    expect(undone(said)).toEqual([`| 第 1 轮 | ${clock(3)} | 整轮 | 失败 | 密钥无效（HTTP 401 invalid key） |`]);
    expect(said).toContain('**用户：** 你好\n\n*失败：密钥无效（HTTP 401 invalid key）。1 次请求*\n');
  });
});

// ─── Steps ───

describe('how each step came out', () => {
  /** The step's own line after its name, and the result and the reason of its row. */
  const of = (facts: readonly Fact[], language: 'zh' | 'en' = 'zh'): (string | undefined)[] => {
    const said = exportMarkdown(turn(facts), '', language);
    return [steps(said)[0]!.split(' — ')[1], ...(undone(said)[0]?.split(' | ').slice(3).join(' | ').replace(/ \|$/, '').split(' | ') ?? [])];
  };
  const command = (output: string): Fact[] => did('c1.1', 2, 'shell', { command: 'make' }, { ok: false, text: output });

  it.each([
    ['a code, and the last line that tells what went wrong', 'src/a.ts\n  3:1  error  no-undef\n\n1 problem (1 error, 0 warnings)\nDone in 2 s.\n(exit code 2)', '退出码 2：1 problem (1 error, 0 warnings)'],
    ['a code alone', '(exit code 1)', '退出码 1'],
    ['none of its lines tells: its last', 'one\ntwo\n(exit code 1)', '退出码 1：two'],
    ['what runs a script says of it after it', 'AssertionError: expected 1 to be 2\n at a.ts:3\nnpm error Lifecycle script `test` failed with error:\nnpm error code 1\nnpm error path /code/shop\n ELIFECYCLE  Test failed. See above for more details.\nerror Command failed with exit code 1.\nmake: *** [test] Error 1\n(exit code 1)', '退出码 1：AssertionError: expected 1 to be 2'],
    ['but where it is all there is', 'make: *** No rule to make target.\n(exit code 2)', '退出码 2：make: \\*\\*\\* No rule to make target.'],
    ['a signal', 'compiling\n(ended by SIGKILL)', '被 SIGKILL 信号结束：compiling'],
    ['its time', 'still building\n(stopped after 600 s: it ran past its time)', '超过 600 秒时限：still building'],
    ['never begun', '(could not run: spawn /bin/zsh ENOENT)', '无法运行（spawn /bin/zsh ENOENT）'],
    ['a server out of reach', '(not run: web-1 could not be reached)', '未运行：无法连接 web-1'],
    ['a connection that broke', '12 passed\n(the connection to web-1 broke while it ran: it is ended there once the server notices, and what it had done by then stands)', '与 web-1 的连接在运行中断开：12 passed'],
    ['what the lock kept it from', 'cp: /Volumes/release: Operation not permitted\n(exit code 1)\n(the lock lets nothing be written at /Volumes/release and /opt/a, outside the project; writable opens the folders it names)', '退出码 1：cp: /Volumes/release: Operation not permitted（沙箱不允许写入 /Volumes/release、/opt/a）'],
  ])('a command that failed: %s', (_what, output, reason) => {
    expect(of(command(output))).toEqual([output.includes('\n') ? '失败' : `失败：${reason}`, '失败', reason]);
  });

  it('every note the hands put after what a command or a script printed is said in the window\'s language, or not at all', () => {
    const sources = ['shell', 'python'].map((name) => readFileSync(new URL(`../hands/${name}.ts`, import.meta.url), 'utf8')).join('\n');
    /** As they come: Python's own end in the place of its name, else a sample. */
    const sample = (form: string, gone: string): string => form.replace(/\$\{(?:session\.gone|lastEnd)\}/g, gone).replace(/\$\{[^{}]*\? '([^'{}]*)' : ''\}/g, '$1').replace(/\$\{[^{}]*\}/g, '7');
    const notes = [...sources.matchAll(/'(\((?:[^'\\\n]|\\.)+\))'|`(\([^`\n]+\))`/g)]
      .map((found) => (found[1] ?? found[2]!).replace(/\\'/g, "'"))
      // Not of what goes on in the background, which is no failure.
      .filter((form) => !/^\((?:\$\{where\}|still running after )/.test(form))
      .flatMap((form) => [...new Set(['Python ended (exit code 1)', 'Python ended (by SIGSEGV)', 'Python could not start: spawn ENOENT'].map((gone) => sample(form, gone)))]);
    expect(notes.length).toBeGreaterThan(15);
    expect(notes.filter((note) => of(command(`printed\n${note}`)).at(-1)!.includes(note.slice(1, 12)))).toEqual([]);
  });

  it('a script: what it raised; ended with all of Python', () => {
    const script = (output: string): (string | undefined)[] => of(did('c1.1', 2, 'python', { code: 'load()' }, { ok: false, text: output }));
    expect(script('Traceback (most recent call last):\n  File "<call>", line 1\nKeyError: \'total\'')).toEqual(['失败', '失败', "KeyError: 'total'"]);
    expect(script('(Python ended (by SIGSEGV); its variables are gone, and the next call starts a new session)')).toEqual(['失败：被 SIGSEGV 信号结束', '失败', '被 SIGSEGV 信号结束']);
    expect(script('(Python could not start: spawn python3 ENOENT)')).toEqual(['失败：无法运行（spawn python3 ENOENT）', '失败', '无法运行（spawn python3 ENOENT）']);
  });

  it('any other step by its first line; what a service said out of its frame', () => {
    expect(of(did('c1.1', 2, 'read', { path: 'src/cart.ts' }, { ok: false, text: 'src/cart.ts is not there' }))).toEqual(['失败：src/cart.ts is not there', '失败', 'src/cart.ts is not there']);
    expect(of(did('c1.1', 2, 'read', { path: 'src/cart.ts' }, { ok: false, text: 'src/cart.ts is not there' }), 'en')).toEqual(['failed: src/cart.ts is not there', 'Failed', 'src/cart.ts is not there']);
    const service = did('c1.1', 2, 'mcp.tickets.create', { title: 'Broken' }, { ok: false, text: fenced('the outside service tickets', 'Error: no project "shop"\nTry: list_projects') });
    expect(of(service)).toEqual(['失败', '失败', 'Error: no project "shop"']);
    const said = exportMarkdown(turn(service), '', 'zh');
    expect(said).toContain('- 1.1 ');
    expect(said).toContain('`mcp.tickets.create` `{"title":"Broken"}` — 失败\n\n  ```\n  Error: no project "shop"\n  Try: list_projects\n  ```\n');
    expect(said).not.toContain('Text from');
  });

  it.each([
    ['the person said no', { by: 'person', note: 'The person said no: run a command: git push' }, '用户拒绝', 'Refused by the user'],
    ['and why', { by: 'person', note: 'The person said no: run a command: git push\nThey said: 先跑\n测试', words: '先跑\n测试' }, '用户拒绝（先跑 测试）', 'Refused by the user (先跑 测试)'],
    ['and why, in an older record', { by: 'person', note: 'The person said no: run a command: git push\nThey said: 先跑测试' }, '用户拒绝（先跑测试）', 'Refused by the user (先跑测试)'],
    ['no one was there to say yes', { by: 'rule', rule: 'no-one-to-ask', note: "Needs the person's yes, and no one can be asked now: run" }, '需要批准，当时无人处理', 'Approval was needed, but no one was available'],
    ['what the session may spend', { by: 'budget', note: 'The budget is spent.' }, '已达到用量上限', 'The usage limit is reached'],
  ])('one that was refused: %s', (_what, gate, zh, en) => {
    const facts = did('c1.1', 2, 'shell', { command: 'git push' }, { ok: false, text: `Not run. ${gate.note}` }, { allow: false, ...gate } as Partial<GateFact>);
    expect(of(facts)).toEqual([`未批准：${zh}`, '未批准', zh]);
    expect(of(facts, 'en')).toEqual([`not approved: ${en}`, 'Not approved', en]);
  });

  it('every reason the lock and the browser give for a refusal has its words', () => {
    const sources = ['lock/lock', 'browser'].map((name) => readFileSync(new URL(`../hands/${name}.ts`, import.meta.url), 'utf8')).join('\n');
    const gates = [...sources.matchAll(/allow: false, by: '(\w+)'(?:, rule: '([\w-]+)')?, note: (?:'((?:[^'\\\n]|\\.)+)'|`([^`]+)`)/g)].map(([, by, rule, plain, form]) => ({ allow: false, by, ...(rule === undefined ? {} : { rule }), note: (plain ?? form!).replace(/\\'/g, "'") }));
    expect(gates.length).toBeGreaterThan(12);
    const reasons = gates.map((gate) => of(did('c1.1', 2, 'write', { path: 'a.ts' }, { ok: false, text: `Not written. ${gate.note}` }, gate as Partial<GateFact>)).at(-1)!);
    expect(reasons.filter((reason) => !/^\p{Script=Han}/u.test(reason))).toEqual([]);
  });

  it('what was refused of a command that calls the library is the call within; one that went on without it did its work', () => {
    const within = (ok: boolean): (string | undefined)[] =>
      of([...did('c1.1', 2, 'shell', { command: 'sccode service.add …' }), ...did('c1.2', 3, 'service.add', { name: 'tickets' }, { ok: false, text: 'Not connected.' }, { allow: false, by: 'person' }, { parent: 'c1.1' }), { kind: 'result', at: at(4), call: 'c1.1', ok, text: 'Not connected.' }]);
    expect(within(false)).toEqual(['未批准：用户拒绝', '未批准', '用户拒绝']);
    expect(within(true)).toEqual(['Not connected.']);
  });

  it.each([
    ['stopped before it began', { ok: false, text: 'Not run: stopped.' }, { allow: false, by: 'rule', rule: 'stopped', note: 'Stopped before it began.' }, ['已停止：没有运行', '已停止', '没有运行']],
    ['stopped while it ran', { ok: false, stopped: 'person', text: '40%\n(stopped)' }, {}, ['已停止', '已停止', '']],
    ['sccode stopped while it ran', { ok: false, lost: true, text: 'No result: sccode stopped at 2026-12-22T08:02:04.000Z while this ran; it may have done part of its work.' }, {}, ['中断：是否完成不明', '中断', '是否完成不明']],
    ['sccode stopped before it began', { ok: false, lost: true, text: 'Not run: sccode stopped at 2026-12-22T08:02:04.000Z, before this began.' }, {}, ['中断：没有运行', '中断', '没有运行']],
  ] as const)('%s', (_what, result, gate, expected) => {
    expect(of(did('c1.1', 2, 'shell', { command: 'pnpm build' }, result as Did, gate as Partial<GateFact>))).toEqual(expected);
  });

  it('steps are counted through the turn, words between them or not', () => {
    const lines = turn(did('c1.1', 2, 'read', { path: 'a.ts' }, { text: 'a' }), did('c1.2', 3, 'read', { path: 'b.ts' }, { text: 'b' }), says(4, 'agent', 'And another.'), did('c1.3', 5, 'read', { path: 'c.ts' }, { text: 'c' }));
    expect(steps(exportMarkdown(lines, '', 'zh'))).toEqual([`- 1.1 ${clock(2)} 读取 \`a.ts\` — a`, `- 1.2 ${clock(3)} 读取 \`b.ts\` — b`, `- 1.3 ${clock(5)} 读取 \`c.ts\` — c`]);
  });

  it('a question to the person by its words, with all that was answered on one line; passed over, or no one there', () => {
    const options = ['macOS', 'Windows', 'Linux'];
    const lines = turn(
      did('c1.1', 3, 'ask', { question: 'Which systems?', options, multiple: true }, { text: 'Chosen:\n- macOS\n- Linux\nWritten: x64 first' }),
      did('c1.2', 3, 'ask', { question: 'Which name?' }, { text: 'shop' }),
      did('c1.3', 3, 'ask', { question: 'Which colour?' }, { text: ASK_SKIPPED }),
      did('c1.4', 3, 'ask', { question: 'Which size?' }, { ok: false, text: ASK_NO_ONE }),
    );
    expect(steps(exportMarkdown(lines)).map((line) => line.replace(` ${clock(3)}`, ''))).toEqual(['- 1.1 Ask the user `Which systems?` — macOS; Linux; x64 first', '- 1.2 Ask the user `Which name?` — shop', '- 1.3 Ask the user `Which colour?` — skipped', '- 1.4 Ask the user `Which size?` — failed: no one was available to answer']);
    expect(steps(exportMarkdown(lines, '', 'zh')).slice(2).map((line) => line.split(' — ')[1])).toEqual(['已跳过', '失败：无人回答']);
  });

  it('the to-do list as a list; given up, it says so; one that was no list as what was given', () => {
    const lines = turn(
      did('c1.1', 2, 'todo', { items: [{ text: 'Read\nthe orders', state: 'completed' }, { text: 'Add `export`', state: 'in_progress' }, { text: 'Test', state: 'pending' }] }, { text: 'Shown: 1 of 3 done.' }),
      did('c1.2', 3, 'todo', { items: [] }, { text: 'Shown: 0 of 0 done.' }),
      did('c1.3', 4, 'todo', { items: 'Test' }, { ok: false, text: 'Not shown: give up to 40 items.' }),
    );
    expect(exportMarkdown(lines, '', 'zh')).toContain(
      text('- 1.1 @2 更新待办', '  - [x] Read the orders', '  - [ ] Add `export`（进行中）', '  - [ ] Test', '- 1.2 @3 更新待办 — 已清空', '- 1.3 @4 更新待办 `{"items":"Test"}` — 失败：Not shown: give up to 40 items.', ''),
    );
  });

  it('the names of what each does, as the window has them', () => {
    const lines = turn(did('c1.1', 2, 'seed', { text: 'Tests first.' }, { text: 'Noted.' }), did('c1.2', 3, 'member', { task: 'Write the tests.' }, { text: 'Done.' }), did('c1.3', 4, 'terminal.type', { terminal: 1, text: 'ls' }, { text: 'a.ts' }));
    expect(steps(exportMarkdown(lines, '', 'zh')).map((line) => line.split(' ').slice(3).join(' '))).toEqual(['更新长期要求 `{"text":"Tests first."}` — Noted.', '派给成员 `Write the tests.` — Done.', '`terminal.type` `{"terminal":1,"text":"ls"}` — a.ts']);
    expect(steps(exportMarkdown(lines))[0]).toContain('Update the standing instructions');
  });

  it('a command of the person\'s own as it ended', () => {
    const own = (end?: object): string => /^\*\*用户运行的命令：\*\* `npm test`(.*)$/m.exec(exportMarkdown(record(session(), { kind: 'command', at: at(1), id: 'p1', command: 'npm test', cwd: '/code/shop', by: 'person' }, ...(end === undefined ? [] : [{ kind: 'command-end', at: at(2), id: 'p1', ok: false, ...end } as Fact])), '', 'zh'))![1]!;
    expect(own()).toBe(' — 没有结果');
    expect(own({ ok: true, text: '(no output)' })).toBe(' — (no output)');
    expect(own({ text: '(exit code 1)' })).toBe(' — 失败：退出码 1');
    expect(own({ stopped: 'person', text: '(stopped)' })).toBe(' — 已停止');
    expect(own({ lost: true, text: '(no result: sccode stopped at 2026-12-22T08:02:04.000Z while this ran)' })).toBe(' — 中断：是否完成不明');
  });
});

// ─── What went on in the background ───

describe('how what a step left at work in the background ended', () => {
  const RUNS = 'Running in the background as job c1.1. What it prints goes to /tmp/c1.1.txt; you are told when it ends.';
  /** A step that went on there ten seconds in, and what was told since: later than it ended. */
  const left = (tool: string, args: object, ...told: readonly string[]): Line[] => turn(did('c1.1', 8, tool, args, { ms: 2000, text: RUNS, job: true }), ...told.map((text) => says(300, 'app', text)));
  /** What stands under the first step, and the rows of what did not get done, the time of each in the place of its place. */
  const under = (lines: readonly Line[], language: 'zh' | 'en' = 'zh'): readonly [string, ...string[]] => {
    const said = exportMarkdown(lines, '', language, ADA);
    return [/^- 1\.1 [^\n]*\n([\s\S]*?)\n*(?=^- 1\.2 |^\*)/m.exec(said)![1]!, ...undone(said).map((row) => row.split(' | ').slice(1).join(' | ').replace(/ \|$/, ''))];
  };
  const BUILD = 'npm run build';
  const block = (...lines: string[]): string => ['', '```', ...lines, '```'].map((line) => (line === '' ? '' : `    ${line}`)).join('\n');
  const then = clock(134);

  it.each([
    ['as it should', { code: 0 }, 'built\n', '已完成', undefined, 'done', undefined],
    ['with a code: the last lines, as of one the turn waited for', { code: 1 }, 'step 1\rstep 2\nError: port 8080 is in use\n', `失败\n${block('step 2', 'Error: port 8080 is in use', '(exit code 1)')}`, '失败 | 退出码 1：Error: port 8080 is in use', `failed\n${block('step 2', 'Error: port 8080 is in use', '(exit code 1)')}`, 'Failed | Exit code 1: Error: port 8080 is in use'],
    ['with a code, and nothing printed', { code: 2 }, '', '失败：退出码 2', '失败 | 退出码 2', 'failed: Exit code 2', 'Failed | Exit code 2'],
    ['by a signal', { signal: 'SIGKILL' }, 'compiling\n', `失败\n${block('compiling', '(ended by SIGKILL)')}`, '失败 | 被 SIGKILL 信号结束：compiling', `failed\n${block('compiling', '(ended by SIGKILL)')}`, 'Failed | Ended by SIGKILL: compiling'],
    ['never begun', { error: 'spawn /bin/zsh ENOENT' }, '', '失败：无法运行（spawn /bin/zsh ENOENT）', '失败 | 无法运行（spawn /bin/zsh ENOENT）', 'failed: Could not be run (spawn /bin/zsh ENOENT)', 'Failed | Could not be run (spawn /bin/zsh ENOENT)'],
    ['its time over', { stopped: 'it ran past its time', signal: 'SIGTERM' }, 'still building\n', `失败\n${block('still building', '(stopped after 120 s: it ran past its time)')}`, '失败 | 超过 120 秒时限：still building', `failed\n${block('still building', '(stopped after 120 s: it ran past its time)')}`, 'Failed | Ran past its limit of 120 s: still building'],
    ['by the person', { stopped: 'by the person', signal: 'SIGTERM' }, 'ready\n', '已停止：用户停止', '已停止 | 用户停止', 'stopped: The user stopped it', 'Stopped | The user stopped it'],
    ['by the agent, which is done with it', { stopped: 'by you', signal: 'SIGTERM' }, 'ready\n', '已停止：Agent 停止', undefined, 'stopped: The agent stopped it', undefined],
    ['as nothing may be written any more', { stopped: 'the person set read-only', signal: 'SIGTERM' }, 'ready\n', '已停止：权限改为只读', '已停止 | 权限改为只读', 'stopped: The permission mode was changed to Read-only', 'Stopped | The permission mode was changed to Read-only'],
    ['as sccode was closed', { stopped: 'the session ended', signal: 'SIGTERM' }, 'ready\n', '中断：sccode 关闭', '中断 | sccode 关闭', 'interrupted: sccode was closed', 'Interrupted | sccode was closed'],
  ] as const)('%s', (_what, ended, printed, zh, zhRow, en, enRow) => {
    const lines = left('shell', { command: BUILD, background: true, timeout: 120 }, news('c1.1', ended, printed));
    expect(under(lines)).toEqual([`  - ${then} ${zh}`, ...(zhRow === undefined ? [] : [`${then} | 运行命令 \`${BUILD}\` | ${zhRow}`])]);
    expect(under(lines, 'en')).toEqual([`  - ${then} ${en}`, ...(enRow === undefined ? [] : [`${then} | Run command \`${BUILD}\` | ${enRow}`])]);
  });

  it.each([
    ['with sccode', { lost: 'ended' }, '中断：运行时程序停止', '中断 | 运行时程序停止', 'interrupted: sccode stopped while it ran'],
    ['with sccode, while it was being stopped', { lost: 'ended', stopped: 'by the person' }, '已停止：用户停止', '已停止 | 用户停止', 'stopped: The user stopped it'],
    ['with sccode, as far as is known', { lost: 'unknown' }, '中断：是否完成不明', '中断 | 是否完成不明', 'interrupted: Whether it finished is not known'],
  ] as const)('at a time no one saw: %s', (_what, ended, zh, row, en) => {
    const lines = left('shell', { command: BUILD, background: true }, news('c1.1', ended, 'ready\n'));
    expect(under(lines)).toEqual([`  - ${zh}`, `不明 | 运行命令 \`${BUILD}\` | ${row}`]);
    expect(under(lines, 'en')[0]).toBe(`  - ${en}`);
    expect(under(lines, 'en')[1]).toMatch(/^Not known \| Run command /);
  });

  const TOLD = 'you are told when it ends';
  const MOVED = `goes on in the background as job c1.1; its whole output is in /tmp/c1.1.txt, and ${TOLD}, by a turn of its own if none runs then`;
  const shown = (...lines: string[]): string => ['', '```', ...lines, '```'].map((line) => (line === '' ? '' : `  ${line}`)).join('\n');
  it.each([
    ['a command', 'shell', RUNS, '在后台运行', 'Running in the background'],
    ['a command, as told since', 'shell', RUNS.replace(/\.$/, ', in this turn or with the next one: none begins for it.'), '在后台运行', 'Running in the background'],
    ['and the line it printed at once', 'shell', `${RUNS}\nSo far it printed:\nready on 8080`, '在后台运行：ready on 8080', 'Running in the background: ready on 8080'],
    ['or several', 'shell', `${RUNS}\nSo far it printed:\nready\non 8080`, `在后台运行\n${shown('ready', 'on 8080')}`, `Running in the background\n${shown('ready', 'on 8080')}`],
    ['with a time of its own', 'shell', `Running in the background as job c1.1. What it prints goes to /tmp/a; b/c1.1.txt; it is stopped after 60 s, and ${TOLD}.`, '在后台运行', 'Running in the background'],
    ['over at once', 'shell', 'Running in the background as job c1.1. What it prints goes to /tmp/c1.1.txt; it has ended since, as told next.', '在后台运行', 'Running in the background'],
    ['one the turn had waited for as long as it does', 'shell', `step 1\nstep 2\n(still running after 120 s: it ${MOVED})`, `120 秒后转到后台\n${shown('step 1', 'step 2')}`, `Moved to the background after 120 s\n${shown('step 1', 'step 2')}`],
    ['with what the lock kept it from', 'shell', `(still running after 120 s: it ${MOVED})\n(the lock lets nothing be written at /opt)`, '120 秒后转到后台：(the lock lets nothing be written at /opt)', 'Moved to the background after 120 s: (the lock lets nothing be written at /opt)'],
    ['one the person moved there', 'shell', `(the person moved it to the background after 7 s: it goes on as job c1.1; its whole output is in /tmp/c1.1.txt, and ${TOLD}, by a turn of its own if none runs then)`, '用户在 7 秒后转到后台', 'Moved to the background by the user after 7 s'],
    ['one with a time of its own the person moved there', 'shell', `(the person moved it to the background after 7 s: it goes on as job c1.1, with no time limit now; its whole output is in /tmp/c1.1.txt, and ${TOLD}, by a turn of its own if none runs then)`, '用户在 7 秒后转到后台', 'Moved to the background by the user after 7 s'],
    ['code in Python', 'python', `50%\n(still running after 120 s: it ${MOVED}; until then this Python runs nothing else)`, '120 秒后转到后台：50%', 'Moved to the background after 120 s: 50%'],
    ['a member', 'member', `Member api is working on it; ${TOLD}.`, '成员 api 在后台运行', 'Member api is running in the background'],
    ['one that was waited for', 'member', `Member api is working on it; ${TOLD}. So far: 3 steps in 2 min.`, '成员 api 在后台运行', 'Member api is running in the background'],
    ['and says why it goes on there', 'member', `Member api is working on it; ${TOLD}. Still at work after 120 s, it goes on in the background. So far: 3 steps in 2 min.`, '成员 api 在后台运行', 'Member api is running in the background'],
    ['or that the person moved it', 'member', `Member api is working on it; ${TOLD}. The person moved it to the background after 7 s. So far: 0 steps.`, '成员 api 在后台运行', 'Member api is running in the background'],
    ['one that goes on with something', 'member', `Member api goes on with it; ${TOLD}.`, '成员 api 在后台运行', 'Member api is running in the background'],
    ['one that is told more', 'member', `Member api is told: it sees it before its next question; ${TOLD}.`, '已补充给成员 api', 'Added to the work of member api'],
  ] as const)('the step itself says for a person that it goes on there: %s', (_what, tool, text, zh, en) => {
    const args = { shell: { command: BUILD }, python: { code: 'load()' }, member: { task: 'Read it.' } }[tool];
    const own = (language: 'zh' | 'en'): string => /^- 1\.1 [^\n]*? — ([\s\S]*?)\n*(?=^\*)/m.exec(exportMarkdown(turn(did('c1.1', 8, tool, args, { text })), '', language, ADA))![1]!;
    expect([own('zh'), own('en')]).toEqual([zh, en]);
    expect(undone(exportMarkdown(turn(did('c1.1', 8, tool, args, { text })), '', 'zh', ADA))).toEqual([]);
  });

  it.each([
    ['after one that went there', 'write', { path: 'after.txt', text: 'x' }, 'Not run: it was to come after c1.1, which goes on in the background.', '前面的步骤已转到后台', 'An earlier step was moved to the background'],
    ['with Python at work there', 'python', { code: 'load()' }, `Not run: Python is at work on job c1.1, for 130 s by now, and runs one piece of code at a time. You are told when that ends; jobs.stop interrupts it, and the variables are kept.`, 'Python 正在后台运行另一段代码', 'Python was running other code in the background'],
  ] as const)('a step that was not begun: %s', (_what, tool, args, text, zh, en) => {
    const said = (language: 'zh' | 'en'): string => exportMarkdown(turn(did('c1.1', 8, tool, args, { ok: false, text })), '', language, ADA);
    expect([/^- 1\.1 .* — (.*)$/m.exec(said('zh'))![1], undone(said('zh'))[0]!.split(' | ').slice(3).join(' | ')]).toEqual([`未运行：${zh}`, `未运行 | ${zh} |`]);
    expect([/^- 1\.1 .* — (.*)$/m.exec(said('en'))![1], undone(said('en'))[0]!.split(' | ').slice(3).join(' | ')]).toEqual([`not run: ${en}`, `Not run | ${en} |`]);
  });

  it('what a file or a page says of a background is its own', () => {
    expect(steps(exportMarkdown(turn(did('c1.1', 8, 'read', { path: 'log.txt' }, { text: RUNS })), '', 'zh'))[0]).toContain(' — Running in the background as job c1.1.');
  });

  it('every reason one is stopped for has its words', () => {
    const sources = ['../hands/shell', '../hands/python', '../hands/jobs', './session'].map((name) => readFileSync(new URL(`${name}.ts`, import.meta.url), 'utf8')).join('\n');
    const reasons = new Set([...sources.matchAll(/(?:jobs\??\.(?:stop|end)\([\w.]+, |shell\.close\(|close\(why = )'([^']+)'/g)].map((found) => found[1]!));
    expect(reasons.size).toBe(5);
    for (const stopped of reasons) expect(under(left('shell', { command: BUILD, timeout: 120 }, news('c1.1', { stopped })))[0], stopped).toMatch(/：\p{Script=Han}|Agent|sccode/u);
  });

  it('code in Python by what it raised or what is said of its end: it has no code of its own', () => {
    const python = (ended: Partial<NonNullable<JobView['ended']>>, printed: string): string[] => [...under(left('python', { code: 'load()', timeout: 600 }, news('c1.1', ended, printed)))];
    const raised = ['Traceback (most recent call last):', '  File "<call>", line 1', "KeyError: 'total'", '(the session and its variables are kept)'];
    expect(python({ code: 1 }, `${raised.join('\n')}\n`)).toEqual([`  - ${then} 失败\n${block(...raised)}`, `${then} | 运行 Python \`load()\` | 失败 | KeyError: 'total'`]);
    const late = '(interrupted after 600 s: it ran past its time; the session and its variables are kept)';
    expect(python({ stopped: 'it ran past its time', code: 1 }, `50%\n${late}\n`)).toEqual([`  - ${then} 失败\n${block('50%', late)}`, `${then} | 运行 Python \`load()\` | 失败 | 超过 600 秒时限：50%`]);
    expect(python({ code: 1 }, '(Python ended (by SIGSEGV); its variables are gone, and the next call starts a new session)\n')).toEqual([`  - ${then} 失败：被 SIGSEGV 信号结束`, `${then} | 运行 Python \`load()\` | 失败 | 被 SIGSEGV 信号结束`]);
  });

  it.each([
    ['counted from its beginning', 188 - 8],
    ['counted from when it went there, as before 1.0.6', 188 - 128],
  ])('one the turn had waited for ended so long after: %s', (_what, seconds) => {
    const lines = turn(did('c1.1', 8, 'shell', { command: BUILD }, { ms: 120_000, text: `(still running after 120 s: it ${MOVED})`, job: true }), says(600, 'app', `Background job c1.1 ended with exit code 0 after ${String(seconds)} s: ${BUILD}\nIt printed nothing.`));
    expect(under(lines)).toEqual([`  - ${clock(188)} 已完成`]);
  });

  it.each([[0, '已完成'], [3, `失败\n${block('ready', '(exit code 3)')}`]])('one that left something running ends with its shell, with code %i; when that ends too it is not told again', (code, zh) => {
    const jobs = new Jobs(files(), () => undefined);
    const told: string[] = [];
    jobs.onEnd((_job, words) => void told.push(words));
    const hook = jobs.adopt('c1.1', 'npm start &', {} as ChildProcess, true);
    hook.take('ready\n');
    hook.leave(code, null);
    hook.end(null, null);
    expect(told).toHaveLength(2);
    expect(under(left('shell', { command: 'npm start &' }, ...told))[0]).toBe(`  - ${clock(10)} ${zh}`);
  });

  it('a member: by the first line of its report, as one the turn waited for; when, by how long it took', () => {
    const task = { task: 'Read it all.', name: 'api', wait: false };
    const of = (...told: string[]): string[] => [...under(turn(did('c1.1', 8, 'member', task, { text: 'Member api is working on it; you are told when it ends.' }), ...told.map((text) => says(300, 'app', text))))];
    const took = clock(8 + 72);
    expect(of('Member api: done, 3 steps. It took 1 min 12 s. It edited a.ts.\n\nAll of it read.')).toEqual([`  - ${took} 已完成`]);
    const failed = 'Member api: failed (HTTP 402: no credit left), 3 steps. It took 1 min 12 s.';
    expect(of(failed)).toEqual([`  - ${took} 失败：${failed}`, `${took} | 派给成员 \`Read it all.\` | 失败 | ${failed}`]);
    expect(of(`${failed}\n\nHalf of it read.`)).toEqual([`  - ${took} 失败\n${block(failed, '', 'Half of it read.')}`, `${took} | 派给成员 \`Read it all.\` | 失败 | ${failed}`]);
    expect(of('Member api: cut, 1 step. It took 1 min 12 s.')[1]).toBe(`${took} | 派给成员 \`Read it all.\` | 失败 | Member api: cut, 1 step. It took 1 min 12 s.`);
    expect(of('Member api: stopped, 3 steps. It took 1 min 12 s.')).toEqual([`  - ${took} 已停止`, `${took} | 派给成员 \`Read it all.\` | 已停止 | `]);
    // Known only once sccode was there again.
    expect(of('Member api: lost (sccode stopped while it worked), 1 step.\n\nIt keeps all it did: given more in `to`, it goes on from there.')).toEqual(['  - 中断：运行时程序停止', '不明 | 派给成员 `Read it all.` | 中断 | 运行时程序停止']);
  });

  it('a member that waited for a place among those at work ended later than its work took, as what was asked before it was told shows', () => {
    const took = 'Member api: failed (x), 3 steps. It took 1 min 12 s.';
    const of = (...since: readonly Fact[]): string => under(turn(did('c1.1', 8, 'member', { task: 'Read it.', wait: false }, { text: 'Member api is working on it; you are told when it ends.' }), ...since, says(300, 'app', took)))[0].slice(4, 9);
    // The program tells of it with the next question, or begins a turn for it.
    const again = (by: 'app' | 'person'): Fact[] => [ends(20), { kind: 'turn-start', at: at(300), n: 2, after: 1, by }];
    expect([of(asks(95, { ms: 5000 })), of(...again('app'))]).toEqual([clock(300), clock(300)]);
    expect([of(), of(asks(95, { ms: 20_000 })), of(...again('person'))]).toEqual([clock(80), clock(80), clock(80)]);
  });

  it('a member that goes on when a command of its ends has not ended: it is told with what came of that', () => {
    const goesOn = 'Member api: done, 2 steps. It took 9 s. Still running in its background: c1.2 (npm test). It goes on when that ends, and you are told.';
    const given = did('c1.1', 8, 'member', { task: 'Test it.' }, { text: 'Member api is working on it; you are told when it ends. So far: 1 step in 2 s.' });
    const waited = did('c1.1', 8, 'member', { task: 'Test it.' }, { text: goesOn });
    for (const [step, first] of [[given, [says(20, 'app', `${goesOn}\n\nThe tests run.`)]], [waited, []]] as const) {
      expect(under(turn(step, ...first))).toEqual(['']);
      expect(under(turn(step, ...first, says(300, 'app', 'Member api: failed (overloaded), 1 step. It took 4 s.')))[1]).toBe(`${clock(300)} | 派给成员 \`Test it.\` | 失败 | Member api: failed (overloaded), 1 step. It took 4 s.`);
      for (const [how, why] of [['was stopped (by the person)', '用户停止'], ['was stopped (the person set read-only)', '权限改为只读'], ['ended with exit code 0', '用户停止']] as const) {
        expect(under(turn(step, ...first, says(300, 'app', `Member api did not go on: c1.2 ${how} after 12 s: npm test`)))).toEqual([`  - 已停止：${why}`, `不明 | 派给成员 \`Test it.\` | 已停止 | ${why}`]);
      }
    }
  });

  it('its end is told where its work was given: not where it was told more, nor of what it did after', () => {
    const api = (id: string, s: number, args: object, words: string): Fact[] => did(id, s, 'member', args, { text: `Member api ${words}; you are told when it ends.` });
    const [done, failed] = ['Member api: done, 3 steps.\n\nRead.', 'Member api: failed (x), 0 steps.'];
    const lines = turn(
      api('c1.1', 2, { task: 'Read it.', name: 'api', wait: false }, 'is working on it'),
      api('c1.2', 2, { task: 'Tests too.', to: 'api', wait: false }, 'is told: it sees it before its next question'),
      ...[done, done].map((text) => says(3, 'app', text)),
      api('c1.3', 4, { task: 'And the docs.', to: 'api', wait: false }, 'goes on with it'),
      // The person has it go on, and that ends too; at it again, it is told more.
      ...[failed, failed].map((text) => says(5, 'app', text)),
      api('c1.4', 6, { task: 'Mind the links.', to: 'api', wait: false }, 'is told: it sees it before its next question'),
      says(7, 'app', done),
      did('c1.5', 8, 'member', { task: 'Once more.', to: 'api' }, { text: done }),
      says(9, 'app', done),
    );
    const ends = exportMarkdown(lines, '', 'zh').split('\n').flatMap((line) => /^(?:- (1\.\d) |  - \S+ (.*))/.exec(line)?.slice(1).find((one) => one !== undefined) ?? []);
    expect(ends).toEqual(['1.1', '已完成', '1.2', '1.3', `失败：${failed}`, `失败：${failed}`, '1.4', '已完成', '1.5']);
  });

  it('of one a script began, under the step the script was, by what it was', () => {
    const lines = turn(
      did('c1.1', 2, 'python', { code: "sccode.member(task='Read it.', wait=False)" }, { text: 'Member api is working on it; you are told when it ends.' }),
      did('c1.1.1', 2, 'member', { task: 'Read it.\nAll of it.', wait: false }, { text: 'Member api is working on it; you are told when it ends.' }, {}, { parent: 'c1.1' }),
      did('c1.1.2', 2, 'goal.done', {}, { text: 'The check goes on.' }, {}, { parent: 'c1.1' }),
      did('c1.1.2.1', 8, 'shell', { command: 'npm test' }, { ms: 2000, text: RUNS, job: true }, {}, { parent: 'c1.1.2' }),
      says(4, 'app', 'Member api: failed (x), 0 steps.'),
      says(300, 'app', news('c1.1.2.1', { code: 1 })),
    );
    expect(under(lines)).toEqual([
      `  - ${clock(2)} 派给成员 \`Read it.\` — 失败：Member api: failed (x), 0 steps.\n  - ${then} 运行命令 \`npm test\` — 失败：退出码 1`,
      `${clock(2)} | 派给成员 \`Read it.\` | 失败 | Member api: failed (x), 0 steps.`,
      `${then} | 运行命令 \`npm test\` | 失败 | 退出码 1`,
    ]);
  });

  it('nothing where it was not told, or in words not known, or by another than the program', () => {
    const told = news('c1.1', { code: 1 }, 'x');
    const step = did('c1.1', 8, 'shell', { command: BUILD, background: true }, { ms: 2000, text: RUNS, job: true });
    for (const more of [[], [says(9, 'agent', told)], [says(9, 'person', told)], [says(9, 'app', told.replace('ended with', 'went away with'))], [says(9, 'app', told.replaceAll('c1.1', 'c1.7'))], [says(9, 'app', `Nothing new. ${told}`)], [says(9, 'app', 'Member api: failed (x), 0 steps.')]]) expect(under(turn(step, ...more))).toEqual(['']);
  });

  it('told in a turn undone since, it ended all the same', () => {
    const lines = record(session(), begins(1), says(1, 'person', 'Go.'), ...did('c1.1', 8, 'shell', { command: BUILD, background: true }, { ms: 2000, text: RUNS, job: true }), ends(12), { kind: 'turn-start', at: at(140), n: 2, after: 1, by: 'app' }, says(140, 'app', news('c1.1', { code: 2 })), ends(141, 2), { kind: 'undo', at: at(150), to: 1, by: 'person' });
    expect(under(lines)).toEqual([`  - ${then} 失败：退出码 2`, `${then} | 运行命令 \`${BUILD}\` | 失败 | 退出码 2`]);
  });
});

// ─── Models ───

describe('which model was asked', () => {
  const notes = (lines: readonly Line[], about?: ExportAbout, language: 'zh' | 'en' = 'zh'): string[] => exportMarkdown(lines, '', language, about).split('\n').flatMap((line) => /^\*(模型由|Model|.*(?:备用模型|fallback)).*\*$/.exec(line)?.[0] ?? []);

  it('another than before is said where the first question went to it, between two steps too; another depth of thought is not', () => {
    const lines = record(
      session(),
      begins(1), says(1, 'person', 'Go.'), asks(1, { asked: 'main (large-2026) thinking=high' }), ...did('c1.1', 2, 'read', { path: 'a.ts' }, { text: 'a' }),
      asks(3, { asked: 'main (large-2026) thinking=low' }), ...did('c1.2', 3, 'read', { path: 'b.ts' }, { text: 'b' }),
      asks(4, { asked: 'mini (small-2026)' }), ...did('c1.3', 4, 'read', { path: 'c.ts' }, { text: 'c' }),
      asks(5, { asked: 'mini (small-2026)' }), says(5, 'agent', 'Done.'), ends(5),
    );
    expect(exportMarkdown(lines, '', 'zh', { model: 'mini (small-2026)' })).toContain(text('- 1.2 @3 读取 `b.ts` — b', '', '*模型由 main（large-2026）改为 mini（small-2026）*', '', '- 1.3 @4 读取 `c.ts` — c', '', '**Agent：** Done.'));
    expect(notes(lines)).toHaveLength(1);
    // Changed since the last question: at the end of all.
    expect(exportMarkdown(lines, '', 'en', { model: 'main (large-2026)' })).toMatch(/\*Done\. 4 requests\*\n\n\*Model changed from mini \(small-2026\) to main \(large-2026\)\*\n$/);
  });

  it('of the turns shown alone: one asked in a turn undone since is not said to have been left', () => {
    const lines = record(
      session(),
      begins(1), says(1, 'person', 'Go.'), asks(1, { asked: 'main' }), ends(2),
      begins(3, 2), says(3, 'person', 'Again.'), asks(3, { asked: 'mini' }), ends(4, 2),
      { kind: 'undo', at: at(5), to: 1, by: 'person' },
      begins(6, 3, 1), says(6, 'person', 'Once more.'), asks(6, { asked: 'main' }), ends(7, 3),
    );
    expect(notes(lines)).toEqual([]);
  });

  it('in an older record, by the model each answer names', () => {
    const lines = record(session(), begins(1), says(1, 'person', 'Go.'), asks(1), says(2, 'agent', 'One.', { model: 'main (large-2026)' }), asks(3), says(3, 'agent', 'Two.', { model: 'main (large-2026)' }), ends(3), begins(4, 2), says(4, 'person', 'On.'), asks(5), says(5, 'agent', 'Three.', { model: 'mini (small-2026)' }), ends(5, 2));
    expect(notes(lines)).toEqual(['*模型由 main（large-2026）改为 mini（small-2026）*']);
  });

  it('one that stood in for it, why, and whether that answered; the session\'s own is still its own', () => {
    const standIn = { of: 'main (large-2026)', by: 'spare (small-2026)', why: 'overloaded' as const, error: `HTTP 529 for ${keyed(1)}` };
    const lines = (finish: string): Line[] => record(session(), begins(1), says(1, 'person', 'Go.'), asks(1, { asked: 'main (large-2026)' }), asks(3, { finish, standIn }), asks(4, { standIn: { of: standIn.of, by: standIn.by } }), says(4, 'agent', 'Done.'), ends(5));
    expect(notes(lines('end'))).toEqual(['*main（large-2026）无法使用（模型服务繁忙（HTTP 529 for •••）），本轮由备用模型 spare（small-2026）继续*']);
    expect(notes(lines('unavailable'), {}, 'en')).toEqual(['*main (large-2026) was unavailable (Model service overloaded (HTTP 529 for •••)); the fallback model spare (small-2026) did not reply either*']);
    expect(notes(lines('full'))).toEqual([]);
  });
});

// ─── Texts among Markdown ───

describe('nothing in the texts breaks what is around them', () => {
  it('a table keeps its cells: lines, bars, bars after a backslash', () => {
    const lines = turn(did('c1.1', 2, 'shell', { command: "cat a.txt | grep 'a\\|b'\nls" }, { ok: false, text: 'x | y failed\\|z\n(exit code 1)' }));
    const [found] = undone(exportMarkdown(lines, '', 'zh'));
    expect(found).toBe(`| 第 1 轮第 1 步 | ${clock(2)} | 运行命令 \`cat a.txt \\| grep 'a\\|b'\` | 失败 | 退出码 1：x \\| y failed\\\\\\|z |`);
    // As GitHub tells them apart: at each bar with an even number of backslashes before it.
    expect(found!.split(/(?<=(?<!\\)(?:\\\\)*)\|/)).toHaveLength(7);
  });

  it('what a program said is not read as Markdown or HTML', () => {
    const lines = turn(did('c1.1', 2, 'read', { path: 'a' }, { ok: false, text: 'expected <div> *not* _this_ but src/a_b_c.ts C:\\new\\_x [a](b) &lt; ~~no~~ `code`' }));
    const outcome = 'expected \\<div> \\*not\\* \\_this\\_ but src/a_b_c.ts C:\\new\\\\\\_x \\[a](b) \\&lt; \\~~no\\~~ \\`code\\`';
    expect(steps(exportMarkdown(lines, '', 'zh'))[0]).toBe(`- 1.1 ${clock(2)} 读取 \`a\` — 失败：${outcome}`);
    expect(undone(exportMarkdown(lines, '', 'zh'))[0]).toContain(`| ${outcome} |`);
    // What closes the line after it is still what closes it.
    expect(exportMarkdown(record(session(), begins(1), says(1, 'person', 'Go.'), ends(2, 1, { reason: 'failed', error: 'cannot open C:\\' })), '', 'zh')).toContain('\n*失败：cannot open C:\\\\*\n');
  });

  it('a text of nothing but marks of code, however long', () => {
    const said = exportMarkdown(turn(did('c1.1', 2, 'python', { code: '```\n'.repeat(200_000) }, { text: 'ok' })));
    expect(said).toContain('- 1.1 ');
    expect(said).toContain('  ````\n  ```\n');
  });

  it('of a long result its two ends and how much is between; a block no line of it can end', () => {
    const output = [...Array.from({ length: 100 }, (_, n) => `row ${String(n + 1)}`), '```', 'last'].join('\n');
    const lines = turn(did('c1.1', 3, 'shell', { command: 'for x in 1 2; do\n  echo `date`\ndone' }, { text: output }));
    const said = exportMarkdown(lines);
    expect(said).toContain(text('- 1.1 @3 Run command `for x in 1 2; do`', '', '  ```', '  for x in 1 2; do', '    echo `date`', '  done', '  ```', '', '  ````', '  row 1', ''));
    expect(said).toContain('  row 12\n  … 84 lines omitted …\n  row 97\n');
    expect(said).toContain('  ```\n  last\n  ````');
    expect(said).not.toContain('row 50');
  });

  it('a line cut short ends with a whole character', () => {
    const said = exportMarkdown(turn(did('c1.1', 3, 'shell', { command: 'cat' }, { text: `${'a'.repeat(399)}😀 and more` })), '', 'zh');
    expect(said).toContain(`  ${'a'.repeat(399)}…\n`);
    expect(said).not.toMatch(/[\uD800-\uDBFF](?![\uDC00-\uDFFF])/);
  });

  it('a block of code someone did not close ends with their words; closed ones, also of longer marks, stay as they are', () => {
    const words = (from: string): string => /\*\*Agent：\*\*\s([\s\S]*?)\n\n\*已完成/.exec(exportMarkdown(turn(says(3, 'agent', from)), '', 'zh'))![1]!;
    expect(words('Cut off:\n```ts\nconst a = 1;')).toBe('Cut off:\n```ts\nconst a = 1;\n```');
    expect(words('Look:\n````md\n```ts\na\n```')).toBe('Look:\n````md\n```ts\na\n```\n````');
    for (const whole of ['Look:\n````md\n```ts\na\n```\n````', 'Use ```inline``` here', '```ts\na\n```\nand\n~~~\n```\n~~~']) expect(words(whole).trim()).toBe(whole);
  });

  it('a quotation, a list, a block of code begins on its own line, or it would not be one', () => {
    for (const from of ['> 引用\n\n什么意思？', '- 一\n- 二', '1. 一', '```\na\n```', '| a |\n| --- |', '# 标题']) expect(exportMarkdown(record(session(), begins(1), says(1, 'person', from), ends(2)), '', 'zh')).toContain(`**用户：**\n\n${from}\n\n`);
  });

  it('a handoff whole, set apart from what was said; one still being written is not words of the agent\'s', () => {
    const lines = turn({ kind: 'forgot', at: at(2), keep_from: 4, by: 'agent', note: '## Handoff\n\nThe cart is done.\n```\nopen' });
    expect(exportMarkdown(lines)).toContain('**Summary of earlier content:**\n\n> ## Handoff\n>\n> The cart is done.\n> ```\n> open\n> ```\n');
    expect(exportMarkdown(lines, '', 'zh')).toContain('**较早内容的摘要：**\n\n> ## Handoff\n');
    const writing = record(session(), begins(1), says(1, 'person', 'Go.'), says(2, 'agent', '## Handoff so far', { handoff: true }));
    expect(exportMarkdown(writing)).not.toContain('Handoff so far');
  });
});

// ─── What is theirs alone ───

describe('what is the person\'s alone', () => {
  /** A piece of a key, as long as that, that is still there. */
  const left = (markdown: string, key: string, most = 7): string | undefined => {
    for (let from = 0; from + most <= key.length; from += 1) if (markdown.includes(key.slice(from, from + most))) return key.slice(from, from + most);
    return undefined;
  };
  const counted = (markdown: string): number => [...(/^- (?:已隐去：|Hidden: )(.*?)[（(]/m.exec(markdown)?.[1] ?? '').matchAll(/(?: |×)(\d+)/g)].reduce((sum, found) => sum + Number(found[1]), 0);
  const marks = (markdown: string): number => (markdown.match(/•••|(?<![\w/])~(?=\/|`)/g) ?? []).length;

  /** One of its own in every text a record can hold. */
  const EVERYWHERE = record(
    session({ project: '/Users/ada/shop' }),
    { kind: 'command', at: at(0), id: 'p1', command: `deploy --token ${keyed(1)}`, cwd: '/Users/ada/shop', by: 'person' },
    { kind: 'command-end', at: at(0), id: 'p1', ok: false, text: `denied for ${keyed(2)} from 11.22.33.44\n(exit code 1)` },
    begins(1),
    says(1, 'person', `用 ${keyed(3)} 部署，${LOGIN}`),
    { kind: 'said', at: at(1), who: 'person', parts: [{ type: 'text', name: 'pasted text', text: `token ${keyed(23)}` }, { type: 'file', path: `/Users/ada/${keyed(24)}`, name: `${keyed(24)}.pem` }, { type: 'text', name: `element:button ${keyed(25)}`, text: keyed(26) }] },
    asks(2, { asked: `main (large-${keyed(4)})` }),
    says(2, 'agent', `好的，${keyed(5)}`),
    ...did('c1.1', 3, 'shell', { command: `curl -H "X-Api-Key: ${keyed(6)}" https://api.test` }, { ok: false, text: `bad key ${keyed(7)}\nsee ${LOGIN}\n(exit code 1)` }),
    ...did('c1.2', 3, 'read', { path: `/Users/ada/keys/${keyed(8)}.txt` }, { text: keyed(9) }),
    ...did('c1.3', 3, 'todo', { items: [{ text: `Use ${keyed(10)}`, state: 'todo' }] }, { text: 'Shown.' }),
    ...did('c1.4', 3, 'member', { task: `Sign in with ${keyed(11)}` }, { text: `Signed in as ada from 2408:8207:1e2f:3a4b::17` }),
    ...did('c1.5', 3, 'mcp.tickets.create', { body: { note: [`key ${keyed(12)}`] } }, { parts: [{ type: 'text', text: `made with ${keyed(13)}` }, { type: 'image', path: 'files/a.png' }] }),
    ...did('c1.6', 3, 'shell', { command: 'git push' }, { ok: false, text: 'Not run.' }, { allow: false, by: 'person', note: 'The person said no: git push', words: `不要用 ${keyed(14)}` }),
    ...did('c1.7', 3, 'ask', { question: `Is ${keyed(15)} the one?` }, { text: `no, ${keyed(16)}` }),
    ...did('c1.8', 3, 'shell', undefined, { ok: false, text: 'No.' }, {}, { argsText: `{"command": "echo ${keyed(17)}` }),
    ...did('c1.9', 4, 'shell', { command: 'deploy', background: true }, { text: `Running in the background as job c1.9. What it prints goes to /Users/ada/c1.9.txt; you are told when it ends.\nSo far it printed:\n${keyed(27)}`, job: true }),
    says(4, 'app', news('c1.9', { code: 1 }, `denied for ${keyed(28)} from 11.22.33.44\n/Users/ada/deploy.log\n`)),
    { kind: 'forgot', at: at(4), keep_from: 4, by: 'agent', note: `The key is ${keyed(18)}.` },
    asks(5, { standIn: { of: 'main', by: 'spare', why: 'key', error: `HTTP 401 ${keyed(19)}` } }),
    ends(6, 1, { reason: 'failed', failure: 'key', error: `HTTP 401: ${keyed(20)} is not valid, sign in at ${LOGIN}` }),
  );

  it('is out of every text there is, and the head says how much of it there was', () => {
    for (const language of ['zh', 'en'] as const) {
      const said = exportMarkdown(EVERYWHERE, `Deploy with ${keyed(21)}`, language, { ...ADA, model: `spare (${keyed(22)})`, host: '11.22.33.44' });
      for (let n = 1; n <= 28; n += 1) expect(left(said, keyed(n), 12), `${String(n)} in ${language}`).toBeUndefined();
      for (const its of ['9f2c71ab', 'Yx81kQ', '11.22.33.44', '2408:8207', '/Users/ada', ' ada ']) expect(said).not.toContain(its);
      expect(said).toMatch(/^# Deploy with •••\n/);
      expect(marks(said)).toBeGreaterThan(30);
      expect(counted(said)).toBe(marks(said));
      // None of the marks it is counted by.
      expect(said).not.toMatch(/[\uFDD0-\uFDEF]/);
    }
  });

  it('and nothing else is: versions, times, sums, addresses of this computer, a local network and examples, a word', () => {
    const harmless = ['1.0.6.2', '14:02:11', '3f786850e387550fdab836ed7e6dc881de23001b', '127.0.0.1:5173', '192.168.1.20', '10.0.0.8', '203.0.113.7', 'fe80::1', 'https://shop.test/orders?page=2&sort=desc', '每个请求 1200 token', 'the token is checked by the gateway', '/usr/local/bin/node'];
    const said = exportMarkdown(record(session(), begins(1), says(1, 'person', harmless.join('\n')), ...did('c1.1', 2, 'shell', { command: 'cat list' }, { text: harmless.join('\n') }), ends(3)), '', 'zh', ADA);
    for (const one of harmless) expect(said.split(one).length - 1, one).toBe(one === harmless[0] ? 3 : 2);
    expect(said).toContain('- 已隐去：0 处（已查找');
  });

  it('is taken out before anything is cut short: half a key is still half a key', () => {
    const key = keyed(1);
    const rows = Array.from({ length: 400 }, (_, n) => `row ${String(n)}`).join('\n');
    /** So much before it that the cut is in its middle. */
    const before = (most: number, ahead = ''): string => `${ahead}${'x '.repeat(most).slice(0, most - ahead.length - 14)}`;
    const cases: Readonly<Record<string, string>> = {
      'a line of a block': exportMarkdown(turn(did('c1.1', 2, 'shell', { command: 'cat' }, { text: `a\n${before(400)}${key}\nb` }))),
      'the line of a step': exportMarkdown(turn(did('c1.1', 2, 'shell', { command: `${before(160)}${key} ${before(400)}` }, { text: 'a' }))),
      'the table, what it was on': exportMarkdown(turn(did('c1.1', 2, 'shell', { command: `${before(88)}${key} b` }, { ok: false, text: 'a' }))),
      'the table, why': exportMarkdown(turn(did('c1.1', 2, 'read', { path: 'a' }, { ok: false, text: `${before(160)}${key} b` }))),
      'an item to do': exportMarkdown(turn(did('c1.1', 2, 'todo', { items: [{ text: `${before(200)}${key} b`, state: 'todo' }] }, { text: 'a' }))),
      'its first words': exportMarkdown(record(session(), begins(1), says(1, 'person', `${before(160)}${key} b`), ends(2))),
      'why a turn failed': exportMarkdown(record(session(), begins(1), says(1, 'person', 'Go.'), ends(2, 1, { reason: 'failed', error: `${before(400)}${key} b` }))),
      // Cut before it came here.
      'the title it is listed as': exportMarkdown(turn(), `Deploy with ${key.slice(0, 15)}…`),
      'the middle of a long output': exportMarkdown(turn(did('c1.1', 2, 'shell', { command: 'cat' }, { text: `a ${key.slice(0, 14)}\n\n[… 90210 characters in between; the whole output is in /Users/ada/.sccode/files/1.txt …]\n\n${key.slice(14)} b` }))),
      'the middle of a longer one': exportMarkdown(turn(did('c1.1', 2, 'shell', { command: 'cat' }, { text: `a ${key.slice(0, 14)}\n\n[… 90210 characters in between; the whole is in /Users/ada/.sccode/files/1.txt …]\n\n${key.slice(14)} b\n${rows}` }))),
    };
    for (const [where, said] of Object.entries(cases)) expect(left(said, key.slice(8)), where).toBeUndefined();
    expect(cases['the title it is listed as']).toMatch(/^# Deploy with …\n/);
    expect(cases['the middle of a long output']).toContain('  a …\n\n  [… 90210 characters in between; the whole output is in ');
    expect(exportMarkdown(turn(), '…')).toMatch(/^# Go\.\n/);
  });

  it.each([1, 9, 20])('the last lines of what went on in the background begin in the middle of a word, which may be a key: %i characters of it are gone', (gone) => {
    const key = keyed(1);
    // So much of the end is told (`hands/jobs.ts`), and no more.
    const printed = `${key} ${'x'.repeat(2000 + gone - key.length - 9)}\nfailed\n`;
    const told = news('c1.1', { code: 1 }, printed);
    expect(told).toContain(`\nIt ended with:\n${key.slice(gone)} x`);
    const said = exportMarkdown(turn(did('c1.1', 8, 'shell', { command: 'deploy' }, { ms: 2000, text: 'It goes on.' }), says(300, 'app', told)), '', 'zh', ADA);
    expect(said).toContain('    … xxx');
    expect(left(said, key)).toBeUndefined();
    // All of it told, nothing is taken for half a word.
    expect(exportMarkdown(turn(did('c1.1', 8, 'shell', { command: 'deploy' }, { ms: 2000, text: 'It goes on.' }), says(300, 'app', news('c1.1', { code: 1 }, `one ${'x'.repeat(1980)}\n\n\n`))), '', 'zh', ADA)).toContain('    one xxx');
  });

  it('a key told by its name once is found where nothing says what it is, before that too', () => {
    const lines = turn(did('c1.1', 2, 'shell', { command: 'node connect.js 192.168.1.8 root Abc12345' }, { text: 'connected as root with Abc12345' }), did('c1.2', 3, 'read', { path: '.env' }, { text: 'DB_PASSWORD=Abc12345' }));
    const said = exportMarkdown(lines, '', 'zh', ADA);
    expect(said).not.toContain('Abc12345');
    expect(said).toContain('`node connect.js 192.168.1.8 root •••` — connected as root with •••');
    expect(said).toContain('- 已隐去：密钥 3 处（');
  });

  it('nor a password that was asked for: in words, by a question, by a field of a page, in a terminal', () => {
    const lines = record(
      session(),
      begins(1), says(1, 'person', 'Deploy it.'), says(2, 'agent', 'What is the password of the server?'), ends(2),
      begins(3, 2), says(3, 'person', 'Wq7kPz-31'),
      ...did('c2.1', 4, 'ask', { question: '数据库密码是什么？' }, { text: 'hunter2x' }),
      ...did('c2.2', 5, 'browser.type', { ref: 'e5', text: 'letmein', enter: true }, { text: `Typed into e5.\nPage 1: https://shop.test/login\n\n${fenced('page 1', '[e4 textbox "Mail" value="ada@shop.test"] [e5 textbox "Kennwort" value=(hidden)]')}` }, { about: 'Kennwort' }),
      ...did('c2.3', 6, 'browser.type', { ref: 'e4', text: 'orders' }, { text: `Typed into e4.\n${fenced('page 1', '[e4 textbox "Search" value="orders"] [e5 textbox "Kennwort" value=(hidden)]')}` }, { about: 'Search' }),
      // The page went on, and shows the field no more.
      ...did('c2.4', 7, 'browser.type', { ref: 'e5', text: 'opensesame', enter: true }, { text: 'Typed into e5.\nPage 1: https://shop.test/orders' }, { about: 'Password' }),
      ...did('c2.5', 8, 'terminal.open', { command: 'sudo ls' }, { text: `Terminal 1, yours · running sudo\nSince then:\n${fenced('terminal 1', '[sudo] password for ada:')}` }),
      ...did('c2.6', 9, 'terminal.type', { terminal: 1, text: 'swordfish', enter: true }, { text: `Terminal 1, yours · at the prompt\nSince then:\n${fenced('terminal 1', 'dist  src')}` }),
      ...did('c2.7', 10, 'terminal.type', { terminal: 1, text: 'exit', enter: true }, { text: 'Terminal 1, yours · its shell ended' }),
      ...did('c2.8', 11, 'python', { code: "sccode.browser.type(ref='e5', text='trustno1me')" }, { text: 'ok' }),
      ...did('c2.9', 11, 'browser.type', { ref: 'e5', text: 'trustno1me' }, { text: 'Typed into e5.' }, { about: '密码' }, { parent: 'c2.8' }),
      says(12, 'agent', 'Signed in with hunter2x and Wq7kPz-31.'),
      ends(12, 2),
    );
    const said = exportMarkdown(lines, '', 'zh', ADA);
    for (const secret of ['Wq7kPz-31', 'hunter2x', 'letmein', 'opensesame', 'swordfish', 'trustno1me']) expect(said, secret).not.toContain(secret);
    expect(said).toContain('`browser.type` `{"ref":"e4","text":"orders"}`');
    expect(said).toContain('`terminal.type` `{"terminal":1,"text":"exit","enter":true}`');
    expect(said).toContain('`browser.type` `{"ref":"e5","text":"•••","enter":true}`');
    expect(said).toContain('Signed in with ••• and •••.');
  });

  it('nor the keys their settings hold, whatever they look like', () => {
    const lines = turn(says(3, 'agent', 'It answers to relay-2026-spring.'));
    expect(exportMarkdown(lines, '', 'zh', { person: { folder: '/Users/ada', keys: ['relay-2026-spring'] } })).toContain('It answers to •••.');
  });

  it('on Windows: their folder with its slashes either way, in JSON, in letters of any size; the account the project is in', () => {
    const lines = record(session({ project: 'C:\\Users\\Ada\\Projects\\shop' }), begins(1), says(1, 'person', 'Go.'), ...did('c1.1', 2, 'read', { path: 'C:\\Users\\Ada\\Projects\\shop\\a.ts' }, { text: 'c:/users/ada/projects/shop/a.ts\n"C:\\\\Users\\\\Ada\\\\.npmrc"\nOwner: DESKTOP\\ada' }), ends(3));
    const about: ExportAbout = { person: { folder: 'C:\\Users\\Ada' } };
    const said = exportMarkdown(lines, '', 'zh', about);
    expect(said).not.toMatch(/ada/i);
    expect(said).toContain('- 项目：`~\\Projects\\shop`');
    expect(said).toContain('读取 `~\\Projects\\shop\\a.ts`');
    // Brought from a computer where they went by another name.
    expect(exportMarkdown(record(session({ project: '/home/mei-lin/shop' }), begins(1), says(1, 'person', 'mei-lin pushed it'), ends(2)), '', 'zh', ADA)).not.toContain('mei');
  });

  it('a word that is an account like others\' is only taken out of a path', () => {
    const lines = record(session({ project: '/Users/test/shop' }), begins(1), says(1, 'person', 'The test page, in /Users/test/shop.'), ends(2));
    const said = exportMarkdown(lines, '', 'zh', { person: { folder: '/Users/test' } });
    expect(said).toContain('**用户：** The test page, in ~/shop.');
  });
});

// ─── How a turn began ───

describe('a turn that no words of a person began says in its head how it did', () => {
  const FIRST = [session(), begins(1), says(1, 'person', 'Go.'), ends(2, 1, { reason: 'failed', failure: 'rate', error: '429' })];
  /** What the head of a second turn says after its times, and all between it and the turn's end. */
  const second = (language: 'zh' | 'en', how: object, ...facts: readonly Fact[]): readonly [head: string | undefined, rest: string] => {
    const lines = record(...FIRST, { kind: 'turn-start', at: at(3), n: 2, after: 1, ...how } as Fact, ...facts, ends(5, 2));
    const [, head, rest] = /^## (?:第 2 轮|Turn 2) · [^·\n]+ · [^·\n]+(?: · ([^\n]*))?\n\n([\s\S]*?)\*(?:已完成|Done)/m.exec(exportMarkdown(lines, '', language, ADA))!;
    return [head, rest!.trim()];
  };
  const heads = (how: object, ...facts: readonly Fact[]): (string | undefined)[] => (['zh', 'en'] as const).map((language) => second(language, how, ...facts)[0]);
  const app = { by: 'app' };

  it('a retry, and of which turn', () => {
    expect(heads({ by: 'person', again: 1 }, says(3, 'app', 'Your answer broke off here: the model service failed.'))).toEqual(['重试第 1 轮', 'retry of turn 1']);
  });

  it('one cut off that is gone on with: by the person’s choice, at the time set for it, after a restart', () => {
    const cut = transcript(record(...FIRST)).turns[0]!;
    const now = new Date(at(3));
    expect(heads({ ...app, continues: 1 }, says(3, 'app', goOnNews(cut, now)))).toEqual(['继续第 1 轮', 'continues turn 1']);
    expect(heads({ ...app, continues: 1 }, says(3, 'app', goOnNews(cut, now, at(3))))).toEqual(['按设定时间继续第 1 轮', 'continues turn 1 at the time set']);
    expect(heads({ ...app, continues: 1 }, says(3, 'app', `sccode stopped at ${at(2)} and started again at ${at(3)}; turn 1 did not finish. No one is watching this run.`))).toEqual(['程序重启后继续第 1 轮', 'continues turn 1 after a restart']);
    // Told by the program in words not known here.
    expect(heads({ ...app, continues: 1 }, says(3, 'app', 'It goes on.'))).toEqual(['继续第 1 轮', 'continues turn 1']);
  });

  it('a command in the background or a member that ended, the member by its name', () => {
    expect(heads(app, says(3, 'app', 'Background job c1.1 ended with exit code 0 after 42 s: npm run build\nIt printed nothing.'))).toEqual(['后台命令结束后自动开始', 'started when a background command ended']);
    expect(heads(app, says(3, 'app', 'Member docs_v2: failed (rate limited), 1 step.'))).toEqual(['成员 docs_v2 结束后自动开始', 'started when member docs_v2 ended']);
    expect(heads(app, says(3, 'app', 'Member for ada: done, 0 steps.\n\nWritten.'))).toEqual(['成员 for ••• 结束后自动开始', 'started when member for ••• ended']);
  });

  it('a goal, which turn of it, and once what it is; again when that was changed', () => {
    const goal = (text: string, turns: number): Fact => says(3, 'app', goalNews({ text, budget: { turns: 9 }, state: 'active', from: 0 } as Goal, { turns, minutes: 0, tokens: 0 }));
    expect(second('zh', app, goal('Make the tests pass.\n- all of them', 0))).toEqual(['目标的第 1 轮', '**目标：** Make the tests pass.\n- all of them']);
    expect(second('en', app, goal('- Make the tests pass.', 1))).toEqual(['turn 2 of the goal', '**Goal:**\n\n- Make the tests pass.']);
    const turns = (['Ship it.', 'Ship it.', `Ship it with ${keyed(1)}.`] as const).flatMap((text, n) => [{ kind: 'turn-start', at: at(n + 1), n: n + 1, after: n, by: 'app' } as Fact, goal(text, n), ends(n + 2, n + 1)]);
    expect(exportMarkdown(record(session(), ...turns), '', 'zh', ADA).split('\n').filter((line) => /^(?:## 第|\*\*)/.test(line)).map((line) => line.replace(/ · .* · /, ' · '))).toEqual(['## 第 1 轮 · 目标的第 1 轮', '**目标：** Ship it.', '## 第 2 轮 · 目标的第 2 轮', '## 第 3 轮 · 目标的第 3 轮', '**目标：** Ship it with •••.']);
  });

  it('a scheduled task, and what it is; also as older records have it', () => {
    const words = (when: string): Fact => says(3, 'app', `A scheduled task${when}. No one is watching this run. Check the dependencies.`);
    expect(second('zh', { by: 'schedule' }, words(' (every day at 09:00, set up 2026-12-20)'))).toEqual(['定时任务', '**任务：** Check the dependencies.']);
    expect(second('en', { by: 'schedule' }, words(''))).toEqual(['scheduled task', '**Task:** Check the dependencies.']);
    expect(second('en', { by: 'schedule' })).toEqual(['scheduled task', '']);
  });

  it('by the program, where its words are none of these; what it said beside them or later is not why it began', () => {
    const news = says(4, 'app', 'Background job c2.1 ended with exit code 0 after 1 s: ls\nIt printed nothing.');
    for (const more of [[], [news], [asks(4), says(4, 'agent', 'Fine.'), news]]) expect(heads(app, says(3, 'app', 'Something else.'), ...more)).toEqual(['自动开始', 'started automatically']);
    expect(heads(app)).toEqual(['自动开始', 'started automatically']);
    // A conversation brought in stands before the words that begin the session's first turn.
    expect(heads(app, says(3, 'app', 'A conversation brought in from another app ("Shop"): material to carry on from.', { imported: 'another app' }), news)).toEqual(['后台命令结束后自动开始', 'started when a background command ended']);
  });

  it('nothing where someone’s words began it, whatever the program said beside them', () => {
    const news = says(3, 'app', 'Background job c1.1 ended with exit code 0 after 42 s: npm run build\nIt printed nothing.');
    for (const by of ['person', 'lead'] as const) expect(heads({ by }, says(3, by, 'Go on.'), news)).toEqual([undefined, undefined]);
    expect(heads({ by: 'person' }, news, says(3, 'person', 'Go on.'))).toEqual([undefined, undefined]);
  });
});

// ─── What went with the words ───

describe('what the person sent with their words', () => {
  const sent = (...parts: Part[]): Fact => ({ kind: 'said', at: at(1), who: 'person', parts }) as Fact;
  /** All there is of the first turn before it ended. */
  const said = (language: 'zh' | 'en', ...parts: Part[]): string => /^## [^\n]*\n\n([\s\S]*?)\n\n\*(?:已完成|Done)/m.exec(exportMarkdown(record(session(), begins(1), sent(...parts), ends(9)), '', language, ADA))![1]!;
  const picture: Part = { type: 'image', path: 'files/3f2a.png', name: 'login page.png' };
  const file: Part = { type: 'file', path: '/Volumes/logs/build.log', name: 'build.log', bytes: 90_000_000 };
  const typed: Part = { type: 'text', text: 'Nothing happens here.' };
  const element: Part = { type: 'text', name: 'element:button Save', text: 'The person points at an element of page 1 in the browser: https://shop.test/' };

  it('is told in one line, by name: pictures, files, an element of a page with its picture, texts brought along', () => {
    const all: readonly Part[] = [
      typed,
      { type: 'text', name: 'pasted text 1', text: 'one\ntwo\n' },
      { type: 'text', name: 'pasted text 2', text: 'alone' },
      { type: 'text', name: 'failed checks #12', text: `The checks that failed.\n\n${fenced('git.test', 'build: exit code 1')}` },
      { type: 'text', name: 'review comments #7', text: 'src/a.ts:3 Why?' },
      element,
      { type: 'image', path: 'files/9c1b.png', name: 'element.png' },
      { type: 'text', name: 'element:<div>', text: 'The person points at an element.' },
      picture,
      { type: 'image', path: 'files/77aa.png' },
      file,
      { type: 'file', path: 'files/0b0b.csv' },
    ];
    const texts = ['```\none\ntwo\n```', '```\nalone\n```', '```\nThe checks that failed.\n\nbuild: exit code 1\n```', '```\nsrc/a.ts:3 Why?\n```'];
    expect(said('zh', ...all).split('\n\n')).toEqual(['**用户：** Nothing happens here.', '*附件：粘贴的文字 · 2 行、粘贴的文字 · 1 行、未通过的检查 · #12、评论 · #7、网页元素「Save」、网页元素 \\<div>、`login page.png`、图片、`build.log`、`0b0b.csv`*', ...texts.join('\n\n').split('\n\n')]);
    expect(said('en', ...all).split('\n\n')[1]).toBe('*Attachments: pasted text · 2 lines, pasted text · 1 line, failed checks · #12, comments · #7, page element “Save”, page element \\<div>, `login page.png`, picture, `build.log`, `0b0b.csv`*');
  });

  it('where nothing was typed, beside who sent it; nothing sent, nothing said', () => {
    expect(said('zh', picture)).toBe('**用户：** *附件：`login page.png`*');
    expect(said('zh', typed)).toBe('**用户：** Nothing happens here.');
  });

  it('what a name in the words stands for is not told again: that text is for the model', () => {
    const lines = said('zh', { type: 'text', text: 'Go on as in @Fix login.' }, { type: 'text', name: '@Fix login', text: 'Session s-9, "Fix login", in /code/shop: 3 turns. recall reads a turn of it by session and turn.' });
    expect(lines).toBe('**用户：** Go on as in @Fix login.');
  });

  it('a long text is shortened as an output is; a session is called by what was typed, else by the first words of such a text', () => {
    const lines = Array.from({ length: 120 }, (_, n) => `row ${String(n + 1)}`);
    const paste: Part = { type: 'text', name: 'pasted text', text: lines.join('\n') };
    expect(said('zh', paste)).toBe(['**用户：** *附件：粘贴的文字 · 120 行*', '', '```', ...lines.slice(0, 12), '… 省略 102 行 …', ...lines.slice(-6), '```'].join('\n'));
    expect(exportMarkdown(record(session(), begins(1), sent(paste), ends(9)))).toMatch(/^# row 1\n/);
    expect(exportMarkdown(record(session(), begins(1), sent(paste, typed), ends(9)))).toMatch(/^# Nothing happens here\.\n/);
    expect(exportMarkdown(record(session(), begins(1), sent(element), ends(9)))).toMatch(/^# Untitled session\n/);
  });

  it('without what is private in a name, nor a password given in answer with something beside it', () => {
    expect(said('zh', { type: 'file', path: '/Users/ada/a.txt', name: `ada ${keyed(1)}.txt` }, { type: 'image', path: 'files/1.png', name: "ada's Mac.png" })).toBe('**用户：** *附件：`••• •••`、`•••\'s Mac.png`*');
    const asked = [says(1, 'agent', 'What is the password of the server?'), ends(1), begins(1, 2)];
    expect(exportMarkdown(record(session(), begins(1), ...asked, sent({ type: 'text', text: 'hunter2x' }, element), ...did('c2.1', 2, 'shell', { command: 'login hunter2x' }, { text: 'Welcome.' }), ends(9, 2)))).not.toContain('hunter2x');
  });
});

// ─── A long one ───

it('written while others go on it is the same text, and they have their turn after each turn and each step of a long one', async () => {
  // Keys told by their name, which are looked for in all of it again.
  const long = turn(...Array.from({ length: 40 }, (_, n) => did(`c1.${String(n + 1)}`, 2 + n / 10, 'shell', { command: `DB_PASSWORD=Abc${String(n)}xyz pnpm test` }, { text: `${String(n)} passed` })));
  for (const [lines, about] of [[WHOLE, ABOUT], [long, ADA], [[], {}]] as const)
    for (const language of ['zh', 'en'] as const) {
      let rests = 0;
      const said = await exportInSlices(lines, '', language, about, async () => void (rests += 1), 0);
      expect(said).toBe(exportMarkdown(lines, '', language, about));
      expect(rests).toBeGreaterThanOrEqual(steps(said).length + (said.match(/^## (?:第 |Turn )/gm) ?? []).length);
    }
});

it('takes as long as the session is: eight times the turns, not sixty-four times the time', () => {
  // The same few keys however long it is: each text is looked through for all there are.
  const long = (turns: number): Line[] =>
    record(
      session({ project: '/Users/ada/shop' }),
      ...Array.from({ length: turns }, (_, i): Fact[] => [
        begins(i * 10 + 1, i + 1),
        says(i * 10 + 1, 'person', `Step ${String(i)}: look at the orders again.`),
        asks(i * 10 + 2, { asked: `main (large-${String(i % 3)})`, in: 900, cacheRead: 14_080, out: 200 }),
        ...did(`c${String(i + 1)}.1`, i * 10 + 3, 'shell', { command: `DB_PASSWORD=Abc${String(i % 5)}xyz pnpm test` }, { ok: i % 2 === 0, text: `/Users/ada/shop/src/orders.ts:${String(i)}\n${'one two three '.repeat(20)}\n(exit code 1)` }),
        says(i * 10 + 5, 'agent', 'Looked.'),
        ends(i * 10 + 6, i + 1),
      ]).flat(),
    );
  const took = (lines: readonly Line[]): number => Math.min(...[1, 2, 3].map(() => ((from) => (exportMarkdown(lines, '', 'zh', ADA), performance.now() - from))(performance.now())));
  const [short, more] = [long(25), long(200)];
  took(short);
  expect(took(more) / took(short)).toBeLessThan(30);
});
