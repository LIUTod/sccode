/**
 * How hard a model is told to think: a field of dots, lit as far as the level goes (`depthfield.ts`), pressed, dragged or
 * moved with the arrow keys. The level's own column is lit from bottom to top. It moves for some seconds after it opens,
 * is changed or is pointed at, then comes to rest and is drawn no more. A model with nothing to choose has the same field
 * unlit, so that going from model to model moves nothing.
 */

import { useEffect, useLayoutEffect, useRef, useState, type CSSProperties, type KeyboardEvent, type PointerEvent } from 'react';

import { ASIDE, atRest, dotAt, levelAt, moment, pace, PITCH, reach, ROWS, standsAt, SWEEP_MS, type Moment } from './depthfield.ts';
import { drawnAgain } from './drawnagain.ts';
import { t } from './i18n.ts';
import { reducedMotion } from './motion.ts';
import { usePrefs } from './prefs.ts';

/** It goes on moving this long after it was last touched, and takes about this long to begin and to come to rest. */
const LIVELY_MS = 6000;
const SETTLES_MS = 350;

type Rgb = readonly [number, number, number];
const mix = (a: Rgb, b: Rgb, share: number): Rgb => [0, 1, 2].map((at) => a[at]! + (b[at]! - a[at]!) * share) as unknown as Rgb;

/** The colours from quiet to strongest, in this window's theme: the grey of quiet text, the accent, the accent towards the words' own colour. */
function heats(of: Element): readonly string[] {
  const style = getComputedStyle(of);
  const one = document.createElement('canvas');
  [one.width, one.height] = [1, 1];
  const paper = one.getContext('2d', { willReadFrequently: true });
  const read = (name: string): Rgb => {
    if (paper === null) return [128, 128, 128];
    paper.clearRect(0, 0, 1, 1);
    paper.fillStyle = style.getPropertyValue(name).trim();
    paper.fillRect(0, 0, 1, 1);
    const [red = 0, green = 0, blue = 0] = paper.getImageData(0, 0, 1, 1).data;
    return [red, green, blue];
  };
  const [quiet, accent, words] = [read('--fg-3'), read('--accent'), read('--fg')];
  return Array.from({ length: 33 }, (_, at) => {
    const heat = at / 32;
    return `rgb(${(heat < 0.7 ? mix(quiet, accent, heat / 0.7) : mix(accent, words, ((heat - 0.7) / 0.3) * 0.4)).map(Math.round).join(' ')})`;
  });
}

/** `stands`: where the level is, 0–1; its column is lit from bottom to top. */
function draw(canvas: HTMLCanvasElement, colours: readonly string[], now: Moment, stands: number | undefined, turned: number, life: number): void {
  const [width, height, scale] = [canvas.clientWidth, canvas.clientHeight, window.devicePixelRatio];
  const paper = canvas.getContext('2d');
  if (paper === null || width === 0) return;
  if (canvas.width !== Math.round(width * scale) || canvas.height !== Math.round(height * scale)) [canvas.width, canvas.height] = [Math.round(width * scale), Math.round(height * scale)];
  paper.setTransform(scale, 0, 0, scale, 0, 0);
  paper.clearRect(0, 0, width, height);
  const columns = Math.round(width / PITCH);
  for (let column = 0; column < columns; column += 1) {
    const x = (column + 0.5) * PITCH;
    const its = stands === undefined ? 0 : Math.max(0, 1 - Math.abs(x - stands * width) / PITCH);
    for (let row = 0; row < ROWS; row += 1) {
      const dot = dotAt(column, row, columns, now, turned, life);
      paper.beginPath();
      paper.arc(x, height - (row + 0.5) * PITCH, dot.radius + (Math.max(dot.radius, 2) - dot.radius) * its, 0, Math.PI * 2);
      paper.globalAlpha = dot.light + (1 - dot.light) * its;
      paper.fillStyle = colours[Math.round(Math.max(dot.heat, its * now.edge) * (colours.length - 1))]!;
      paper.fill();
    }
  }
}

interface DepthProps {
  readonly label: string;
  /** The levels by their names, from the least; none: there is nothing to choose. */
  readonly stops: readonly string[];
  readonly value: number | undefined;
  /** The first of them is no thinking at all. */
  readonly none: boolean;
  readonly onChange: (at: number) => void;
}

