/** The words an answer is found by before it is drawn, or closed, against those on the page once it is: read by the parser that draws them, and faster where nothing is left to it. */

import { createElement, type ReactNode } from 'react';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';

import { openPage, type Page, type PageElement } from './pagekit.ts';
import { plainWords } from './plainwords.ts';

// Formulas and diagrams stay the words they are of.
vi.mock('./engines.ts', async (real) => ({ ...(await real<object>()), engine: () => Promise.resolve(undefined) }));

let page: Page;
let drawnWords: (markdown: string) => string;
let lines: (markdown: string, under?: ReactNode) => Promise<readonly string[]>;
const told = (words: string): readonly string[] => words.split('\n').map((line) => line.trim()).filter((line) => line !== '');

beforeAll(async () => {
  page = openPage();
  Object.assign(window, { addEventListener: () => {} });
  const { act } = await import('react');
  const { createRoot } = await import('react-dom/client');
  const { Markdown } = await import('./markdown.tsx');
  const { stretchesIn } = await import('./onpage.ts');
  const { drawnOf, heldIn } = await import('./find.ts');
  ({ drawnWords } = await import('./drawnwords.ts'));
  /** What the page shows of an answer, a line for each stretch of words; of what is closed and of drawings, what they say. */
  lines = async (markdown, under) => {
    const place = document.createElement('div') as unknown as PageElement;
    page.root.appendChild(place);
    const root = createRoot(place as never);
    await act(async () => root.render(createElement('div', null, createElement(Markdown, { text: markdown }), under)));
    const said: string[] = [];
    stretchesIn(place as unknown as Element, (texts) => said.push(texts.map((one) => one.nodeValue).join('')), (one) => said.push((drawnOf.get(one) ?? heldIn.get(one))!()));
    await act(async () => root.unmount());
    page.root.removeChild(place);
    return told(said.join('\n'));
  };
}, 60_000);
afterAll(() => vi.unstubAllGlobals());

const LONG = `\`\`\`ts\n${Array.from({ length: 30 }, (_, at) => `const part${String(at)} = read('a & b') ?? "<none>";`).join('\n')}\n\`\`\``;
const ANSWERS: Readonly<Record<string, string>> = {
  'bold, code and links in a line': 'The **refresh `token`** of `src/auth.ts` has *no* timeout, see [the ~~old~~ settings](https://docs.example.com/a?b=c).',
  'names with marks in them': 'Call `__init__` and `src/**/*.ts`, not snake_case_name, 2 * 3 * 4 or a\\*b, &amp; so on.',
  'marks that are none': 'A ** b ** c, **"quoted"**after, and __all__ of it',
  'bold in a sentence without spaces': '**注意：**后面，这是**“重要”**的，执行**`npm i`（推荐）**即可。',
  'headings': '# One `two`\n\n## Three ##\n\nFour\n====\n\nFive\n---\n\nsix',
  'lists': '- one **two**\n- three\n  - four\n  five\n- [x] done\n- [ ] open\n\n1. first\n2. second\n\n   more of it\n\n* a\n+ b',
  'lines broken in a paragraph': 'one\ntwo  \nthree\\\nfour',
  'a quote and an alert': '> said *so*\n> again\n\n> [!WARNING]\n> Take **care**.',
  'a table': '| Name | Size |\n|---|---:|\n| `a | b` | 12 |\n| **big** one | 3 |',
  'code, coloured, long, of no language, indented': `\`\`\`ts\nconst needle = "a <b> & 'c'";\n\`\`\`\n\n${LONG}\n\n\`\`\`\nplain ** text\n\`\`\`\n\n    indented **code**\n\n- in a list\n\n  \`\`\`sh\n  ls -la | wc\n  \`\`\``,
  'a change': '```diff\n- const a = 1;\n+ const a = 2;\n```',
  'formulas': 'By $a_1 + b$ and\n\n$$\n\\frac{a}{b}\n$$\n\n```math\nx^2\n```',
  'a diagram': '```mermaid\ngraph TD\n  A[Start] --> B\n```',
  'pictures': 'See ![the plan](docs/plan.png) and ![](https://img.example.com/a.png) and [![badge](https://img.example.com/b.svg)](https://example.com).',
  'notes': 'Said[^1] twice[^b], not[^none].\n\n[^1]: The first `note`.\n[^b]: The **other**.',
  'what stands folded': 'Before\n\n<details><summary>More <b>of</b> it</summary>\n\nInside **bold** `code`\n\n- a\n- b\n\n</details>\n\nAfter',
  'marks of the page itself': 'Press <kbd>Ctrl</kbd> or <br> here<!-- not this -->\n\n<div>\nraw **words**\n</div>\n\n<br>\n\n<!-- nor this -->\n\n| a |\n|---|\n| one<br/>**two** |',
  'addresses': 'At https://example.com/a_b_c and www.example.com, or me@example.com. <https://example.com/x>',
  'links by a name': 'See [the **docs**][1] and [that].\n\n- [x][1]\n\n[1]: https://example.com/a\n[that]: https://example.com/b',
  'rules between': 'one\n\n---\n\ntwo\n\n***\n\nthree',
};

