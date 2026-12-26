/**
 * The words of the plainer Markdown, a line for each stretch of them that runs on, read many times faster than by the
 * parser: a long session is looked through whole as the first key is typed. What it is not sure of it leaves to the
 * parser (undefined): `drawnwords.test.ts` holds the two against each other over chance answers.
 */

import { LETTER } from './dialect.ts';

const SPACE = /^\s?$/u;
const POINT = /^[\p{P}\p{S}]$/u;
/** What two stars with a mark within them may have right outside (`remarkBold`). */
const beside = (one: string): boolean => SPACE.test(one) || POINT.test(one) || LETTER.test(one);
/** An address takes in marks that stand beside it. */
const ADDRESS = /:\/\/|www\.|@/i;
const LINK = /\[([^[\]]+)\]\([^\s()<>\\`]+\)/y;

/** The words of a paragraph, a heading or a cell. */
function inline(text: string): string | undefined {
  if (!/[*_`[\\&<$~]/.test(text)) return text;
  let said = '';
  let bold = false;
  let marks = false;
  for (let at = 0; at < text.length; at += 1) {
    const one = text[at]!;
    const [before, after] = [text[at - 1] ?? '', text[at + 1] ?? ''];
    if (one === '`') {
      const end = text.indexOf('`', at + 1);
      if (end <= at + 1 || text[end + 1] === '`') return undefined;
      const code = text.slice(at + 1, end);
      if (code.includes('\n')) return undefined;
      said += code.startsWith(' ') && code.endsWith(' ') && code.trim() !== '' ? code.slice(1, -1) : code;
      at = end;
      marks = true;
    } else if (one === '*' && !(SPACE.test(before) && SPACE.test(after))) {
      const next = text[at + 2] ?? '';
      if (after !== '*' || next === '*') return undefined;
      const [opens, closes] = [!SPACE.test(next) && (!POINT.test(next) || beside(before)), !SPACE.test(before) && (!POINT.test(before) || beside(next))];
      if (bold ? !closes : !opens) return undefined;
      bold = !bold;
      at += 1;
      marks = true;
    } else if (one === '[') {
      LINK.lastIndex = at;
      const link = LINK.exec(text);
      if (link === null ? text.includes('](') || after === '^' || /\]:/.test(text) : before === '!') return undefined;
      const its = link === null ? one : inline(link[1]!);
      if (its === undefined || (link !== null && ADDRESS.test(its))) return undefined;
      said += its;
      if (link === null) continue;
      at += link[0].length - 1;
      marks = true;
    } else if (one === '_') {
      if (SPACE.test(before) || POINT.test(before) || SPACE.test(after) || POINT.test(after)) return undefined;
      said += one;
      marks = true;
    } else if ((one === '\\' && !/[\p{L}\p{N} ]/u.test(after)) || (one === '<' && /[a-z/!?]/i.test(after)) || (one === '&' && /^&(?:#|\w+;)/.test(text.slice(at, at + 40))) || ((one === '$' || one === '~') && text.includes(one, at + 1))) return undefined;
    else said += one;
  }
  return bold || (marks && ADDRESS.test(said)) ? undefined : said;
}

const together = (parts: readonly (string | undefined)[]): string | undefined => (parts.includes(undefined) ? undefined : parts.join('\n'));

const RULED = /^ {0,3}\|(?: *:?-+:? *\|)+ *$/;
const ROW = /^ {0,3}\|(.*[^ ]) *$/;
const cellsOf = (line: string): string[] | undefined => ROW.exec(line)?.[1]!.replace(/\|$/, '').split('|');
/** A table, every row of it between bars. */
function table(lines: readonly string[]): string | undefined {
  const rows = lines.map(cellsOf);
  const columns = rows[0]?.length;
  if (columns === undefined || columns !== rows[1]?.length || rows.includes(undefined) || lines.some((line) => line.includes('\\'))) return undefined;
  return together(rows.flatMap((row, at) => (at === 1 ? [] : row!.slice(0, columns).map((cell) => inline(cell.trim())))));
}

const ITEM = /^(?:[-*+]|(\d{1,9})[.)]) {1,4}(?=[^ ])/;
const TASK = /^\[[ xX]\] +(?=[^ ])/;
const HEAD = /^#{1,6} +(?=[^ ])/;
/** Lines that are more than the words in them, or make more of the line before: code, a quote, a rule, a table's. */
const MORE = /^(?:```|~~~|[>|#]|[-+*=:|](?:[-*=:| ]*$| {5})|_[_ ]*$|\d{1,9}[.)](?: *$| {5})|<|\[[^\]]*\]:)/;

/** The words of a block of an answer (`blocks.ts`): paragraphs, headings, lists within lists, a quote, a table. */
export function plainWords(block: string): string | undefined {
  if (/[\t\r]/.test(block)) return undefined;
  const lines = block.split('\n');
  if (/^ {0,3}>/.test(block)) return lines.every((line) => /^ {0,3}>/.test(line)) && !/^ {0,3}> ?\[!/.test(block) ? plainWords(lines.map((line) => line.replace(/^ {0,3}> ?/, '')).join('\n')) : undefined;
  if (lines.length > 1 && RULED.test(lines[1]!)) return table(lines);
  const said: string[] = [];
  /** The lists a line is in, by where the words of their items begin and what stands before those. */
  const lists: { readonly from: number; readonly mark: string }[] = [];
  let open = false;
  for (const line of lines) {
    let rest = line.trim();
    if (rest === '') {
      open = false;
      continue;
    }
    let indent = line.length - line.trimStart().length;
    let last: (typeof lists)[number] | undefined;
    const item = ITEM.exec(rest);
    if (item !== null || !open) while (lists.length > 0 && lists.at(-1)!.from > indent) last = lists.pop();
    indent -= lists.at(-1)?.from ?? 0;
    if (indent > 3 && (item !== null || !open)) return undefined;
    if (item !== null) {
      const mark = item[0].trim().at(-1)!;
      // A list that begins at another number than 1 does not end a paragraph.
      if (open && item[1] !== undefined && Number(item[1]) !== 1 && last?.mark !== mark) return undefined;
      lists.push({ from: (lists.at(-1)?.from ?? 0) + indent + item[0].length, mark });
      rest = rest.slice(item[0].length);
      if (ITEM.test(rest)) return undefined;
      open = false;
      const task = TASK.exec(rest);
      if (task !== null) {
        said.push(rest.slice(task[0].length));
        open = true;
        continue;
      }
    }
    const head = HEAD.exec(rest);
    if (head !== null) {
      // Not in the item before it, it may still go on with its words.
      if ((open && indent !== 0) || / #+$/.test(rest)) return undefined;
      said.push(rest.slice(head[0].length));
      open = false;
    } else if (MORE.test(rest)) return undefined;
    else if (open) said.push(`${said.pop()!}\n${rest}`);
    else {
      said.push(rest);
      open = true;
    }
  }
  return together(said.map(inline));
}
