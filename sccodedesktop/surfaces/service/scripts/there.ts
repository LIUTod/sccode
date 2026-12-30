/** The fake model's part of one area: a session whose project lies on a server (`selftest/there.ts`). */

import type { Script } from './kit.ts';

export const script: Script = (request, kit) => {
  const at = request.messages.findLastIndex((message) => message.role === 'user' && message.who === 'person');
  const asked = JSON.stringify(request.messages[at] ?? '');
  if (!asked.includes('订单列表每页改为 20 条') && !asked.includes('重启 nginx')) return undefined;
  const done = request.messages.slice(at).filter((message) => message.role === 'tool').length;
  return (async () => {
    await kit.wait(300);
    if (kit.signal.aborted) return { said: [], calls: [], cost: kit.cost(0), finish: 'stopped' as const };
    if (asked.includes('重启 nginx')) return done === 0 ? kit.call([{ tool: 'shell', args: { command: 'sudo systemctl restart nginx' } }]) : kit.say('未重启 nginx。');
    if (done === 0) return kit.call([{ tool: 'read', args: { path: 'src/orders.js' } }]);
    if (done === 1) return kit.call([{ tool: 'edit', args: { path: 'src/orders.js', old_string: 'PAGE = 50', new_string: 'PAGE = 20' } }, { tool: 'write', args: { path: 'src/limits.js', content: 'export const MOST = 200;\n' } }]);
    if (done === 3) return kit.call([{ tool: 'shell', args: { command: 'cat src/orders.js && git status --short' } }]);
    return kit.say('订单列表现在每页 20 条，上限写在 src/limits.js。页面在 http://localhost:3000/ 。');
  })();
};
