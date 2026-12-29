/**
 * How well the words on screen can be read, against the points that are really behind them. The window's points are
 * taken with the words and with them see-through: where the two differ are the strokes, and each word's ink is held
 * against what lies right beside them, letter by letter. A ground close to the letters (`--close`) counts where it is.
 */

import { bridge } from '../bridge.ts';
import { FULL_VEIL, contrast, mix, rgbOf, type Rgb } from '../settings/legible.ts';
import { getPrefs, setPrefs } from '../prefs.ts';
import { wallState } from '../settings/wall.ts';
import { pause, until } from './kit.ts';

const all = (selector: string): HTMLElement[] => [...document.querySelectorAll<HTMLElement>(selector)];

interface Box {
  readonly left: number;
  readonly top: number;
  readonly right: number;
  readonly bottom: number;
}
/** What is left of a box after everything around it that cuts off what sticks out: a tab scrolled away, a name with an ellipsis. */
function cutTo(box: Box, from: HTMLElement): Box {
  let { left, top, right, bottom } = box;
  for (let up: HTMLElement | null = from; up !== null; up = up.parentElement) {
    const style = getComputedStyle(up);
    if (style.overflowX === 'visible' && style.overflowY === 'visible') continue;
    const edge = up.getBoundingClientRect();
    [left, top, right, bottom] = [Math.max(left, edge.left), Math.max(top, edge.top), Math.min(right, edge.right), Math.min(bottom, edge.bottom)];
  }
  return { left, top, right, bottom };
}
/** The columns of a box where its own words are on top: what floats over the rest hides them. */
function onTop({ left, top, right, bottom }: Box, parent: HTMLElement): Box[] {
  const parts: Box[] = [];
  const own = (x: number, y: number): boolean => {
    const there = document.elementFromPoint(x, y);
    return there !== null && (parent.contains(there) || there.contains(parent));
  };
  for (let x = left; x < right; x += 6) {
    const end = Math.min(x + 6, right);
    if ([top + 1, (top + bottom) / 2, bottom - 1].every((y) => own(x + 0.5, y) && own(end - 0.5, y))) parts.push({ left: x, top, right: end, bottom });
  }
  return parts;
}

/** Words that are not judged: drawn as pictures, a dot between two of them, off, or on a solid ground of their own that every theme has. */
export const NOT_THESE = 'svg, .sep, .mini, [disabled], [aria-disabled="true"], .tip, .katex, .count.wait, .btn.primary, .tscreens, .browser';
interface Word {
  readonly boxes: readonly Box[];
  readonly ink: Rgb;
  readonly share: number;
  readonly words: string;
}
function wordsIn(within: string, without: string): Word[] {
  const found: Word[] = [];
  for (const root of all(within)) {
    const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
    for (let node = walker.nextNode(); node !== null; node = walker.nextNode()) {
      const parent = node.parentElement!;
      if ((node.textContent ?? '').trim() === '' || parent.closest(without) !== null) continue;
      const range = document.createRange();
      range.selectNodeContents(node);
      const boxes = [...range.getClientRects()]
        .map((line) => cutTo(line, parent))
        .filter((box) => box.right - box.left >= 2 && box.bottom - box.top >= 2 && box.left >= 0 && box.top >= 0 && box.right <= innerWidth && box.bottom <= innerHeight)
        .flatMap((box) => onTop(box, parent));
      if (boxes.length === 0) continue;
      // Drawn at its full strength.
      let faint = false;
      for (let up: HTMLElement | null = parent; up !== null; up = up.parentElement) faint ||= Number(getComputedStyle(up).opacity) < 1 || getComputedStyle(up).maskImage !== 'none';
      const style = getComputedStyle(parent);
      if (faint || style.color === 'rgba(0, 0, 0, 0)') continue;
      const ink = rgbOf(style.color);
      if (ink !== undefined) found.push({ boxes, ink, share: Number(/\/\s*([\d.]+)\)$/.exec(style.color)?.[1] ?? 1), words: `${parent.className === '' ? parent.localName : `.${parent.className.replaceAll(' ', '.')}`} ${(node.textContent ?? '').trim().slice(0, 24)}` });
    }
  }
  return found;
}

const PLAIN = '* { text-shadow: none !important; }';
const SEE_THROUGH = `${PLAIN} * { -webkit-text-fill-color: transparent !important; text-decoration-color: transparent !important; }`;
/** The window's points, blue first, with these rules laid over it. */
async function pointsWith(rules: string): Promise<Uint8Array> {
  const hide = document.createElement('style');
  hide.textContent = `svg { visibility: hidden !important; } *, ::before, ::after { transition: none !important; animation-play-state: paused !important; } ${rules}`;
  document.head.append(hide);
  await pause(120);
  const points = (await bridge.call('settings.points', 0, 0, innerWidth, innerHeight)) as Uint8Array;
  hide.remove();
  return points;
}

