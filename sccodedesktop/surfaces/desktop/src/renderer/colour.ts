/**
 * The text of a file, coloured line by line: a difference and the view of a file draw only the lines on screen, so
 * each line's colours are closed in itself. Marks (the words that changed, what a search found) are laid over them.
 */

import { highlightedWhole } from './highlight.ts';

const BY_ENDING: Readonly<Record<string, string>> = {
  ts: 'typescript', tsx: 'typescript', mts: 'typescript', cts: 'typescript', js: 'javascript', jsx: 'javascript', mjs: 'javascript', cjs: 'javascript',
  json: 'json', jsonc: 'json', json5: 'json', jsonl: 'json', webmanifest: 'json', map: 'json',
  css: 'css', scss: 'css', less: 'css', html: 'xml', htm: 'xml', xml: 'xml', svg: 'xml', vue: 'xml', svelte: 'xml', plist: 'xml', xaml: 'xml', csproj: 'xml',
  py: 'python', pyi: 'python', rb: 'ruby', rs: 'rust', go: 'go', java: 'java', kt: 'kotlin', kts: 'kotlin', swift: 'swift', php: 'php', cs: 'csharp',
  c: 'c', h: 'c', cc: 'cpp', cpp: 'cpp', cxx: 'cpp', hpp: 'cpp', hh: 'cpp', m: 'c', mm: 'cpp',
  sh: 'bash', bash: 'bash', zsh: 'bash', fish: 'bash', sql: 'sql', yml: 'yaml', yaml: 'yaml', md: 'markdown', mdx: 'markdown', markdown: 'markdown',
  ini: 'ini', toml: 'ini', cfg: 'ini', conf: 'ini', properties: 'ini', env: 'ini', editorconfig: 'ini', gitconfig: 'ini', diff: 'diff', patch: 'diff',
};
const BY_NAME: Readonly<Record<string, string>> = { dockerfile: 'bash', makefile: 'bash', gemfile: 'ruby', rakefile: 'ruby', '.bashrc': 'bash', '.zshrc': 'bash', '.profile': 'bash', '.babelrc': 'json', '.prettierrc': 'json', '.eslintrc': 'json' };

export function languageOf(path: string): string | undefined {
  const name = (path.split(/[\\/]/).at(-1) ?? '').toLowerCase();
  if (/^\.env(\.|$)/.test(name)) return 'ini';
  return BY_NAME[name] ?? BY_ENDING[name.split('.').at(-1) ?? ''];
}

export const plainHtml = (text: string): string => text.replace(/[&<>]/g, (sign) => (sign === '&' ? '&amp;' : sign === '<' ? '&lt;' : '&gt;'));

/** The text's lines as HTML; undefined for a language not known, or a text too long to colour. */
export function colouredLines(text: string, language: string | undefined): string[] | undefined {
  const html = highlightedWhole(text.replace(/\n$/, ''), language);
  return html === undefined ? undefined : closedLines(html);
}

/** The lines of coloured text, a colour that goes on over several closed in each and begun again in the next. */
export function closedLines(html: string): string[] {
  const open: string[] = [];
  return html.split('\n').map((line) => {
    const before = open.join('');
    for (const [tag] of line.matchAll(/<\/?span[^>]*>/g)) {
      if (tag === '</span>') open.pop();
      else open.push(tag);
    }
    return `${before}${line}${'</span>'.repeat(open.length)}`;
  });
}

/** Marks laid over a line of HTML: from and to in the characters of its text, in order and apart. */
export function markHtml(html: string, marks: readonly (readonly [number, number])[]): string {
  if (marks.length === 0) return html;
  let at = 0;
  let next = 0;
  let out = '';
  for (const [piece] of html.matchAll(/<[^>]*>|&[^;]+;|[^<&]+/g)) {
    if (piece.startsWith('<')) {
      out += piece;
      continue;
    }
    const size = piece.startsWith('&') ? 1 : piece.length;
    let from = 0;
    while (from < size) {
      while (next < marks.length && marks[next]![1] <= at + from) next += 1;
      const mark = marks[next];
      const inside = mark !== undefined && mark[0] <= at + from;
      const to = Math.min(size, mark === undefined ? size : (inside ? mark[1] : mark[0]) - at);
      const text = size === 1 ? piece : piece.slice(from, to);
      out += inside ? `<mark>${text}</mark>` : text;
      from = to;
    }
    at += size;
  }
  // Signs one after another inside one mark read as one.
  return out.replaceAll('</mark><mark>', '');
}

/** Coloured text with `text` in place of its characters `from` to `to`, in the colour of that place: what is typed looks right until the colours are worked out again. */
export function spliced(html: string, from: number, to: number, text: string): string {
  const put = plainHtml(text);
  let at = 0;
  let out = '';
  let done = false;
  for (const [piece] of html.matchAll(/<[^>]*>|&[^;]+;|[^<&]+/g)) {
    if (piece.startsWith('<')) {
      // At the end of a colour the words still have it.
      if (!done && at === from && piece === '</span>') {
        out += put;
        done = true;
      }
      out += piece;
      continue;
    }
    const sign = piece.startsWith('&');
    const size = sign ? 1 : piece.length;
    const [before, after] = [Math.max(0, Math.min(size, from - at)), Math.max(0, Math.min(size, to - at))];
    out += sign ? (before === 1 ? piece : '') : piece.slice(0, before);
    if (!done && from < at + size) {
      out += put;
      done = true;
    }
    out += sign ? (before === 0 && after === 0 ? piece : '') : piece.slice(Math.max(before, after));
    at += size;
  }
  return done ? out : out + put;
}
