// For the directory of a session (`spine.tsx`): four hundred turns of several days, as they come: long and short words, words
// alone, steps, files changed, one that failed, some the program began; and short sessions with long answers: of three
// turns, of six, and of six after one taken back, which a line says before any of them, with one among them in which the
// program only noted something, which the conversation does not show. Neutral words, made up.
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

const SESSIONS = [
  { id: '20261103T010000Z-0410', turns: 400, long: 1 },
  { id: '20261103T020000Z-0411', turns: 6, long: 40 },
  { id: '20261103T030000Z-0412', turns: 3, long: 40 },
  { id: '20261103T040000Z-0413', turns: 8, long: 40, undone: true, noted: 5 },
];
const MINUTE = 60_000;

/** What is said, and what comes of it: words alone, steps, or files changed too. */
const SAID = [
  ['登录页在旧版浏览器里白屏，找到原因修好，补上测试。', 'did'],
  ['请求工具那处也一起改掉。', 'did'],
  ['局域网地址打开再试一次。', 'ran'],
  ['把这次的原因写进更新说明。', 'did'],
  ['发布前还差什么？', 'said'],
  ['版本号改成 0.4.0。', 'did'],
  ['构建一份给我看大小。', 'ran'],
  ['比上一版大了 80 KB，哪里来的？', 'ran'],
  ['把日期库换成按需引入，再比较一次两个构建的大小，列出每个文件差多少，超过 5 KB 的逐个说明原因。', 'did'],
  ['Check why `pnpm test` takes twice as long on the build machine', 'ran'],
  ['好', 'said'],
  ['类型检查报错了。', 'did'],
];

export default function seed(given) {
  for (const session of SESSIONS) write(given, session);
}

function write({ home, project }, { id: name, turns, long, undone = false, noted = 0 }) {
  const dir = join(home, 'sessions', name);
  mkdirSync(join(dir, 'files'), { recursive: true });
  const lines = [];
  let clock = Date.parse('2026-11-03T01:00:00.000Z');
  const add = (fact, after = 400) => lines.push(JSON.stringify({ at: new Date((clock += after)).toISOString(), ...fact }));
  const { kind, ...head } = { kind: 'session', format: 1, id: name, project, app: 'sccode', parent: null, from: null };
  add({ kind, ...head });
  add({ kind: 'set', what: 'model', to: 'main (large-2026)', by: 'person' });
  for (let n = 1; n <= turns; n += 1) {
    const [words, came] = SAID[(n - 1) % SAID.length];
    // The person was away before some of them.
    const program = n % 90 === 0;
    if (n === noted) {
      add({ kind: 'turn-start', n, after: n - 1, by: 'app' });
      add({ kind: 'said', who: 'app', text: 'The person made a session of its own of this: it goes on as any session does, and what you may do is as they set it here.' });
      add({ kind: 'turn-end', n, reason: 'done' });
      continue;
    }
    add({ kind: 'turn-start', n, after: undone && n === 2 ? 0 : n - 1, by: program ? 'app' : 'person' }, n % 23 === 0 ? 190 * MINUTE : 2 * MINUTE);
    add({ kind: 'said', who: program ? 'app' : 'person', text: program ? `sccode stopped at ${new Date(clock - 5 * MINUTE).toISOString()} and started again at ${new Date(clock).toISOString()}; turn ${n - 1} did not finish. No one is watching this run.` : words });
    add({ kind: 'model', model: 'large-2026', in: 900, out: 60, cacheRead: 21_000, ms: 1800, firstMs: 640, finish: 'calls' });
    const call = (k, tool, args, more = {}) => {
      const id = `c${n}.${k}`;
      add({ kind: 'call', id, tool, args });
      add({ kind: 'gate', call: id, allow: true, by: 'rule', rule: 'confined' }, 5);
      add({ kind: 'result', call: id, ok: true, text: 'ok', ms: 240, ...more }, 20_000);
    };
    if (came !== 'said') call(1, 'shell', { command: 'pnpm test' });
    if (came === 'did') for (let k = 0; k <= n % 3; k += 1) call(2 + k, 'edit', { path: join(project, `src/part-${k}.ts`), old_string: 'a', new_string: 'b' }, { changed: [{ path: join(project, `src/part-${k}.ts`) }] });
    const failed = n === 382;
    if (!failed) add({ kind: 'said', who: 'agent', parts: [{ type: 'text', text: `第 ${n} 项已处理。${'相关的测试已运行，全部通过。'.repeat(1 + (n % 5))}`.concat(long === 1 ? '' : '\n\n相关的测试已运行，全部通过。'.repeat(long)) }], model: 'main (large-2026)' });
    add({ kind: 'turn-end', n, reason: failed ? 'failed' : 'done', ...(failed ? { error: 'The model service answered 500.' } : {}) });
    if (undone && n === 1) add({ kind: 'undo', to: 0, by: 'person' });
  }
  writeFileSync(join(dir, 'records.jsonl'), `${lines.join('\n')}\n`);
}
