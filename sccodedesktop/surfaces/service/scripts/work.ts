/** The fake model's part of one area: steps as they run, background commands, failures and retries. */

import { handoffRequest } from '@sccode/session/handoff';

import type { Outcome, Script, ScriptKit } from './kit.ts';

/** A long answer of about `length` characters: prose, lists, code, tables, one diagram, in the order a review reads. */
export function longAnswer(length: number): string {
  const parts: string[] = [];
  let size = 0;
  const add = (text: string): void => {
    parts.push(text);
    size += text.length + 2;
  };
  for (let n = 1; size < length; n += 1) {
    add(`## 第 ${String(n)} 部分`);
    add(`刷新令牌的请求在 \`src/auth/session-${String(n)}.ts\` 里，**没有设超时**；上游变慢时一直等待，登录接口随之卡住，直到网关在 30 秒时断开连接。这一部分改动 *${String(n)}* 处，说明见 [超时设置](https://docs.example.com/timeout/${String(n)})。`);
    add(Array.from({ length: 14 }, (_, i) => `- 第 ${String(i + 1)} 项：\`refresh${String(i)}()\` 加 ${String(i + 2)} 秒超时，超时后**重试一次**`).join('\n'));
    add(`\`\`\`ts\n${Array.from({ length: 34 }, (_, i) => `export const step${String(i)} = async (token: string): Promise<number> => (await withTimeout(refresh(token), ${String(i * 100)})) ?? ${String(i)};`).join('\n')}\n\`\`\``);
    add(['| 接口 | 调用 | P50 | P99 | 超时 |', '|---|---:|---:|---:|---:|', ...Array.from({ length: 22 }, (_, i) => `| \`/api/v${String(n)}/route-${String(i)}\` | ${String(12_480 - i * 311)} | ${String(20 + i)} ms | ${String(400 + i * 17)} ms | ${String(i % 9)} |`)].join('\n'));
    if (n === 2) add('```mermaid\nflowchart TD\n  A[请求接口] --> B{令牌过期？}\n  B -- 否 --> C[返回数据]\n  B -- 是 --> D[刷新令牌]\n  D --> E{刷新成功？}\n  E -- 是 --> F[重试原请求]\n  E -- 否 --> G[返回 401]\n```');
    add('结论：三处请求都加上超时，重试只做一次，避免叠加等待。前端收到 `401` 后重新登录。');
  }
  return parts.join('\n\n').slice(0, length);
}

/** Streams a text in pieces of `size` characters, one every `ms`. */
async function stream(kit: ScriptKit, text: string, size: number, ms: number): Promise<Outcome> {
  let said = '';
  while (said.length < text.length && !kit.signal.aborted) {
    const piece = text.slice(said.length, said.length + size);
    said += piece;
    kit.live({ kind: 'delta', part: { type: 'text', text: piece } });
    await kit.wait(ms);
  }
  return { said: [{ type: 'text', text: said }], calls: [], cost: { in: 380, cacheRead: 21_000, out: Math.round(said.length / 2), ms: 1000 + said.length, firstMs: 200 }, finish: kit.signal.aborted ? 'stopped' : 'end' };
}

/** A step as a model that thinks makes it: it thinks for a while, then writes the call, a long one line by line. */
async function thoughtOut(kit: ScriptKit, thought: string, call: { readonly tool: string; readonly args: { readonly path?: string } & Record<string, unknown> }, lines: number): Promise<Outcome> {
  const began = Date.now();
  for (const piece of thought.match(/.{1,3}/gsu) ?? []) {
    kit.live({ kind: 'delta', part: { type: 'think', text: piece } });
    await kit.wait(140);
  }
  const thinkMs = Date.now() - began;
  for (let line = 1; line <= lines; line += 4) {
    kit.live({ kind: 'writing', tool: call.tool, lines: line, ...(call.args.path === undefined ? {} : { path: call.args.path }) });
    await kit.wait(60);
  }
  if (kit.signal.aborted) return { said: [], calls: [], cost: kit.cost(0), finish: 'stopped' };
  return { said: [{ type: 'think', text: thought }], calls: [call], cost: { ...kit.cost(400, 300), thinkMs }, finish: 'calls' };
}

