/**
 * Whose a key is while the cursor is in a terminal, on each system, and what may be pasted into one. The program in the
 * terminal comes first: Escape, Tab, the arrows and the control letters are always its own. What the window keeps are
 * the combinations no program can see (⌘ on macOS) or that terminals keep by custom (Ctrl+Shift elsewhere). Pure.
 */

export interface Pressed {
  readonly type: string;
  readonly key: string;
  readonly code: string;
  readonly ctrlKey: boolean;
  readonly metaKey: boolean;
  readonly altKey: boolean;
  readonly shiftKey: boolean;
}

export type TermKey =
  /** The program's; the app does not see it. */
  | 'program'
  /** Copying and pasting by the system's menu (macOS), which reach the page as events of their own. */
  | 'system'
  /** The app's: settings, quitting. */
  | 'app'
  /** Out of the terminal, to the input. */
  | 'leave'
  | 'copy'
  | 'paste'
  | 'find'
  | 'clear'
  | 'bigger'
  | 'smaller'
  | 'size'
  | 'new'
  | 'close'
  | 'all'
  /** The terminal at this place in the row. */
  | { readonly tab: number }
  /** Characters the program gets for it. */
  | { readonly send: string };

const MAC: Readonly<Record<string, TermKey>> = {
  c: 'system',
  v: 'system',
  x: 'system',
  f: 'find',
  k: 'clear',
  '=': 'bigger',
  '+': 'bigger',
  '-': 'smaller',
  '0': 'size',
  t: 'new',
  w: 'close',
  a: 'all',
  // The start and end of the line, and the line taken away, as in a text field here.
  arrowleft: { send: '\x01' },
  arrowright: { send: '\x05' },
  backspace: { send: '\x15' },
};
const SHIFTED: Readonly<Record<string, TermKey>> = { c: 'copy', v: 'paste', f: 'find', k: 'clear', t: 'new', w: 'close', '+': 'bigger' };
const CONTROL: Readonly<Record<string, TermKey>> = { '=': 'bigger', '-': 'smaller', '0': 'size' };

/** `selected`: words are selected in it. */
export function keyFor(event: Pressed, platform: string, selected: boolean): TermKey {
  if (event.type !== 'keydown') return 'program';
  const key = event.key.toLowerCase();
  const { ctrlKey: control, metaKey: command, altKey: alt, shiftKey: shift } = event;
  if (control && !command && !alt && !shift && event.code === 'Backquote') return 'leave';
  if (platform === 'darwin') {
    if (!command || control || alt) return 'program';
    if (/^[1-9]$/.test(key)) return { tab: Number(key) };
    return (shift && key !== '+' && key !== '=' ? undefined : MAC[key]) ?? 'app';
  }
  // Ctrl with Alt is AltGr on many keyboards: it writes characters.
  if (command || alt) return 'program';
  if (key === 'insert') return control === shift ? 'program' : control ? (selected ? 'copy' : 'program') : 'paste';
  if (!control) return 'program';
  if (shift) return SHIFTED[key] ?? 'program';
  if (key === 'c' && selected) return 'copy';
  if (key === 'v' && platform === 'win32') return 'paste';
  return CONTROL[key] ?? 'program';
}

/** Pasted words as they may go in: line ends as Enter sends them, and no control character but a tab (one could end the paste, or be a key). */
export const cleanPaste = (text: string): string => text.replace(/\r?\n/g, '\r').replace(/[\x00-\x08\x0b\x0c\x0e-\x1f\x7f\x80-\x9f]/g, '');

/** Whether the terminal sends this because of a key: reports of the mouse and the focus it sends by itself. */
export const typedByHand = (data: string): boolean => !/^\x1b\[(?:[IO]$|<\d+;\d+;\d+[Mm]|M[\s\S]{3}|\d+;\d+;\d+M)/.test(data);

/**
 * Whether the terminal takes a turn of the wheel. Over a full-screen program (`full`) that is not told of the mouse it
 * makes arrow keys of it: in a terminal the agent works in (`lent`) those would be the person typing, who only looks.
 */
export const wheelGoes = ({ lent, full, mouse }: { readonly lent: boolean; readonly full: boolean; readonly mouse: boolean }): boolean => !lent || !full || mouse;

/** Selected words without the empty lines around them and the spaces after each line; undefined when there are none. */
export function selectedLines(selection: string): { readonly text: string; readonly lines: number } | undefined {
  const lines = selection.split(/\r?\n/).map((line) => line.trimEnd());
  while (lines.length > 0 && lines[0] === '') lines.shift();
  while (lines.length > 0 && lines.at(-1) === '') lines.pop();
  return lines.length === 0 ? undefined : { text: lines.join('\n'), lines: lines.length };
}
