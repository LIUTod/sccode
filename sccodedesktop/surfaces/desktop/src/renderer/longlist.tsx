/**
 * A list that may be very long (files of a change, a project's tree, what a search found): only the rows on screen are
 * drawn, and one of them holds the list's Tab stop: arrow keys, Home and End move it.
 */

import { useVirtualizer } from '@tanstack/react-virtual';
import { useCallback, useEffect, useRef, type KeyboardEvent, type ReactNode } from 'react';

/** What a row's own element carries: its place, and the Tab stop when it is the one. */
export interface RowProps {
  readonly 'data-at': number;
  readonly tabIndex: 0 | -1;
}

export interface LongListProps<T> {
  readonly items: readonly T[];
  readonly keyOf: (item: T) => string;
  /** A row's height in pixels: every row of a kind is as tall as the others. The same function for as long as the heights are the same. */
  readonly height: (item: T) => number;
  readonly row: (item: T, props: RowProps) => ReactNode;
  readonly label: string;
  readonly role?: 'tree' | 'list';
  /** The row with the Tab stop; it is kept in view as it changes. */
  readonly at: number;
  /** A key moved it. */
  readonly onAt: (at: number) => void;
  /** A key the list does not use itself. */
  readonly onKey?: (event: KeyboardEvent, item: T, at: number) => void;
  /** Rows that are only a heading are passed over by the keys. */
  readonly passed?: (item: T) => boolean;
  readonly className?: string;
}

const ALL_DRAWN = 80;

/** Brings a row into the box that holds it, moving nothing else. */
export function within(box: HTMLElement, row: HTMLElement): void {
  const [holds, its] = [box.getBoundingClientRect(), row.getBoundingClientRect()];
  if (its.top < holds.top) box.scrollTop -= holds.top - its.top;
  else if (its.bottom > holds.bottom) box.scrollTop += its.bottom - holds.bottom;
}

export function LongList<T>({ items, keyOf, height, row, label, role = 'list', at, onAt, onKey, passed, className }: LongListProps<T>) {
  const box = useRef<HTMLDivElement>(null);
  const virtual = items.length > ALL_DRAWN;
  // The same function while the rows and their heights are the same: with another, the place of every row is worked out
  // again, and it is asked for with each turn of the wheel.
  const nameOf = useCallback((index: number) => keyOf(items[index]!), [items, height]);
  const drawn = useVirtualizer({ count: virtual ? items.length : 0, getScrollElement: () => box.current, estimateSize: (index) => height(items[index]!), overscan: 12, getItemKey: nameOf });

  /** The row moved to by a key takes the focus once it is drawn. */
  const focusing = useRef(false);
  useEffect(() => {
    if (at < 0 || at >= items.length) return;
    if (virtual) drawn.scrollToIndex(at, { align: 'auto' });
    const take = (): void => {
      const element = box.current?.querySelector<HTMLElement>(`[data-at="${String(at)}"]`);
      if (element !== null && element !== undefined && !virtual) {
        // A key brings the row into sight wherever the list stands; anything else moves the list alone, not what it stands in.
        if (focusing.current) element.scrollIntoView({ block: 'nearest' });
        else within(box.current!, element);
      }
      if (focusing.current && element !== null && element !== undefined) {
        focusing.current = false;
        element.focus({ preventScroll: true });
      }
    };
    take();
    if (focusing.current) requestAnimationFrame(take);
  }, [at, items]);

  const move = (event: KeyboardEvent, from: number, step: 1 | -1): void => {
    event.preventDefault();
    let to = from;
    while (to >= 0 && to < items.length && passed?.(items[to]!) === true) to += step;
    if (to < 0 || to >= items.length) return;
    focusing.current = true;
    onAt(to);
  };
  const keys = (event: KeyboardEvent): void => {
    if (event.altKey || event.ctrlKey || event.metaKey) return;
    if (event.key === 'ArrowDown') return move(event, at + 1, 1);
    if (event.key === 'ArrowUp') return move(event, at - 1, -1);
    if (event.key === 'Home') return move(event, 0, 1);
    if (event.key === 'End') return move(event, items.length - 1, -1);
    if (event.key === 'PageDown') return move(event, Math.min(items.length - 1, at + 12), -1);
    if (event.key === 'PageUp') return move(event, Math.max(0, at - 12), 1);
    const item = items[at];
    if (item !== undefined) onKey?.(event, item, at);
  };
  const props = (index: number): RowProps => ({ 'data-at': index, tabIndex: index === at || (index === 0 && (at < 0 || at >= items.length)) ? 0 : -1 });
  return (
    <div ref={box} className={`long-list${className === undefined ? '' : ` ${className}`}`} role={role} aria-label={label} onKeyDown={keys}>
      {virtual ? (
        <div style={{ height: drawn.getTotalSize(), position: 'relative' }} role="presentation">
          {drawn.getVirtualItems().map((one) => (
            <div key={one.key} className="long-at" role="presentation" style={{ height: one.size, transform: `translateY(${String(one.start)}px)` }}>
              {row(items[one.index]!, props(one.index))}
            </div>
          ))}
        </div>
      ) : (
        items.map((item, index) => (
          <div key={keyOf(item)} role="presentation" style={{ height: height(item) }}>
            {row(item, props(index))}
          </div>
        ))
      )}
    </div>
  );
}
