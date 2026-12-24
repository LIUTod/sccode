/**
 * The person's mouse and keys, as a page takes them (`BrowserInput`): places from the picture to the page's own
 * measure, a key with the text it writes, and what a shortcut means to a field on this system. Pure.
 */

import type { BrowserInput } from '@sccode/session/requests/browser';

export interface Keys {
  readonly key: string;
  readonly code: string;
  readonly keyCode: number;
  readonly altKey: boolean;
  readonly ctrlKey: boolean;
  readonly metaKey: boolean;
  readonly shiftKey: boolean;
  readonly repeat?: boolean;
}

export const modifiersOf = (event: Pick<Keys, 'altKey' | 'ctrlKey' | 'metaKey' | 'shiftKey'>): number => (event.altKey ? 1 : 0) | (event.ctrlKey ? 2 : 0) | (event.metaKey ? 4 : 0) | (event.shiftKey ? 8 : 0);

/** Where the picture stands in its box: whole, as large as it goes, from the top. */
export function placed(box: { readonly width: number; readonly height: number }, page: { readonly width: number; readonly height: number }): { readonly left: number; readonly width: number; readonly height: number; readonly scale: number } {
  const scale = Math.min(box.width / page.width, box.height / page.height);
  const width = page.width * scale;
  return { left: (box.width - width) / 2, width, height: page.height * scale, scale };
}

/** What the window keeps for itself while the cursor is in the page. */
export type Own = 'address' | 'reload' | 'new' | 'reopen' | 'close' | 'back' | 'forward' | 'copy' | 'cut' | 'paste';

export function ownKey(event: Keys, mac: boolean): Own | undefined {
  const main = mac ? event.metaKey && !event.ctrlKey : event.ctrlKey && !event.metaKey;
  if (main && !event.altKey && !event.shiftKey) {
    const own = ({ l: 'address', r: 'reload', t: 'new', w: 'close', c: 'copy', x: 'cut', v: 'paste', ...(mac ? { '[': 'back', ']': 'forward' } : {}) } as const)[event.key.toLowerCase() as 'l'];
    if (own !== undefined) return own;
  }
  if (main && !event.altKey && event.shiftKey && event.key.toLowerCase() === 't') return 'reopen';
  if (!mac && event.altKey && !event.ctrlKey && !event.shiftKey) return event.key === 'ArrowLeft' ? 'back' : event.key === 'ArrowRight' ? 'forward' : undefined;
  return undefined;
}

/** What a shortcut means to a field. On macOS the system says it, not the page's engine; elsewhere the engine knows most. */
export function commandsOf(event: Keys, mac: boolean): readonly string[] | undefined {
  const main = mac ? event.metaKey : event.ctrlKey;
  const key = event.key.toLowerCase();
  if (main && !event.altKey) {
    if (key === 'a' && !event.shiftKey) return ['selectAll'];
    if (key === 'z') return [event.shiftKey ? 'redo' : 'undo'];
    if (key === 'y' && !mac) return ['redo'];
  }
  if (!mac) return undefined;
  const select = event.shiftKey ? 'AndModifySelection' : '';
  if (event.metaKey) {
    const to = ({ ArrowLeft: 'moveToBeginningOfLine', ArrowRight: 'moveToEndOfLine', ArrowUp: 'moveToBeginningOfDocument', ArrowDown: 'moveToEndOfDocument' } as const)[event.key as 'ArrowLeft'];
    return to !== undefined ? [`${to}${select}`] : event.key === 'Backspace' ? ['deleteToBeginningOfLine'] : undefined;
  }
  if (event.altKey) {
    const to = ({ ArrowLeft: 'moveWordLeft', ArrowRight: 'moveWordRight' } as const)[event.key as 'ArrowLeft'];
    return to !== undefined ? [`${to}${select}`] : event.key === 'Backspace' ? ['deleteWordBackward'] : event.key === 'Delete' ? ['deleteWordForward'] : undefined;
  }
  return undefined;
}

/** A key as the page takes it; undefined for one an input method is still at work with. */
export function keyInput(type: 'down' | 'up', event: Keys, mac: boolean): Extract<BrowserInput, { what: 'key' }> | undefined {
  if (event.key === 'Process' || event.key === 'Dead' || event.keyCode === 229) return undefined;
  const shortcut = event.metaKey || (event.ctrlKey && !event.altKey) || (mac && event.ctrlKey);
  const text = type === 'up' || shortcut ? undefined : event.key === 'Enter' ? '\r' : [...event.key].length === 1 ? event.key : undefined;
  const commands = type === 'down' ? commandsOf(event, mac) : undefined;
  return { what: 'key', type, key: event.key, code: event.code, keyCode: event.keyCode, modifiers: modifiersOf(event), ...(text === undefined ? {} : { text }), ...(event.repeat === true ? { repeat: true } : {}), ...(commands === undefined ? {} : { commands }) };
}