export function Depth({ label, stops, value, none, onChange }: DepthProps) {
  const field = useRef<HTMLDivElement>(null);
  const canvas = useRef<HTMLCanvasElement>(null);
  const edge = useRef<HTMLSpanElement>(null);
  /** What is drawn: where the level stands now and where it goes, how far the flow has turned, how alive it is, until when. */
  const its = useRef({ at: undefined as number | undefined, from: 0, to: 0, began: 0, turned: 0, life: 0, until: 0, last: 0, frame: 0, colours: [] as readonly string[] });
  const [held, setHeld] = useState<number | undefined>(undefined);
  const { theme, accent } = usePrefs();
  const count = stops.length;
  const chosen = count > 0 && value !== undefined;

  const columnsNow = (): number => Math.max(4 * ASIDE, Math.round((field.current?.clientWidth ?? 0) / PITCH));
  /** One picture. Places are the level's; the light goes as far as `reach` says for them. */
  const paint = useRef((_now: Moment) => undefined as void);
  paint.current = (now) => {
    its.current.at = now.edge;
    if (canvas.current !== null) draw(canvas.current, its.current.colours, { ...now, edge: chosen ? reach(now.edge, count, columnsNow(), none) : 0 }, chosen ? now.edge : undefined, its.current.turned, its.current.life);
    if (edge.current !== null) edge.current.style.transform = `translateX(${String(now.edge * 100)}%)`;
  };
  /** Goes on until it is where it goes and the flow has come to rest. */
  const run = useRef(() => undefined as void);
  run.current = () => {
    const one = its.current;
    cancelAnimationFrame(one.frame);
    if (reducedMotion()) {
      one.life = 0;
      return paint.current(atRest(one.to));
    }
    one.last = performance.now();
    const step = (at: number): void => {
      const passed = Math.min(50, Math.max(0, at - one.last));
      one.last = at;
      const lively = at < one.until;
      one.life += ((lively ? 1 : 0) - one.life) * (1 - Math.exp(-passed / SETTLES_MS));
      if (!lively && one.life < 0.01) one.life = 0;
      const now = moment(one.from, one.to, at - one.began);
      one.turned += (passed / 1000) * pace(now.edge);
      paint.current(now);
      if (one.life > 0 || lively || at - one.began < SWEEP_MS) one.frame = requestAnimationFrame(step);
    };
    one.frame = requestAnimationFrame(step);
  };
  const wake = (): void => {
    const resting = its.current.until < performance.now();
    its.current.until = performance.now() + LIVELY_MS;
    if (resting && chosen) run.current();
  };

  useLayoutEffect(() => {
    const one = its.current;
    if (one.colours.length === 0 && canvas.current !== null) one.colours = heats(canvas.current);
    one.to = held ?? (chosen ? standsAt(value, count, columnsNow()) : 0);
    // Held, it is where the pointer is; the first time it stands there; else it goes from where it is.
    one.from = held !== undefined || one.at === undefined ? one.to : one.at;
    one.began = performance.now();
    one.until = chosen ? one.began + LIVELY_MS : 0;
    paint.current(atRest(one.from));
    run.current();
  }, [value, count, none, held]);
  useEffect(() => () => cancelAnimationFrame(its.current.frame), []);
  // Its colours and its size are the window's: read and drawn again when they change.
  useEffect(() => {
    let frame = 0;
    const again = (): void => {
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(() => {
        const one = its.current;
        if (canvas.current !== null) one.colours = heats(canvas.current);
        if (held === undefined && chosen) one.from = one.to = standsAt(value, count, columnsNow());
        paint.current(moment(one.from, one.to, performance.now() - one.began));
      });
    };
    const size = new ResizeObserver(again);
    if (canvas.current !== null) size.observe(canvas.current);
    const dark = matchMedia('(prefers-color-scheme: dark)');
    dark.addEventListener('change', again);
    const lasts = canvas.current === null ? undefined : drawnAgain(canvas.current, again);
    again();
    return () => (cancelAnimationFrame(frame), size.disconnect(), dark.removeEventListener('change', again), lasts?.());
  }, [theme, accent]);

  const place = (x: number): number => {
    const box = field.current?.getBoundingClientRect();
    const end = standsAt(0, Math.max(2, count), columnsNow());
    return box === undefined || box.width === 0 ? end : Math.max(end, Math.min(1 - end, (x - box.left) / box.width));
  };
  const follow = (event: PointerEvent<HTMLDivElement>): void => {
    const at = place(event.clientX);
    setHeld(at);
    const level = levelAt(at, count, columnsNow());
    if (level !== value) onChange(level);
  };
  const letGo = (): void => setHeld(undefined);
  const keys = (event: KeyboardEvent): void => {
    const now = value ?? -1;
    const next = event.key === 'ArrowRight' || event.key === 'ArrowUp' ? now + 1 : event.key === 'ArrowLeft' || event.key === 'ArrowDown' ? now - 1 : event.key === 'Home' ? 0 : event.key === 'End' ? stops.length - 1 : undefined;
    if (next === undefined) return;
    event.preventDefault();
    event.stopPropagation();
    const kept = Math.max(0, Math.min(stops.length - 1, next));
    if (kept !== value) onChange(kept);
  };
  const choice = count > 0;
  return (
    <div className={choice ? 'depth' : 'depth nothing'} onPointerEnter={wake}>
      <div
        className={`depth-field${held === undefined ? '' : ' held'}`}
        ref={field}
        {...(choice
          ? { role: 'slider', tabIndex: 0, 'aria-label': label, 'aria-valuemin': 0, 'aria-valuemax': stops.length - 1, 'aria-valuenow': value ?? 0, 'aria-valuetext': value === undefined ? t('未选') : stops[value] }
          : { 'aria-hidden': true })}
        onPointerDown={(event) => {
          if (!choice || event.button !== 0) return;
          event.currentTarget.setPointerCapture(event.pointerId);
          follow(event);
        }}
        onPointerMove={(event) => event.currentTarget.hasPointerCapture(event.pointerId) && follow(event)}
        onPointerUp={letGo}
        onPointerCancel={letGo}
        onLostPointerCapture={letGo}
        onKeyDown={choice ? keys : undefined}
      >
        <canvas ref={canvas} />
        {choice && value !== undefined ? <span className="depth-edge" ref={edge} /> : null}
      </div>
      <div className="depth-names" aria-hidden="true">
        {stops.map((stop, index) => (
          <span key={stop} className={index === value ? 'on' : undefined} style={{ '--index': index, '--last': count - 1 } as CSSProperties} onClick={() => index !== value && onChange(index)}>
            {stop}
          </span>
        ))}
      </div>
    </div>
  );
}

/** A word that changes with a level: the next one comes from the side it is on, higher from below, lower from above. */
export function Roll({ at, word }: { readonly at: number; readonly word: string }) {
  const was = useRef({ at, word });
  const way = useRef('');
  if (was.current.word !== word) {
    way.current = at >= was.current.at ? ' up' : ' down';
    was.current = { at, word };
  }
  return (
    <span className="depth-word">
      <span key={word} className={`depth-turn${way.current}`}>
        {word}
      </span>
    </span>
  );
}
