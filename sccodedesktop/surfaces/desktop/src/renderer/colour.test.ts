/** A file's text coloured line by line, and marks laid over the colours. */

import { describe, expect, it } from 'vitest';

import { colouredLines, languageOf, markHtml, plainHtml } from './colour.ts';

const plain = (html: string): string => html.replace(/<[^>]*>/g, '').replaceAll('&lt;', '<').replaceAll('&gt;', '>').replaceAll('&quot;', '"').replaceAll('&#x27;', "'").replaceAll('&amp;', '&');

describe('the language of a file', () => {
  it('by its ending, or its whole name', () => {
    expect(languageOf('/p/src/a.ts')).toBe('typescript');
    expect(languageOf('C:\\p\\src\\App.TSX')).toBe('typescript');
    expect(languageOf('Dockerfile')).toBe('bash');
    expect(languageOf('/p/.env.example')).toBe('ini');
    expect(languageOf('/p/notes.txt')).toBeUndefined();
    expect(languageOf('/p/数据.json')).toBe('json');
  });
});

describe('coloured lines', () => {
  it('as many as the text has, each closed in itself, saying the same words', () => {
    const text = 'const a = `one\ntwo ${b}\nthree`;\n/* over\n * lines */\nif (a < 1 && b > "2") {}\n';
    const lines = colouredLines(text, 'typescript')!;
    expect(lines.map(plain)).toEqual(text.replace(/\n$/, '').split('\n'));
    for (const line of lines) expect((line.match(/<span/g) ?? []).length).toBe((line.match(/<\/span>/g) ?? []).length);
    // The comment's second line is still a comment.
    expect(lines[4]).toMatch(/^<span class="hljs-comment">/);
  });

  it('a language not known: none', () => {
    expect(colouredLines('a', 'klingon')).toBeUndefined();
    expect(colouredLines('a', undefined)).toBeUndefined();
  });
});

describe('marks over the colours', () => {
  it('count characters, not the signs that stand for them, and stay inside the colours', () => {
    const html = '<span class="k">if</span> (a &lt; <span class="s">&quot;xy&quot;</span>)';
    // `if (a < "xy")`: from the sign < to the x.
    expect(markHtml(html, [[6, 10]])).toBe('<span class="k">if</span> (a <mark>&lt; </mark><span class="s"><mark>&quot;x</mark>y&quot;</span>)');
  });

  it('none: the same', () => {
    expect(markHtml('<b>a</b>', [])).toBe('<b>a</b>');
  });

  it('plain text is escaped first', () => {
    expect(markHtml(plainHtml('<a> & b'), [[4, 5]])).toBe('&lt;a&gt; <mark>&amp;</mark> b');
  });
});
