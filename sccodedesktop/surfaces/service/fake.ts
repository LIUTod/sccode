/**
 * A model that answers from a script, for trying the face without a model service (`SCCODE_FAKE_MODEL=1`). It looks
 * around once (a command, or a question to the person when asked to ask), then writes its answer a few characters at
 * a time, as a real service streams; it stops when stopped. Nothing it says is real.
 */

import type { HostSetup } from '@sccode/session';
import { handoffRequest } from '@sccode/session/handoff';

import { SCRIPTS } from './scripts/index.ts';
import type { ScriptKit } from './scripts/kit.ts';
import { down, tried } from './scripts/settings.ts';

type Connect = NonNullable<HostSetup['connect']>;
type Model = ReturnType<Connect>['model'];
type Ask = Model['ask'];
type Request = Parameters<Ask>[0];
type Outcome = Awaited<ReturnType<Ask>>;

const wait = (ms: number, signal: AbortSignal): Promise<void> =>
  new Promise((done) => {
    const timer = setTimeout(done, ms);
    signal.addEventListener('abort', () => (clearTimeout(timer), done()), { once: true });
  });

const wordsIn = (message: Request['messages'][number]): string => (message.role === 'user' ? message.parts.flatMap((part) => (part.type === 'text' ? [part.text] : [])).join('\n') : '');

/**
 * Told beside the work (`session/session.ts`, `beforeAsking`): what has changed since, earlier sessions that speak of the
 * same thing, what is left of a budget. It stands right after the words or the results it comes with, at any question
 * from the first on, whenever it is known; what the program says by itself, such as a goal's next turn, follows an answer.
 */
const beside = ({ messages }: Request, at: number): boolean => {
  const message = messages[at];
  return message?.role === 'user' && message.who === 'app' && at > 0 && messages[at - 1]!.role !== 'assistant' && handoffRequest(wordsIn(message)) === undefined;
};

/** What is answered: the last thing said, not what is told beside it. */
const lastSaid = (request: Request): number => request.messages.findLastIndex((message, at) => message.role === 'user' && !beside(request, at));

/** Whether results came since: then the next thing is the answer. */
const hasResults = (request: Request): boolean => request.messages.findLast((_, at) => !beside(request, at))?.role === 'tool';

const textOf = (request: Request): string => {
  const last = request.messages[lastSaid(request)];
  return last === undefined ? '' : wordsIn(last);
};

const ANSWER =
  '开发用假模型的回复。实际使用时，模型在此读取代码、修改文件、运行测试；过程折叠在上方一行，展开可查看每一步。\n\n' +
  '回复按段显示，运行中可补充说明或停止。示例代码：\n\n```ts\nexport const total = (items: number[]): number => items.reduce((sum, n) => sum + n, 0);\n```\n';

/** For the window's self-test (`surfaces/desktop/selftest.mjs`): every kind of thing an answer can hold, once. */
const EVERYTHING = [
  '## 自检：回答里的每一种内容',
  '刷新令牌的请求**没有设超时**，上游变慢时会*一直等下去*；原来的写法 ~~直接 await~~ 改为 `withTimeout`，说明见 [超时设置](https://docs.example.com/timeout)。',
  '- 刷新请求加 5 秒超时\n  - 超时值读 `config.refreshTimeoutMs`\n- 超时后重试一次\n\n1. 先跑 `pnpm test auth`\n2. 再跑完整的测试\n\n- [x] 加超时\n- [ ] 补一个超时的测试',
  '> [!WARNING]\n> 改了超时后，旧的会话令牌会在下次请求时失效。',
  '| 接口 | 调用 | P99 | 超时 |\n|---|---:|---:|---:|\n| `/api/login` | 12,480 | 4.2s | 31 |\n| `/api/refresh` | 8,902 | 5.1s | 57 |',
  '```ts\n' + Array.from({ length: 26 }, (_, i) => `const step${String(i + 1)} = await check(${String(i + 1)});`).join('\n') + '\n```',
  '```diff\n-  const fresh = await refresh(token);\n+  const fresh = await withTimeout(refresh(token), ms);\n```',
  '等待时间按 $t = t_0 + N / v$ 估：\n\n$$\nt_{总} = t_{首字} + \\frac{N_{输出}}{v}\n$$',
  '```mermaid\nflowchart TD\n  A[请求接口] --> B{令牌过期？}\n  B -- 否 --> C[返回数据]\n  B -- 是 --> D[刷新令牌]\n  D --> E{刷新成功？}\n  E -- 是 --> F[重试原请求]\n  E -- 否 --> G[返回 401]\n```',
].join('\n\n');

