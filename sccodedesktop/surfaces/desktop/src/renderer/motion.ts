/**
 * How a window comes, changes and goes (设计规范, 动效): out of the button that opened it and back into it, from its old
 * shape into the new one. The window itself moves, never a picture of it: a picture has no frosting, so that what is
 * behind shows through sharp until it ends; it hears no click and shows nothing new. The page's state changes at once;
 * one that is closed is kept for the moment it takes to go. What gives way is at its new place at once and comes into
 * sight there: stretched on the way, words could not be read.
 */

import { flushSync } from 'react-dom';

/** The system asks for less movement, or the person does (设置 → 外观). */
export const reducedMotion = (): boolean => matchMedia('(prefers-reduced-motion: reduce)').matches || document.documentElement.hasAttribute('data-still');

export const OUT = 'cubic-bezier(0.16, 1, 0.3, 1)';
/** Of what moves from one place to another, or opens and closes: the way is seen, where `OUT` is half through it in the first frame (`--ease-move`). */
export const MOVES = 'cubic-bezier(0.3, 0.3, 0.1, 1)';
/** Over a wallpaper a window that lies on words shows the picture in its place (`styles/settings.css`), and only while it is neither moved nor scaled as a whole: it is uncovered instead. */
const inPlace = (window: HTMLElement): boolean => !window.classList.contains('side-dock') && document.documentElement.hasAttribute('data-wall');
const COMES_MS = 160;
const GOES_MS = 100;
const GIVES_WAY_MS = 160;

/** The small window and the docked one, where each is. */
const windows = (): Map<HTMLElement, DOMRect> => new Map([...document.querySelectorAll<HTMLElement>('.stage > .panel, .side-dock:not([inert])')].map((one) => [one, one.getBoundingClientRect()]));
/** Where the conversation, the input and what stands over them are, and whether they are seen: what gives way. */
const placed = (): Map<Element, string> => new Map([...document.querySelectorAll<HTMLElement>('.page .chat, .page .overview, .page .composer, .page .to-latest, .page .notices')].map((one) => [one, `${String(one.offsetLeft)} ${String(one.offsetWidth)} ${getComputedStyle(one).visibility}`]));
/** A tool's button by its name, or (beginning with a dot) any element; the first that is on screen: the rail's are not in a narrow window. */
const found = (which: string | undefined): HTMLElement | null =>
  which === undefined ? null : ([...document.querySelectorAll<HTMLElement>(which.startsWith('.') ? which : `[data-tool="${which}"]`)].find((one) => one.getClientRects().length > 0) ?? null);

/** The point of a window its growth begins at: the nearest one to the middle of what it comes out of. */
const nearest = (window: DOMRect, to: DOMRect): string => {
  const at = (middle: number, from: number, size: number): string => `${String(Math.round(Math.min(size, Math.max(0, middle - from))))}px`;
  return `${at(to.left + to.width / 2, window.left, window.width)} ${at(to.top + to.height / 2, window.top, window.height)}`;
};

/** Whole from its first frame: faded in, it and what is behind it would be read through each other. */
function comes(window: HTMLElement, from: DOMRect | undefined): void {
  const docked = window.classList.contains('side-dock');
  const transformOrigin = from === undefined ? 'center' : nearest(window.getBoundingClientRect(), from);
  if (inPlace(window)) {
    const { left, top, right, bottom, width, height } = window.getBoundingClientRect();
    const [x, y] = from === undefined ? [left + width / 2, top + height / 2] : [Math.min(right, Math.max(left, from.left + from.width / 2)), Math.min(bottom, Math.max(top, from.top + from.height / 2))];
    const cut = [y - top, right - x, bottom - y, x - left].map((far) => `${String(Math.round(far * 0.12))}px`).join(' ');
    window.animate([{ clipPath: `inset(${cut} round 12px)` }, { clipPath: 'inset(-64px round 12px)' }], { duration: COMES_MS, easing: OUT });
    return;
  }
  window.animate([{ transform: docked ? 'translateX(24px)' : 'scale(0.94)', transformOrigin }, { transform: 'none', transformOrigin }], { duration: COMES_MS, easing: OUT });
}

/** Taken off the page by its state, it is put back for the moment it takes to go: out of the way of the mouse, the keys and a reader. */
function goes(window: HTMLElement, was: DOMRect, to: DOMRect | undefined): void {
  const page = document.querySelector<HTMLElement>('.page');
  if (page === null) return;
  const around = page.getBoundingClientRect();
  window.inert = true;
  window.setAttribute('aria-hidden', 'true');
  Object.assign(window.style, { position: 'absolute', inset: 'auto', left: `${String(was.left - around.left)}px`, top: `${String(was.top - around.top)}px`, width: `${String(was.width)}px`, height: `${String(was.height)}px`, maxHeight: 'none', margin: '0', pointerEvents: 'none' });
  page.append(window);
  const transformOrigin = to === undefined ? 'center' : nearest(was, to);
  const going = window.animate([inPlace(window) ? { opacity: 0 } : { opacity: 0, transform: window.classList.contains('side-dock') ? 'translateX(24px)' : 'scale(0.96)', transformOrigin }], { duration: GOES_MS, easing: 'linear', fill: 'forwards' });
  void going.finished.catch(() => undefined).finally(() => window.remove());
}

/** `from`: what the window comes out of; `back`: what it goes into. */
export function morph(update: () => void, from?: string, back?: string): void {
  if (reducedMotion()) {
    update();
    return;
  }
  const source = found(from)?.getBoundingClientRect();
  const before = windows();
  const around = placed();
  flushSync(update);
  const now = windows();
  // Closed, what goes on in it is in the strip at the right (`sidedock.tsx`): there it goes, else back into its button.
  const target = (back === undefined ? null : found(`.side-strip [data-tool="${back}"][data-front]`) ?? found(`.side-strip [data-tool="${back}"]`)) ?? found(back);
  for (const [window, was] of before) if (!window.isConnected) goes(window, was, target?.getBoundingClientRect());
  const [other] = before.values();
  for (const [window, place] of now) {
    const was = before.get(window);
    if (was === undefined) comes(window, source ?? other);
    else if (window.classList.contains('panel') && (source !== undefined || Math.abs(was.width - place.width) > 1)) comes(window, source ?? was);
  }
  for (const [one, place] of placed()) if (around.get(one) !== place) one.animate([{ opacity: 0.3 }, { opacity: 1 }], { duration: GIVES_WAY_MS, easing: 'linear' });
}
