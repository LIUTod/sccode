/**
 * A conversation had elsewhere as it is brought in: what the person wrote, what the agent answered, and each tool it
 * used in one line with the beginning of what came back. Thinking, reminders and an agent's own housekeeping are not
 * said, so no reader (`formats.ts`, `stores.ts`, `from-scream-code.ts`) gives them. `markdown` is how it is kept and
 * handed over: a document a person can read.
 */

/** A record as written in a file: one line, or one row. */
export type Json = Readonly<Record<string, unknown>>;

export interface Said {
  /** `meanwhile`: the person's, while the agent worked. `note`: what happened to the conversation, in the reader's words. */
  readonly who: 'person' | 'meanwhile' | 'agent' | 'tool' | 'summary' | 'note';
  /** A tool's: its name and what it was pointed at. */
  readonly text: string;
  /** When, in milliseconds, where the file says. */
  readonly at?: number | undefined;
  /** The beginning of what a tool gave back; absent when the file does not tell which tool it belongs to. */
  readonly output?: string | undefined;
  readonly failed?: boolean | undefined;
}

/** What a reader makes of a record, before what tools gave back is put with them. */
export type Piece = (Said & { /** A tool's call, by its id. */ readonly call?: string | undefined }) | { readonly result: string; readonly output: string; readonly failed: boolean };

/** What is known of a conversation from its beginning, or from what stands beside it. */
export interface Facts {
  /** The agent's own id for it. */
  readonly id?: string | undefined;
  readonly project?: string | undefined;
  /** A name the person or the agent gave it. */
  readonly title?: string | undefined;
}

export interface Conversation extends Facts {
  readonly said: readonly Said[];
}

const OUTPUT_LINES = 20;
const OUTPUT_CHARACTERS = 2000;
const TARGET_CHARACTERS = 200;
const TITLE_CHARACTERS = 120;

export const isJson = (value: unknown): value is Json => typeof value === 'object' && value !== null && !Array.isArray(value);
/** Words, or undefined for anything without any. */
export const wordsIn = (value: unknown): string | undefined => (typeof value === 'string' && value.trim() !== '' ? value.trim() : undefined);

/** A short copy that does not hold on to the long text it was taken from. */
const own = (text: string): string => Buffer.from(text, 'utf8').toString('utf8');
/** Cut at a whole character. */
const cut = (text: string, most: number): string => (text.length <= most ? text : own(`${text.slice(0, most).replace(/[\uD800-\uDBFF]$/, '')}…`));

/** The beginning of what a tool gave back. */
export function outputOf(text: string): string {
  const whole = text.replace(/\s+$/, '');
  const lines = whole.slice(0, OUTPUT_CHARACTERS * 4).split('\n');
  const shown = lines.slice(0, OUTPUT_LINES).join('\n');
  const more = lines.length > OUTPUT_LINES || whole.length > OUTPUT_CHARACTERS * 4 ? countLines(whole) - OUTPUT_LINES : 0;
  return `${cut(shown, OUTPUT_CHARACTERS)}${more > 0 ? `\n… (${String(more)} more lines)` : ''}`;
}
const countLines = (text: string): number => {
  let count = 1;
  for (let at = text.indexOf('\n'); at >= 0; at = text.indexOf('\n', at + 1)) count += 1;
  return count;
};

/** What a tool can be pointed at, by the names agents give it; the first there is says it. */
const TARGETS = ['file_path', 'filePath', 'path', 'absolute_path', 'dir_path', 'command', 'cmd', 'pattern', 'query', 'url', 'description'];

