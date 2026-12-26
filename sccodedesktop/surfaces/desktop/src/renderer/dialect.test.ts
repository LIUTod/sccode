/** Where a model's words are read otherwise than the letter of Markdown: what the page makes of them, and that the rest stays as it was. */

import { createElement } from 'react';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';

import { openPage, type Page, type PageElement } from './pagekit.ts';

// Formulas stay the words they are of.
vi.mock('./engines.ts', async (real) => ({ ...(await real<object>()), engine: () => Promise.resolve(undefined) }));

let page: Page;
/** What the page shows of an answer: its words in the elements that say something of them. */
let shown: (markdown: string) => Promise<string>;

const PASSED: ReadonlySet<string> = new Set(['div', 'span']);
const LEFT_OUT: ReadonlySet<string> = new Set(['button', 'svg']);
function seen(node: PageElement): string {
  if (node.nodeType === 3) return node.nodeValue!;
  const [tag, inner] = [node.tagName.toLowerCase(), node.childNodes.map((one) => seen(one as PageElement)).join('')];
  if (LEFT_OUT.has(tag) || node.classList.contains('code-head')) return '';
  if (node.classList.contains('formula-source')) return `<math>${inner}</math>`;
  if (tag === 'a') return `<a ${node.getAttribute('href') ?? ''}>${inner}</a>`;
  return PASSED.has(tag) ? inner : `<${tag}>${inner}</${tag}>`;
}
/** Of one paragraph. */
const line = async (markdown: string): Promise<string> => (await shown(markdown)).replace(/^<p>(.*)<\/p>$/s, '$1');

beforeAll(async () => {
  page = openPage();
  Object.assign(window, { addEventListener: () => {} });
  const { act } = await import('react');
  const { createRoot } = await import('react-dom/client');
  const { Markdown } = await import('./markdown.tsx');
  shown = async (markdown) => {
    const place = document.createElement('div') as unknown as PageElement;
    page.root.appendChild(place);
    const root = createRoot(place as never);
    await act(async () => root.render(createElement(Markdown, { text: markdown })));
    const said = seen(place);
    await act(async () => root.unmount());
    page.root.removeChild(place);
    return said;
  };
}, 60_000);
afterAll(() => vi.unstubAllGlobals());

const each = (what: string, cases: Readonly<Record<string, string>>): void => {
  for (const [said, drawn] of Object.entries(cases)) it(`${what}: ${said}`, async () => expect(await line(said)).toBe(drawn));
};

describe('an address written as itself', () => {
  const to = (address: string, said = address): string => `<a ${address}>${said}</a>`;
  each('ends where the sentence goes on', {
    '打开 http://localhost:5173，点登录；然后看': `打开 ${to('http://localhost:5173')}，点登录；然后看`,
    '请访问https://example.com/a，然后继续。': `请访问${to('https://example.com/a')}，然后继续。`,
    'https://example.com，然后': `${to('https://example.com')}，然后`,
    '（见 https://example.com/a?b=c&d=1）。': `（见 ${to('https://example.com/a?b=c&d=1')}）。`,
    '“https://example.com/a”与《https://example.com/b》': `“${to('https://example.com/a')}”与《${to('https://example.com/b')}》`,
    'https://example.com/a——然后': `${to('https://example.com/a')}——然后`,
    'https://example.com/a.），好': `${to('https://example.com/a')}.），好`,
    '先 https://example.com/a、https://example.com/b。': `先 ${to('https://example.com/a')}、${to('https://example.com/b')}。`,
  });
  each('leaves what follows it to be read', {
    '**https://example.com/a**，或 `b`': `<strong>${to('https://example.com/a')}</strong>，或 <code>b</code>`,
    'https://example.com/a，**重要**，`npm i`': `${to('https://example.com/a')}，<strong>重要</strong>，<code>npm i</code>`,
  });
  each('has no letter of the sentence in its host', {
    '访问http://localhost:5173查看': `访问${to('http://localhost:5173')}查看`,
    '在https://example.com上': `在${to('https://example.com')}上`,
    '在 www.example.com上': `在 ${to('http://www.example.com', 'www.example.com')}上`,
  });
  each('ends with what closes around it', {
    '访问**http://localhost:5173**查看': `访问<strong>${to('http://localhost:5173')}</strong>查看`,
    '(见 https://example.com/a)然后': `(见 ${to('https://example.com/a')})然后`,
    '打开"https://example.com/a"看,再开https://example.com/b,然后': `打开"${to('https://example.com/a')}"看,再开${to('https://example.com/b')},然后`,
  });
  each('ends there too without its scheme, and in brackets', {
    '官网：www.example.com，电话见下': `官网：${to('http://www.example.com', 'www.example.com')}，电话见下`,
    '见 www.example.com/a，好': `见 ${to('http://www.example.com/a', 'www.example.com/a')}，好`,
    '[见 https://example.com/a，好]': `[见 ${to('https://example.com/a')}，好]`,
  });
  each('is whole where it has such letters itself', {
    'https://zh.wikipedia.org/wiki/人工智能 与': `${to('https://zh.wikipedia.org/wiki/%E4%BA%BA%E5%B7%A5%E6%99%BA%E8%83%BD', 'https://zh.wikipedia.org/wiki/人工智能')} 与`,
    'https://zh.wikipedia.org/wiki/C语言，好': `${to('https://zh.wikipedia.org/wiki/C%E8%AF%AD%E8%A8%80', 'https://zh.wikipedia.org/wiki/C语言')}，好`,
    'https://zh.wikipedia.org/wiki/苹果_(公司)官网 与': `${to('https://zh.wikipedia.org/wiki/%E8%8B%B9%E6%9E%9C_(%E5%85%AC%E5%8F%B8)%E5%AE%98%E7%BD%91', 'https://zh.wikipedia.org/wiki/苹果_(公司)官网')} 与`,
    'https://www.例子.com/a 与': `${to('https://www.%E4%BE%8B%E5%AD%90.com/a', 'https://www.例子.com/a')} 与`,
  });
  each('stays as it was otherwise', {
    'see https://example.com/a_(b)?c=d&e=f#g, and': `see ${to('https://example.com/a_(b)?c=d&e=f#g')}, and`,
    '(https://example.com/a).': `(${to('https://example.com/a')}).`,
    '<https://example.com/a，b> 与': `${to('https://example.com/a%EF%BC%8Cb', 'https://example.com/a，b')} 与`,
    '[文档](https://example.com/a_(b)?c=d)，然后': `${to('https://example.com/a_(b)?c=d', '文档')}，然后`,
    '[文档，全](https://example.com/说明，一)后': `${to('https://example.com/%E8%AF%B4%E6%98%8E%EF%BC%8C%E4%B8%80', '文档，全')}后`,
    '[https://example.com/a，b](https://example.com/c)': to('https://example.com/c', 'https://example.com/a，b'),
    '`https://example.com/a，b`': '<code>https://example.com/a，b</code>',
  });
});

