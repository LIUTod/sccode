/** A session as a person reads it: the conversation as it stands, a line for each step, no thinking, no program's words. */

import { describe, expect, it } from 'vitest';

import type { Fact, Line } from '@sccode/home/format';

import { exportMarkdown } from './export.ts';

const at = (s: number): string => new Date(Date.UTC(2026, 11, 22, 8, 0, s)).toISOString();
const clock = (s: number): string => {
  const then = new Date(at(s));
  const two = (n: number): string => String(n).padStart(2, '0');
  return `${String(then.getFullYear())}-${two(then.getMonth() + 1)}-${two(then.getDate())} ${two(then.getHours())}:${two(then.getMinutes())}`;
};
const record = (...facts: Fact[]): Line[] => facts.map((fact, line) => ({ ...fact, line }) as Line);

describe('exporting a session', () => {
  it('the turns as they stand (an undone one left out), words and steps; no thinking, no program\'s words', () => {
    const lines = record(
      { kind: 'session', at: at(0), format: 1, id: 's-1', project: '/code/shop', app: 'sccode', parent: null, from: null },
      { kind: 'turn-start', at: at(1), n: 1, after: 0, by: 'person' },
      { kind: 'said', at: at(1), who: 'person', text: 'Fix the price display.' },
      { kind: 'said', at: at(2), who: 'app', text: 'Working memory: about 52% in use.' },
      { kind: 'said', at: at(2), who: 'agent', parts: [{ type: 'think', text: 'Hmm, the rounding.', opaque: 'sig' }, { type: 'text', text: 'Looking at it.' }] },
      { kind: 'call', at: at(3), id: 'c1.1', tool: 'shell', args: { command: 'grep -n price src/cart.ts' } },
      { kind: 'gate', at: at(3), call: 'c1.1', allow: true, by: 'rule' },
      { kind: 'result', at: at(4), call: 'c1.1', ok: true, text: '12: const price = total / 100;\n13: return price;' },
      { kind: 'said', at: at(5), who: 'agent', text: 'Fixed: prices are rounded to cents now.' },
      { kind: 'turn-end', at: at(5), n: 1, reason: 'done' },
      { kind: 'turn-start', at: at(6), n: 2, after: 1, by: 'person' },
      { kind: 'said', at: at(6), who: 'person', text: 'Now break everything.' },
      { kind: 'turn-end', at: at(7), n: 2, reason: 'done' },
      { kind: 'undo', at: at(8), to: 1, by: 'person' },
      { kind: 'command', at: at(9), id: 'p1', command: 'npm test', cwd: '/code/shop', by: 'person' },
      { kind: 'command-end', at: at(10), id: 'p1', ok: false, text: '1 failed\n(exit code 1)', ms: 900 },
    );
    expect(exportMarkdown(lines)).toBe(
      [
        '# Fix the price display.',
        '',
        '- Project: `/code/shop`',
        `- Started: ${clock(0)}`,
        '- Session: s-1',
        '',
        '## Turn 1',
        '',
        '**User:** Fix the price display.',
        '',
        '**Agent:** Looking at it.',
        '',
        '- Run command `grep -n price src/cart.ts`',
        '',
        '  ```',
        '  12: const price = total / 100;',
        '  13: return price;',
        '  ```',
        '',
        '**Agent:** Fixed: prices are rounded to cents now.',
        '',
        '**Command run by the user:** `npm test` — failed',
        '',
        '```',
        '1 failed',
        '(exit code 1)',
        '```',
        '',
      ].join('\n'),
    );
  });

  it('a question to the person by its words, with all that was answered on one line', () => {
    const options = ['macOS', 'Windows', 'Linux'];
    const lines = record(
      { kind: 'session', at: at(0), format: 1, id: 's-1', project: '/code/shop', app: 'sccode', parent: null, from: null },
      { kind: 'turn-start', at: at(1), n: 1, after: 0, by: 'person' },
      { kind: 'call', at: at(3), id: 'c1.1', tool: 'ask', args: { question: 'Which systems?', options, multiple: true } },
      { kind: 'call', at: at(3), id: 'c1.2', tool: 'ask', args: { question: 'Which name?' } },
      { kind: 'result', at: at(4), call: 'c1.1', ok: true, text: 'Chosen:\n- macOS\n- Linux\nWritten: x64 first' },
      { kind: 'result', at: at(4), call: 'c1.2', ok: true, text: 'shop' },
      { kind: 'turn-end', at: at(5), n: 1, reason: 'done' },
    );
    expect(exportMarkdown(lines).split('\n').filter((line) => line.startsWith('- Ask '))).toEqual(['- Ask the user `Which systems?` — macOS; Linux; x64 first', '- Ask the user `Which name?` — shop']);
  });

  it('in the language of the window: the headings, the steps, how they came out', () => {
    const lines = record(
      { kind: 'session', at: at(0), format: 1, id: 's-1', project: '/code/shop', app: 'sccode', parent: null, from: null },
      { kind: 'turn-start', at: at(1), n: 1, after: 0, by: 'person' },
      { kind: 'said', at: at(1), who: 'person', text: '> 引用\n\n什么意思？' },
      { kind: 'call', at: at(3), id: 'c1.1', tool: 'read', args: { path: 'src/cart.ts' } },
      { kind: 'gate', at: at(3), call: 'c1.1', allow: true, by: 'rule' },
      { kind: 'result', at: at(4), call: 'c1.1', ok: false, text: 'src/cart.ts is not there' },
      { kind: 'said', at: at(5), who: 'agent', text: '文件不存在。' },
      { kind: 'turn-end', at: at(5), n: 1, reason: 'done' },
    );
    const said = exportMarkdown(lines, '价格显示', 'zh');
    expect(said).toContain(`# 价格显示\n\n- 项目：\`/code/shop\`\n- 开始时间：${clock(0)}\n- 会话编号：s-1\n\n## 第 1 轮\n`);
    // A quotation keeps its own line, or it would not be one.
    expect(said).toContain('**用户：**\n\n> 引用\n\n什么意思？');
    expect(said).toContain('- 读取 `src/cart.ts` — 失败：src/cart.ts is not there');
    expect(said).toContain('**Agent：** 文件不存在。');
    expect(said).not.toMatch(/Turn|User|failed|Session/);
  });

  it('of a long result its two ends and how much is between; a block no line of it can end', () => {
    const text = [...Array.from({ length: 100 }, (_, n) => `row ${String(n + 1)}`), '```', 'last'].join('\n');
    const lines = record(
      { kind: 'session', at: at(0), format: 1, id: 's-1', project: '/code/shop', app: 'sccode', parent: null, from: null },
      { kind: 'turn-start', at: at(1), n: 1, after: 0, by: 'person' },
      { kind: 'said', at: at(1), who: 'person', text: 'Go.' },
      { kind: 'call', at: at(3), id: 'c1.1', tool: 'shell', args: { command: 'for x in 1 2; do\n  echo `date`\ndone' } },
      { kind: 'gate', at: at(3), call: 'c1.1', allow: true, by: 'rule' },
      { kind: 'result', at: at(4), call: 'c1.1', ok: true, text },
      { kind: 'turn-end', at: at(5), n: 1, reason: 'done' },
    );
    const said = exportMarkdown(lines);
    expect(said).toContain('- Run command `for x in 1 2; do`\n\n  ```\n  for x in 1 2; do\n    echo `date`\n  done\n  ```\n\n  ````\n  row 1\n');
    expect(said).toContain('  row 12\n  … 84 lines omitted …\n  row 97\n');
    expect(said).toContain('  ```\n  last\n  ````');
    expect(said).not.toContain('row 50');
  });

  it('a handoff whole, set apart from what was said', () => {
    const lines = record(
      { kind: 'session', at: at(0), format: 1, id: 's-1', project: '/code/shop', app: 'sccode', parent: null, from: null },
      { kind: 'turn-start', at: at(1), n: 1, after: 0, by: 'person' },
      { kind: 'said', at: at(1), who: 'person', text: 'Go.' },
      { kind: 'forgot', at: at(2), keep_from: 4, by: 'agent', note: '## Handoff\n\nThe cart is done.' },
      { kind: 'turn-end', at: at(5), n: 1, reason: 'done' },
    );
    expect(exportMarkdown(lines)).toContain('**Handoff summary of earlier content:**\n\n> ## Handoff\n>\n> The cart is done.\n');
  });
});
