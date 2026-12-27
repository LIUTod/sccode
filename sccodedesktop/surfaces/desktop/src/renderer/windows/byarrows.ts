import type { KeyboardEvent } from 'react';

/** From row to row of a list with the arrow keys; which is chosen changes when one is pressed. */
export function byArrows(event: KeyboardEvent<HTMLElement>): void {
  const step = event.key === 'ArrowDown' ? 1 : event.key === 'ArrowUp' ? -1 : 0;
  const rows = [...event.currentTarget.querySelectorAll<HTMLElement>('.ext-row')];
  const now = rows.indexOf(document.activeElement as HTMLElement);
  const to = event.key === 'Home' ? 0 : event.key === 'End' ? rows.length - 1 : now + step;
  if (now < 0 || to === now || rows[to] === undefined) return;
  event.preventDefault();
  rows[to].focus();
}
