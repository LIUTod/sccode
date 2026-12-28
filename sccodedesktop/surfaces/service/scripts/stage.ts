/** The fake model's part of one area: several sessions at once, for the workbench's stage (`selftest/stage.ts`). */

import type { Script } from './kit.ts';

type Call = { readonly tool: string; readonly args: unknown };

const FILES = ['README.md', 'docs/build.md', 'package.json'];
/** One step after the other, so that a card has something to show for as long as it is looked at. */
const stepAt = (n: number): Call => (n % 3 === 2 ? { tool: 'shell', args: { command: `echo checked ${String(n)}` } } : { tool: 'read', args: { path: FILES[n % FILES.length] } });

export const script: Script = (request, kit) => {
  const { last, step } = kit;
  if (/^stage: steps/.test(last)) return kit.wait(700).then(() => (step === 0 ? kit.call([{ tool: 'todo', args: { items: ['读取配置', '核对说明', '运行检查', '写入记录'].map((text, n) => ({ text, state: n < 1 ? 'done' : n === 1 ? 'doing' : 'todo' })) } }]) : step < 160 ? kit.call([stepAt(step)]) : kit.say('核对完成。')));
  // A list of its own and ten members at work.
  const first = request.messages[0];
  const task = first?.role === 'user' && first.who === 'lead' ? first.parts.flatMap((part) => (part.type === 'text' ? [part.text] : [])).join('\n') : '';
  if (/^stage: part/.test(task)) return kit.wait(900).then(() => (step < 80 ? kit.call([stepAt(step + task.length)]) : kit.say('已核对。')));
  if (/^stage: crew/.test(last))
    return kit.wait(300).then(() =>
      step === 0
        ? kit.call([{ tool: 'todo', args: { items: ['拆分任务', '分别核对', '汇总结果', '写入记录'].map((text, n) => ({ text, state: n < 1 ? 'done' : n === 1 ? 'doing' : 'todo' })) } }])
        : step === 1
          ? kit.call(Array.from({ length: 10 }, (_, n) => ({ tool: 'member', args: { name: `t${String(n + 1)}`, task: `stage: part ${String(n + 1)}` } })))
          : kit.say('十处均已核对。'),
    );
  if (/^stage: short/.test(last)) return kit.wait(300).then(() => (step === 0 ? kit.call([{ tool: 'write', args: { path: 'stage/short.md', content: '已核对。\n' } }]) : kit.say('三处说明已核对，结果写入 `stage/short.md`。')));
  if (/^stage: behind/.test(last)) return kit.wait(200).then(() => (step === 0 ? kit.call([{ tool: 'shell', args: { command: 'node -e "setInterval(() => {}, 1000)"', background: true } }]) : kit.say('同步已在后台运行。')));
  if (/^stage: asks/.test(last)) return kit.wait(200).then(() => (step === 0 ? kit.call([{ tool: 'shell', args: { command: 'pnpm --filter @example/desktop publish --access public --tag next --no-git-checks' } }]) : kit.say('没有发布。')));
  if (/^stage: which/.test(last)) return kit.wait(200).then(() => (step === 0 ? kit.call([{ tool: 'ask', args: { question: '导出文件里的时间按哪个时区写？', options: ['使用浏览器的本地时区', '统一使用 UTC', '跟随服务器设置'] } }]) : kit.say('已记录。')));
  if (last.includes('舞台目标')) return kit.wait(900).then(() => (step < 80 ? kit.call([stepAt(step)]) : kit.say('本轮完成。')));
  return undefined;
};
