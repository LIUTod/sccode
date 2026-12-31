/**
 * The front matter of a SKILL.md: the part between two lines of dashes, written in YAML. What is read is the YAML that
 * skills use: top-level keys whose values are text, plain, quoted or in a block, on one line or several. A key that
 * holds a list or a map is passed over: nothing here needs one. Lenient where other readers are (a colon inside a plain
 * value) and with a path of Windows in quotation marks, and exact about the rest; pure, no dependency.
 */

export type FrontMatter = { readonly fields: Readonly<Record<string, string>>; readonly body: string } | { readonly problem: string };

const KEY = /^(?:"([^"]+)"|'([^']+)'|([^\s#"'[\]{}|>&*!%@`-][^:]*?|-[^\s:][^:]*?))\s*:(?:\s+(.*))?$/;
const ESCAPES: Readonly<Record<string, string>> = { n: '\n', t: '\t', r: '\r', '0': '\0', a: '\u0007', b: '\b', e: '\u001b', f: '\f', v: '\v', ' ': ' ', '"': '"', '/': '/', '\\': '\\', N: '\u0085', _: '\u00a0' };

/** Lines joined as YAML folds them: a line end is a space, an empty line a line end. */
function folded(lines: readonly string[]): string {
  let text = '';
  let gap = 0;
  for (const line of lines) {
    if (line === '') {
      gap += 1;
      continue;
    }
    text += text === '' ? line : `${gap === 0 ? ' ' : '\n'.repeat(gap)}${line}`;
    gap = 0;
  }
  return text;
}

/** A quoted value that begins at `lines[at]` with `first`; the lines it takes. Undefined when the mark is not closed. */
function quoted(first: string, lines: readonly string[], at: number): { readonly text: string; readonly next: number } | undefined {
  const mark = first[0]!;
  /** A path of Windows put in quotation marks as it is (`"C:\Users\ann"`): read as escapes, its backslashes would make another of it. */
  const asIs = /^"[A-Za-z]:\\(?!\\)/.test(first);
  const parts: string[] = [];
  let line = first.slice(1);
  let next = at + 1;
  /** The line before ended with a backslash: the next is joined to it with nothing between. */
  let joined = false;
  for (;;) {
    let text = '';
    let closed = false;
    let open = false;
    for (let i = 0; i < line.length; i += 1) {
      const char = line[i]!;
      if (char === mark) {
        if (mark === "'" && line[i + 1] === "'") {
          text += "'";
          i += 1;
          continue;
        }
        closed = true;
        break;
      }
      if (mark === '"' && char === '\\' && !asIs) {
        const after = line[i + 1];
        if (after === undefined) {
          open = true;
          break;
        }
        const digits = after === 'x' ? 2 : after === 'u' ? 4 : after === 'U' ? 8 : 0;
        const hex = line.slice(i + 2, i + 2 + digits);
        if (digits > 0 && hex.length === digits && /^[0-9a-f]+$/i.test(hex) && Number.parseInt(hex, 16) <= 0x10ffff) {
          text += String.fromCodePoint(Number.parseInt(hex, 16));
          i += 1 + digits;
          continue;
        }
        text += ESCAPES[after] ?? `\\${after}`;
        i += 1;
        continue;
      }
      text += char;
    }
    const piece = parts.length === 0 ? (closed || open ? text : text.trimEnd()) : closed ? text.trimStart() : open ? text.trimStart() : text.trim();
    if (joined) parts[parts.length - 1] += piece;
    else parts.push(piece);
    joined = open;
    if (closed) return { text: folded(parts), next };
    if (next >= lines.length) return undefined;
    line = lines[next]!;
    next += 1;
  }
}

/** A block value (`|` or `>`) under `lines[at]`: its lines without the indentation, kept or folded. */
function block(mark: string, lines: readonly string[], at: number): { readonly text: string; readonly next: number } {
  const given = /[1-9]/.exec(mark)?.[0];
  let next = at + 1;
  let indent = given === undefined ? undefined : Number(given);
  const taken: string[] = [];
  for (; next < lines.length; next += 1) {
    const line = lines[next]!;
    if (line.trim() === '') {
      taken.push('');
      continue;
    }
    const here = line.length - line.trimStart().length;
    indent ??= here;
    if (here === 0 || here < indent) break;
    taken.push(line.slice(indent));
  }
  if (mark.startsWith('|')) return { text: taken.join('\n').replace(/\n+$/, ''), next };
  // Folded: a line indented further than the rest is kept on a line of its own, as YAML does.
  let text = '';
  let gap = 0;
  let kept = false;
  for (const line of taken) {
    if (line === '') {
      gap += 1;
      continue;
    }
    const deeper = /^\s/.test(line);
    text += text === '' ? line : `${gap > 0 ? '\n'.repeat(gap + (deeper || kept ? 1 : 0)) : deeper || kept ? '\n' : ' '}${line}`;
    gap = 0;
    kept = deeper;
  }
  return { text, next };
}

export function frontMatter(source: string): FrontMatter {
  const lines = source.replace(/^\uFEFF/, '').replace(/\r\n?/g, '\n').split('\n');
  if (lines.every((line) => line.trim() === '')) return { problem: 'it is empty' };
  if (lines[0]!.trimEnd() !== '---') return { problem: 'it does not begin with a line of three dashes (---)' };
  const end = lines.findIndex((line, at) => at > 0 && (line.trimEnd() === '---' || line.trimEnd() === '...'));
  if (end === -1) return { problem: 'the line of three dashes (---) that ends its front matter is missing' };
  const head = lines.slice(1, end);
  const fields: Record<string, string> = {};
  for (let at = 0; at < head.length; ) {
    const found = KEY.exec(head[at]!);
    if (found === null) {
      at += 1;
      continue;
    }
    const key = found[1] ?? found[2] ?? found[3]!;
    const value = (found[4] ?? '').trim();
    if (value.startsWith('"') || value.startsWith("'")) {
      const read = quoted(value, head, at);
      if (read === undefined) return { problem: `the quotation mark that begins "${key}" is not closed` };
      fields[key] = read.text;
      at = read.next;
      continue;
    }
    if (/^[|>][-+1-9]{0,2}(?:\s+#.*)?$/.test(value)) {
      const read = block(value, head, at);
      fields[key] = read.text;
      at = read.next;
      continue;
    }
    // Plain: what is on this line and on the lines under it that are indented, without comments.
    const parts = [value];
    for (at += 1; at < head.length && (head[at]!.trim() === '' || /^\s/.test(head[at]!)); at += 1) parts.push(head[at]!.trim());
    fields[key] = folded(parts.map((part) => (part.startsWith('#') ? '' : part.replace(/\s+#.*$/, '')))).trim();
  }
  return { fields, body: lines.slice(end + 1).join('\n').trim() };
}