describe('the words of an answer that is not drawn', () => {
  for (const [what, answer] of Object.entries(ANSWERS))
    it(`are those on the page: ${what}`, async () => {
      expect(told(drawnWords(answer))).toEqual(await lines(answer));
    });

  it('are without what can be done with them, which stands under them', async () => {
    expect(await lines('Said on the way.', createElement('div', { className: 'line-acts answer-acts' }, createElement('button', null, createElement('span', null, 'Quote'))))).toEqual(['Said on the way.']);
  });

  it('run on over what is coloured or bold, and not from one block, cell or item into the next', () => {
    const has = (answer: string, words: string): boolean => drawnWords(answer).includes(words);
    expect(has('刷新**令牌**没有 `setTimeout`', '刷新令牌没有 setTimeout')).toBe(true);
    expect([has('one\n\ntwo', 'onetwo'), has('| one | two |\n|---|---|\n| three | four |', 'onetwo'), has('- one\n- two', 'one two'), has('one![two](https://a.example.com/b.png)', 'onetwo')]).toEqual([false, false, false, false]);
  });

  /** The same ones each time. */
  const chance = (seed: number) => {
    let now = seed;
    const any = (of: number): number => ((now = (now * 48_271) % 2_147_483_647), now % of);
    const some = (most: number, make: () => string): string => Array.from({ length: 1 + any(most) }, make).join('');
    return { any, some, one: (of: readonly string[]): string => of[any(of.length)]! };
  };
  /** Of so many answers those of which the page says other words. */
  const wrong = async (times: number, make: () => string): Promise<readonly object[]> => {
    const found: object[] = [];
    for (let n = 0; n < times; n += 1) {
      const answer = make();
      const [said, drawn] = [told(drawnWords(answer)), await lines(answer)];
      if (said.join('\n') !== drawn.join('\n')) found.push({ answer, said, drawn });
    }
    return found.slice(0, 8);
  };
  const MARKS = ['word', '令牌', ' ', ' ', ' ', '\n', '\n\n', '**', '**', '*', '_', '__', '`', '`', '``', '~~', '~', '# ', '- ', '1. ', '> ', '* ', '    ', '.', '，', '"', ')', '(', '[', ']', '](a.ts)', '|', '\\', '&lt;', '<b>', '<br>', '<!-- a -->', '<', '&', '---', '+', '=', 'a_b', '$', '!', '  \n', ':', '//', '@', '10', '#', 'www.a.com', '[^1]', '\t'];

  it('are those on the page whatever marks come together', async () => {
    const { some, one } = chance(7);
    expect(await wrong(1000, () => some(13, () => one(MARKS)))).toEqual([]);
  }, 60_000);

  it('are those on the page however lists, quotes, headings and tables stand in one another', async () => {
    const { any, some, one } = chance(11);
    const INDENTS = ['', '', '', '', ' ', '  ', '  ', '   ', '   ', '    ', '      '];
    const BEGINS = ['', '', '', '- ', '- ', '- ', '* ', '+ ', '1. ', '1. ', '2. ', '3) ', '> ', '> > ', '# ', '## ', '- [x] ', '-     ', '-', '***', '---', '```', '| a | b |\n|---|---|\n| c | ', '| '];
    const WORDS = ['word', 'one two', '**bold** word', '**bold', 'after** it', '`code`', '`co**de`', '[link](a.ts)', '[**link** `b`](https://a.com/x_y)', 'a_b', '~5 秒', 'a < b', 'R&D', '$5', 'C:\\dir', '2 * 3', '「令牌」**注意：**后', '[a]', '[a]: b', '![p](a.png)', '|', ' | ', ' |', 'https://a.com', '#', '=', '===', '-'];
    expect(await wrong(1000, () => some(6, () => `${one(INDENTS)}${one(BEGINS)}${some(3, () => `${one(WORDS)}${one(['', ' ', ' '])}`)}${any(4) === 0 ? '\n\n' : '\n'}`))).toEqual([]);
  }, 60_000);

  it('are read without the parser where they are plain', () => {
    const plain = ['# One `two`', 'one **two**\nthree, `four` and ~5 or $6', '- one [two](a.ts)\n  - **three**\n  four\n- [ ] five\n\n  six', '1. one\n2. two\n\n3. three', '> said\n> - one', '| a | b |\n|---|--:|\n| `c` | **d** |', '## One\ntwo'];
    expect(plain.map((one) => plainWords(one)?.split('\n'))).toEqual([['One two'], ['one two', 'three, four and ~5 or $6'], ['one two', 'three', 'four', 'five', 'six'], ['one', 'two', 'three'], ['said', 'one'], ['a', 'b', 'c', 'd'], ['One', 'two']]);
    expect(['one *two*', 'one \\* two', '&amp;', '<b>one</b>', '[^1]', 'one\n---', '![one](a.png)', '- one\n\n      two'].map(plainWords)).toEqual(Array(8).fill(undefined));
  });
});
