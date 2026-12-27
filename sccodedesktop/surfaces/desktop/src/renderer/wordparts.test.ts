/** Footnotes, `<details>` and columns of numbers in an answer (`wordparts.ts`). */

import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import ReactMarkdown from 'react-markdown';
import remarkGfm from 'remark-gfm';
import { describe, expect, it } from 'vitest';

import { blockStates } from './stream.ts';
import { partsOf, remarkMarks, remarkTables } from './wordparts.ts';

const parts = (text: string, streaming = false) => partsOf(blockStates(text, streaming), streaming);
const html = (text: string): string => renderToStaticMarkup(createElement(ReactMarkdown, { remarkPlugins: [remarkGfm, remarkMarks, remarkTables], children: text }));

describe('footnotes over blocks', () => {
  it('the notes leave their place and stand at the end, numbered in the order of the marks', () => {
    const found = parts('用 5 秒[^b]，重试一次[^a]。\n\n[^a]: 只重试 GET。\n[^b]: 上游建议。\n\n    第二段。\n\n结束。');
    expect(found.parts.map((part) => (part.kind === 'words' ? part.text : ''))).toEqual(['用 5 秒[^b]，重试一次[^a]。', '结束。']);
    expect(found.numbers).toEqual({ b: 1, a: 2 });
    expect(found.notes).toEqual([{ id: 'b', number: 1, text: '上游建议。\n\n第二段。' }, { id: 'a', number: 2, text: '只重试 GET。' }]);
  });

  it('a mark without its note: numbered while the words arrive, words once they are all here', () => {
    expect(parts('用 5 秒[^1]。', true).numbers).toEqual({ 1: 1 });
    expect(parts('用 5 秒[^1]。').numbers).toEqual({});
  });

  it('a note nothing points to is still said; code is not read for marks', () => {
    expect(parts('`a[^x]`\n\n```\nb[^y]\n```\n\n[^z]: 说明').numbers).toEqual({ z: 1 });
  });

  it('a mark in a block of its own, where the parser knows no note, is a mark', () => {
    expect(html('值[^1]和[^两]，`[^3]`')).toBe('<p>值<sup data-note="1">[^1]</sup>和<sup data-note="两">[^两]</sup>，<code>[^3]</code></p>');
  });
});

describe('links whose addresses stand in another block', () => {
  const words = (text: string, streaming = false): string[] => parts(text, streaming).parts.map((part) => (part.kind === 'words' ? part.text : ''));
  it('have them under the blocks they are in, and no others', () => {
    expect(words('见 [文档][1] 与 [Docs]。\n\n别处 [x](y) [2]: 无\n\n```\n[文档][1]\n```\n\n[1]: https://example.com/a\n[docs]: <https://example.com/b> "名"')).toEqual([
      '见 [文档][1] 与 [Docs]。\n\n[1]: https://example.com/a\n[docs]: <https://example.com/b> "名"',
      '别处 [x](y) [2]: 无',
      '```\n[文档][1]\n```',
      '[1]: https://example.com/a\n[docs]: <https://example.com/b> "名"',
    ]);
  });
  it('are the words as they are until those have come', () => {
    expect(words('见 [文档][1]。\n\n后', true)).toEqual(['见 [文档][1]。', '后']);
  });
});

describe('details over blocks', () => {
  it('its blocks are its own, closed unless it says open', () => {
    const found = parts('前。\n\n<details>\n<summary>完整<b>日志</b></summary>\n\n```\na\n\nb\n```\n\n第二段\n\n</details>\n\n后。');
    expect(found.parts).toEqual([
      { kind: 'words', at: 0, text: '前。', plain: false },
      { kind: 'details', at: 1, summary: '完整日志', open: false, inner: '```\na\n\nb\n```\n\n第二段' },
      { kind: 'words', at: 5, text: '后。', plain: false },
    ]);
  });

  it('in one block, one within another, open, and not yet closed', () => {
    expect(parts('<details open><summary>甲</summary>乙</details>丙').parts).toEqual([
      { kind: 'details', at: 0, summary: '甲', open: true, inner: '乙' },
      { kind: 'words', at: 0.5, text: '丙', plain: false },
    ]);
    expect(parts('<details><summary>甲</summary>\n\n<details><summary>乙</summary>\n\n丙\n\n</details>\n\n丁\n\n</details>').parts).toHaveLength(1);
    expect(parts('<details>\n<summary>日志</summary>\n\n第一行', true).parts).toEqual([{ kind: 'details', at: 0, summary: '日志', open: false, inner: '第一行' }]);
  });
});

describe('columns of numbers', () => {
  const table = (rows: string, rule = '|---|---|---|'): string[] => [...html(`| 接口 | 状态 | 时间 |\n${rule}\n${rows}`).matchAll(/<th(?: style="text-align:(\w+)")?>/g)].map((found) => found[1] ?? '');
  it('stand at the right, unless the words say how they stand', () => {
    expect(table('| /a | 500 | 14:32:11 |\n| /b | 1,200 ms | 14:32:15 |')).toEqual(['', 'right', '']);
    expect(table('| /a | 500 | 1 |\n| /b | 无 | — |')).toEqual(['', '', 'right']);
    expect(table('| /a | 500 | 1 |', '|---|:---|---|')).toEqual(['', 'left', 'right']);
  });
});

describe('cells that may go on to another line', () => {
  const cells = (row: string): (string | undefined)[] => [...html(`| 接口 | 说明 | 其他 |\n|---|---|---|\n| ${row} |`).matchAll(/<td(?: class="(\w+)")?/g)].map((found) => found[1]);
  it('those with more in them than short words, a number or a time', () => {
    expect(cells('`/api/login` | 上游变慢时先返回错误，再由客户端重试一次 | 5003 ms')).toEqual([undefined, 'long', undefined]);
    expect(cells('2026-12-27 14:32:11 | The page keeps waiting for it | 4.12.0 (build 8812)')).toEqual([undefined, 'long', undefined]);
    expect(cells('**刷新超时**，已由客户端重试 | 上游变慢时先返回错误，再重试 | ')).toEqual([undefined, 'long', undefined]);
  });
});