/** A thought before each update of the to-do list, which the conversation does not show; and one before the words. */
const LISTED = ['先列出三件事：读接口、改重试、补测试。', '接口读过了，把第一项划掉，接着改重试。', '重试改好了，还差一条测试。'];
const listed = (done: number): { readonly tool: string; readonly args: { readonly items: readonly unknown[] } } => ({ tool: 'todo', args: { items: ['读接口', '改重试', '补测试'].map((text, n) => ({ text, state: n < done ? 'done' : n === done ? 'doing' : 'todo' })) } });

const LONG_FILE = Array.from({ length: 160 }, (_, i) => `export const step${String(i)} = ${String(i)};`).join('\n') + '\n';

/** Prints a line a second, as a test run does; `lines` of them. */
const slowly = (lines: number, what: string): string => `i=1; while [ $i -le ${String(lines)} ]; do printf '\\033[32m✓\\033[0m ${what} %s\\n' $i; i=$((i+1)); sleep 1; done`;

/** A step of each kind, one call or a few at a time; then a word on them. */
const STEPS: readonly (readonly { readonly tool: string; readonly args: unknown }[])[] = [
  [
    { tool: 'shell', args: { command: "printf '\\033[1mRUN\\033[0m  auth\\n\\033[32m ✓\\033[0m refresh.test.ts (4)\\n\\033[33m ↓\\033[0m session.test.ts (1 skipped)\\n'" } },
    { tool: 'read', args: { path: 'README.md' } },
  ],
  [{ tool: 'write', args: { path: 'src/timeout.ts', content: Array.from({ length: 9 }, (_, i) => `export const step${String(i)} = ${String(i)};`).join('\n') + '\n' } }],
  [{ tool: 'edit', args: { path: 'src/timeout.ts', old_string: 'export const step3 = 3;', new_string: 'export const step3 = 30;\nexport const limit = 5_000;' } }],
  [{ tool: 'shell', args: { command: 'i=1; while [ $i -le 400 ]; do echo "line $i of the build log"; i=$((i+1)); done' } }],
  [{ tool: 'read', args: { path: 'screen.png' } }],
  [{ tool: 'shell', args: { command: "printf '\\033[31mFAIL\\033[0m  auth/refresh.test.ts > waits at most 5 s\\nError: expected 5000, got 30000\\n    at refresh.test.ts:12:9\\n'; exit 1" } }],
];

/** How often every state was gone through: each time the file written is a new one. */
let written = 0;
/** Commands of one answer, each over at its own time. */
const together = (seconds: readonly number[]) =>
  seconds.map((one, n) => ({
    tool: 'shell',
    args: { command: `${['wc -l', 'grep -c refresh', 'git log -1 --oneline --', 'ls -l'][n % 4]!} src/auth/${['session', 'token', 'refresh', 'login', 'guard'][n % 5]!}-${String(n + 1)}.ts; sleep ${String(one)}` },
  }));
/** Twenty, over within three seconds. */
const TOGETHER = together([1.31, 0.42, 2.74, 0.88, 1.95, 0.35, 2.21, 1.07, 0.61, 2.9, 1.58, 0.74, 2.46, 1.22, 0.53, 1.79, 2.63, 0.97, 2.08, 1.44]);
/** Twelve of twenty soon, and then nothing for a while: how the last of them was taken in can be looked at frame by frame. */
const PAUSING = together([0.4, 9, 0.9, 0.5, 9, 0.6, 1.1, 9, 0.3, 9, 0.7, 9, 0.8, 9, 2.4, 0.45, 9, 1, 0.95, 9]);

