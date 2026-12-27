/**
 * What an answer is made of beyond its blocks: footnotes, `<details>` and links whose addresses stand at its end reach
 * over several blocks, and each block is worked out on its own (`blocks.ts`), so they are put together here. The numbers
 * a footnote's mark shows and the notes at the answer's end come from the whole of it.
 */

import { blocksOf, soleFence } from './blocks.ts';
import type { BlockState } from './stream.ts';

export type Part =
  | (BlockState & { readonly kind: 'words'; /** Its place among the answer's blocks: the same while the answer grows. */ readonly at: number })
  | { readonly kind: 'details'; readonly at: number; readonly summary: string; readonly open: boolean; readonly inner: string };

export interface Note {
  readonly id: string;
  readonly number: number;
  readonly text: string;
}

export interface Parts {
  readonly parts: readonly Part[];
  /** What the answer's end says, in the order the marks come. */
  readonly notes: readonly Note[];
  /** The number each mark shows; a mark without a note has one only while the words still arrive. */
  readonly numbers: Readonly<Record<string, number>>;
}

const DEFINED = /^ {0,3}\[\^([^\]\s]+)\]:[ \t]?(.*)/;
const MARKS = /\[\^([^\]\s]+)\](?!:)/g;
const OPENS = /^ {0,3}<details(\s[^>]*)?>/i;

