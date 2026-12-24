/** The fake model's part of one area: history, search, projects, schedules, usage, the workbench. */

import { TITLE_ASKED } from '@sccode/session/titles';

import type { Script } from './kit.ts';

const NOTES = 'docs/build.md';
const LIST = ['读取构建配置', '改为增量构建', '跑一遍完整构建', '更新说明'];

export const script: Script = (request, kit) => {
  // A name for a session: at once, from its first words.
  if (request.system === TITLE_ASKED) {
    const said = /^The person: (.*)/.exec(kit.last)?.[1] ?? '';
    return Promise.resolve({ said: [{ type: 'text', text: /self-test|look around|split the work/i.test(said) ? '自检会话' : (said.split(/[:\uff1a]/).at(-1) ?? said).trim().slice(0, 24) }], calls: [], cost: kit.cost(12, 200), finish: 'end' });
  }
  // Work that goes on for a while, for the workbench to show: a list, then a step that takes its time.
  if (/^build it slowly/i.test(kit.last)) {
    return (async () => {
      await kit.wait(300);
      const items = LIST.map((text, n) => ({ text, state: n < 1 ? 'done' : n === 1 ? 'doing' : 'todo' }));
      if (kit.step === 0) return kit.call([{ tool: 'todo', args: { items } }]);
      if (kit.step === 1) return kit.call([{ tool: 'read', args: { path: NOTES } }]);
      if (kit.step === 2) return kit.call([{ tool: 'write', args: { path: NOTES, content: '构建改为增量。\n' } }]);
      if (kit.step === 3) return kit.call([{ tool: 'shell', args: { command: 'sleep 12 && echo built' } }]);
      return kit.say('构建改为增量，完整构建一遍通过。');
    })();
  }
  // Another session's change to the same file, made before.
  if (/^note the build/i.test(kit.last)) return kit.wait(100).then(() => (kit.step === 0 ? kit.call([{ tool: 'write', args: { path: NOTES, content: '完整构建约 40 秒。\n' } }]) : kit.say('构建步骤已写入 `docs/build.md:1`。')));
  if (/^publish it/i.test(kit.last)) return kit.wait(200).then(() => (kit.step === 0 ? kit.call([{ tool: 'shell', args: { command: 'pnpm publish --access public' } }]) : kit.say('没有发布。')));
  return undefined;
};
