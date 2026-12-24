/**
 * A key by its name, as the browser's protocol takes it: the key itself, what it types, and what is held with it. The
 * names are the ones people write (`Enter`, `Shift+Tab`, `Ctrl+K`), as in a terminal (`terminal/keys.ts`); `Mod` is the
 * key this system's shortcuts are held with (Cmd on macOS, Ctrl elsewhere). Laid out as a US keyboard. Pure.
 */

export type Holder = 'Alt' | 'Control' | 'Meta' | 'Shift';

export interface Stroke {
  readonly key: string;
  readonly code: string;
  readonly keyCode: number;
  /** What it types; absent when it types nothing. */
  readonly text?: string;
  /** What is held with it, as the protocol counts (Alt 1, Control 2, Meta 4, Shift 8), and by name in the order it goes down. */
  readonly modifiers: number;
  readonly held: readonly Holder[];
  /** What it means to a field on this system. On macOS the system says it, not the page's engine. */
  readonly commands?: readonly string[];
}

export const HOLDERS: Readonly<Record<Holder, { readonly bit: number; readonly keyCode: number }>> = {
  Alt: { bit: 1, keyCode: 18 },
  Control: { bit: 2, keyCode: 17 },
  Meta: { bit: 4, keyCode: 91 },
  Shift: { bit: 8, keyCode: 16 },
};
const HELD: Readonly<Record<string, Holder | 'Mod'>> = { alt: 'Alt', option: 'Alt', ctrl: 'Control', control: 'Control', meta: 'Meta', cmd: 'Meta', command: 'Meta', shift: 'Shift', mod: 'Mod', controlormeta: 'Mod' };

const NAMED: Readonly<Record<string, readonly [key: string, keyCode: number, text?: string]>> = {
  enter: ['Enter', 13, '\r'],
  tab: ['Tab', 9],
  escape: ['Escape', 27],
  backspace: ['Backspace', 8],
  delete: ['Delete', 46],
  insert: ['Insert', 45],
  arrowup: ['ArrowUp', 38],
  arrowdown: ['ArrowDown', 40],
  arrowleft: ['ArrowLeft', 37],
  arrowright: ['ArrowRight', 39],
  pageup: ['PageUp', 33],
  pagedown: ['PageDown', 34],
  home: ['Home', 36],
  end: ['End', 35],
};
const ALIASES: Readonly<Record<string, string>> = { esc: 'escape', return: 'enter', del: 'delete', up: 'arrowup', down: 'arrowdown', left: 'arrowleft', right: 'arrowright', pgup: 'pageup', pgdn: 'pagedown' };
/** The keys that type a sign: alone, with Shift, its place and its number. */
const SIGNS: readonly (readonly [plain: string, shifted: string, code: string, keyCode: number])[] = [
  ...([...')!@#$%^&*('] as string[]).map((sign, n) => [String(n), sign, `Digit${String(n)}`, 48 + n] as const),
  [' ', ' ', 'Space', 32],
  [';', ':', 'Semicolon', 186],
  ['=', '+', 'Equal', 187],
  [',', '<', 'Comma', 188],
  ['-', '_', 'Minus', 189],
  ['.', '>', 'Period', 190],
  ['/', '?', 'Slash', 191],
  ['`', '~', 'Backquote', 192],
  ['[', '{', 'BracketLeft', 219],
  ['\\', '|', 'Backslash', 220],
  [']', '}', 'BracketRight', 221],
  ["'", '"', 'Quote', 222],
];

/** The keys `browser.press` names in its description. */
export const KEY_NAMES = 'Enter, Tab, Escape, Backspace, Delete, Space, Up, Down, Left, Right, PageUp, PageDown, Home, End, F1–F12, or one character; with others held, as Shift+Tab, Ctrl+K, Mod+A (Mod: Cmd on macOS, Ctrl elsewhere)';

