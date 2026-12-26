import { describe, expect, it } from 'vitest';

import { answerOfKey, cutsOf, growingCuts, pieceKey, piecesAt } from './pieces.ts';

const section = (n: number, more = ''): string => `### 第 ${String(n)} 节\n\n${'刷新令牌的请求没有设超时。'.repeat(30)}${more}\n\n- 加超时\n- 重试一次\n\n\`\`\`ts\nconst a = 1;\n\n\n## 不是标题\n\`\`\``;
const long = (sections: number, more?: string): string => Array.from({ length: sections }, (_, n) => section(n, more)).join('\n\n');

describe('a very long answer in pieces', () => {
  it('leaves an answer of a usual length whole', () => {
    const text = long(12);
    expect(text.length).toBeLessThan(9000);
    expect(cutsOf(text)).toEqual([]);
    expect(piecesAt(text, [])).toEqual([text]);
  });

  it('cuts before a heading, never inside code, and loses nothing', () => {
    const text = long(120);
    const cuts = cutsOf(text);
    const pieces = piecesAt(text, cuts);
    expect(pieces.length).toBeGreaterThan(8);
    for (const piece of pieces) expect(piece).toMatch(/^### 第/);
    expect(pieces.join('\n\n')).toBe(text);
    expect(Math.max(...pieces.slice(1).map((piece) => piece.length))).toBeLessThan(4500);
  });

  it('cuts long words without headings too', () => {
    const text = Array.from({ length: 160 }, (_, n) => `第 ${String(n)} 段。${'上游变慢时会一直等待。'.repeat(30)}`).join('\n\n');
    expect(piecesAt(text, cutsOf(text)).join('\n\n')).toBe(text);
    expect(cutsOf(text).length).toBeGreaterThan(3);
  });

  it('cuts words that arrive piece by piece where it cuts them whole, and never takes a cut back', () => {
    const text = long(120);
    const grow = growingCuts();
    let last: readonly number[] = [];
    for (let end = 1; end <= text.length; end += 7) {
      const cuts = grow(text.slice(0, end));
      expect(cuts.slice(0, last.length)).toEqual(last);
      if (cuts.length === last.length) expect(cuts).toBe(last.length === 0 ? cuts : last);
      last = cuts;
    }
    expect(grow(text)).toEqual(cutsOf(text));
    // Begun again after it broke off.
    expect(grow('又')).toEqual([]);
  });

  it('keeps together what is folded, and an answer with notes at its end', () => {
    const folded = `${long(20)}\n\n<details>\n<summary>全部</summary>\n\n${long(40)}\n\n</details>\n\n${long(20)}`;
    const [opens, closes] = [folded.indexOf('<details>'), folded.indexOf('</details>')];
    expect(cutsOf(folded).filter((cut) => cut > opens && cut < closes)).toEqual([]);
    expect(cutsOf(folded).length).toBeGreaterThan(0);
    expect(cutsOf(`${long(60, '[^1]')}\n\n[^1]: 出处`)).toEqual([]);
    expect(cutsOf(`${long(60, '[文档][1]')}\n\n[1]: https://example.com/a`)).toEqual([]);
  });

  it('names a piece by its answer', () => {
    expect([pieceKey('3:w0', 0), pieceKey('3:w0', 2)]).toEqual(['3:w0', '3:w0~2']);
    expect([answerOfKey('3:w0'), answerOfKey('3:w0~12')]).toEqual(['3:w0', '3:w0']);
  });
});
