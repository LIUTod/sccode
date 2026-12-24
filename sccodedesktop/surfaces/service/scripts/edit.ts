/** The fake model's part of one area: files the person changes. It says back what it was told of them. */

import type { Script } from './kit.ts';

export const script: Script = (request, kit) => {
  // The last thing said may be the fact itself: the person's words are looked for before it.
  const at = request.messages.findLastIndex((message) => message.role === 'user' && message.who === 'person');
  const asked = JSON.stringify(request.messages[at] ?? '');
  if (!asked.includes('self-test edit: ')) return undefined;
  return (async () => {
    await kit.wait(200);
    if (asked.includes('remove') && !request.messages.slice(at).some((message) => message.role === 'tool')) return kit.call([{ tool: 'shell', args: { command: 'rm edit/gone.txt' } }]);
    // In a copy of the project: a new file and one changed.
    if (asked.includes('copy')) {
      const done = request.messages.slice(at).filter((message) => message.role === 'tool').length;
      if (done === 0) return kit.call([{ tool: 'read', args: { path: 'README.md' } }]);
      if (done === 1) return kit.call([{ tool: 'write', args: { path: 'edit/limits.ts', content: 'export const limits = { retries: 3 };\n' } }, { tool: 'write', args: { path: 'README.md', content: '# 示例\n\n重试次数见 edit/limits.ts。\n' } }]);
      return kit.say('已新增重试次数的设置，并在 README 中注明。');
    }
    if (asked.includes('where')) return kit.say(JSON.stringify(request.messages).includes('The project\'s copy: until now') ? '已知悉副本已移除，继续在项目中工作。' : '没有收到说明。');
    // To the end of its line. The backslashes of a path in Windows are two each in what JSON writes.
    const told = JSON.stringify(request.messages).match(/The person edited files by hand: (?:[^"\\]|\\\\)*/g) ?? [];
    return kit.say(told.length === 0 ? '没有文件被手动修改。' : `已知悉：\n\n\`\`\`\n${told.at(-1)!.replaceAll('\\\\', '\\')}\n\`\`\``);
  })();
};
