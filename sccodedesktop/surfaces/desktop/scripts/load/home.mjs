// The home that is measured: twenty projects with three thousand sessions over half a year, one session of each kind
// that is hard to show, and a project with much changed in it and very many files. Made up, the same each time; nothing
// in it is anyone's.
import { spawnSync } from 'node:child_process';
import { mkdirSync, realpathSync, utimesSync, writeFileSync } from 'node:fs';
import { delimiter, join } from 'node:path';

import { longAnswer } from '../../../service/scripts/load.ts';
import { example } from '../../example.mjs';

const MINUTE = 60_000;
const HOUR = 60 * MINUTE;
const DAY = 24 * HOUR;
const CODE = ['const fresh = await withTimeout(refresh(token), 5_000);', 'if (fresh === undefined) return retry(token);', '// 上游变慢时不再一直等待', 'return fresh.value;'];
const THINGS = ['登录页', '导出任务', '列表接口', '构建脚本', '深色模式', '错误码', '缓存', '通知', '上传', '权限检查', '日志', '分页', '搜索', '支付回调', '图片压缩', '会话令牌', '限流', '数据迁移', '文档站', '测试框架'];
const DEEDS = ['排查超时', '补测试', '改为分批处理', '清理旧代码', '升级依赖', '统一写法', '修复偶发失败', '减少一次请求', '加上重试', '核对边界情况', '整理类型', '去掉重复逻辑', '补齐说明'];

/** Writes one session's record as the app does. */
function writer(home) {
  let made = 0;
  return ({ at, project, id = undefined, fill }) => {
    made += 1;
    const name = id ?? `${new Date(at).toISOString().replace(/[-:]|\.\d+/g, '')}-${made.toString(16).padStart(4, '0')}`;
    let clock = at;
    const lines = [];
    const add = (fact, after = 400) => lines.push(JSON.stringify({ kind: fact.kind, at: new Date((clock += after)).toISOString(), ...fact }));
    add({ kind: 'session', format: 1, id: name, project, app: 'sccode', parent: null, from: null }, 0);
    let calls = 0;
    let turn = 0;
    const does = {
      add,
      begin: (said) => {
        turn += 1;
        calls = 0;
        add({ kind: 'turn-start', n: turn, after: turn - 1, by: 'person' }, 20_000);
        add({ kind: 'said', who: 'person', text: said });
        if (turn === 1) add({ kind: 'shown', system: 'S', tools: [] });
      },
      asked: () => add({ kind: 'model', model: 'large-2026', in: 900, out: 160, cacheRead: 21_000, ms: 1800, firstMs: 640, finish: 'calls' }),
      says: (text) => add({ kind: 'said', who: 'agent', parts: [{ type: 'text', text }], model: 'main (large-2026)' }),
      step: (tool, args, text, more = {}) => {
        const call = `c${turn}.${(calls += 1)}`;
        add({ kind: 'call', id: call, tool, args });
        add({ kind: 'gate', call, allow: true, by: 'rule', rule: 'confined' }, 5);
        add({ kind: 'result', call, ok: true, text, ms: 120 + ((calls * 37) % 900), ...more }, 600);
      },
      end: () => add({ kind: 'turn-end', n: turn, reason: 'done' }),
    };
    fill(does);
    const folder = join(home, 'sessions', name);
    mkdirSync(join(folder, 'files'), { recursive: true });
    const record = join(folder, 'records.jsonl');
    writeFileSync(record, `${lines.join('\n')}\n`);
    utimesSync(record, new Date(clock), new Date(clock));
    return name;
  };
}

const read = (n) => Array.from({ length: 30 }, (_, k) => `${String(k + 1).padStart(6)}\t${CODE[(n + k) % CODE.length]}`).join('\n');
const printed = (n, lines) => Array.from({ length: lines }, (_, k) => ` ✓ test/case-${n}-${k}.test.ts (${(k * 7) % 40} tests) ${(k * 13) % 90}ms`).join('\n');

/** Lines changed in one file; files changed besides it; files in one folder. */
export const LINES = 30_000;
export const CHANGED = 400;
export const FILES = 50_000;
export const TURNS = 3000;

