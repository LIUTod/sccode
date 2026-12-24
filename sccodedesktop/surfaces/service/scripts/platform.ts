/** The fake model's part of one area: the systems it runs on: tray, updates, title bar. */

import type { Script } from './kit.ts';

export const script: Script = (request, kit) => {
  // The person's last words: what the program tells (terminals that closed, say) may stand after them.
  const person = request.messages.findLast((message) => message.role === 'user' && message.who === 'person');
  if (person?.role === 'user' && person.parts.some((part) => part.type === 'text' && part.text === '自检：后台服务出错退出')) {
    // A fault in the code, where no one can catch it.
    setTimeout(() => void (undefined as unknown as { state: string }).state, 50);
    return kit.say('后台服务即将出错。');
  }
  const asked = /^platform: (command|question|long)$/.exec(kit.last)?.[1];
  if (asked === undefined) return undefined;
  if (kit.step > 0) return kit.say('已处理。');
  if (asked === 'command') return Promise.resolve(kit.call([{ tool: 'shell', args: { command: 'npm install --save-dev vitest' } }]));
  if (asked === 'question') return Promise.resolve(kit.call([{ tool: 'ask', args: { question: '要先跑一遍测试吗？', options: ['先跑一遍测试', '直接改，不跑测试'] } }]));
  // Under way for as long as the walk needs it: stopped at its end.
  return (async () => {
    const started = Date.now();
    while (!kit.signal.aborted && Date.now() - started < 120_000) await kit.wait(1000);
    return { said: [], calls: [], cost: kit.cost(0), finish: 'stopped' as const };
  })();
};
