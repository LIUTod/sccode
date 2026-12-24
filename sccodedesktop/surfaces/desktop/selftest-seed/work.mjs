// For the work area: a session of 400 turns (over 5,000 lines) to open and to stream into, and one whose last turn was
// cut off by the program's end, with a command of it still running then. Neutral words, made up.
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

export const LONG_SESSION = '20261101T080000Z-0400';
export const CUT_SESSION = '20261102T080000Z-0401';
const TURNS = 400;

const CODE = ['const fresh = await withTimeout(refresh(token), 5_000);', 'if (fresh === undefined) return retry(token);', 'return fresh.value;'];
const answerOf = (n) =>
  [
    `### 第 ${n} 項`,
    `刷新令牌的請求在 \`src/auth/session.ts\` 裡，**沒有設超時**；上游變慢時一直等待。這一輪改了第 ${n} 處，並補了測試。`,
    '- 刷新請求加 5 秒超時\n- 超時後重試一次\n- 仍失敗則返回 `401`',
    ...(n % 3 === 0 ? ['```ts\n' + CODE.join('\n') + '\n```'] : []),
    ...(n % 7 === 0 ? ['| 接口 | 調用 | P99 |\n|---|---:|---:|\n| `/api/login` | 12,480 | 4.2s |\n| `/api/refresh` | 8,902 | 5.1s |'] : []),
  ].join('\n\n');
const outputOf = (n) => Array.from({ length: n % 10 === 0 ? 120 : 8 }, (_, i) => ` ✓ test/case-${n}-${i}.test.ts (${(i * 7) % 40} tests) ${(i * 13) % 90}ms`).join('\n');

export default function seed({ home, project }) {
  const dir = join(home, 'sessions', LONG_SESSION);
  mkdirSync(join(dir, 'files'), { recursive: true });
  const lines = [];
  let clock = Date.parse('2026-11-01T08:00:00.000Z');
  const add = (fact, after = 400) => lines.push(JSON.stringify({ at: new Date((clock += after)).toISOString(), ...fact }));
  const { kind, ...head } = { kind: 'session', format: 1, id: LONG_SESSION, project, app: 'sccode', parent: null, from: null };
  add({ kind, ...head });
  for (let n = 1; n <= TURNS; n += 1) {
    // The model changed on the way, and back, near the end.
    if (n === 1 || n === TURNS - 1 || n === TURNS) add({ kind: 'set', what: 'model', to: n === TURNS - 1 ? 'quick (fast)' : 'main (large-2026)', by: 'person' });
    add({ kind: 'turn-start', n, after: n - 1, by: 'person' }, 20_000);
    add({ kind: 'said', who: 'person', text: n === 1 ? '長會話：四百輪' : `繼續第 ${n} 處：加超時，跑一遍測試。` });
    if (n === 1) add({ kind: 'shown', system: 'S', tools: [] });
    add({ kind: 'model', model: 'large-2026', in: 900, out: 60, cacheRead: 21_000, ms: 1800, firstMs: 640, finish: 'calls' });
    add({ kind: 'said', who: 'agent', parts: [{ type: 'text', text: `先看第 ${n} 處現在怎麼寫。` }], model: 'main (large-2026)' });
    const call = (k, tool, args, text, more = {}) => {
      const id = `c${n}.${k}`;
      add({ kind: 'call', id, tool, args });
      add({ kind: 'gate', call: id, allow: true, by: 'rule', rule: 'confined' }, 5);
      add({ kind: 'result', call: id, ok: true, text, ms: 120 + ((n * 37) % 900), ...more }, 600);
    };
    call(1, 'read', { path: join(project, 'src/auth/session.ts') }, Array.from({ length: 30 }, (_, i) => `${String(i + 1).padStart(6)}\t${CODE[i % 3]}`).join('\n'));
    call(2, 'shell', { command: `pnpm test case-${n}` }, outputOf(n));
    add({ kind: 'model', model: 'large-2026', in: 1200, out: 240, cacheRead: 22_000, ms: 5200, firstMs: 700, finish: 'end' });
    add({ kind: 'said', who: 'agent', parts: [{ type: 'text', text: answerOf(n) }], model: 'main (large-2026)' });
    add({ kind: 'turn-end', n, reason: 'done' });
  }
  writeFileSync(join(dir, 'records.jsonl'), `${lines.join('\n')}\n`);
  cutOff({ home, project });
}

function cutOff({ home, project }) {
  const dir = join(home, 'sessions', CUT_SESSION);
  mkdirSync(join(dir, 'files', 'jobs'), { recursive: true });
  const at = (s) => new Date(Date.parse('2026-11-02T08:00:00.000Z') + s * 1000).toISOString();
  const lines = [
    { kind: 'session', at: at(0), format: 1, id: CUT_SESSION, project, app: 'sccode', parent: null, from: null },
    { kind: 'set', at: at(0), what: 'permission', to: 'trust', by: 'person' },
    { kind: 'turn-start', at: at(1), n: 1, after: 0, by: 'person' },
    { kind: 'said', at: at(1), who: 'person', text: '中断：迁移数据库，然后重建索引，跑一遍测试。' },
    { kind: 'model', at: at(4), model: 'large-2026', in: 900, out: 60, ms: 1800, firstMs: 640, finish: 'calls' },
    { kind: 'said', at: at(4), who: 'agent', parts: [{ type: 'text', text: '先启动本地数据库，再运行迁移。' }], model: 'main (large-2026)' },
    { kind: 'call', at: at(4), id: 'c1.1', tool: 'shell', args: { command: 'pnpm db:serve', background: true } },
    { kind: 'gate', at: at(4), call: 'c1.1', allow: true, by: 'rule', rule: 'confined' },
    { kind: 'result', at: at(5), call: 'c1.1', ok: true, text: 'Running in the background as c1.1.', ms: 300 },
    { kind: 'model', at: at(8), model: 'large-2026', in: 1100, out: 80, ms: 1500, firstMs: 600, finish: 'calls' },
    { kind: 'call', at: at(8), id: 'c1.2', tool: 'shell', args: { command: 'pnpm db:migrate' } },
    { kind: 'call', at: at(8), id: 'c1.3', tool: 'shell', args: { command: 'pnpm db:index' } },
    { kind: 'gate', at: at(8), call: 'c1.2', allow: true, by: 'rule', rule: 'confined' },
  ];
  writeFileSync(join(dir, 'records.jsonl'), `${lines.map((line) => JSON.stringify(line)).join('\n')}\n`);
  writeFileSync(join(dir, 'files', 'jobs', 'c1.1.txt'), 'database ready on 5433\n');
  writeFileSync(join(dir, 'files', 'jobs', 'c1.1.json'), JSON.stringify({ id: 'c1.1', command: 'pnpm db:serve', began: at(4), started: at(4), wake: false, bytes: 23 }));
}
