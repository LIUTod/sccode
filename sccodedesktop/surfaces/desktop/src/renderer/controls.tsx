/**
 * The small controls the window shares (设计规范, 零件). A choice is a thumb that slides to it, the same in each: one
 * of a few (segmented), a share along a track (slider), on or off (switch). What is live is drawn only while it
 * is: the ring of the context, the bars of a session at work.
 */

import { useLayoutEffect, useRef, type CSSProperties, type KeyboardEvent, type PointerEvent, type ReactNode } from 'react';

import { t } from './i18n.ts';
import { reducedMotion } from './motion.ts';

/** A small window's plain words: nothing there yet, being fetched, how it works. */
export const Empty = ({ children }: { readonly children: ReactNode }) => <p className="muted">{children}</p>;
export const Waiting = () => <p className="muted late">{t('加载中…')}</p>;
export const Hint = ({ children }: { readonly children: ReactNode }) => <p className="muted small">{children}</p>;

/** Moves the selection with the arrow keys, as a radio group does. */
const arrows = (event: KeyboardEvent, at: number, count: number, go: (to: number) => void): void => {
  const step = event.key === 'ArrowRight' || event.key === 'ArrowDown' ? 1 : event.key === 'ArrowLeft' || event.key === 'ArrowUp' ? -1 : 0;
  const to = event.key === 'Home' ? 0 : event.key === 'End' ? count - 1 : at + step;
  if (to === at || to < 0 || to >= count) return;
  event.preventDefault();
  go(to);
};

/** One of a few, side by side; the thumb slides under the one chosen. */
export function Segmented<T extends string>({ label, options, value, onChange }: { readonly label: string; readonly options: readonly { readonly value: T; readonly name: string; /** How many it leaves; none is said quieter, in the same place. */ readonly count?: number | undefined }[]; /** None: no choice is in front. */ readonly value: T | undefined; readonly onChange: (value: T) => void }) {
  const box = useRef<HTMLDivElement>(null);
  const thumb = useRef<HTMLSpanElement>(null);
  /** Where the thumb was put last; nowhere while none is chosen. */
  const placed = useRef<{ readonly left: number; readonly width: number } | undefined>(undefined);
  const at = options.findIndex((option) => option.value === value);
  const put = (still: boolean): void => {
    const on = box.current?.querySelector<HTMLElement>('[aria-checked="true"]');
    const shape = thumb.current;
    if (shape === null) return;
    // None of them chosen: nothing is marked, and the next one is marked where it is.
    shape.hidden = on === null || on === undefined;
    if (on === null || on === undefined) return void (placed.current = undefined);
    const [from, to] = [placed.current, { left: on.offsetLeft, width: on.offsetWidth }];
    if (!still && from?.left === to.left && from.width === to.width) return;
    shape.style.width = `${String(to.width)}px`;
    // Its width goes along with its place, as a scale: it begins drawn as wide as it was.
    if (!still && from !== undefined && from.width !== to.width && to.width > 0) {
      shape.classList.add('still');
      shape.style.transform = `translateX(${String(from.left)}px) scaleX(${String(from.width / to.width)})`;
      void shape.offsetWidth;
    }
    shape.classList.toggle('still', still);
    shape.style.transform = `translateX(${String(to.left)}px) scaleX(1)`;
    placed.current = to;
  };
  // Only when another is chosen or they read otherwise: to ask where one stands lays the page out, and what stands around it may be drawn many times a second.
  useLayoutEffect(() => put(placed.current === undefined || reducedMotion()), [at, options.map(({ name, count }) => `${name} ${String(count)}`).join('\n')]);
  // The window or the panel takes another width, or shows it for the first time: the thumb goes along at once.
  useLayoutEffect(() => {
    const watch = new ResizeObserver(() => put(true));
    watch.observe(box.current!);
    return () => watch.disconnect();
  }, []);
  return (
    <div className="segmented" role="radiogroup" aria-label={label} ref={box}>
      <span className="thumb" ref={thumb} aria-hidden="true" />
      {options.map((option, index) => (
        <button
          key={option.value}
          type="button"
          role="radio"
          aria-checked={index === at}
          tabIndex={index === Math.max(at, 0) ? 0 : -1}
          onClick={() => onChange(option.value)}
          onKeyDown={(event) =>
            arrows(event, at, options.length, (to) => {
              onChange(options[to]!.value);
              (box.current?.querySelectorAll<HTMLElement>('[role="radio"]')[to])?.focus();
            })
          }
        >
          {option.name}
          {option.count === undefined ? null : <span className={option.count === 0 ? 'num none' : 'num'}>{option.count}</span>}
        </button>
      ))}
    </div>
  );
}

/** A share along a track, dragged, clicked or moved with the arrow keys; the value is written beside it. */
export function Slider({ label, value, onChange, shown, says }: { readonly label: string; readonly value: number; /** More of how it stands, under the pointer. */ readonly says?: string | undefined; readonly onChange: (value: number) => void; readonly shown: (value: number) => string }) {
  const rail = useRef<HTMLDivElement>(null);
  const at = (x: number): number => {
    const box = rail.current?.getBoundingClientRect();
    if (box === undefined || box.width === 0) return value;
    return Math.round(Math.max(0, Math.min(1, (x - box.left) / box.width)) * 100) / 100;
  };
  // One kept from before can be more than it goes to: the knob stands at the end, and the number says how much it is.
  const shares = Math.min(1, value);
  const style = { '--at': String(shares) } as CSSProperties;
  return (
    <div className="slider" style={style} title={says}>
      <div
        className="slider-track"
        role="slider"
        tabIndex={0}
        aria-label={label}
        aria-valuemin={0}
        aria-valuemax={100}
        aria-valuenow={Math.round(shares * 100)}
        aria-valuetext={shown(value)}
        onPointerDown={(event) => {
          event.currentTarget.setPointerCapture(event.pointerId);
          event.currentTarget.classList.add('held');
          onChange(at(event.clientX));
        }}
        onPointerMove={(event) => event.currentTarget.hasPointerCapture(event.pointerId) && onChange(at(event.clientX))}
        onPointerUp={(event) => event.currentTarget.classList.remove('held')}
        onKeyDown={(event) => {
          const step = event.key === 'ArrowRight' || event.key === 'ArrowUp' ? 0.05 : event.key === 'ArrowLeft' || event.key === 'ArrowDown' ? -0.05 : 0;
          if (step === 0) return;
          event.preventDefault();
          onChange(Math.round(Math.max(0, Math.min(1, value + step)) * 100) / 100);
        }}
      >
        <div className="slider-rail" ref={rail}>
          <i className="slider-fill" />
          <span className="notch-carrier">
            <span className="notch-knob" />
          </span>
        </div>
      </div>
      <span className="slider-value">{shown(value)}</span>
    </div>
  );
}

export function Switch({ label, on, disabled = false, onChange }: { readonly label: string; readonly on: boolean; readonly disabled?: boolean; readonly onChange: (on: boolean) => void }) {
  return <button type="button" role="switch" className="switch" aria-label={label} aria-checked={on} disabled={disabled} onClick={() => onChange(!on)} />;
}

/** A session at work: bars that move only while it is. */
export function Wave() {
  return (
    <span className="wave" aria-hidden="true">
      <i />
      <i />
      <i />
      <i />
    </span>
  );
}
