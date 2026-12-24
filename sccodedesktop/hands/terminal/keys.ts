/**
 * Keys as a program in a terminal reads them. A key's bytes depend on the mode the program set (an editor asks for
 * the arrows in "application" form), so the encoding is given that mode; the names are the ones people write
 * (`Up`, `Ctrl+C`, `Shift+Tab`), and the short forms other terminal tools use (`C-c`, `M-x`).
 */

/** Keys that move, by the letter that ends their sequence. */
const MOVES: Readonly<Record<string, string>> = { up: 'A', down: 'B', right: 'C', left: 'D', home: 'H', end: 'F' };
/** Keys with a number of their own. */
const NUMBERED: Readonly<Record<string, number>> = { insert: 2, delete: 3, pageup: 5, pagedown: 6, f5: 15, f6: 17, f7: 18, f8: 19, f9: 20, f10: 21, f11: 23, f12: 24 };
/** The first four function keys have letters. */
const LETTERED: Readonly<Record<string, string>> = { f1: 'P', f2: 'Q', f3: 'R', f4: 'S' };
const PLAIN: Readonly<Record<string, string>> = { enter: '\r', tab: '\t', escape: '\x1b', backspace: '\x7f', space: ' ' };
const ALIASES: Readonly<Record<string, string>> = { return: 'enter', esc: 'escape', bspace: 'backspace', del: 'delete', dc: 'delete', ic: 'insert', pgup: 'pageup', pgdn: 'pagedown', ppage: 'pageup', npage: 'pagedown', arrowup: 'up', arrowdown: 'down', arrowleft: 'left', arrowright: 'right', btab: 'shift+tab' };
const MODIFIERS: Readonly<Record<string, 'ctrl' | 'alt' | 'shift'>> = { ctrl: 'ctrl', control: 'ctrl', c: 'ctrl', alt: 'alt', option: 'alt', meta: 'alt', m: 'alt', shift: 'shift', s: 'shift' };

/** The keys `terminal.press` names in its description. */
export const KEY_NAMES = 'Enter, Tab, Shift+Tab, Escape, Backspace, Delete, Space, Up, Down, Left, Right, Home, End, PageUp, PageDown, F1–F12, Ctrl+<letter>, Alt+<letter>, or one character';

/** What a key sends; undefined when it is not a key. */
export function keyBytes(name: string, applicationCursor: boolean): string | undefined {
  // One character is itself, `+` and `-` among them.
  if ([...name].length === 1) return name >= ' ' ? name : undefined;
  const held = new Set<'ctrl' | 'alt' | 'shift'>();
  let rest = ALIASES[name.toLowerCase()] ?? name;
  for (;;) {
    const found = /^([a-z]+)[+-](.+)$/i.exec(rest);
    const modifier = found === null ? undefined : MODIFIERS[found[1]!.toLowerCase()];
    if (found === null || modifier === undefined) break;
    held.add(modifier);
    rest = found[2]!;
  }
  const key = ALIASES[rest.toLowerCase()] ?? rest.toLowerCase();
  const alt = held.has('alt') ? '\x1b' : '';
  const modifier = 1 + (held.has('shift') ? 1 : 0) + (held.has('alt') ? 2 : 0) + (held.has('ctrl') ? 4 : 0);

  if (MOVES[key] !== undefined) return modifier > 1 ? `\x1b[1;${String(modifier)}${MOVES[key]}` : `${applicationCursor ? '\x1bO' : '\x1b['}${MOVES[key]}`;
  if (NUMBERED[key] !== undefined) return `\x1b[${String(NUMBERED[key])}${modifier > 1 ? `;${String(modifier)}` : ''}~`;
  if (LETTERED[key] !== undefined) return modifier > 1 ? `\x1b[1;${String(modifier)}${LETTERED[key]}` : `\x1bO${LETTERED[key]}`;
  if (key === 'tab' && held.has('shift')) return '\x1b[Z';
  if (key === 'space' && held.has('ctrl')) return `${alt}\0`;
  if (PLAIN[key] !== undefined) return `${alt}${PLAIN[key]}`;
  if ([...rest].length !== 1) return undefined;
  if (!held.has('ctrl')) return `${alt}${held.has('shift') ? rest.toUpperCase() : rest}`;
  // Ctrl with a letter or one of [ \ ] ^ _ is the character 64 below it.
  const code = rest.toUpperCase().charCodeAt(0);
  return code >= 64 && code < 96 ? `${alt}${String.fromCharCode(code & 0x1f)}` : undefined;
}

/**
 * Text as a terminal puts pasted text in: lines ended as Enter ends them; and for a program that asked to be told
 * (bracketed paste), marked at both ends. The mark cannot be made by the text itself: its escapes are taken out, so
 * nothing in it can end the paste early and be read as typed.
 */
export function pasted(text: string, bracketed: boolean): string {
  const lines = text.replace(/\r?\n/g, '\r');
  return bracketed ? `\x1b[200~${lines.replaceAll('\x1b', '')}\x1b[201~` : lines;
}
