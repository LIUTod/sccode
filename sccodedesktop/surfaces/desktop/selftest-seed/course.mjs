// For the course area: turns that are over, as they are read from the record. One of forty steps in many parts, some of
// which failed; a short one; one the person added words to; one that was stopped; and one of sixteen hundred steps.
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

export const COURSE_SESSION = '20261103T080000Z-0410';
export const HUGE_SESSION = '20261103T090000Z-0411';

function record({ home, project }, id, began) {
  const lines = [];
  let clock = Date.parse(began);
  let turn = 0;
  let calls = 0;
  const add = (fact, after = 300) => lines.push(JSON.stringify({ at: new Date((clock += after)).toISOString(), ...fact }));
  add({ kind: 'session', format: 1, id, project, app: 'sccode', parent: null, from: null });
  add({ kind: 'set', what: 'model', to: 'main (large-2026)', by: 'person' });
  const asked = (thinks) => add({ kind: 'model', model: 'large-2026', in: 900, out: 160, cacheRead: 21_000, ms: 3800, firstMs: 640, ...(thinks === undefined ? {} : { thinkMs: 2400 }), finish: 'calls' }, 3800);
  return {
    begin: (text) => {
      add({ kind: 'turn-start', n: (turn += 1), after: turn - 1, by: 'person' }, 60_000);
      add({ kind: 'said', who: 'person', text });
    },
    /** The model says `text`, if it says anything, and works on `steps`: tool, what it is given, what it gives back, and how long it takes. */
    part: (text, steps, thinks) => {
      asked(thinks);
      const parts = [...(thinks === undefined ? [] : [{ type: 'think', text: thinks }]), ...(text === '' ? [] : [{ type: 'text', text }])];
      if (parts.length > 0) add({ kind: 'said', who: 'agent', parts, model: 'main (large-2026)' });
      for (const [tool, args, out, ms = 400, ok = true] of steps) {
        calls += 1;
        const call = `c${turn}.${calls}`;
        add({ kind: 'call', id: call, tool, args: typeof args.path === 'string' ? { ...args, path: join(project, args.path) } : args }, 10);
        add({ kind: 'gate', call, allow: true, by: 'rule', rule: 'confined' }, 5);
        add({ kind: 'result', call, ok, text: out, ms, ...(ok && (tool === 'edit' || tool === 'write') ? { changed: [{ path: join(project, args.path), before: null, after: null }] } : {}) }, ms);
      }
    },
    /** The person said something while it worked. */
    joined: (text) => add({ kind: 'said', who: 'person', text, typedAt: new Date(clock).toISOString() }),
    end: (text, reason = 'done') => {
      if (text !== undefined) {
        add({ kind: 'model', model: 'large-2026', in: 1200, out: 240, cacheRead: 22_000, ms: 5200, firstMs: 700, finish: 'end' }, 5200);
        add({ kind: 'said', who: 'agent', parts: [{ type: 'text', text }], model: 'main (large-2026)' });
      }
      add({ kind: 'turn-end', n: turn, reason, ...(reason === 'stopped' ? { by: 'person' } : {}) });
    },
    write: () => {
      const dir = join(home, 'sessions', id);
      mkdirSync(join(dir, 'files'), { recursive: true });
      writeFileSync(join(dir, 'records.jsonl'), `${lines.join('\n')}\n`);
    },
  };
}

const read = (path, ms = 60) => ['read', { path }, '     1\texport const refresh = 1;\n', ms];
const run = (command, out = 'ok\n', ms = 1800, ok = true) => ['shell', { command }, out, ms, ok];
const edit = (path, before, after) => ['edit', { path, edits: [{ old: before, new: after }] }, '1 place changed', 40];

