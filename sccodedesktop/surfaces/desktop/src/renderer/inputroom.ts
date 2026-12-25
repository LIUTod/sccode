/**
 * The choices under the input by the room there is (`composer.tsx`): measured, since how wide words are goes by the
 * system's letters and the model's name. What a choice can be told without gives way in steps, written on the row for
 * its look (`styles/app.css`, `data-room`): what each choice is for (权限, 思考); the model's service, where its name
 * says enough without; the goal's word before its numbers; the permission's word, whose icon stays. The model's name
 * is shortened last, in its middle: how it ends is what tells most models apart. The line of a goal being written there
 * goes by the same measure, with steps of its own (`goalline.tsx`).
 */

import { useLayoutEffect } from 'react';

import { fitSteps } from './readingsroom.ts';

const STEPS = 5;
type Boxed = Pick<HTMLElement, 'getBoundingClientRect'>;

/**
 * Takes the first step with which the last key stands within the row; with the last step the name takes what room is
 * left. By the key's own box, not by all that is drawn: the arc turning on the stop key reaches past it.
 */
export const fitInput = (row: Boxed & Pick<HTMLElement, 'dataset'> & { readonly lastElementChild: Boxed | null }, steps = STEPS): void =>
  fitSteps(row, steps, () => (row.lastElementChild ?? row).getBoundingClientRect().right > row.getBoundingClientRect().right + 0.5);

/** Letters give way whole: what is left of the name's beginning is as wide as it shows, so nothing stands open before its end. */
function closeUp(head: HTMLElement): void {
  const text = head.firstChild;
  if (text === null || head.scrollWidth <= head.clientWidth) return;
  const { width: room } = head.getBoundingClientRect();
  const pen = document.createElement('canvas').getContext('2d')!;
  pen.font = getComputedStyle(head).font;
  const mark = pen.measureText('…').width;
  // Cut off as it is, a letter that is not shown has no width.
  head.style.textOverflow = 'clip';
  const range = document.createRange();
  range.setStart(text, 0);
  let wide = 0;
  for (let end = text.nodeValue!.length - 1; end > 0; end -= 1) {
    range.setEnd(text, end);
    wide = range.getBoundingClientRect().width;
    if (wide + mark <= room) break;
  }
  head.style.textOverflow = '';
  head.style.maxWidth = `${String(wide + mark + 0.5)}px`;
}
function fit(row: HTMLElement, steps: number): void {
  const head = row.querySelector<HTMLElement>('.name > .head');
  if (head !== null) head.style.maxWidth = '';
  fitInput(row, steps);
  if (head !== null && row.dataset['room'] === String(STEPS)) closeUp(head);
}

/** Fitted again with what is said in it (`words`). */
export function useInputWords(row: HTMLElement | null, words: string | undefined, steps = STEPS): void {
  useLayoutEffect(() => {
    if (row !== null) fit(row, steps);
  }, [row, words]);
}
/** And when the row has another width. `steps`: how many it has; the line of a goal being written has its own (`goalline.tsx`). */
export function useInputRoom(row: HTMLElement | null, words: string, steps = STEPS): void {
  useInputWords(row, words, steps);
  useLayoutEffect(() => {
    if (row === null) return;
    const observer = new ResizeObserver(() => fit(row, steps));
    observer.observe(row);
    return () => observer.disconnect();
  }, [row]);
}

export interface NameParts {
  /** What is shortened. */
  readonly head: string;
  /** How it ends. */
  readonly tail: string;
  /** Whose it is, with the sign before it: `nameFor` adds it to a name that was taken (`settings/services.ts`). */
  readonly whose: string;
  /** No other model has the same name without it. */
  readonly spare: boolean;
}

const WHOSE = ' · ';
const shortOf = (name: string): string => (name.lastIndexOf(WHOSE) > 0 ? name.slice(0, name.lastIndexOf(WHOSE)) : name);
/** An end shorter than this tells too little; one longer than that leaves no room for the beginning. A name up to `SHORT` stays in one. */
const [LEAST_END, MOST_END, SHORT] = [5, 16, 12];

/** A model's name in the parts that give way apart, among the `names` of all there are. */
export function partsOf(name: string, names: readonly string[]): NameParts {
  const short = shortOf(name);
  const others = names.filter((one) => one !== name).map(shortOf);
  const parts = { whose: name.slice(short.length), spare: short !== name && !others.includes(short) };
  if (short.length <= SHORT) return { head: '', tail: short, ...parts };
  const ends = [...short.matchAll(/[-_/:. ]/g)].map((sign) => short.slice(sign.index)).filter((end) => end.length >= LEAST_END && end.length <= MOST_END).reverse();
  const tail = ends.find((end) => others.every((other) => !other.endsWith(end))) ?? ends[0] ?? short.slice(-8);
  return { head: short.slice(0, -tail.length), tail, ...parts };
}