describe('a tilde', () => {
  each('alone is one', {
    '需要 3~5 天，费用 100~200 元。': '需要 3~5 天，费用 100~200 元。',
    '改 ~/.zshrc、~/.bashrc 两个文件': '改 ~/.zshrc、~/.bashrc 两个文件',
    '约~100MB到~200MB': '约~100MB到~200MB',
  });
  each('with a second strikes out, and is itself in code', {
    '是~~删除~~的': '是<del>删除</del>的',
    'the ~~old~~ one': 'the <del>old</del> one',
    '`~/a` 与 `~/b`': '<code>~/a</code> 与 <code>~/b</code>',
  });
});

describe('a dollar sign', () => {
  each('is one before an amount or a name', {
    '$5 now and $10 later': '$5 now and $10 later',
    '原价 $100，折后 $80。': '原价 $100，折后 $80。',
    '从$100涨到$200，再到$300': '从$100涨到$200，再到$300',
    '$5/$10, then US$5，HK$10': '$5/$10, then US$5，HK$10',
    '设 $HOME 和 $PATH': '设 $HOME 和 $PATH',
    '设$HOME和$PATH': '设$HOME和$PATH',
    '`echo $A` 和 $B，或者 "${C}" 与 $D。': '<code>echo $A</code> 和 $B，或者 "${C}" 与 $D。',
    '每月 $20，面积是 $x^2$。': '每月 $20，面积是 <math>x^2</math>。',
    '在 ${A}/${B} 下': '在 ${A}/${B} 下',
    '只有 $5': '只有 $5',
  });
  each('begins a formula, and ends it', {
    '面积 $x^2$ 与 $n$。': '面积 <math>x^2</math> 与 <math>n</math>。',
    '$\\alpha$ 和 $\\beta$': '<math>\\alpha</math> 和 <math>\\beta</math>',
    '$ \\alpha $ 和 $ \\beta $': '<math>\\alpha</math> 和 <math>\\beta</math>',
    '$速度 = \\frac{路程}{時間}$': '<math>速度 = \\frac{路程}{時間}</math>',
    '功率 $P_{总}$ 是': '功率 <math>P_{总}</math> 是',
    '令$a+b$为和，$f(x) = 2x$': '令<math>a+b</math>为和，<math>f(x) = 2x</math>',
    '1920$\\times$1080': '1920<math>\\times</math>1080',
    'the $n$th and $$a b$$ one': 'the <math>n</math>th and <math>a b</math> one',
    '`$x$` and \\$5 or \\$6': '<code>$x$</code> and $5 or $6',
  });
  it('twice on a line of its own begins a formula on lines of its own', async () => {
    expect(await shown('$$\n速度 = 5\n$$')).toBe('<math>速度 = 5</math>');
  });
});