/** Longer than what is shown of a piece of code: what comes after its nineteenth line is closed. */
const SCRIPT = ['#!/usr/bin/env bash', 'set -euo pipefail', '', 'target=staging', 'keep=5', 'releases=/srv/app/releases', 'current=/srv/app/current', '', 'latest() {', '  ls -1t "$releases" | head -n "$1" | tail -n 1', '}', '', 'check() {', '  curl -fsS "https://$target.example.com/health" >/dev/null', '}', '', 'from=$(readlink "$current")', 'to=$(latest 2)', 'echo "from $from to $to"', 'ln -sfn "$releases/$to" "$current"', 'systemctl reload app', 'check || { ln -sfn "$from" "$current"; systemctl reload app; exit 1; }', 'ls -1t "$releases" | tail -n +$((keep + 1)) | xargs -r -I{} rm -r "$releases/{}"', 'echo "rolled back to $to"'];

function course(where) {
  const { begin, part, joined, end, write } = record(where, COURSE_SESSION, '2026-11-03T08:00:00.000Z');
  begin('登录偶尔超时，查明原因并修复，跑完测试后发布到预发环境');
  part('我先定位超时发生在哪一段：看登录接口的处理过程、刷新令牌的实现，以及最近一周的超时日志。', [read('src/auth/login.ts'), read('src/auth/refresh.ts'), read('src/http/client.ts'), run("rg -n 'timeout' src", 'src/http/client.ts:14\n', 320), run('tail -n 400 logs/login.log', '14:02:11 login timeout 30012ms\n', 180)], '日志里的超时都在三十秒，和网关的时限一样，所以慢在登录之后的刷新请求。');
  part('日志里的 312 次超时集中在同一个调用：`refresh()` 没有设置超时，上游变慢时整个登录跟着等待。先写一个能稳定复现的测试。', [['write', { path: 'test/refresh-timeout.test.ts', text: 'it("times out", () => {});\n' }, 'written', 60], run('pnpm vitest run test/refresh-timeout', ' FAIL  test/refresh-timeout.test.ts > times out\nError: Test timed out in 5000ms.\n\nExit code 1.', 8400, false)]);
  part('复现了。给刷新请求加上 5 秒的超时，超时后重试一次。', [edit('src/auth/refresh.ts', 'await call()', 'await withTimeout(call(), 5_000)'), edit('src/http/client.ts', 'retries: 0', 'retries: 1'), read('src/config/defaults.ts'), edit('src/config/defaults.ts', 'timeout: 0', 'timeout: 5_000')]);
  part('', [run('pnpm vitest run test/refresh-timeout', ' ✓ test/refresh-timeout.test.ts (3 tests)\n', 6200), run('pnpm tsc --noEmit', '', 9400)]);
  part('通过了。登录接口还有两处直接调用旧的客户端，一起改掉。', [run("rg -n 'legacyClient' src", 'src/auth/sso.ts:8\nsrc/auth/otp.ts:21\n', 200), read('src/auth/sso.ts'), read('src/auth/otp.ts'), edit('src/auth/sso.ts', 'legacyClient', 'client'), edit('src/auth/otp.ts', 'legacyClient', 'client'), run('pnpm tsc --noEmit', '', 9100)]);
  part('现在跑整套测试。', [run('pnpm test', ' FAIL  test/sso.test.ts > signs in\nAssertionError: expected 2 calls, got 1\n\nExit code 1.', 64_000, false)], '');
  part('`sso.test.ts` 里数的是重试前的调用次数，测试要跟着改。', [read('test/sso.test.ts'), edit('test/sso.test.ts', 'toBe(2)', 'toBe(1)'), run('pnpm vitest run test/sso', ' ✓ test/sso.test.ts (12 tests)\n', 5400), run('pnpm test', ' ✓ 214 tests\n', 62_000)]);
  part('全部通过。发布前看一眼改动。', [run('git diff --stat', ' 6 files changed, 41 insertions(+), 12 deletions(-)\n', 90), run('git diff src/auth', 'diff --git a/src/auth/refresh.ts b/src/auth/refresh.ts\n', 80), read('docs/release.md'), read('.github/workflows/deploy.yml')]);
  part('按发布说明先更新版本号和变更记录。', [edit('package.json', '"version": "2.4.0"', '"version": "2.4.1"'), read('CHANGELOG.md'), edit('CHANGELOG.md', '# Changelog', '# Changelog\n\n## 2.4.1'), run('git add -A && git commit -m "Refresh: time out after 5 s, retry once"', '[main 4be81a0]\n', 700)]);
  part('发布到预发环境，并看一遍登录是否正常。', [run('pnpm deploy:staging', 'deployed 2.4.1 to staging\n', 71_000), run('curl -s -o /dev/null -w "%{http_code} %{time_total}" https://staging.example.com/login', '200 0.412', 640), ['fetch', { url: 'https://staging.example.com/status' }, 'ok', 900]]);
  part('压测五分钟，确认慢的上游不再拖住登录。', [run('pnpm load --minutes 5 --slow-upstream', 'p99 5.4s, 0 timeouts\n', 118_000), run('tail -n 200 logs/staging.log', '', 160), run('git push', 'main -> main\n', 1900)]);
  end('登录超时修好了，已发布到预发环境（2.4.1）。\n\n原因是刷新令牌的请求**没有设置超时**：上游变慢时，登录会一直等到网关在 30 秒时断开。\n\n- 刷新请求加了 5 秒超时，超时后重试一次\n- `sso.ts` 和 `otp.ts` 改用同一个客户端，不再绕过超时\n- 新增 3 条测试，全部 214 条通过\n\n压测 5 分钟，慢的上游下 P99 为 5.4 秒，没有超时。');
  begin('版本号写在哪些地方？');
  part('', [run("rg -n '2\\.4\\.1' -g '!node_modules'", 'package.json:3\nCHANGELOG.md:3\n', 160), read('package.json'), read('docs/release.md')]);
  end('两处：`package.json` 和 `CHANGELOG.md`。发布脚本从前者读取。');
  begin('把发布说明补上回滚的步骤');
  part('先看现在的说明和部署脚本。', [read('docs/release.md'), read('scripts/deploy.sh'), run('git log --oneline -5', '4be81a0 Refresh\n', 60)]);
  joined('回滚只写预发环境的，线上由运维处理');
  part(`只写预发环境的部分，按脚本里的顺序：\n\n\`\`\`bash\n${SCRIPT.join('\n')}\n\`\`\``, [edit('docs/release.md', '## 发布', '## 发布\n\n## 回滚（预发环境）'), run('pnpm lint:docs', 'ok\n', 1300)]);
  end('补好了：`docs/release.md` 新增「回滚（预发环境）」一节，三步，和部署脚本的参数一致。');
  begin('顺便把依赖都升级到最新');
  part('先看有哪些可以升级。', [run('pnpm outdated', 'vitest 4.1.2 -> 4.1.4\n', 2400), read('package.json')]);
  part('有 9 个包可以升级，其中 2 个是主版本，要单独处理。先升级其余 7 个。', [run('pnpm update', 'done\n', 14_000), run('pnpm test', '', 21_000, false)]);
  end(undefined, 'stopped');
  begin('不升级了，恢复原来的依赖');
  part('', [run('git checkout package.json pnpm-lock.yaml', '', 80), run('pnpm install', 'done\n', 5200)]);
  end('已恢复，依赖和升级前一致。');
  write();
}

function huge(where) {
  const { begin, part, end, write } = record(where, HUGE_SESSION, '2026-11-03T09:00:00.000Z');
  begin('把整个仓库的接口都换成新的客户端');
  for (let n = 1; n <= 400; n += 1) part(`第 ${n} 组：先看 \`src/api/route-${n}.ts\` 怎么调用，再改成新的客户端，跑它自己的测试。`, [read(`src/api/route-${n}.ts`), read(`test/api/route-${n}.test.ts`), edit(`src/api/route-${n}.ts`, 'legacy', 'client'), run(`pnpm vitest run test/api/route-${n}`, n % 37 === 0 ? 'FAIL\n\nExit code 1.' : 'ok\n', 1800, n % 37 !== 0)]);
  end('400 个接口都换好了，测试全部通过。');
  write();
}

export default function seed(where) {
  course(where);
  huge(where);
}
