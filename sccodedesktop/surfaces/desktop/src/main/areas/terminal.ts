/** The main process's part of one area: terminals. The clipboard: a page may read it only at a key of its own. */

import { clipboard } from 'electron';

import type { MainKit } from './kit.ts';

export function terminal(kit: MainKit): void {
  /** The self-test's own: the person's clipboard is not touched while it runs. */
  let copied = '';
  kit.answer('terminal.copy', (text) => {
    if (typeof text !== 'string' || text === '') return;
    if (kit.selftest === undefined) clipboard.writeText(text);
    else copied = text;
  });
  kit.answer('terminal.paste', () => (kit.selftest === undefined ? clipboard.readText() : copied));

  if (kit.selftest !== undefined) {
    // Keys as the keyboard gives them, through the whole of the window: what a page makes up itself would prove less.
    kit.answer('terminal.selftest-key', (keyCode, modifiers) => {
      const contents = kit.window()?.webContents;
      if (contents === undefined || typeof keyCode !== 'string') return;
      const held = (Array.isArray(modifiers) ? modifiers : []) as ('shift' | 'control' | 'alt' | 'meta')[];
      contents.focus();
      contents.sendInputEvent({ type: 'keyDown', keyCode, modifiers: held });
      if ((keyCode.length === 1 || keyCode === 'Enter') && !held.some((one) => one !== 'shift')) contents.sendInputEvent({ type: 'char', keyCode, modifiers: held });
      contents.sendInputEvent({ type: 'keyUp', keyCode, modifiers: held });
    });
    kit.answer('terminal.selftest-size', (width, height) => kit.window()?.setContentSize(Number(width), Number(height)));
  }
}