describe('two stars', () => {
  each('are bold with a mark within them and a letter right outside', {
    '**注意：**请先备份。': '<strong>注意：</strong>请先备份。',
    '这是**“重要”**的内容，用**`code`**看，执行**npm install（推荐）**即可。': '这是<strong>“重要”</strong>的内容，用<strong><code>code</code></strong>看，执行<strong>npm install（推荐）</strong>即可。',
    '先**停止服务。**再**（全部）**删除': '先<strong>停止服务。</strong>再<strong>（全部）</strong>删除',
    '***很重要。***然后': '<em><strong>很重要。</strong></em>然后',
    '**「注意」**と**（重要）**です': '<strong>「注意」</strong>と<strong>（重要）</strong>です',
    '**주의:**백업하세요': '<strong>주의:</strong>백업하세요',
  });
  it('are so in a list and a table', async () => {
    expect(await shown('- **原因：**没有配置\n- **结果**：好')).toBe('<ul>\n<li><strong>原因：</strong>没有配置</li>\n<li><strong>结果</strong>：好</li>\n</ul>');
    expect(await shown('| 甲 |\n|---|\n| **修复（推荐）：**加上 |')).toContain('<strong>修复（推荐）：</strong>加上');
  });
  each('are what they were otherwise', {
    'a **bold** word, **"quoted"** and __this__ too': 'a <strong>bold</strong> word, <strong>"quoted"</strong> and <strong>this</strong> too',
    '**Done.**Next and **a (b)**c': '**Done.**Next and **a (b)**c',
    'A ** b ** c, 2 ** 3': 'A ** b ** c, 2 ** 3',
    '甲 ** 乙 ** 丙': '甲 ** 乙 ** 丙',
    '数量*（单价+税）*折扣': '数量*（单价+税）*折扣',
    '变量_（旧）_备份与 `**注意：**请`': '变量_（旧）_备份与 <code>**注意：**请</code>',
    '\\*\\*注意：\\*\\*请': '**注意：**请',
    'an *old* and *“new”* one': 'an <em>old</em> and <em>“new”</em> one',
  });
});

describe('a list with blank lines in it', () => {
  it('has its words, its code and its lists in the items they are written in', async () => {
    expect(await shown('1. 甲\n\n    说明\n\n    ```bash\n    npm i\n\n    npm test\n    ```\n\n2. 乙')).toBe('<ol>\n<li>\n<p>甲</p>\n<p>说明</p>\n<pre><code>npm i\n\nnpm test</code></pre>\n</li>\n</ol><ol>\n<li>乙</li>\n</ol>');
    expect(await shown('- 外\n\n  - 内一\n\n  - 内二')).toBe('<ul>\n<li>\n<p>外</p>\n<ul>\n<li>\n<p>内一</p>\n</li>\n<li>\n<p>内二</p>\n</li>\n</ul>\n</li>\n</ul>');
  });
  it('ends where the words go on beside it', async () => {
    expect(await shown('- 甲\n\n正文\n\n    npm i')).toBe('<ul>\n<li>甲</li>\n</ul><p>正文</p><pre><code>npm i</code></pre>');
  });
});

describe('HTML in an answer', () => {
  it('breaks a line, in a cell of a table too', async () => {
    expect(await line('第一行<br>第二行<br />第三行')).toBe('第一行<br></br>\n第二行<br></br>\n第三行');
    expect(await shown('| 甲 |\n|---|\n| 一<br>**二** |')).toContain('<td>一<br></br>\n<strong>二</strong></td>');
  });
  it('that is for no reader is left out', async () => {
    expect(await line('前<!-- 注释 -->后')).toBe('前后');
    expect(await shown('前\n\n<!-- 注释\n二 -->\n\n<br>\n\n后')).toBe('<p>前</p><p>后</p>');
  });
  it('is the words it is otherwise, and in code', async () => {
    expect(await line('按 <kbd>Ctrl</kbd>，H<sub>2</sub>O，`<br>` 与 `<!-- a -->`')).toBe('按 <kbd>Ctrl</kbd>，H<sub>2</sub>O，<code><br></code> 与 <code><!-- a --></code>');
    expect(await shown('<div>\n一<br>二\n</div>')).toBe('<div>\n一<br>二\n</div>');
  });
});

describe('a link by a name', () => {
  it('goes to the address the answer ends with', async () => {
    expect(await shown('见 [文档][1] 与 [2]。\n\n[1]: https://example.com/a\n[2]: https://example.com/b')).toBe('<p>见 <a https://example.com/a>文档</a> 与 <a https://example.com/b>2</a>。</p>');
    expect(await shown('- 甲\n- [文档][]\n\n[文档]: https://example.com/a')).toBe('<ul>\n<li>甲</li>\n<li><a https://example.com/a>文档</a></li>\n</ul>');
  });
  it('without one is the words it is', async () => {
    expect(await shown('见 [文档][1]，`a[1]`。\n\n后')).toBe('<p>见 [文档][1]，<code>a[1]</code>。</p><p>后</p>');
  });
});
