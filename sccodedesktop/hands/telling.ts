/**
 * What a command, or code in Python, is known by where there is room for a line of it: the line that does something. It
 * often makes ready first (the shell's own settings, what is brought in, the folder, names given values, remarks), and
 * none of that says what it is for.
 * Pure, and bounded however long the command: a step is put into words each time it is drawn. It decides nothing: what a
 * command may do is read by the lock (`hands/lock/reading.ts`).
 */

/** So much of a command is looked through. */
const LOOKED = 4000;

const CLOSES: Readonly<Record<string, string>> = { '"': '"', "'": "'", '(': ')', '[': ']', '{': '}' };

/** Past the piece of a command at `at`: what is quoted, in brackets or escaped is one, as any other character is. */
function past(text: string, at: number): number {
  const closes: string[] = [];
  let to = at;
  do {
    const [c, close] = [text[to]!, closes.at(-1)];
    // At the end of a line it ends a folder of Windows.
    if (c === '\\' && close !== "'" && !/[\r\n]/.test(text[to + 1] ?? '')) to += 1;
    else if (c === close) closes.pop();
    // In double quotes only what the shell fills in opens anything.
    else if (CLOSES[c] !== undefined && close !== "'" && (close !== '"' || (c === '(' && text[to - 1] === '$'))) closes.push(CLOSES[c]);
    to += 1;
  } while (closes.length > 0 && to < text.length);
  return to;
}

/** Where the statement that begins at `from` ends: at the end of a line, a `;` or a `&&` of its own. */
function endOf(text: string, from: number): number {
  let at = from;
  while (at < text.length && text[at] !== '\n' && text[at] !== ';' && !text.startsWith('&&', at)) {
    // Quotes in a remark open nothing: it goes to the end of its line.
    const remark = text[at] === '#' && (at === 0 || /\s/.test(text[at - 1]!));
    at = remark ? text.indexOf('\n', at) : past(text, at);
    if (at < 0) return text.length;
  }
  return Math.min(at, text.length);
}

const SETTING = /^(?:#|set\s+[-+])/i;
/** Where it runs, and what is given to all that follows. */
const PLACE = /^(?:shopt|trap|cd|pushd|popd|source|\.|unset|set-location|push-location|pop-location|set-strictmode|chcp)(?:\s|$)/i;
/** A name or a setting of PowerShell's, given a value that no command is run for but one that says where or when. */
const GIVEN = /^(?:\$[\w:.]+|\[[\w.]+\]::\w+)\s*\+?=\s*(?:["'$@[\d-]|(?:get-date|get-location|join-path|resolve-path|split-path)\b)/i;
/** In Python, what is brought in; and names given a value that is written out, with nothing called for it. */
const BROUGHT = /^(?:import\s+[A-Za-z_][\w.]*(?:\s+as\s+\w+)?(?:\s*,\s*[A-Za-z_][\w.]*(?:\s+as\s+\w+)?)*|from\s+[\w.]+\s+import\s[\s\S]+)$/;
const WRITTEN = /^[A-Za-z_]\w*(?:\s*,\s*[A-Za-z_]\w*)*(?:\s*:\s*[\w[\], .|]+)?\s+=\s+(?:[rbfu]{0,2}["']|[[({\d-]|(?:True|False|None)\b)/i;
const CALLS = /[\w\])]\(/;
/** What a command prints, taken for a value; the few that only say where or when are not told from a value written out. */
const TAKEN = /\$\((?!\(|\s*(?:basename|cat|cd|command -v|date|dirname|git rev-parse|mktemp|pwd|realpath|uname|which)\b)|`/;

/** Names given values, and nothing run with them: `A=1 pnpm test` runs. */
function onlyNames(said: string): boolean {
  if (/^export(?:\s|$)/.test(said)) return true;
  let at = 0;
  while (at < said.length && !/^\s*#/.test(said.slice(at))) {
    const name = /^\s*[A-Za-z_]\w*\+?=/.exec(said.slice(at));
    if (name === null) return false;
    at += name[0].length;
    while (at < said.length && !/\s/.test(said[at]!)) at = past(said, at);
  }
  return true;
}

const onlyReadies = (said: string): boolean =>
  SETTING.test(said) || PLACE.test(said) || GIVEN.test(said) || BROUGHT.test(said) || (WRITTEN.test(said) && !CALLS.test(said)) || (onlyNames(said) && !TAKEN.test(said));

/** A command from the first statement that does something on. Where all of it makes ready: from the first that is no setting and no remark, else whole. A line carried on with the next is one with it. */
export function telling(command: string): string {
  const text = command.slice(0, LOOKED).replace(/(?<=\s)[\\`]\r?\n\s*/g, '');
  let other: number | undefined;
  for (let from = 0; from < text.length; ) {
    const to = endOf(text, from);
    const said = text.slice(from, to).trim();
    if (said !== '' && !onlyReadies(said)) return text.slice(from).trim();
    if (said !== '' && !SETTING.test(said)) other ??= from;
    from = to + (text[to] === '&' ? 2 : 1);
  }
  return text.slice(other).trim();
}

/** The line of a command that says what it does. */
export const tellingLine = (command: string): string => telling(command).split('\n')[0]!.trim();