/** A tool as one line: its name, and the path, command, pattern or address it was given. `given`: its arguments, or them as JSON. */
export function toolLine(name: unknown, given: unknown): string | undefined {
  const tool = wordsIn(name);
  if (tool === undefined) return undefined;
  let args: unknown = given;
  if (typeof given === 'string') {
    try {
      args = JSON.parse(given);
    } catch {
      // Not JSON: the tool was given plain words (a patch, a command).
      args = { command: given };
    }
  }
  const target = isJson(args) ? TARGETS.map((key) => (args as Json)[key]).find((value) => wordsIn(value) !== undefined || (Array.isArray(value) && value.length > 0)) : undefined;
  const shown = (Array.isArray(target) ? target.filter((part) => typeof part === 'string').join(' ') : typeof target === 'string' ? target : '').replace(/\s+/g, ' ').trim();
  return shown === '' ? tool : `${tool} \`${cut(shown.replaceAll('`', "'"), TARGET_CHARACTERS)}\``;
}

/** What tools gave back put with the tools, by the call's id; one whose tool is not known is left out. */
export function together(pieces: readonly Piece[]): Said[] {
  const said: Said[] = [];
  const calls = new Map<string, { output?: string | undefined; failed?: boolean | undefined }>();
  for (const piece of pieces) {
    if ('result' in piece) {
      const tool = calls.get(piece.result);
      if (tool === undefined) continue;
      tool.output = piece.output;
      if (piece.failed) tool.failed = true;
      continue;
    }
    const { call, ...one } = piece;
    said.push(one);
    if (call !== undefined) calls.set(call, one);
  }
  return said;
}

/** Its name, or the first line of what the person asked first. */
export function titleOf(title: string | undefined, first: string | undefined): string {
  const line = title ?? first?.split('\n').find((one) => one.trim() !== '') ?? '';
  return cut(line.replace(/\s+/g, ' ').trim(), TITLE_CHARACTERS);
}

/** The most a conversation weighs as it is kept, in characters: a long one gives up what its tools printed, then its middle. */
export const MOST = 4_000_000;

const NAMES: Readonly<Record<Exclude<Said['who'], 'tool' | 'note'>, string>> = { person: 'Person', meanwhile: 'Person (while it worked)', agent: 'Agent', summary: 'Summary of what came before' };

/** Under a tool's line; nothing where the file does not say what came of it. */
const came = ({ output, failed }: Said): string => (output === undefined ? '' : `\n  ${failed === true ? '✗' : '✓'} ${output === '' ? '(no output)' : output.split('\n').join('\n    ')}`);
const drawn = (one: Said, outputs: boolean): string => (one.who === 'tool' ? `\n▸ ${one.text}${outputs ? came(one) : ''}\n` : one.who === 'note' ? `\n${one.text}\n` : one.text.trim() === '' ? '' : `\n**${NAMES[one.who]}:** ${one.text.trim()}\n`);

const minute = (at: string | undefined): string | undefined => at?.slice(0, 16).replace('T', ' ');

export interface Head {
  /** The agent it was had with. */
  readonly from: string;
  readonly title: string;
  readonly project: string;
  readonly begun?: string | undefined;
  readonly last?: string | undefined;
}

/** The conversation as a document. What had to be left out of a very long one is said where it is missing. */
export function markdown({ from, title, project, begun, last }: Head, said: readonly Said[], most: number = MOST): string {
  const head = `# ${title}\n\nFrom ${from} · project ${project}${begun === undefined ? '' : ` · begun ${minute(begun)!}`}${last === undefined ? '' : ` · last ${minute(last)!}`}\n`;
  if (said.length === 0) return `${head}\n(no conversation was recorded)`;
  let pieces = said.map((one) => drawn(one, true));
  let size = pieces.reduce((sum, piece) => sum + piece.length, 0);
  if (size <= most) return head + pieces.join('');
  pieces = said.map((one) => drawn(one, false));
  size = pieces.reduce((sum, piece) => sum + piece.length, 0);
  const without = '\n(what the tools printed is left out: the conversation is very long)\n';
  if (size <= most) return head + without + pieces.join('');
  // What the person asked first, then as many of the latest as there is room for.
  const first = Math.max(0, said.findIndex((one) => one.who === 'person'));
  let room = most - pieces[first]!.length;
  let latest = pieces.length;
  while (latest > first + 1 && pieces[latest - 1]!.length <= room) room -= pieces[(latest -= 1)]!.length;
  return `${head}${without}${pieces[first]!}\n(${String(latest - first - 1)} messages and steps in between are left out)\n${pieces.slice(latest).join('')}`;
}