/** A line that says where a link of this name goes (`[docs]: https://…`). */
const ADDRESS = /^ {0,3}\[(?!\^)([^[\]]+)\]:[ \t]*\S/;
const linkName = (name: string): string => name.trim().replace(/\s+/g, ' ').toLowerCase();
/** What may be a link by a name, whether it stands alone or after the link's words. */
const NAMED = /\[(?!\^)([^[\]]+)\](?![:(])/g;

/** The lines that say where links go, by name; the first of a name holds. */
function addressesIn(blocks: readonly BlockState[]): ReadonlyMap<string, string> {
  const found = new Map<string, string>();
  for (const { text } of blocks)
    if (ADDRESS.test(text))
      for (const line of text.split('\n')) {
        const name = ADDRESS.exec(line)?.[1];
        if (name !== undefined && !found.has(linkName(name))) found.set(linkName(name), line);
      }
  return found;
}

const isFence = (text: string): boolean => soleFence(text) !== undefined;

/** The marks in a block, code left out. */
const marksIn = (text: string): string[] => (text.includes('[^') && !isFence(text) ? [...text.replace(/(`+)[\s\S]*?\1/g, '').matchAll(MARKS)].map((found) => found[1]!) : []);

/** Where `<details>` that begins at `from` ends: the block its closing tag is in; undefined while it has not come. */
function closing(blocks: readonly BlockState[], from: number): number | undefined {
  let depth = 0;
  for (let at = from; at < blocks.length; at += 1) {
    const { text } = blocks[at]!;
    if (at > from && isFence(text)) continue;
    depth += (text.match(/<details(?:\s[^>]*)?>/gi) ?? []).length - (text.match(/<\/details>/gi) ?? []).length;
    if (depth <= 0) return at;
  }
  return undefined;
}

export function partsOf(blocks: readonly BlockState[], streaming: boolean): Parts {
  const parts: Part[] = [];
  const addresses = addressesIn(blocks);
  /** A block with the addresses of its links under it, where they stand in another. */
  const withAddresses = (block: BlockState): BlockState => {
    if (addresses.size === 0 || block.plain || ADDRESS.test(block.text) || isFence(block.text)) return block;
    const its = new Set([...block.text.matchAll(NAMED)].flatMap((found) => addresses.get(linkName(found[1]!)) ?? []));
    return its.size === 0 ? block : { ...block, text: `${block.text}\n\n${[...its].join('\n')}` };
  };
  const said = new Map<string, string>();
  const order: string[] = [];
  /** The note whose further paragraphs, indented, may still follow. */
  let last: string | undefined;
  for (let at = 0; at < blocks.length; at += 1) {
    const block = blocks[at]!;
    const { text } = block;
    if (OPENS.test(text)) {
      last = undefined;
      const end = closing(blocks, at);
      const whole = blocks.slice(at, (end ?? blocks.length - 1) + 1).map((one) => one.text).join('\n\n');
      const opening = OPENS.exec(whole)!;
      const body = whole.slice(opening[0].length);
      const close = end === undefined ? body.length : body.toLowerCase().lastIndexOf('</details>');
      const summary = /^\s*<summary(?:\s[^>]*)?>([\s\S]*?)(?:<\/summary>|$)/i.exec(body.slice(0, close));
      const inner = body.slice(summary === null ? 0 : summary[0].length, close).trim();
      parts.push({ kind: 'details', at, summary: (summary?.[1] ?? '').replace(/<[^>]*>/g, '').replace(/\s+/g, ' ').trim(), open: /\sopen(?:\s|=|$)/i.test(opening[1] ?? ''), inner });
      for (const id of blocksOf(inner).flatMap(marksIn)) if (!order.includes(id)) order.push(id);
      const after = body.slice(close + '</details>'.length).trim();
      if (end !== undefined && after !== '') parts.push({ kind: 'words', at: at + 0.5, text: after, plain: false });
      at = end ?? blocks.length;
      continue;
    }
    if (DEFINED.test(text)) {
      for (const line of text.split('\n')) {
        const found = DEFINED.exec(line);
        if (found !== null) {
          last = found[1]!;
          if (!said.has(last)) said.set(last, found[2]!);
        } else if (last !== undefined) said.set(last, `${said.get(last)!}\n${line.trimStart()}`);
      }
      continue;
    }
    if (last !== undefined && /^(?: {4}|\t)/.test(text)) {
      said.set(last, `${said.get(last)!}\n\n${text.replace(/^(?: {4}|\t)/gm, '')}`);
      continue;
    }
    last = undefined;
    for (const id of marksIn(text)) if (!order.includes(id)) order.push(id);
    parts.push({ kind: 'words', at, ...withAddresses(block) });
  }
  // Marks without a note are words, not marks; notes no mark points to are still said, after the others.
  const marked = streaming ? order : order.filter((id) => said.has(id));
  const all = [...marked, ...[...said.keys()].filter((id) => !marked.includes(id))];
  const numbers = Object.fromEntries(all.map((id, n) => [id, n + 1]));
  return { parts, numbers, notes: all.flatMap((id, n) => (said.has(id) ? [{ id, number: n + 1, text: said.get(id)!.trim() }] : [])) };
}

interface Node {
  type: string;
  value?: string;
  align?: (string | null)[] | null;
  children?: Node[];
  data?: { hName?: string; hProperties?: Record<string, unknown> };
}

/** A remark plugin: a footnote's mark becomes `<sup data-note="id">`, wherever the note itself stands. */
export function remarkMarks(): (tree: unknown) => void {
  const visit = (node: Node): void => {
    if (node.children === undefined) return;
    node.children = node.children.flatMap((child): Node[] => {
      if (child.type !== 'text' || child.value === undefined || !child.value.includes('[^')) {
        visit(child);
        return [child];
      }
      const { value } = child;
      const made: Node[] = [];
      let from = 0;
      for (const found of value.matchAll(MARKS)) {
        if (found.index > from) made.push({ type: 'text', value: value.slice(from, found.index) });
        made.push({ type: 'mark', data: { hName: 'sup', hProperties: { dataNote: found[1]! } }, children: [{ type: 'text', value: found[0] }] });
        from = found.index + found[0].length;
      }
      if (from < value.length) made.push({ type: 'text', value: value.slice(from) });
      return made;
    });
  };
  return (tree) => visit(tree as Node);
}

const NUMBER = /^[+\-−~≈<>≤≥]?\s?[$¥€£]?\d[\d,.]*\s?(?:%|‰|°|[A-Za-zµ]{1,4}|\p{Script=Han}{1,2})?$/u;
const wordsIn = (node: Node): string => node.value ?? (node.children ?? []).map(wordsIn).join('');

const WIDE = /[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Hangul}\u3000-\u303f\uff00-\uff60]/gu;
/** Wider than a dozen Chinese characters, about: a sentence, not a name, a number or a time. A letter is somewhat over half as wide. */
function isLong(words: string): boolean {
  const wide = words.match(WIDE)?.length ?? 0;
  return wide + (words.length - wide) * 0.55 > 12;
}

/** A remark plugin: a table's column of numbers stands at the right, where the words do not say how it stands; a cell with a sentence in it is `long`, and may go on to another line. */
export function remarkTables(): (tree: unknown) => void {
  const visit = (node: Node): void => {
    if (node.type === 'table') {
      const rows = (node.children ?? []).slice(1);
      const columns = node.children?.[0]?.children?.length ?? 0;
      for (const row of node.children ?? []) for (const cell of row.children ?? []) if (isLong(wordsIn(cell))) cell.data = { ...cell.data, hProperties: { className: 'long' } };
      node.align = Array.from({ length: columns }, (_, column) => {
        const given = node.align?.[column] ?? null;
        if (given !== null) return given;
        const cells = rows.map((row) => wordsIn(row.children?.[column] ?? { type: 'text' }).trim()).filter((words) => words !== '' && !/^[-–—]$/.test(words));
        return cells.length > 0 && cells.every((words) => NUMBER.test(words)) ? 'right' : null;
      });
      return;
    }
    for (const child of node.children ?? []) visit(child);
  };
  return (tree) => visit(tree as Node);
}
