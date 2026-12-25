/**
 * How many of the readings stand before the context (`app.tsx`, `Meters`): by the room there is, measured, since how
 * wide words are goes by the system's letters. What does not fit gives way in steps, written on the readings for their
 * look (`styles/app.css`, `data-room`): the names, the speed, how soon the last answer began, then all but the context.
 */

import { useLayoutEffect, type RefObject } from 'react';

const STEPS = 4;

/** Takes the first of the steps with which nothing is past the row's end, or the last. */
export function fitSteps(look: Pick<HTMLElement, 'dataset'>, steps: number, past: () => boolean): void {
  delete look.dataset['room'];
  for (let step = 1; step <= steps && past(); step += 1) look.dataset['room'] = String(step);
}
/** Takes the first step with which the row holds all it has. */
export const fitReadings = (row: Pick<HTMLElement, 'scrollWidth' | 'clientWidth'>, readings: Pick<HTMLElement, 'dataset'>): void => fitSteps(readings, STEPS, () => row.scrollWidth > row.clientWidth);

/** Fitted again when the row or a tool in it has another size, and with what is read (`words`); `tools`: which tools are there. */
export function useReadingsRoom(readings: RefObject<HTMLElement | null>, words: string, tools: string): void {
  useLayoutEffect(() => {
    const row = readings.current?.parentElement;
    if (row && readings.current) fitReadings(row, readings.current);
  }, [readings, words]);
  useLayoutEffect(() => {
    const row = readings.current?.parentElement;
    if (!row) return;
    const observer = new ResizeObserver(() => readings.current && fitReadings(row, readings.current));
    // Not the readings themselves, nor the space before them: those change with the step.
    for (const one of [row, ...row.querySelectorAll('.tool:not(.meters)')]) observer.observe(one);
    return () => observer.disconnect();
  }, [readings, tools]);
}
