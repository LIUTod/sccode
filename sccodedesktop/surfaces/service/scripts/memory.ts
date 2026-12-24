/** The fake model's part of one area: what it knows: notes, finding earlier sessions, keeping by itself. */

import type { Script, ScriptKit } from './kit.ts';

const QUOTE = '格式一律用 YYYY-MM-DD';
const answer = (kit: ScriptKit, draft: object, ms: number) => kit.wait(ms).then(() => ({ said: [{ type: 'text' as const, text: JSON.stringify(draft) }], calls: [], cost: kit.cost(120, 600), finish: 'end' as const }));

export const script: Script = (request, kit) => {
  // Looking back over a session gone quiet (`session/reflect.ts`): one of them has something to keep.
  if (request.system.startsWith('You look back over one conversation')) {
    return answer(kit, { notes: kit.last.includes(QUOTE) ? [{ kind: 'decision', about: 'project', note: '导出的文件名带日期，格式为 YYYY-MM-DD', quote: QUOTE }] : [] }, 200);
  }
  // Tidying the notes (`session/tidy.ts`): two that say the same thing, the first of them stays.
  if (request.system.startsWith('You tidy the notes')) {
    const files = kit.last.split(/^## /m).slice(1).map((part) => ({ file: part.slice(0, part.indexOf('\n')), lines: part.split('\n').filter((line) => line.includes('只读账号由运维提供')) }));
    const same = files.find((one) => one.lines.length > 1);
    return answer(kit, { ops: same === undefined ? [] : [{ op: 'merge', file: same.file, keep: same.lines[0], drop: [same.lines[1]] }] }, 1800);
  }
  // The program's word of what was found comes after the person's.
  const said = request.messages.some((message) => message.role === 'user' && message.parts.some((part) => part.type === 'text' && part.text.startsWith('登录页在 Safari 里又白屏')));
  if (said) return kit.say('上次的原因是构建目标：登录页的脚本用了 Safari 15 不支持的语法，已改为旧语法。这次先看构建产物里的目标是否还在。');
  return undefined;
};
