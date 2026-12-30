/**
 * The fake model's part in measuring the app under load (`surfaces/desktop/scripts/load.mjs`): it does as much as it is
 * asked to, at the pace of a real service or many times faster. And what the service itself uses, told when asked for:
 * it is no child of the script's, and nothing outside can look into it on every system.
 */

import { existsSync, renameSync, watch, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { setFlagsFromString } from 'node:v8';
import { runInNewContext } from 'node:vm';

import { handoffRequest } from '@sccode/session/handoff';

import type { Asked, Script, ScriptKit } from './kit.ts';

const PARAGRAPH = '刷新令牌的请求在 `src/auth/session.ts` 里，**没有设超时**；上游变慢时会一直等待，改为先等 5 秒，再重试一次。\n\n- 超时后重试一次\n- 仍失败则返回 `401`\n\n```ts\nconst fresh = await withTimeout(refresh(token), 5_000);\nif (fresh === undefined) return retry(token);\nreturn fresh.value;\n```\n\n';
const CODE = ['const fresh = await withTimeout(refresh(token), 5_000);', 'if (fresh === undefined) return retry(token);', '// 上游变慢时不再一直等待', 'return fresh.value;'];

/** Markdown of about `size` characters: headings, words, lists, code, tables, as an answer that goes on and on. */
export function longAnswer(size: number): string {
  const parts: string[] = [];
  let length = 0;
  for (let n = 1; length < size; n += 1) {
    const part = [
      `### 第 ${String(n)} 节`,
      `刷新令牌的请求在 \`src/auth/session.ts\` 里，**没有设超时**；上游变慢时会一直等待，第 ${String(n)} 处的写法和前面一样，改为先等 5 秒，再重试一次。The request in part ${String(n)} waits for the upstream service, so a slow one holds the whole queue.`,
      ...(n % 2 === 0 ? ['- 刷新请求加 5 秒超时\n- 超时后重试一次\n- 仍失败则返回 `401`'] : []),
      ...(n % 4 === 0 ? [`\`\`\`ts\n${Array.from({ length: 14 }, (_, k) => CODE[(n + k) % CODE.length]).join('\n')}\n\`\`\``] : []),
      ...(n % 9 === 0 ? [`| 接口 | 调用 | P99 |\n|---|---:|---:|\n${Array.from({ length: 6 }, (_, k) => `| \`/api/part-${String(n)}-${String(k)}\` | ${String(1200 + n * k)} | ${String((n + k) / 10)}s |`).join('\n')}`] : []),
    ].join('\n\n');
    parts.push(part);
    length += part.length + 2;
  }
  return parts.join('\n\n');
}

/** Words let out at so many characters a second, in the pieces a service sends them in. */
async function stream(text: string, pace: number, kit: ScriptKit): ReturnType<ScriptKit['say']> {
  const began = performance.now();
  let out = 0;
  while (out < text.length && !kit.signal.aborted) {
    const to = Math.min(text.length, Math.max(out + 1, Math.floor(((performance.now() - began) / 1000) * pace)));
    kit.live({ kind: 'delta', part: { type: 'text', text: text.slice(out, to) } });
    out = to;
    await kit.wait(Math.max(4, (1000 / pace) * 4));
  }
  return { said: [{ type: 'text', text: text.slice(0, out) }], calls: [], cost: kit.cost(out), finish: kit.signal.aborted ? 'stopped' : 'end' };
}

/** What it was asked for, whatever the app has said to it since; told again after a handoff, the app's words around it. */
const ASKED = /^load: (\w+)(?: (\d+))?(?: (\d+))?/m;
const wordsIn = (message: Asked['messages'][number]): string => (message.role === 'user' ? message.parts.flatMap((part) => (part.type === 'text' ? [part.text] : [])).join('\n') : '');

export const script: Script = (request, kit) => {
  const asked = request.messages.findLastIndex((message) => ASKED.test(wordsIn(message)));
  if (asked < 0 || handoffRequest(kit.last) !== undefined) return undefined;
  const [, what, first, second] = ASKED.exec(wordsIn(request.messages[asked]!)) ?? [];
  const n = Number(first ?? 1);
  /** Its answers since: which step this is. */
  const step = request.messages.slice(asked + 1).filter((message) => message.role === 'assistant').length;
  // An answer of so many thousand characters, so many of them a second.
  if (what === 'answer') return stream(`${longAnswer(n * 1000)}\n\n末行：流完`, Number(second ?? 330), kit);
  // So many members that no step waits for, each at work a while; the lead goes on writing meanwhile.
  if (what === 'lead') {
    if (step > 0) return stream(longAnswer(60_000), 330, kit);
    return Promise.resolve(kit.call(Array.from({ length: n }, () => ({ tool: 'member', args: { task: 'load: work 400', wait: false } })), '分头进行。'));
  }
  // Two steps, then an answer longer than any view.
  if (what === 'steps') return step < 2 ? Promise.resolve(kit.call([{ tool: 'read', args: { path: 'README.md' } }], '先看现在怎么写。')) : stream(longAnswer(n * 1000), Number(second ?? 330), kit);
  // So many steps, a few words before each.
  if (what === 'work') {
    if (step >= n) return kit.say(PARAGRAPH.repeat(4));
    return stream(`第 ${String(step + 1)} 步：${PARAGRAPH}`, 330, kit).then((said) => (kit.signal.aborted ? said : { ...said, calls: [{ tool: 'shell', args: { command: `echo step ${String(step)}` } }], finish: 'calls' }));
  }
  // An answer at once to a question that read so many tokens, so many of them from the cache.
  if (what === 'read') return Promise.resolve({ said: [{ type: 'text', text: '已核对。' }], calls: [], cost: { ...kit.cost(24, 300), in: n - Number(second ?? 0), cacheRead: Number(second ?? 0) }, finish: 'end' });
  // A turn that is over at once: a few steps, their words, an answer.
  if (what === 'turn') return Promise.resolve(step < 3 ? kit.call([{ tool: 'read', args: { path: 'README.md' } }], '先看现在怎么写。') : { said: [{ type: 'text', text: `已处理第 ${String(n)} 处：\n\n${PARAGRAPH.repeat(3)}` }], calls: [], cost: { in: 380, out: 100, cacheRead: 4000, ms: 60, firstMs: 20 }, finish: 'end' });
  return undefined;
};

/** `ask` written into this folder is answered in `told` beside it: memory (what is not used let go first), processor time, what is open. */
const folder = process.env['SCCODE_LOAD'];
if (folder !== undefined && existsSync(folder)) {
  setFlagsFromString('--expose-gc');
  const collect = runInNewContext('gc') as () => void;
  watch(folder, (_event, name) => {
    if (name === 'leave' && existsSync(join(folder, name))) process.kill(process.pid, 'SIGTERM');
    if (name !== 'ask') return;
    collect();
    const { rss, heapUsed, external } = process.memoryUsage();
    const { user, system } = process.cpuUsage();
    const open: Record<string, number> = {};
    for (const kind of process.getActiveResourcesInfo()) open[kind] = (open[kind] ?? 0) + 1;
    writeFileSync(join(folder, 'telling'), JSON.stringify({ pid: process.pid, megabytes: rss / 1048576, heap: heapUsed / 1048576, outside: external / 1048576, seconds: (user + system) / 1e6, open }));
    renameSync(join(folder, 'telling'), join(folder, 'told'));
  });
}