/** `sessions` and `projects`: how many. Gives `example`'s folders and, by what is hard about it, each hard session's id. */
export async function madeUp(root, { sessions = 3000, projects = 20 } = {}) {
  const made = await example(root);
  const project = realpathSync.native(made.project);
  // Where the system lets no one list processes, one that lists none: a terminal then does not say what runs in it, and prints as ever.
  if (process.platform !== 'win32' && spawnSync('ps').error !== undefined) {
    const programs = join(root, 'programs');
    mkdirSync(programs);
    writeFileSync(join(programs, 'ps'), '#!/bin/sh\n', { mode: 0o755 });
    made.env.PATH = `${programs}${delimiter}${process.env.PATH ?? ''}`;
  }
  const now = Date.now();
  const write = writer(made.home);

  const folders = [project, ...Array.from({ length: projects - 1 }, (_, n) => join(realpathSync.native(root), 'projects', `project-${String(n + 1).padStart(2, '0')}`))];
  for (const folder of folders) mkdirSync(folder, { recursive: true });
  const few = [];
  for (let n = 0; n < sessions; n += 1) {
    const thing = THINGS[n % THINGS.length];
    const turns = 1 + ((n * 7) % 9);
    few.push(write({
      at: now - 2 * DAY - n * 87 * MINUTE,
      project: folders[(n * 3) % folders.length],
      fill: (does) => {
        for (let k = 0; k < turns; k += 1) {
          does.begin(k === 0 ? `${thing}：${DEEDS[(n * 5) % DEEDS.length]}（第 ${n + 1} 件）` : `再看一遍${THINGS[(n + k) % THINGS.length]}的边界情况`);
          does.asked();
          does.step('read', { path: join(project, 'src/auth/session.ts') }, read(n + k));
          does.step('shell', { command: `pnpm test case-${n}` }, printed(n, 6 + (n % 20)));
          does.asked();
          does.says(`${thing}已处理：${DEEDS[(n + k) % DEEDS.length]}，共改动 ${1 + (n % 5)} 个文件，测试全部通过。\n\n- 超时改为 5 秒\n- 失败后重试一次`);
          does.end();
        }
      },
    }));
  }

  // One of each hard kind, the latest of all: they head the lists.
  const hard = (n) => now - HOUR - n * 5 * MINUTE;
  const turns = write({
    // Twenty hours of it, ended an hour ago. Every fifth turn's command printed 400 lines, the others 40.
    at: now - 21 * HOUR,
    project,
    fill: (does) => {
      for (let n = 1; n <= TURNS; n += 1) {
        does.begin(n === 1 ? '三千轮的会话' : `继续第 ${n} 处：加超时，跑一遍测试。`);
        does.asked();
        does.says(`先看第 ${n} 处现在怎么写。`);
        does.step('read', { path: join(project, 'src/auth/session.ts') }, read(n));
        does.step('shell', { command: `pnpm test case-${n}` }, printed(n, n % 5 === 0 ? 400 : 40));
        does.asked();
        does.says([`### 第 ${n} 项`, `刷新令牌的请求在 \`src/auth/session.ts\` 里，**没有设超时**。这一轮改了第 ${n} 处，并补了测试。`, '- 刷新请求加 5 秒超时\n- 超时后重试一次', ...(n % 3 === 0 ? ['```ts\n' + CODE.join('\n') + '\n```'] : []), ...(n % 7 === 0 ? ['| 接口 | 调用 | P99 |\n|---|---:|---:|\n| `/api/login` | 12,480 | 4.2s |'] : []), ...(n === TURNS ? ['末行：三千轮'] : [])].join('\n\n'));
        does.end();
      }
    },
  });
  const steps = write({
    at: hard(3),
    project,
    fill: (does) => {
      does.begin('一轮三百步的会话');
      for (let n = 1; n <= 300; n += 1) {
        does.asked();
        if (n % 25 === 0) does.says(`已处理 ${n} 处，继续。`);
        if (n % 3 === 0) does.step('shell', { command: `pnpm test case-${n}` }, printed(n, n % 30 === 0 ? 400 : 12));
        else does.step('read', { path: join(project, `src/part-${n}.ts`) }, read(n));
      }
      does.asked();
      does.says('末行：三百步');
      does.end();
    },
  });
  const answer = write({
    at: hard(2),
    project,
    fill: (does) => {
      does.begin('一条很长的回答');
      does.asked();
      does.says(`${longAnswer(200_000)}\n\n末行：长回答`);
      does.end();
    },
  });

  return { ...made, project, folders, few, hard: { turns, steps, answer } };
}

/** In the project: a folder of 50,000 files; and since the last commit a file of 30,000 lines changed in every one, and 400 others in a few. */
export function muchChanged({ project }) {
  const git = (...args) => spawnSync('git', ['-C', project, '-c', 'user.name=measure', '-c', 'user.email=measure@example.invalid', ...args], { stdio: 'ignore' });
  const line = (n, how) => `export const value${String(n).padStart(5, '0')} = ${how}(${n}, '第 ${n} 项');`;
  const text = (lines, how) => `${Array.from({ length: lines }, (_, n) => line(n, how(n))).join('\n')}\n`;
  const put = (how) => {
    writeFileSync(join(project, 'large.ts'), text(LINES, how));
    for (let n = 0; n < CHANGED; n += 1) {
      const folder = join(project, 'src', `area-${String(n % 25).padStart(2, '0')}`);
      mkdirSync(folder, { recursive: true });
      writeFileSync(join(folder, `part-${String(n).padStart(3, '0')}.ts`), text(80, (at) => (at % 20 === n % 20 ? how(at) : 'same')));
    }
  };
  const folder = join(project, 'entries');
  mkdirSync(folder);
  for (let n = 0; n < FILES; n += 1) writeFileSync(join(folder, `entry-${String(n).padStart(5, '0')}.txt`), '');
  put(() => 'before');
  git('add', '-A');
  git('commit', '--no-verify', '-m', 'before');
  put(() => 'after');
}
