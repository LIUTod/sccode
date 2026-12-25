/** What of a large window is there at first sight, counted: its parts and their names, the main things to press, the icons without words, all there is to press. */

import { keepNumbers } from './smooth.ts';
import { whole } from './kit.ts';

export interface Sight {
  /** The parts in sight, and those with no name of 14px over them. */
  readonly parts: number;
  readonly unnamed: number;
  readonly mains: number;
  readonly icons: number;
  /** Everything that takes the keys; one of a few (tabs, a segmented choice) and the marks of one row, read as a picture, counted once. */
  readonly presses: number;
}

const seenIn = (holder: DOMRect) => (one: HTMLElement): boolean => {
  const box = one.getBoundingClientRect();
  return box.width > 0 && box.bottom > holder.top + 1 && box.top < holder.bottom - 1 && one.checkVisibility({ opacityProperty: true, visibilityProperty: true });
};

export function sight(): Sight {
  const body = document.querySelector<HTMLElement>('.panel .panel-body');
  if (body === null) return { parts: 0, unnamed: 0, mains: 9, icons: 9, presses: 99 };
  const inSight = (selector: string): HTMLElement[] => [...body.querySelectorAll<HTMLElement>(selector)].filter(seenIn(body.getBoundingClientRect()));
  const parts = inSight('.part');
  const pressed = inSight('button, input, textarea, [role="slider"]');
  const marks = '.g-turns';
  const groups = new Set(pressed.map((one) => one.closest(`[role="tablist"], [role="radiogroup"], ${marks}`) ?? one));
  return {
    parts: parts.length,
    unnamed: parts.filter((part) => ((name) => name === null || name.textContent === '' || getComputedStyle(name).fontSize !== '14px')(part.querySelector<HTMLElement>('.part-head h4'))).length,
    mains: inSight('.btn.primary').length,
    icons: pressed.filter((one) => one.tagName === 'BUTTON' && (one.textContent ?? '').trim() === '' && one.closest(marks) === null).length,
    presses: groups.size,
  };
}

/** Nothing of the window out of reach, and nothing wider than its page. */
export function fits(): boolean {
  const page = document.querySelector<HTMLElement>('.sectioned-page, .panel-body');
  return whole('.panel') && page !== null && page.scrollWidth <= page.clientWidth;
}

/** Few enough to be taken in, every part named, nothing out of reach; the figures are written down under `name`. */
export function plain(name: string, most = 15): boolean {
  const now = sight();
  void keepNumbers(`sight: ${name}`, now);
  return now.parts <= 5 && now.unnamed === 0 && now.mains <= 1 && now.icons <= 4 && now.presses <= most && fits();
}

/** Of the words of an element those that are seen: not what a narrow place cuts off, nor the letter its three dots stand on. */
export function seen(one: Element): string {
  const range = document.createRange();
  const texts = document.createTreeWalker(one, NodeFilter.SHOW_TEXT);
  let words = '';
  for (let text = texts.nextNode(); text !== null; text = texts.nextNode()) {
    /** As far as each box it is in shows it. */
    let [left, top, right, bottom] = [-Infinity, -Infinity, Infinity, Infinity];
    for (let box = text.parentElement; box !== null; box = box === one ? null : box.parentElement) {
      const style = getComputedStyle(box);
      if (style.overflowX === 'visible') continue;
      range.selectNodeContents(box);
      const at = box.getBoundingClientRect();
      const whole = range.getBoundingClientRect();
      const dots = whole.width > at.width + 0.1 && style.textOverflow === 'ellipsis' ? parseFloat(style.fontSize) * 0.8 : 0;
      const [before, after] = style.direction === 'rtl' ? [dots, 0] : [0, dots];
      [left, top, right, bottom] = [Math.max(left, at.left + before), Math.max(top, at.top), Math.min(right, at.right - after), Math.min(bottom, at.bottom)];
    }
    for (let n = 0; n < (text.nodeValue ?? '').length; n += 1) {
      range.setStart(text, n);
      range.setEnd(text, n + 1);
      const at = range.getBoundingClientRect();
      const middle = (at.top + at.bottom) / 2;
      if (at.width > 0 && at.left >= left - 0.1 && at.right <= right + 0.1 && middle > top && middle < bottom) words += text.nodeValue![n]!;
    }
  }
  return words;
}
