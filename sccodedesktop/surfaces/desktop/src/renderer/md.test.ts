import { describe, expect, it } from 'vitest';

import { addressOf, alertOf, csvOf, diagramKind, diagramView, diagramWidth, foldOf, markdownTableOf, mathOf, remarkAlerts, standaloneSvg } from './md.ts';

describe('the parts of the model’s Markdown (prototype 2.5)', () => {
  it('code longer than 20 lines is folded to 19; shorter code is whole', () => {
    const lines = (n: number): string => Array.from({ length: n }, (_, i) => `line ${String(i + 1)}`).join('\n');
    expect(foldOf(lines(20))).toEqual({ lines: 20, folded: false, head: lines(20) });
    const long = foldOf(lines(86));
    expect(long.folded).toBe(true);
    expect(long.lines).toBe(86);
    expect(long.head).toBe(lines(19));
    expect(foldOf(`${lines(3)}\n`).lines).toBe(3);
  });

  it('a block that grows line by line never gets lower: folded, it is one line less, and the button under it is higher than a line', () => {
    const shown = (n: number): number => foldOf(Array.from({ length: n }, () => 'x').join('\n')).head.split('\n').length;
    for (let n = 1; n < 60; n += 1) expect(shown(n + 1)).toBeGreaterThanOrEqual(shown(n) - 1);
  });

  it('a table copied as CSV quotes what needs quoting', () => {
    expect(csvOf([['name', 'note'], ['a, b', 'say "hi"'], ['two\nlines', 'plain']])).toBe('name,note\r\n"a, b","say ""hi"""\r\n"two\nlines",plain');
  });

  it('a table copied as Markdown keeps its shape: pipes escaped, a header rule', () => {
    expect(markdownTableOf([['a', 'b|c'], ['1', '2']])).toBe('| a | b\\|c |\n| --- | --- |\n| 1 | 2 |');
  });

  it('an alert is a quote whose first line is a marker; anything else stays a quote', () => {
    expect(alertOf('[!NOTE]\nRetry once.')).toEqual({ kind: 'note', rest: 'Retry once.' });
    expect(alertOf('[!warning] Tokens expire.')).toEqual({ kind: 'warning', rest: 'Tokens expire.' });
    expect(alertOf('[!CAUTION]')).toEqual({ kind: 'caution', rest: '' });
    expect(alertOf('Just a quote')).toBeUndefined();
    expect(alertOf('[!OTHER] no')).toBeUndefined();
  });

  it('the plugin turns such a quote into an alert and leaves the marker out', () => {
    const tree = {
      type: 'root',
      children: [
        { type: 'blockquote', children: [{ type: 'paragraph', children: [{ type: 'text', value: '[!WARNING]\nTokens expire.' }] }] },
        { type: 'blockquote', children: [{ type: 'paragraph', children: [{ type: 'text', value: 'A plain quote.' }] }] },
      ],
    };
    remarkAlerts()(tree);
    const [alert, quote] = tree.children as { data?: { hName?: string; hProperties?: Record<string, unknown> }; children: { children: { value: string }[] }[] }[];
    expect(alert!.data?.hName).toBe('div');
    expect(alert!.data?.hProperties).toEqual({ className: ['alert', 'alert-warning'], dataAlert: 'warning' });
    expect(alert!.children[0]!.children[0]!.value).toBe('Tokens expire.');
    expect(quote!.data).toBeUndefined();
  });

  it('a formula is told from code by the classes the math plugin gives it', () => {
    expect(mathOf(['language-math', 'math-inline'])).toBe('inline');
    expect(mathOf(['language-math', 'math-display'])).toBe('display');
    expect(mathOf(['language-ts'])).toBeUndefined();
    expect(mathOf(undefined)).toBeUndefined();
  });

  it('a diagram’s kind is read from its first word, past comments and front matter', () => {
    expect(diagramKind('flowchart TD\n  A --> B')).toBe('flowchart');
    expect(diagramKind('graph LR\n  A --> B')).toBe('flowchart');
    expect(diagramKind('%% a note\nsequenceDiagram\n  A->>B: hi')).toBe('sequence');
    expect(diagramKind('---\ntitle: Login\n---\nstateDiagram-v2\n  [*] --> A')).toBe('state');
    expect(diagramKind('pie title Usage\n  "a": 1')).toBe('pie');
    expect(diagramKind('something else')).toBeUndefined();
  });

  it('a diagram is drawn as it was made, smaller when it is tall, never too small to read', () => {
    expect(diagramWidth({ width: 300, height: 200 })).toBe(300);
    expect(diagramWidth({ width: 300, height: 600 })).toBe(240);
    expect(diagramWidth({ width: 300, height: 4000 })).toBe(180);
  });

  it('a diagram shows its source while it arrives, then the drawing; a later drawing replaces a failure', () => {
    expect(diagramView({ receiving: true, drawn: undefined, wantsSource: false })).toBe('receiving');
    expect(diagramView({ receiving: false, drawn: undefined, wantsSource: false })).toBe('drawing');
    expect(diagramView({ receiving: false, drawn: { ok: false }, wantsSource: false })).toBe('failed');
    // The old product stayed on the source after a failure; a drawing that comes later is shown.
    expect(diagramView({ receiving: false, drawn: { ok: true }, wantsSource: false })).toBe('drawn');
    expect(diagramView({ receiving: false, drawn: { ok: true }, wantsSource: true })).toBe('source');
    expect(diagramView({ receiving: false, drawn: null, wantsSource: false })).toBe('failed');
  });
});

describe('a diagram as a file of its own', () => {
  const svg = '<svg width="10" height="20" style="max-width:100%;height:auto;--_bg:var(--pele-bg,#fff);--_l:var(--pele-line,#1f1f1f);color:var(--_fg);--_fm:var(--pele-font-mono,Menlo, &quot;M N&quot;);font-family:var(--pele-font,system-ui, &quot;Some Sans&quot;)" fill="var(--_l)"><path stroke="var(--_l)"/><rect fill="var(--_bg)" style="rx:var(--_r)"/></svg>';
  it('no variable is left where a value is known, and it stands on its ground', () => {
    const alone = standaloneSvg(svg, { bg: '#111111', line: 'rgba(1, 2, 3, 0.5)', font: '"A B", sans-serif', 'font-mono': 'M' }, '#111111');
    expect(alone).toBe('<svg width="10" height="20" style="color:var(--_fg);font-family:&quot;A B&quot;, sans-serif" fill="rgba(1, 2, 3, 0.5)"><rect width="100%" height="100%" fill="#111111"/><path stroke="rgba(1, 2, 3, 0.5)"/><rect fill="#111111" style="rx:var(--_r)"/></svg>');
  });

  it('addresses: files by their whole path and pictures in the words are kept, what would run is dropped', () => {
    for (const url of ['C:%5Cwork%5Capp%5Ca.ts#L4', 'c:/work/app/a.ts', 'file:///p/a.ts', 'docs/a.png', '#top', 'https://example.com']) expect(addressOf(url, 'href'), url).toBe(url);
    expect(addressOf('data:image/png;base64,AAAA', 'src')).toBe('data:image/png;base64,AAAA');
    for (const url of ['javascript:alert(1)', 'data:text/html,x', 'data:image/svg+xml,x', 'vbscript:x']) expect(addressOf(url, 'href'), url).toBe('');
    expect(addressOf('data:text/html,x', 'src')).toBe('');
  });
});