/** A command that prints `lines` one after another, over in `seconds`. */
const printing = (seconds: number, lines: readonly string[], ends = ''): { readonly tool: string; readonly args: unknown } => ({ tool: 'shell', args: { command: `for l in ${lines.map((one) => `'${one}'`).join(' ')}; do echo "$l"; sleep ${(seconds / lines.length).toFixed(2)}; done${ends}` } });
const CART = ['RUN  v3.1.0', '✓ cart/add.test.ts (8)', '✓ cart/remove.test.ts (5)'];
/** A turn as they mostly are: a few commands of some seconds, one of them failing, short steps and words between them (`selftest/line.ts`). */
const CHECKED: readonly { readonly thought: string; readonly words?: string; readonly call: { readonly tool: string; readonly args: unknown } }[] = [
  { thought: '先看依赖有没有装', call: printing(2.9, ['Lockfile is up to date', 'Packages: +412', 'Progress: resolved 412, reused 398', 'Progress: resolved 412, reused 411', '+ vite 6.2.0', '+ vitest 3.1.0']) },
  { thought: '跑一遍测试看看现状', words: '依赖已装好，先跑一遍测试看现状。', call: printing(3.4, [...CART, '✗ cart/total.test.ts (3)', 'expected 129.90, got 129.9', 'Tests  1 failed | 15 passed'], '; exit 1') },
  { thought: '', call: { tool: 'read', args: { path: 'README.md' } } },
  { thought: '小数位没有补齐', words: '合计少补了一位小数，改掉再测。', call: { tool: 'write', args: { path: 'src/cart/total.ts', content: 'export const total = (cents: number): string => (cents / 100).toFixed(2);\n' } } },
  { thought: '', call: printing(2.7, [...CART, '✓ cart/total.test.ts (3)', 'Tests  16 passed']) },
  { thought: '', call: printing(2.5, ['Checking 214 files…', 'Found 0 errors']) },
];

const library = (name: string, args: unknown): string => `sccode call ${name} '${JSON.stringify(args)}'`;

/** Each about something else; the goal comes last, since it begins as the turn ends. */
const OTHERS: readonly (readonly { readonly tool: string; readonly args: unknown }[])[] = [
  [
    { tool: 'remember', args: { kind: 'decision', about: 'project', note: '超时重试在请求级，不在连接级；只作用于 GET 和 HEAD', quote: '重试放在请求级，不要放在连接级' } },
    { tool: 'recall', args: { query: '超时' } },
    { tool: 'shell', args: { command: `echo reading; ${library('jobs.list', {})}; ${library('member.list', {})}` } },
  ],
  [{ tool: 'member', args: { name: 'api', task: '核对接口的超时设置。' } }],
  [{ tool: 'shell', args: { command: library('schedule.add', { task: '检查依赖更新', every: { kind: 'week', day: 1, at: '09:00' } }) } }],
  [{ tool: 'shell', args: { command: library('goal.set', { goal: '让测试在三个平台通过', turns: 2 }) } }],
];

/** How often each request was asked, for one that fails the first time only: the service lives as long as its window's test. */
const asked = new Map<string, number>();
const times = (text: string): number => {
  const before = asked.get(text) ?? 0;
  asked.set(text, before + 1);
  return before;
};

/** What each kind of failure looks like when a service says it. */
const FAILURES: Readonly<Record<string, string>> = {
  key: '401 Incorrect API key provided: sk-…a1f3. (request id: req_0141)',
  'too-large': "413 This model's maximum context length is 128000 tokens, but the request has 164202.",
  overloaded: '529 {"type":"overloaded_error","message":"Overloaded"}',
  rate: '429 {"type":"rate_limit_error","message":"This request would exceed your rate limit."}',
  certificate: 'fetch failed: unable to get local issuer certificate (UNABLE_TO_GET_ISSUER_CERT_LOCALLY)',
  unreachable: 'Connection error. (getaddrinfo ENOTFOUND api.example.com)',
};

