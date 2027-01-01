/** The fake model's part of one area: goals, each to one of its ends (`selftest/goal.ts`). */

import type { Outcome, Script } from './kit.ts';

const command = (line: string): { readonly tool: string; readonly args: unknown } => ({ tool: 'shell', args: { command: line } });
/** A call of the library from the shell, as a model makes one. */
const library = (name: string, args: unknown): { readonly tool: string; readonly args: unknown } => command(`sccode call ${name} '${JSON.stringify(args)}'`);

export const script: Script = (_request, kit) => {
  const { last, step } = kit;
  // Said to be done before it is: its check does not pass, what it lacks is put right, and it does.
  if (last.includes('给刷新请求加上 5 秒超时')) {
    if (step === 0) return kit.wait(600).then(() => kit.call([library('goal.done', { summary: '刷新请求已加上超时。' })], '超时已加上，运行完成检查。'));
    // Time to look at the goal as it stands between the two.
    if (step === 1) return kit.wait(3500).then(() => kit.call([{ tool: 'write', args: { path: 'src/limit.ts', content: '/** How long a refresh may take, in milliseconds. */\nexport const limit = 5_000;\n' } }], '检查没有通过：超时的设置还没有写入。'));
    if (step === 2) return kit.wait(600).then(() => kit.call([library('goal.done', { summary: '刷新请求已加上 5 秒超时。' })]));
    return kit.say('刷新请求的超时已设为 5 秒，完成检查通过。');
  }
  if (last.includes('整理超时的说明')) return step === 0 ? kit.wait(1500).then(() => kit.call([library('goal.done', { summary: '说明已整理。' })])) : kit.say('超时的说明已整理成一节。');
  if (last.includes('发布预览版')) return step === 0 ? kit.wait(400).then(() => kit.call([library('goal.blocked', { need: '发布到哪个渠道：预览还是正式？' })])) : kit.say('发布之前需要确认渠道：预览还是正式？');
  if (last.includes('逐个核对接口')) return step === 0 ? kit.wait(400).then(() => kit.call([command('wc -l README.md')])) : kit.say('这一轮核对了一个接口。');
  if (last.includes('改写整个客户端')) return kit.wait(300).then(() => kit.say('改写分成三个部分：请求、重试、缓存。'));
  // The service says no, or is out of reach.
  if (last.includes('核对服务的密钥')) return kit.wait(300).then((): Outcome => ({ failure: 'unavailable', kind: 'key', message: '401 Incorrect API key provided: sk-…a1f3. (request id: req_0141)', cost: kit.cost(0) }));
  if (last.includes('核对服务的地址')) return kit.wait(300).then((): Outcome => ({ failure: 'unavailable', kind: 'unreachable', transient: true, since: new Date(Date.now() - 600_000).toISOString(), message: 'Connection error. (getaddrinfo ENOTFOUND api.example.com)', cost: kit.cost(0) }));
  // Set by the model, with a check, where the person is asked each time.
  if (last.includes('设一个目标：')) return step === 0 ? kit.wait(300).then(() => kit.call([library('goal.set', { goal: '让三个平台的测试都通过', check: 'pnpm test --run' })])) : kit.say('目标没有设定。');
  // A scheduled task with a name, its words many.
  if (last.includes('安排每天的汇总')) return step === 0 ? kit.wait(300).then(() => kit.call([library('schedule.add', { name: '昨天的账', task: '把昨天的账汇总给用户看。用 read 读 data/entries.json，只取日期等于昨天的；先写一行合计，再按分类列出金额。只读文件。', every: { kind: 'day', at: '09:00' } })])) : kit.say('定时任务没有设定。');
  return undefined;
};
