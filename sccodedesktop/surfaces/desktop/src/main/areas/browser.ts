/** The main process's part of one area: its browser. What is copied on a page goes to the clipboard from here. */

import { clipboard } from 'electron';

import type { MainKit } from './kit.ts';

export function browser(kit: MainKit): void {
  /** The self-test's own: the person's clipboard is not touched while it runs. */
  let copied = '';
  kit.answer('browser.copy', (text) => {
    if (typeof text !== 'string' || text === '') return;
    if (kit.selftest === undefined) clipboard.writeText(text);
    else copied = text;
  });
  if (kit.selftest !== undefined) {
    kit.answer('browser.selftest-copied', () => copied);
    kit.answer('browser.selftest-site', () => process.env['SCCODE_SELFTEST_SITE'] ?? '');
    // The mouse as the system gives it, through the whole of the window; moved with its button `held`, what took it at the press keeps it.
    kit.answer('browser.selftest-mouse', (type, x, y, more, right) => {
      const contents = kit.window()?.webContents;
      if (contents === undefined) return;
      const at = { x: Math.round(Number(x)), y: Math.round(Number(y)) };
      if (type === 'wheel') contents.sendInputEvent({ type: 'mouseWheel', ...at, deltaX: 0, deltaY: Number(more), canScroll: true });
      // `more`: with the button held, as while something is dragged.
      else if (type === 'mouseMove') contents.sendInputEvent(more === undefined ? { type, ...at } : { type, ...at, button: 'left', modifiers: ['leftbuttondown'] });
      else if (type === 'mouseDown' || type === 'mouseUp') contents.sendInputEvent({ type, ...at, button: right === true ? 'right' : 'left', clickCount: Number(more ?? 1) });
    });
  }
}