export const script: Script = (request, kit) => {
  // What the person last said: a background command's end may be told after it.
  const from = request.messages.findLastIndex((message) => message.role === 'user' && message.who === 'person');
  const last = request.messages[from]?.parts.flatMap((part) => (part.type === 'text' ? [part.text] : [])).join('\n') ?? '';
  const step = request.messages.slice(from + 1).filter((message) => message.role === 'assistant').length;
  // A handoff the model does not write, however it is asked (`selftest/budget.ts`).
  if (request.messages.some((message) => message.parts.some((part) => part.type === 'text' && part.text.includes('压缩：没有写出摘要')))) {
    if (handoffRequest(kit.last) !== undefined) return kit.wait(200).then(() => ({ said: [{ type: 'think', text: '先想一下要写什么。' }], calls: [], cost: kit.cost(20, 100), finish: 'end' }));
    if (last.includes('压缩：没有写出摘要')) return kit.say('接口的超时设置已核对，没有需要修改的地方。');
  }
  // Smoothness (`selftest/smooth.ts`): a long answer at the pace of a fast service; an hour's words, run fast.
  if (last.includes('流畅度：长回答')) return stream(kit, longAnswer(20_000), 16, 16);
  if (last.includes('流畅度：并行')) return step === 0 ? Promise.resolve(kit.call(TOGETHER)) : kit.say('二十个文件都已核对。');
  if (last.includes('流畅度：一小时')) return stream(kit, longAnswer(12_000), 240, 16);

  // Steps (`selftest/work.ts`)
  if (last.includes('步骤：逐项')) return step < STEPS.length ? kit.wait(150).then(() => kit.call(STEPS[step]!, step === 0 ? '先看测试和说明。' : undefined)) : kit.say('测试有一项失败：等待时间没有按 5 秒截断。');
  if (last.includes('步骤：之后做成')) {
    if (step === 0) return Promise.resolve(kit.call(STEPS.at(-1)!));
    return step === 1 ? kit.wait(1500).then(() => kit.call([{ tool: 'read', args: { path: 'README.md' } }])) : kit.wait(1500).then(() => kit.say('已改用文档中的方法。'));
  }
  if (last.includes('步骤：长命令')) return step === 0 ? Promise.resolve(kit.call([{ tool: 'shell', args: { command: slowly(40, 'case') } }], '运行完整测试。')) : kit.say('命令未运行完，已按要求停止。');
  if (last.includes('步骤：转后台')) return step === 0 ? Promise.resolve(kit.call([{ tool: 'shell', args: { command: slowly(600, 'request') } }])) : kit.say('服务在后台运行，继续其余工作。');
  if (last.includes('步骤：边想边写')) {
    if (step === 0) return thoughtOut(kit, '先把步骤写成一个文件，每一步一行，再运行一遍检查。', { tool: 'write', args: { path: 'src/long.ts', content: LONG_FILE } }, 160);
    if (step === 1) return thoughtOut(kit, '文件写好了，数一下行数是否是 160。', { tool: 'shell', args: { command: 'sleep 1; wc -l src/long.ts' } }, 1);
    return kit.say('已写入 160 行，行数核对一致。');
  }
  if (last.includes('步骤：一次检查'))
    return (async () => {
      const { thought, words, call } = CHECKED[step] ?? { thought: '整理结果', words: undefined, call: undefined };
      await kit.wait(thought === '' ? 60 : 300);
      const made = thought === '' ? undefined : await thoughtOut(kit, thought, { tool: 'read', args: {} }, 0);
      if (kit.signal.aborted) return { said: [], calls: [], cost: kit.cost(0), finish: 'stopped' };
      const said = made !== undefined && 'said' in made ? made.said : [];
      const told = call === undefined ? await kit.say('购物车合计已修好：金额固定保留两位小数，16 项测试通过，类型检查没有错误。') : words === undefined ? undefined : await kit.say(words);
      // Between the words and the step they announce the call is still being written.
      if (words !== undefined) await kit.wait(600);
      const spoken = told !== undefined && 'said' in told ? told.said : [];
      return { said: [...said, ...spoken], calls: call === undefined ? [] : [call], cost: kit.cost(60, 200), finish: call === undefined ? 'end' : 'calls' };
    })();
  if (last.includes('步骤：并行停顿')) return step === 0 ? Promise.resolve(kit.call(PAUSING)) : kit.say('二十个文件都已核对。');
  // Everything the line of a turn can say, one after another (`selftest/line.ts`).
  if (last.includes('步骤：每种状态')) {
    if (step === 0) return kit.wait(1400).then(() => thoughtOut(kit, '先把每一步写成一个文件，再同时核对二十个源文件，最后运行一遍测试。', { tool: 'write', args: { path: `src/steps-${String((written += 1))}.ts`, content: LONG_FILE } }, 160));
    if (step === 1) return Promise.resolve(kit.call(TOGETHER));
    if (step === 2) return kit.wait(2600).then(() => thoughtOut(kit, '二十个文件都核对过了，运行测试。', { tool: 'shell', args: { command: slowly(4, 'case') } }, 1));
    return (async () => {
      kit.live({ kind: 'retry', attempt: 2, of: 5, inMs: 3000, why: 'overloaded', reason: FAILURES['overloaded']! });
      await kit.wait(3000);
      kit.live({ kind: 'retry', attempt: 7, since: new Date(Date.now() - 180_000).toISOString(), inMs: 3000, why: 'unreachable', reason: FAILURES['unreachable']! });
      await kit.wait(3000);
      return stream(kit, longAnswer(2600), 15, 16);
    })();
  }
  // Words said on the way with what was done after them, and words with a step under way that goes on for long enough to point at them (`selftest/course.ts`).
  if (last.includes('步骤：途中的话')) {
    if (step === 0) return Promise.resolve(kit.call([{ tool: 'shell', args: { command: 'echo "Library/Application Support/Godot/app_userdata: 3 projects, plugin log written 12 seconds ago, port 6505 not open"' } }], '还没好：编辑器已经装好并启动，但插件还没有连上服务。我继续查插件的连接逻辑，先看它启动时写下的日志，再对照服务这一边收到的请求，找出两边在哪一步断开，以及重新连接时有没有带上原来的编号。'));
    return step === 1 ? Promise.resolve(kit.call([{ tool: 'shell', args: { command: slowly(40, 'plugin') } }], '日志写下了，端口没有打开。再等插件启动一次。')) : kit.say('插件已连接。');
  }
  if (last.includes('步骤：只有清单')) {
    if (step < LISTED.length) return thoughtOut(kit, LISTED[step]!, listed(step), 1);
    const thought = '三件都完成了，说一下结果。';
    return thoughtOut(kit, thought, listed(3), 0).then(async (made): Promise<Outcome> => {
      const said = await kit.say('接口、重试和测试都已完成。');
      return 'said' in made && 'said' in said ? { said: [...(made.said ?? []), ...(said.said ?? [])], calls: [], cost: made.cost ?? kit.cost(0), finish: 'end' } : said;
    });
  }
  // A file that holds keys: made, read, printed by a command; then taken away again.
  if (last.includes('步骤：密钥文件')) {
    const keyed = [
      { tool: 'write', args: { path: '.env.local', content: 'API_URL=https://api.example.com\nAPI_KEY=made-up\n' } },
      { tool: 'read', args: { path: '.env.local' } },
      { tool: 'shell', args: { command: 'grep API_URL .env.local && cat .env.local | wc -l' } },
      { tool: 'shell', args: { command: 'rm -f .env.local' } },
    ][step];
    return keyed === undefined ? kit.say('环境变量文件的格式正确。') : Promise.resolve(kit.call([keyed]));
  }
  if (last.includes('步骤：两个命令')) return step === 0 ? Promise.resolve(kit.call([{ tool: 'shell', args: { command: slowly(8, 'unit') } }, { tool: 'shell', args: { command: slowly(6, 'e2e') } }])) : kit.say('两组测试都已通过。');

  // Steps that are about more than files and commands: a note, a record, a member, a script's own steps, a schedule, a goal.
  if (last.includes('步骤：其他')) return step < OTHERS.length ? kit.wait(150).then(() => kit.call(OTHERS[step]!)) : kit.say('接口已按请求级重试修改，定时检查和目标都已设定。');
  if (last.includes('步骤：预算')) return kit.wait(200).then(() => kit.call([{ tool: 'shell', args: { command: `echo ${String(step)}` } }]));

  // The model service: slow, broken off and asked again, failed
  if (last.includes('等待：很慢')) return kit.wait(10_500).then(() => kit.say('已收到。'));
  if (last.includes('等待：重试'))
    return (async () => {
      const again = async (attempt: number, inMs: number, why: 'overloaded' | 'unreachable', reason: string): Promise<void> => {
        kit.live({ kind: 'retry', attempt, of: 5, inMs, why, reason });
        await Promise.race([kit.wait(inMs), new Promise<void>((now) => kit.waiting?.(now))]);
      };
      await again(1, 9000, 'overloaded', FAILURES['overloaded']!);
      if (kit.signal.aborted) return { said: [], calls: [], cost: kit.cost(0), finish: 'stopped' as const };
      // It begins, breaks off, and begins again: these first words are not kept.
      for (const piece of ['断开之前的', '半句话，']) {
        kit.live({ kind: 'delta', part: { type: 'text', text: piece } });
        await kit.wait(200);
      }
      await again(2, 2500, 'unreachable', 'terminated: other side closed');
      return kit.say('重新开始的完整回答。');
    })();
  // Names its next step and takes none, however often it is asked on (`selftest/ends.ts`); gone on with, it does.
  if (/^Turn \d+ was cut off .* named a next step/.test(kit.last)) return kit.wait(300).then(() => kit.say('日志中没有错误，登录接口的超时来自刷新令牌的请求。'));
  if (/^(A scheduled task .*)?未完：|^That answer ended by naming a next step/.test(kit.last)) return kit.wait(300).then(() => kit.say('我来看一下登录接口的日志。'));
  // Words its service marks as said on the way, with no step after them; asked on, it takes one and answers.
  if (kit.last.startsWith('途中：'))
    return kit
      .wait(300)
      .then(() => kit.say('我已经看完两个文件，问题在超时设置。'))
      .then((one) => ('said' in one && one.said !== undefined ? { ...one, said: one.said.map((part) => (part.type === 'text' ? { ...part, phase: 'commentary' } : part)) } : one));
  if (/^That answer was words on the way/.test(kit.last)) return kit.wait(300).then(() => (step === 0 ? kit.call([{ tool: 'shell', args: { command: 'echo "timeout = 30"' } }]) : kit.say('超时改为 30 秒，测试通过。')));
  if (last.startsWith('成员未完')) return step === 0 ? Promise.resolve(kit.call([{ tool: 'member', args: { name: '日志', task: '未完：核对登录接口的日志。' } }, ...(last.includes('两个') ? [{ tool: 'member', args: { name: '令牌', task: '核对刷新令牌的有效期。' } }] : [])])) : kit.say('有成员没有执行它说的下一步。');
  // A turn cut off, gone on with: what the model was told is in front of it.
  if (last.includes('中断：')) return kit.wait(600).then(() => kit.say('已核对：迁移在中断前已完成，未重复执行。索引已重建，测试通过。'));
  const kind = /失败：([a-z-]+)/.exec(last)?.[1];
  if (kind !== undefined && kind in FAILURES) {
    // A step is done first, so the retry has something to go on from.
    if (step === 0) return Promise.resolve(kit.call([{ tool: 'shell', args: { command: 'echo checked' } }], '先检查一遍。'));
    // A limit says when it ends: soon enough for the walk to wait for it.
    const failed = { failure: 'unavailable', kind, message: FAILURES[kind]!, cost: kit.cost(0), ...(kind === 'rate' ? { transient: true, until: new Date(Date.now() + 20_000).toISOString() } : {}), ...(kind === 'unreachable' ? { transient: true, since: new Date(Date.now() - 600_000).toISOString() } : {}) } as Outcome;
    return times(last) === 0 ? kit.wait(300).then(() => failed) : kit.say('继续：检查已经做过，其余没有问题。');
  }
  return undefined;
};