/** What the fake model thinks before the self-test's answer. */
const THOUGHT = '先看要求：每一种内容都写一遍。\n标题、列表、任务、提示块、表格、长代码、diff、公式、流程图。\n按这个顺序写，流程图放在最后。';

const ask: Ask = async (request, signal, live, waiting) => {
  const started = Date.now();
  // What a service with a prompt cache reports: all but the newest messages read from the cache.
  const read = 3200 + request.messages.length * 420;
  const fresh = 380;
  const cost = (out: number, first?: number) => ({ in: fresh, cacheRead: read - fresh, out, ms: Date.now() - started, ...(first === undefined ? {} : { firstMs: first }) });
  // An area's own script, when it knows the request.
  const last = lastSaid(request);
  const kit: ScriptKit = {
    signal,
    live,
    wait: (ms) => wait(ms, signal),
    ...(waiting === undefined ? {} : { waiting }),
    last: textOf(request),
    step: request.messages.slice(last + 1).filter((message) => message.role === 'assistant').length,
    cost,
    async say(text) {
      const first = Date.now() - started;
      let said = '';
      for (const piece of text.match(/.{1,8}/gsu) ?? []) {
        if (signal.aborted) return { said: said === '' ? [] : [{ type: 'text', text: said }], calls: [], cost: cost(said.length, first), finish: 'stopped' };
        said += piece;
        live({ kind: 'delta', part: { type: 'text', text: piece } });
        await wait(24, signal);
      }
      return { said: [{ type: 'text', text: said }], calls: [], cost: cost(said.length, first), finish: 'end' };
    },
    call: (calls, words) => ({ said: words === undefined ? [] : [{ type: 'text', text: words }], calls: calls.map((one) => ({ ...one })), cost: cost(40, 300), finish: 'calls' }),
  };
  for (const script of SCRIPTS) {
    const outcome = script(request, kit);
    if (outcome !== undefined) return outcome;
  }
  // Asked for a handoff: one, written as a model would, streamed.
  if (handoffRequest(textOf(request)) !== undefined) {
    const handoff = '## 交接摘要\n\n- 任务：查看项目，回复中包含每一种内容。\n- 已完成：列出项目文件（`ls -la`），完成回复。\n- 待办：无。';
    for (const piece of handoff.match(/.{1,12}/gsu) ?? []) {
      if (signal.aborted) return { said: [], calls: [], cost: cost(0), finish: 'stopped' } satisfies Outcome;
      live({ kind: 'delta', part: { type: 'text', text: piece } });
      await wait(40, signal);
    }
    return { said: [{ type: 'text', text: handoff }], calls: [], cost: cost(80, 300), finish: 'end' } satisfies Outcome;
  }
  // A member's work: a step, then its answer.
  const first = request.messages[0];
  if (first?.role === 'user' && first.who === 'lead') {
    await wait(900, signal);
    if (signal.aborted) return { said: [], calls: [], cost: cost(0), finish: 'stopped' } satisfies Outcome;
    const steps = request.messages.filter((message) => message.role === 'tool').length;
    const told = request.messages.filter((message) => message.role === 'user' && message.who !== 'app').length;
    if (steps < told) return { said: [], calls: [{ tool: 'shell', args: { command: 'mkdir -p out && git status --short' } }], cost: cost(30, 300), finish: 'calls' } satisfies Outcome;
    return { said: [{ type: 'text', text: '已核对，没有需要修改的地方。' }], calls: [], cost: cost(24, 300), finish: 'end' } satisfies Outcome;
  }
  // Asked to work through a list: it is given, moved on step by step, and finished.
  if (/work through a list|按清单/i.test(textOf(request))) {
    const from = request.messages.findLastIndex((message) => message.role === 'user' && message.who === 'person');
    const step = request.messages.slice(from).filter((message) => message.role === 'assistant').length;
    const items = ['读取超时的配置', '给刷新请求加超时', '补一个超时的测试', '跑完整的测试'];
    await wait(1800, signal);
    if (signal.aborted) return { said: [], calls: [], cost: cost(0), finish: 'stopped' } satisfies Outcome;
    if (step <= items.length) {
      const list = items.map((text, n) => ({ text, state: n < step ? 'done' : n === step ? 'doing' : 'todo' }));
      return { said: [], calls: [{ tool: 'todo', args: { items: list } }], cost: cost(40, 300), finish: 'calls' } satisfies Outcome;
    }
    return { said: [{ type: 'text', text: '四项都已完成。' }], calls: [], cost: cost(20, 300), finish: 'end' } satisfies Outcome;
  }
  // Asked to split the work: two members at the same time, then a word on what they found.
  if (/split the work|分头/i.test(textOf(request)) && !hasResults(request)) {
    await wait(400, signal);
    return {
      said: [{ type: 'text', text: '拆成两件，同时进行。' }],
      calls: [
        { tool: 'member', args: { name: 'api', task: '核对接口的超时设置。' } },
        { tool: 'member', args: { name: 'docs', task: '核对文档里的说明。' } },
      ],
      cost: cost(60, 300),
      finish: 'calls',
    } satisfies Outcome;
  }
  // After its look around: the answer, streamed.
  if (hasResults(request)) {
    await wait(650, signal);
    const first = Date.now() - started;
    let said = '';
    const answer = /自检|self-test/i.test(textOf(request)) ? EVERYTHING : ANSWER;
    // The self-test's answer is thought about first, so the thinking row can be seen moving.
    let thought = '';
    if (answer === EVERYTHING) {
      for (const piece of THOUGHT.match(/.{1,6}/gsu) ?? []) {
        if (signal.aborted) break;
        thought += piece;
        live({ kind: 'delta', part: { type: 'think', text: piece } });
        await wait(160, signal);
      }
    }
    const thoughtMs = Date.now() - started - first;
    // The long answer comes in larger pieces, so the self-test does not wait on it.
    for (const piece of answer.match(answer === ANSWER ? /.{1,3}/gsu : /.{1,24}/gsu) ?? []) {
      if (signal.aborted) return { said: said === '' ? [] : [{ type: 'text', text: said }], calls: [], cost: cost(said.length, first), finish: 'stopped' } satisfies Outcome;
      said += piece;
      live({ kind: 'delta', part: { type: 'text', text: piece } });
      await wait(28, signal);
    }
    return { said: [...(thought === '' ? [] : [{ type: 'think' as const, text: thought }]), { type: 'text', text: said }], calls: [], cost: { ...cost(Math.round(said.length * 1.1), first), ...(thought === '' ? {} : { thinkMs: thoughtMs }) }, finish: 'end' } satisfies Outcome;
  }
  await wait(500, signal);
  if (signal.aborted) return { said: [], calls: [], cost: cost(0), finish: 'stopped' } satisfies Outcome;
  const asking = /问我|问一下|ask/i.test(textOf(request));
  return {
    said: [{ type: 'text', text: asking ? '执行前需要确认一项。' : '列出项目文件。' }],
    calls: [asking ? { tool: 'ask', args: { question: '要先跑一遍测试吗？', options: ['先跑一遍测试', '直接改，不跑测试'] } } : { tool: 'shell', args: { command: 'mkdir -p out && ls -la' } }],
    cost: cost(48, Date.now() - started - 30),
    finish: 'calls',
  } satisfies Outcome;
};