/** A name's key and what is held with it; undefined when it is no key. */
export function strokeOf(name: string, mac: boolean): Stroke | undefined {
  const held = new Set<Holder>();
  let rest = name;
  for (;;) {
    const found = /^([a-z]+)\+(.+)$/is.exec(rest);
    const holder = found === null ? undefined : HELD[found[1]!.toLowerCase()];
    if (found === null || holder === undefined) break;
    held.add(holder === 'Mod' ? (mac ? 'Meta' : 'Control') : holder);
    rest = found[2]!;
  }
  const lower = rest.toLowerCase();
  const known = NAMED[ALIASES[lower] ?? lower];
  let its: { key: string; code: string; keyCode: number; text?: string } | undefined;
  if (known !== undefined) its = { key: known[0], code: known[0], keyCode: known[1], ...(known[2] === undefined ? {} : { text: known[2] }) };
  else if (/^f(?:[1-9]|1[0-2])$/.test(lower)) its = { key: rest.toUpperCase(), code: rest.toUpperCase(), keyCode: 111 + Number(lower.slice(1)) };
  else if (/^[a-z]$/i.test(rest)) {
    if (rest !== lower && held.size === 0) held.add('Shift');
    const key = held.has('Shift') ? rest.toUpperCase() : lower;
    its = { key, code: `Key${rest.toUpperCase()}`, keyCode: rest.toUpperCase().charCodeAt(0), text: key };
  } else {
    const typed = lower === 'space' ? ' ' : rest;
    const sign = SIGNS.find(([plain, shifted]) => typed === plain || typed === shifted);
    if (sign !== undefined) {
      if (typed !== sign[0]) held.add('Shift');
      const key = held.has('Shift') ? sign[1] : sign[0];
      its = { key, code: sign[2], keyCode: sign[3], text: key };
    }
  }
  if (its === undefined) return undefined;
  // Held with one of these it is a shortcut, and types nothing.
  if (held.has('Control') || held.has('Meta') || held.has('Alt')) delete its.text;
  const commands = commandsOf(its.key, held, mac);
  return { ...its, modifiers: [...held].reduce((sum, one) => sum + HOLDERS[one].bit, 0), held: [...held], ...(commands === undefined ? {} : { commands }) };
}

function commandsOf(key: string, held: ReadonlySet<Holder>, mac: boolean): readonly string[] | undefined {
  const main = held.has(mac ? 'Meta' : 'Control') && !held.has(mac ? 'Control' : 'Meta');
  if (main && !held.has('Alt')) {
    const lower = key.toLowerCase();
    if (lower === 'a' && !held.has('Shift')) return ['selectAll'];
    if (lower === 'z') return [held.has('Shift') ? 'redo' : 'undo'];
    if (lower === 'y' && !mac) return ['redo'];
  }
  if (!mac || held.has('Control')) return undefined;
  const select = held.has('Shift') ? 'AndModifySelection' : '';
  if (held.has('Meta')) {
    const to = { ArrowLeft: 'moveToBeginningOfLine', ArrowRight: 'moveToEndOfLine', ArrowUp: 'moveToBeginningOfDocument', ArrowDown: 'moveToEndOfDocument' }[key];
    return to !== undefined ? [`${to}${select}`] : key === 'Backspace' ? ['deleteToBeginningOfLine'] : undefined;
  }
  if (held.has('Alt')) {
    const to = { ArrowLeft: 'moveWordLeft', ArrowRight: 'moveWordRight' }[key];
    return to !== undefined ? [`${to}${select}`] : key === 'Backspace' ? ['deleteWordBackward'] : key === 'Delete' ? ['deleteWordForward'] : undefined;
  }
  return undefined;
}

/** Whether it copies, cuts or pastes: with the clipboard of the person whose computer this is. */
export function clipboards({ key, held }: Stroke): boolean {
  const main = held.includes('Control') || held.includes('Meta');
  return (main && /^(?:[cxv]|Insert)$/i.test(key)) || (held.includes('Shift') && !main && /^(?:Insert|Delete)$/.test(key));
}
