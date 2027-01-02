/**
 * What a change looks like in the place where it is (设计规范, 动效): the ring of something at work gathers into the mark
 * of how it ended, a tick is drawn, other words come up where the last ones stood. Each once, as it happens: what was so
 * already when it was drawn stands still.
 */

import { createElement, useLayoutEffect, useRef, type RefObject } from 'react';

import { Icon } from './icons.tsx';
import { OUT, reducedMotion } from './motion.ts';

/** As long as what changes its place (`--t-slide`), and as what comes (`--t-open`). */
const SETTLES_MS = 200;
const SWAPS_MS = 160;
/** The ring of what is at work against the dot it becomes, as they are drawn (`.dot`). */
const RING = 11 / 7;

/** The tick is drawn as a hand would: from its short end. */
function draws(mark: Element | null | undefined): void {
  const line = mark?.querySelector('path');
  if (line === null || line === undefined || typeof line.getTotalLength !== 'function') return;
  const long = Math.ceil(line.getTotalLength());
  line.animate([{ strokeDasharray: `${String(long)}`, strokeDashoffset: `${String(long)}` }, { strokeDasharray: `${String(long)}`, strokeDashoffset: '0' }], { duration: SETTLES_MS, easing: OUT });
}

/** The mark in `place` stands for something in this state; `of`: whose it is. At work till now, it settles. */
export function useSettles(place: RefObject<HTMLElement | null>, state: string | undefined, of: string): void {
  const stood = useRef({ state, of });
  useLayoutEffect(() => {
    const was = stood.current;
    stood.current = { state, of };
    if (was.of !== of || was.state !== 'running' || state === was.state || state === undefined || reducedMotion()) return;
    const mark = place.current?.querySelector<HTMLElement>('.dot, .step-icon, .task-mark');
    if (mark == null) return;
    const from = mark.matches('.dot') ? { transform: `scale(${String(RING)})`, opacity: 0.25 } : { transform: 'scale(0.6)', opacity: 0 };
    mark.animate([from, { transform: 'none', opacity: 1 }], { duration: SETTLES_MS, easing: OUT });
    if (mark.matches('.task-mark')) draws(mark);
  }, [state, of]);
}

/** Other words in `place`: they come up into it. `of`: whose they are; another one's stand there at once. */
export function useSwaps(place: RefObject<HTMLElement | null>, words: string, of: string): void {
  const stood = useRef({ words, of });
  useLayoutEffect(() => {
    const was = stood.current;
    stood.current = { words, of };
    if (was.of !== of || was.words === words || was.words === '' || reducedMotion()) return;
    place.current?.animate([{ transform: 'translateY(5px)', opacity: 0 }, { transform: 'none', opacity: 1 }], { duration: SWAPS_MS, easing: OUT });
  }, [words, of]);
}

/** A tick that is drawn as it comes. */
export function Ticked() {
  const box = useRef<SVGSVGElement>(null);
  useLayoutEffect(() => {
    if (!reducedMotion()) draws(box.current);
  }, []);
  return createElement(Icon, { name: 'check', ref: box });
}
