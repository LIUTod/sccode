/** The fake model's part of one area: skills and outside services. */

import type { Script } from './kit.ts';

export const script: Script = (request, kit) => {
  // The person's words: what the program says in between (a project's services being there now) is not a new task.
  const at = request.messages.findLastIndex((message) => message.role === 'user' && message.who === 'person');
  const asked = request.messages[at];
  const words = asked?.role === 'user' ? asked.parts.flatMap((part) => (part.type === 'text' ? [part.text] : [])).join('\n') : '';
  const since = request.messages.slice(at + 1).filter((message) => message.role === 'assistant').length;
  // One the person gave over (`servicechain.ts`): looked into for a moment, then tried again.
  const broken = /MCP 服务 (\w+) 不可用。/.exec(words)?.[1];
  if (broken !== undefined) {
    if (since === 0) return kit.wait(2500).then(() => kit.call([{ tool: 'shell', args: { command: `sccode call service.test '{"name":"${broken}"}'` } }], '重新测试连接。'));
    return kit.say(`${broken} 已应答，可以使用。`);
  }
  const useless = /^技能 (\S+) 无法使用：/.exec(words)?.[1];
  if (useless !== undefined) return kit.wait(1500).then(() => kit.say(`${useless} 缺少说明，已记录。`));
  // A call that takes as long as it is let.
  const held = /^extend: hold (\w+)/.exec(words)?.[1];
  if (held !== undefined) return since === 0 ? Promise.resolve(kit.call([{ tool: 'shell', args: { command: `sccode call mcp.${held}.wait '{}'` } }], '等待结果。')) : kit.say('已停止等待。');
  // A tool of an outside service, called from code as a model would.
  const service = /^extend: use (\w+)/.exec(words)?.[1];
  if (service === undefined) return undefined;
  if (since === 0) return Promise.resolve(kit.call([{ tool: 'shell', args: { command: `sccode call mcp.${service}.list_issues '{"state":"open"}'` } }], '查看未完成的议题。'));
  return kit.say('有两个未完成的议题：\n\n- #12 登录超时\n- #15 Export fails');
};