/** What the model side says of a question to a model that takes no pictures (`model/pictures.ts`). */
const without = (outcome: Outcome, request: Request): Outcome => {
  const unseen = request.messages.flatMap((message) => message.parts.flatMap((part) => (part.type === 'image' ? [{ path: part.path, why: 'model' as const }] : [])));
  return unseen.length === 0 || 'failure' in outcome ? outcome : { ...outcome, cost: { ...outcome.cost, unseen } };
};

/** With how hard it was asked to think, as the model side says it (`model/connect.ts`). */
const atLevel = (outcome: Outcome, thinking: unknown): Outcome => (typeof thinking !== 'string' || outcome.cost === undefined ? outcome : { ...outcome, cost: { ...outcome.cost, thinking } });

/** A test of a connection (设置 → 模型) is answered by what the connection is; everything else by the scripts above. */
export const fakeConnect: Connect = (_name, settings) => ({
  model: {
    ask: async (request, signal, live, waiting) =>
      tried(settings, request, { wait: (ms) => wait(ms, signal), cost: (out, firstMs) => ({ in: 20, cacheRead: 0, out, ms: (firstMs ?? 0) + 80, ...(firstMs === undefined ? {} : { firstMs }) }) }) ??
      down(settings, { wait: (ms) => wait(ms, signal), live, signal }) ??
      atLevel(settings.pictures === false ? without(await ask(request, signal, live, waiting), request) : await ask(request, signal, live, waiting), settings.thinking),
  },
  window: settings.window ?? 128_000,
});