/** About as much of a document as is read back at once, in characters. */
export const PART = 200_000;
/** The document's own marks: whoever speaks, and a tool. Each stands after an empty line. */
const SPEAKERS: Readonly<Record<string, Said['who']>> = Object.fromEntries(Object.entries(NAMES).map(([who, name]) => [name, who as Said['who']]));
const SPOKEN = `\\*\\*(?:${Object.values(NAMES).map((name) => name.replace(/[()]/g, '\\$&')).join('|')}):\\*\\* `;
const next = (marks: string): RegExp => new RegExp(`\\n(?=\\n${marks})`, 'g');
const [ANY, WORDS] = [next(`(?:${SPOKEN}|▸ )`), next(SPOKEN)];
/** What `markdown` says for itself between the messages, and the desk before them. */
const NOTE = /\n+(\((?:what the tools printed is left out: the conversation is very long|\d+ messages and steps in between are left out|\d+ very long records of the file, usually pictures, are left out)\))\n*$/;

/** The next mark at or after a place; the end of the text when there is none. */
function markFrom(marks: RegExp, text: string, from: number): number {
  marks.lastIndex = from;
  return marks.exec(text)?.index ?? text.length;
}

/** One message or tool, without the empty line before it. */
function pieceOf(text: string): Said {
  const spoken = /^\*\*([^*\n]+):\*\* /.exec(text);
  const who = spoken === null ? undefined : SPEAKERS[spoken[1]!];
  if (who !== undefined) return { who, text: text.slice(spoken![0].length).trim() };
  const at = text.indexOf('\n');
  if (at < 0) return { who: 'tool', text: text.slice(2) };
  const [line, rest] = [text.slice(2, at), text.slice(at + 1)];
  const gave = /^ {2}([✓✗]) /.exec(rest);
  if (gave === null) return { who: 'tool', text: line };
  const output = rest.slice(4).replace(/\n$/, '').split('\n    ').join('\n');
  return { who: 'tool', text: line, output: output === '(no output)' ? '' : output, ...(gave[1] === '✗' ? { failed: true } : {}) };
}

/**
 * What `markdown` wrote, read back from a place in it: the messages from there, about `size` characters of them, and
 * where the next part begins. A message is never cut, nor are tools parted from those before them unless there are very
 * many. Words that hold a mark of the document after an empty line are read as two messages.
 */
export function readBack(text: string, from = 0, size = PART): { readonly said: readonly Said[]; readonly next?: number } {
  const said: Said[] = [];
  let at = from;
  if (from === 0) {
    // Its title and where it came from are known beside it.
    const first = text.startsWith('**') ? 0 : markFrom(ANY, text, 0);
    const before = text.slice(0, first).replace(/^# .*\n*/, '').replace(/^From .*\n*/, '').trim();
    if (before !== '') said.push({ who: 'note', text: before });
    at = first;
  }
  if (at >= text.length) return { said };
  let end = markFrom(WORDS, text, Math.max(at + 1, from + size));
  if (end - from > size * 2) end = markFrom(ANY, text, Math.max(at + 1, from + size));
  while (at < end) {
    const after = markFrom(ANY, text, at + 1);
    let piece = text.slice(at, after).replace(/^\n+/, '');
    const note = NOTE.exec(piece);
    if (note !== null) piece = piece.slice(0, note.index);
    said.push(pieceOf(piece));
    if (note !== null) said.push({ who: 'note', text: note[1]! });
    at = after;
  }
  return { said, ...(end < text.length ? { next: end } : {}) };
}
