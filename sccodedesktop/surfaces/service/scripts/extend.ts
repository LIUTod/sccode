/** The fake model's part of one area: skills and outside services. */

import type { Script } from './kit.ts';

export const script: Script = (request, kit) => {
  // The person's words: what the program says in between (a project's services being there now) is not a new task.
  const at = request.messages.findLastIndex((message) => message.role === 'user' && message.who === 'person');
  const asked = request.messages[at];
  const words = asked?.role === 'user' ? asked.parts.flatMap((part) => (part.type === 'text' ? [part.text] : [])).join('\n') : '';
  // A tool of an outside service, called from code as a model would.
  const service = /^extend: use (\w+)/.exec(words)?.[1];
  if (service === undefined) return undefined;
  if (!request.messages.slice(at + 1).some((message) => message.role === 'assistant')) return Promise.resolve(kit.call([{ tool: 'shell', args: { command: `sccode call mcp.${service}.list_issues '{"state":"open"}'` } }], '查看未完成的议题。'));
  return kit.say('有两个未完成的议题：\n\n- #12 登录超时\n- #15 Export fails');
};
