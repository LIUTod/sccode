/**
 * A long list that draws only what can be seen: each row's height is known beforehand, the box is as tall as all of
 * them, and the rows in view (and a few around) are placed in it. It scrolls with the panel it is in. The row the
 * keyboard is on stays drawn wherever the list is scrolled to, so the focus is not lost.
 *
 * A list whose rows hold several things to press, moved along from a field above it, is a grid (`grid`: its id): each
 * row is known by `<id>-<index>`, for the field's `aria-activedescendant`, and what a row draws is its one cell.
 */

import { useCallback, useImperativeHandle, useLayoutEffect, useMemo, useRef, useState, type ReactNode, type Ref } from 'react';

import { t } from './i18n.ts';
import { Icon } from './icons.tsx';

/** How far beyond the view rows are drawn: a flick of the wheel does not show an empty stretch. */
const AROUND = 400;

export interface WindowedHandle {
  /** Brings a row into view, and answers its element once it is drawn. */
  show(index: number): HTMLElement | null;
}

/** The first row whose end lies past `y`. */
export function rowAt(tops: readonly number[], y: number): number {
  let low = 0;
  let high = tops.length - 2;
  while (low < high) {
    const middle = (low + high) >> 1;
    if (tops[middle + 1]! > y) high = middle;
    else low = middle + 1;
  }
  return Math.max(0, low);
}

/** The box an element scrolls in. */
export const scrollerOf = (element: HTMLElement): HTMLElement => {
  for (let up = element.parentElement; up !== null; up = up.parentElement) if (/auto|scroll/.test(getComputedStyle(up).overflowY)) return up;
  return document.documentElement;
};

export function Windowed<T extends { readonly key: string }>({ items, height, keep, handle, grid, children, ...rest }: { readonly items: readonly T[]; readonly height: (item: T) => number; readonly keep?: number | undefined; readonly handle?: Ref<WindowedHandle>; readonly grid?: string; readonly children: (item: T, index: number) => ReactNode; readonly className?: string; readonly label?: string }) {
  const box = useRef<HTMLDivElement>(null);
  const tops = useMemo(() => {
    const all = [0];
    for (const item of items) all.push(all.at(-1)! + height(item));
    return all;
  }, [items]);
  const [range, setRange] = useState<readonly [number, number]>([0, 0]);

  const measure = useCallback((): void => {
    const element = box.current;
    if (element === null) return;
    const scroller = scrollerOf(element);
    const seen = scroller.getBoundingClientRect();
    const from = seen.top - element.getBoundingClientRect().top;
    const first = rowAt(tops, from - AROUND);
    const last = Math.min(items.length, rowAt(tops, from + scroller.clientHeight + AROUND) + 1);
    setRange((now) => (now[0] === first && now[1] === last ? now : [first, last]));
  }, [tops, items.length]);
  useLayoutEffect(() => {
    const element = box.current;
    if (element === null) return;
    const scroller = scrollerOf(element);
    measure();
    const watcher = new ResizeObserver(measure);
    watcher.observe(scroller);
    scroller.addEventListener('scroll', measure, { passive: true });
    return () => {
      watcher.disconnect();
      scroller.removeEventListener('scroll', measure);
    };
  }, [measure]);

  useImperativeHandle(
    handle,
    () => ({
      show(index) {
        const element = box.current;
        if (element === null || index < 0 || index >= items.length) return null;
        const scroller = scrollerOf(element);
        const inside = element.getBoundingClientRect().top - scroller.getBoundingClientRect().top + scroller.scrollTop;
        const top = inside + tops[index]!;
        const bottom = inside + tops[index + 1]!;
        if (top < scroller.scrollTop + 8) scroller.scrollTop = top - 40;
        else if (bottom > scroller.scrollTop + scroller.clientHeight - 8) scroller.scrollTop = bottom - scroller.clientHeight + 12;
        return element.querySelector<HTMLElement>(`[data-index="${String(index)}"]`);
      },
    }),
    [items.length, tops],
  );

  const drawn: number[] = [];
  for (let index = range[0]; index < Math.min(range[1], items.length); index += 1) drawn.push(index);
  if (keep !== undefined && keep >= 0 && keep < items.length && !drawn.includes(keep)) drawn.push(keep);
  return (
    <div ref={box} {...(grid === undefined ? { role: 'list' } : { role: 'grid', id: grid, 'aria-rowcount': items.length })} className={`windowed${rest.className === undefined ? '' : ` ${rest.className}`}`} aria-label={rest.label} style={{ height: tops.at(-1) }}>
      {drawn.map((index) => {
        const item = items[index]!;
        return (
          <div key={item.key} {...(grid === undefined ? { role: 'listitem', 'aria-setsize': items.length, 'aria-posinset': index + 1 } : { role: 'row', id: `${grid}-${String(index)}`, 'aria-rowindex': index + 1, 'aria-selected': index === keep })} data-index={index} style={{ top: tops[index], height: tops[index + 1]! - tops[index]! }}>
            {children(item, index)}
          </div>
        );
      })}
    </div>
  );
}

/** The rows of a part of a page: the first few, so that the parts after it stay near; all of them once asked for, drawn as above. */
export function FirstRows<T extends { readonly key: string }>({ items, first, height, label, className, children }: { readonly items: readonly T[]; readonly first: number; readonly height: number; readonly label: string; readonly className: string; readonly children: (item: T) => ReactNode }) {
  const [all, setAll] = useState(false);
  if (all)
    return (
      <Windowed items={items} height={() => height} label={label} className={className}>
        {children}
      </Windowed>
    );
  // One more is no longer than the line that would say so.
  const shown = items.length <= first + 1 ? items : items.slice(0, first);
  return (
    <>
      <ul className={className} aria-label={label}>
        {shown.map((item) => (
          <li key={item.key}>{children(item)}</li>
        ))}
      </ul>
      {shown.length === items.length ? null : (
        <button type="button" className="part-way show-all" onClick={() => setAll(true)}>
          <span>{t('显示全部 {n} 个', { n: items.length })}</span>
          <Icon name="down" />
        </button>
      )}
    </>
  );
}