/** The sheet over the wallpaper no weaker than the words need: how strong it is is the person's to say, and the inks are made for this. */
export async function withPaper(): Promise<void> {
  const { covers } = wallState.get();
  if (covers === undefined || covers.window >= covers.least) return;
  setPrefs({ back: { ...getPrefs().back, veil: Math.ceil((covers.least / FULL_VEIL) * 100) / 100 } });
  await until(() => (wallState.get().covers?.window ?? 0) >= covers.least - 0.001, 3000);
  await pause(250);
}

export interface Least {
  readonly least: number;
  readonly of: string;
  /** How much of the ground beside the strokes the letters' own takes, at the least and for nineteen in twenty letters, when asked. */
  readonly close?: readonly [number, number] | undefined;
}
export async function leastContrast(within: string, without = `${NOT_THESE}, .panel`, asked = false): Promise<Least> {
  const found = wordsIn(within, without);
  // As they are; without what lies close to the letters; and what is under all of it.
  const ground = await pointsWith('');
  const drawn = await pointsWith(PLAIN);
  const plain = await pointsWith(SEE_THROUGH);
  const scale = Math.sqrt(ground.length / 4 / (innerWidth * innerHeight));
  const wide = Math.round(innerWidth * scale);
  const stroke = (at: number): boolean => Math.abs(drawn[at]! - plain[at]!) + Math.abs(drawn[at + 1]! - plain[at + 1]!) + Math.abs(drawn[at + 2]! - plain[at + 2]!) > 12;
  let least = Infinity;
  let of = '';
  const shares: number[] = [];
  for (const { boxes, ink, share, words } of found) {
    // A box is about as wide as a letter (`onTop`): what is around its strokes, taken together.
    for (const box of boxes) {
      const around = [0, 0, 0];
      let [count, bare] = [0, 0];
      for (let y = Math.ceil(box.top * scale); y < Math.floor(box.bottom * scale); y += 1) {
        for (let x = Math.ceil(box.left * scale); x < Math.floor(box.right * scale); x += 1) {
          const at = (y * wide + x) * 4;
          if (at + 2 >= ground.length || stroke(at) || ![at - 4, at + 4, at - wide * 4, at + wide * 4].some((near) => near >= 0 && near + 2 < ground.length && stroke(near))) continue;
          for (const channel of [0, 1, 2]) around[channel]! += ground[at + 2 - channel]!;
          bare += plain[at + 1]!;
          count += 1;
        }
      }
      if (count < 4 * scale) continue;
      const back = around.map((sum) => sum / count) as unknown as Rgb;
      const seen = contrast(mix(ink, back, share), back);
      if (seen < least) (least = seen), (of = `${words} @${String(Math.round(box.left))},${String(Math.round(box.top))}`);
      const [had, was] = [back[1], bare / count];
      const to = had < was ? 10 : 255;
      if (asked && Math.abs(was - to) > 60) shares.push((was - had) / (was - to));
    }
  }
  shares.sort((a, b) => a - b);
  return { least, of, close: shares.length === 0 ? undefined : [shares[0]!, shares[Math.floor(shares.length / 20)]!] };
}

/**
 * What lies over words and shows the wallpaper: how much of its ground differs from the wallpaper itself in that place,
 * under the same sheet and as light as the input. Nought: the picture goes on through it, and nothing under it is seen.
 */
export async function groundOff(selector: string): Promise<number> {
  const over = document.querySelector<HTMLElement>(selector);
  if (over === null) return 1;
  const box = over.getBoundingClientRect();
  over.dataset['looked'] = '';
  const alone = '[data-looked]';
  const bare = `${alone} *, ${alone}::before, ${alone}::after, ${alone} *::before, ${alone} *::after { visibility: hidden !important; } ${alone} { color: transparent !important; text-shadow: none !important; }`;
  const [its, asked] = [await pointsWith(bare), await pointsWith(`body *, body *::before, body *::after { visibility: hidden !important; } .wall, .wall * { visibility: visible !important; } ${bare} ${alone} { visibility: visible !important; background: linear-gradient(var(--lift) 0 0) !important; box-shadow: none !important; } ::backdrop { background: none !important; }`)];
  delete over.dataset['looked'];
  const scale = Math.sqrt(its.length / 4 / (innerWidth * innerHeight));
  const wide = Math.round(innerWidth * scale);
  let [count, off] = [0, 0];
  // Not its edge: the ring and the round corners are its own.
  for (let y = Math.ceil(Math.max(0, box.top + 10) * scale); y < Math.floor(Math.min(innerHeight, box.bottom - 10) * scale); y += 1) {
    for (let x = Math.ceil(Math.max(0, box.left + 10) * scale); x < Math.floor(Math.min(innerWidth, box.right - 10) * scale); x += 1) {
      const at = (y * wide + x) * 4;
      count += 1;
      if (Math.abs(its[at]! - asked[at]!) + Math.abs(its[at + 1]! - asked[at + 1]!) + Math.abs(its[at + 2]! - asked[at + 2]!) > 12) off += 1;
    }
  }
  return count === 0 ? 1 : off / count;
}
