/**
 * An answer's words as they are drawn, from its Markdown: a line for each stretch of words that runs on, whatever is
 * coloured, in bold or a link in it. Finding looks through these where nothing is drawn yet, or closed, and joins the
 * words on the page the same way (`onpage.ts`), so a hit counted is one that is there once it is drawn. The parser
 * that draws them says what they are; most are plain enough to be read without it (`plainwords.ts`).
 */

import ReactMarkdown, { type Options } from 'react-markdown';
import remarkGfm from 'remark-gfm';
import remarkMath from 'remark-math';

import { soleFence } from './blocks.ts';
import { lately } from './bytext.ts';
import { remarkAddresses, remarkBold, remarkBreaks, remarkFormulas } from './dialect.ts';
import { t } from './i18n.ts';
import { mathOf, remarkAlerts, type AlertKind } from './md.ts';
import { plainWords } from './plainwords.ts';
import { getPrefs } from './prefs.ts';
import { blockStates } from './stream.ts';
import { partsOf, remarkMarks, remarkNumbers, type Part } from './wordparts.ts';

/** How the model's words are read, here and where they are drawn (`markdown.tsx`). Two tildes strike out; one stands before a number or a path. */
export const PLUGINS: NonNullable<Options['remarkPlugins']> = [[remarkGfm, { singleTilde: false }], remarkAddresses, remarkMath, remarkFormulas, remarkBold, remarkBreaks, remarkAlerts, remarkMarks, remarkNumbers];

/** The word over an alert. */
export const ALERT_WORDS: Readonly<Record<AlertKind, () => string>> = { note: () => t('注意'), tip: () => t('提示'), important: () => t('重要'), warning: () => t('警告'), caution: () => t('危险') };

interface Node {
  readonly type: string;
  readonly value?: string;
  readonly tagName?: string;
  readonly properties?: { readonly className?: unknown; readonly src?: unknown; readonly alt?: unknown; readonly dataNote?: unknown; readonly dataAlert?: AlertKind };
  readonly children?: readonly Node[];
}

/** What does not end a stretch of words; on the page, also a file named in them. */
export const RUNS_ON: ReadonlySet<string> = new Set(['a', 'b', 'code', 'del', 'em', 'i', 'mark', 's', 'strong']);

const classesOf = (node: Node | undefined): readonly string[] => (Array.isArray(node?.properties?.className) ? (node.properties.className as string[]) : []);
const textOf = (node: Node): string => node.value ?? (node.children ?? []).map(textOf).join('');

/** The words of a picture from the web are its name and where it is from; of one of the project's, its name (`markdown.tsx`). */
function pictured({ src, alt }: NonNullable<Node['properties']>): readonly string[] {
  const address = typeof src === 'string' ? src : '';
  const name = typeof alt === 'string' ? alt : '';
  if (!/^(?:https?:)?\/\//i.test(address)) return [name];
  let host = address;
  try {
    host = new URL(address).host;
  } catch {
    /* not an address: shown as it was written */
  }
  return [name === '' ? t('网络图片') : name, host];
}

/** By the language of the window's own words in it, and the block under it; a footnote's mark by its name (`marked`). */
const parsed = lately(1_000_000, (asked) => {
  let read: readonly Node[] = [];
  const take = () => (tree: unknown) => {
    read = (tree as Node).children ?? [];
    return { type: 'root', children: [] };
  };
  ReactMarkdown({ remarkPlugins: PLUGINS, rehypePlugins: [take as never], children: asked.slice(asked.indexOf('\n') + 1) });
  const lines: string[] = [];
  let line = '';
  const end = (...alone: readonly string[]): void => {
    lines.push(line, ...alone);
    line = '';
  };
  const look = (node: Node): void => {
    const { tagName, properties, children = [] } = node;
    if (tagName === undefined) line += node.value ?? '';
    else if (tagName === 'pre') end(textOf(node).replace(/\n$/, ''));
    else if (tagName === 'code' && mathOf(classesOf(node)) !== undefined) end(textOf(node));
    else if (tagName === 'img') end(...pictured(properties ?? {}));
    else if (typeof properties?.dataNote === 'string') line += `${MARK}${properties.dataNote}${MARK}`;
    else if (RUNS_ON.has(tagName)) children.forEach(look);
    else {
      end(...(properties?.dataAlert === undefined ? [] : [ALERT_WORDS[properties.dataAlert]()]));
      children.forEach(look);
      end();
    }
  };
  read.forEach(look);
  end();
  return lines.filter((one) => one.trim() !== '').join('\n');
});
/** Around a footnote's name in a block's words: its number is the whole answer's. */
const MARK = '\u0000';
const marked = (words: string, numbers: Readonly<Record<string, number>>): string => (words.includes(MARK) ? words.replace(/\u0000([^\u0000]*)\u0000/g, (_, id: string) => (numbers[id] === undefined ? `[^${id}]` : `\n${String(numbers[id])}\n`)) : words);

const ofBlock = (block: string): string => soleFence(block)?.text ?? plainWords(block) ?? parsed(`${getPrefs().language}\n${block}`);

const ofParts = (parts: readonly Part[], numbers: Readonly<Record<string, number>>): readonly string[] =>
  parts.map((part) => (part.kind === 'words' ? marked(ofBlock(part.text), numbers) : [part.summary === '' ? t('详细内容') : part.summary, detailWords(part.inner, numbers)].join('\n')));
/** Of what stands folded in an answer. */
export const detailWords = (inner: string, numbers: Readonly<Record<string, number>>): string => ofParts(partsOf(blockStates(inner, false), false).parts, numbers).join('\n');

/** An answer's words, a line for each stretch of them. */
export function drawnWords(markdown: string): string {
  const { parts, notes, numbers } = partsOf(blockStates(markdown, false), false);
  return [...ofParts(parts, numbers), ...notes.map((note) => marked(ofBlock(note.text), numbers))].join('\n');
}
