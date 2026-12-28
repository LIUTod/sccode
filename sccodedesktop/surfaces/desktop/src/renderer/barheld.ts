/**
 * The row of tabs while the pointer rests where it has just closed one. The bare bar may be what is under it then, and the
 * next quick press there would be the system's: a title bar pressed twice makes the window large. Until the pointer goes
 * on, or for as long as two presses can count as one, the row moves nothing (`styles/app.css`, `data-held`).
 */

/** Two presses farther apart than this are not one double press, in pixels. */
const NEAR = 4;
const LASTS = 2000;

let ends: (() => void) | undefined;

/** `at`: where the pointer was pressed. */
export function holdBar(row: HTMLElement | null, at: { readonly clientX: number; readonly clientY: number }): void {
  ends?.();
  if (row === null) return;
  row.dataset['held'] = '';
  const moved = (event: PointerEvent): void => {
    if (Math.hypot(event.clientX - at.clientX, event.clientY - at.clientY) > NEAR) ends?.();
  };
  const timer = window.setTimeout(() => ends?.(), LASTS);
  ends = () => {
    ends = undefined;
    window.clearTimeout(timer);
    window.removeEventListener('pointermove', moved, true);
    delete row.dataset['held'];
  };
  window.addEventListener('pointermove', moved, true);
}
