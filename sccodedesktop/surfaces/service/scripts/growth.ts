/** The fake model's part of one area: how it grows: the seed on trial, the breaker, habits. */

import type { Script } from './kit.ts';

/** What the person says of how it works, and what the agent does of it: a line put in the seed, a note kept. */
const TOLD: readonly { readonly when: string; readonly line?: string; readonly note?: string; readonly said: string }[] = [
  { when: '以后先说结论，再说依据', line: '- 先说结论，再说依据。', said: '已写入行为准则，试行中。' },
  { when: '依据要写明文件和行号', line: '- 依据写明文件和行号。', note: '依据写明文件和行号。', said: '已写入行为准则，试行中。' },
  { when: '依据里还是没有行号', note: '依据必须写明文件和行号。', said: '已补上行号。' },
];
/** Tasks asked for in between; the last takes long enough for the person to stop it. */
const TASKS: readonly { readonly when: string; readonly said: string; readonly slow?: true }[] = [
  { when: '导出接口的超时是多少', said: '超时为 5 秒，写在 `src/config.ts`。' },
  { when: '列表接口有没有分页', said: '有分页，默认每页 50 条。' },
  { when: '逐个说明缓存的失效策略', said: '…', slow: true },
];

export const script: Script = (request, kit) => {
  // A new seed asked for from what the person said (`session/grow.ts`): the seed as it is, and one line more.
  if (request.messages.some((message) => message.role === 'user' && message.source.session === 'growth')) {
    const now = /## The seed now\n\n([\s\S]*?)(?:\n\n## |$)/.exec(kit.last)?.[1]?.trim() ?? '';
    const line = '- 回答的第一句是结论，依据随后。';
    // Long enough for the window to show that it is being drafted.
    return kit.wait(1500).then(() => ({ said: [{ type: 'text' as const, text: JSON.stringify({ seed: now === '(empty)' ? line : `${now}\n${line}`, lines: [{ line, notes: [1, 2] }], why: '回答以结论开头，依据随后。' }) }], calls: [], cost: kit.cost(260, 900), finish: 'end' as const }));
  }
  const task = TASKS.find((one) => kit.last.includes(one.when));
  if (task !== undefined) return kit.wait(task.slow === true ? 30_000 : 200).then(() => kit.say(task.said));
  const told = TOLD.find((one) => kit.last.includes(one.when));
  if (told === undefined) return undefined;
  if (kit.step > 0) return kit.say(told.said);
  // The seed as this session was given it (`session/prompt.ts`).
  const seed = /# How you work \(your seed, adjusted over time to this person\)\n\n([\s\S]*?)(?:\n\n# |$)/.exec(request.system)?.[1]?.trim() ?? '';
  return kit.wait(200).then(() =>
    kit.call([
      ...(told.line === undefined ? [] : [{ tool: 'seed', args: { text: `${seed}\n${told.line}`.trim(), why: `要求「${told.when}」。` } }]),
      ...(told.note === undefined ? [] : [{ tool: 'remember', args: { kind: 'correction', about: 'together', note: told.note, quote: told.when } }]),
    ]),
  );
};
