/** The fake model's part of one area: what a turn waits for goes on in the background, and its end begins the next (`selftest/behind.ts`). */

import type { Outcome, Script } from './kit.ts';

/** What each member is given: so many steps, a second or so each, and what it says at the end. */
const WORK: Readonly<Record<string, { readonly steps: number; readonly says: string }>> = {
  '后台：核对接口的超时设置。': { steps: 5, says: '两处请求没有设超时：刷新令牌和登录。' },
  '后台：核对文档里的说明。': { steps: 60, says: '文档写的是 30 秒，与代码不一致。' },
  '后台：核对依赖的版本。': { steps: 60, says: '依赖都是最新的。' },
};
const STEPS = [{ tool: 'read', args: { path: 'README.md' } }, { tool: 'shell', args: { command: 'ls -la' } }] as const;
/** Tests that print a line a second. */
const tests = (lines: number): { readonly tool: string; readonly args: unknown } => ({ tool: 'shell', args: { command: `i=1; while [ $i -le ${String(lines)} ]; do printf '✓ case %s\\n' $i; i=$((i+1)); sleep 1; done`, timeout: 600 } });

/** What it is asked, what it does then, and what it says: at once, and after the end of what goes on. */
const ASKED: Readonly<Record<string, { readonly calls: readonly { readonly tool: string; readonly args: unknown }[]; readonly says: string; readonly then: string }>> = {
  '后台：一条命令': { calls: [tests(8)], says: '测试在后台运行，先整理超时的说明。', then: '测试已运行完，8 项全部通过。' },
  '后台：一个成员': { calls: [{ tool: 'member', args: { name: '接口', task: '后台：核对接口的超时设置。' } }], says: '接口由成员核对，先整理超时的说明。', then: '接口已核对完：刷新令牌和登录没有设超时。' },
  '后台：两个成员和一条命令': {
    calls: [{ tool: 'member', args: { name: '文档', task: '后台：核对文档里的说明。' } }, { tool: 'member', args: { name: '依赖', task: '后台：核对依赖的版本。' } }, tests(90)],
    says: '两处核对和测试在后台进行，先整理超时的说明。',
    then: '两处核对已完成。',
  },
};

export const script: Script = (request, kit) => {
  const wordsOf = (message: (typeof request.messages)[number] | undefined): string => message?.parts.flatMap((part) => (part.type === 'text' ? [part.text] : [])).join('\n') ?? '';
  const answers = (from: number): number => request.messages.slice(from).filter((message) => message.role === 'assistant').length;
  const first = request.messages[0];
  const work = first?.role === 'user' && first.who === 'lead' ? WORK[wordsOf(first)] : undefined;
  if (work !== undefined) {
    const at = answers(0);
    return kit.wait(1100).then(() => (kit.signal.aborted ? ({ said: [], calls: [], cost: kit.cost(0), finish: 'stopped' } satisfies Outcome) : at < work.steps ? kit.call([STEPS[at % 2]!]) : kit.say(work.says)));
  }
  // What the person last said: the end of what goes on is told after it.
  const from = request.messages.findLastIndex((message) => message.role === 'user' && message.who === 'person');
  const asked = from < 0 ? undefined : ASKED[wordsOf(request.messages[from])];
  if (asked === undefined) return undefined;
  const step = answers(from);
  return step === 0 ? kit.wait(300).then(() => kit.call(asked.calls)) : kit.say(step === 1 ? asked.says : asked.then);
};
