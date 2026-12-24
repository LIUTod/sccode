/** The fake model's part of one area: terminals. It opens one with a full-screen program, reads it and moves in it. */

import type { Asked, Script } from './kit.ts';

const textOf = (message: Asked['messages'][number]): string => (message.role === 'assistant' ? '' : message.parts.flatMap((part) => (part.type === 'text' ? [part.text] : [])).join('\n'));
const command = (name: string, args: unknown) => ({ tool: 'shell', args: { command: `sccode call terminal.${name} '${JSON.stringify(args)}'` } });

export const script: Script = (request, kit) => {
  // The person's last words: the program's own (that they took a terminal over) may stand after them.
  const from = request.messages.findLastIndex((message) => message.role === 'user' && message.who === 'person');
  if (from < 0) return undefined;
  const asked = textOf(request.messages[from]!);
  const step = request.messages.slice(from + 1).filter((message) => message.role === 'assistant').length;
  const number = Number(/[Tt]erminal (\d+)/.exec(request.messages.map(textOf).findLast((text) => /Opened terminal \d+/.test(text)) ?? '')?.[1] ?? 1);
  if (asked.includes('在终端中运行 review-bot')) {
    return (async () => {
      await kit.wait(500);
      if (step === 0) return kit.call([command('open', { command: 'node tools/review.mjs', name: 'review-bot' })], '在终端中打开 review-bot。');
      if (step === 1) return kit.call([command('wait', { terminal: number, until: '退出' })]);
      if (step === 2) return kit.call([command('press', { terminal: number, key: 'Down' })]);
      if (step === 3) return kit.call([command('read', { terminal: number })]);
      return kit.say('review-bot 列出 3 个问题，其中 1 个为高。');
    })();
  }
  if (asked.includes('选择第一项')) {
    return (async () => {
      await kit.wait(300);
      if (step === 0) return kit.call([command('press', { terminal: number, key: 'Up' })]);
      return kit.say(/keyboard of terminal/.test(textOf(request.messages.at(-1)!)) ? '终端已被接手，输入未执行。' : '已选择第一项。');
    })();
  }
  return undefined;
};
