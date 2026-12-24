/** The fake model's part of one area: a session that works in a folder beside its project. */

import type { Script } from './kit.ts';

export const script: Script = (request, kit) => {
  const at = request.messages.findLastIndex((message) => message.role === 'user' && message.who === 'person');
  const asked = JSON.stringify(request.messages[at] ?? '');
  if (!asked.includes('self-test folders: ')) return undefined;
  const done = request.messages.slice(at).filter((message) => message.role === 'tool').length;
  return (async () => {
    await kit.wait(200);
    if (asked.includes('both')) {
      if (done === 0) return kit.call([{ tool: 'read', args: { path: 'src/orders.ts' } }, { tool: 'read', args: { path: '../api/src/orders.ts' } }]);
      if (done === 2) {
        return kit.call([
          { tool: 'write', args: { path: 'src/orders.ts', content: "export const orders = () => fetch('/api/orders?page=1');\n" } },
          { tool: 'write', args: { path: '../api/src/orders.ts', content: 'export const orders = (page: number) => list({ page, size: 20 });\n' } },
        ]);
      }
      if (done === 4) return kit.call([{ tool: 'shell', args: { command: 'echo paged >> ../api/CHANGES.txt' } }]);
      return kit.say('接口已支持分页，页面改为按页读取。');
    }
    if (done === 0) return kit.call([{ tool: 'write', args: { path: '../api/src/limits.ts', content: 'export const limit = 100;\n' } }]);
    return kit.say('未写入该文件。');
  })();
};
