/** The picture of a program that is not connected yet, in the window's own colours. It is turned by hand, and by the arrow keys; it does not turn by itself. */

import { useEffect, useRef, type KeyboardEvent, type PointerEvent } from 'react';

import { drawnAgain } from '../drawnagain.ts';
import { t } from '../i18n.ts';
import { onPrefs } from '../prefs.ts';
import { drawnFaces, seenFrom, solidOf, tilted, type Point, type Solid } from '../solids.ts';

type Turned = readonly [yaw: number, pitch: number];
/** How each was last turned, while the window is open. */
const turned = new Map<string, Turned>();

type Colour = readonly [number, number, number];
const mixed = (a: Colour, b: Colour, share: number): string => `rgb(${a.map((n, i) => Math.round(n + (b[i]! - n) * share)).join(' ')})`;

/** A theme's colour may be written in any way there is: drawn on a dot, it is read back as three numbers. */
const read = new Map<string, Colour>();
let dot: CanvasRenderingContext2D | null | undefined;
function numbers(colour: string): Colour {
  const known = read.get(colour);
  if (known !== undefined) return known;
  dot ??= new OffscreenCanvas(1, 1).getContext('2d', { willReadFrequently: true }) as unknown as CanvasRenderingContext2D | null;
  if (dot === null) return [128, 128, 128];
  dot.fillStyle = colour;
  dot.fillRect(0, 0, 1, 1);
  const [red = 0, green = 0, blue = 0] = dot.getImageData(0, 0, 1, 1).data;
  read.set(colour, [red, green, blue]);
  return [red, green, blue];
}

function paint(canvas: HTMLCanvasElement, solid: Solid, from: Turned): void {
  const { clientWidth: wide, clientHeight: high } = canvas;
  const pen = canvas.getContext('2d');
  if (wide === 0 || pen === null) return;
  const dots = Math.min(devicePixelRatio, 2);
  const [w, h] = [Math.round(wide * dots), Math.round(high * dots)];
  if (canvas.width !== w || canvas.height !== h) [canvas.width, canvas.height] = [w, h];
  const css = getComputedStyle(canvas);
  const [ground, ink, light] = ['--mat-page', '--fg', '--accent'].map((name) => numbers(css.getPropertyValue(name).trim())) as unknown as readonly [Colour, Colour, Colour];
  const see = seenFrom(from, solid, wide, high);
  pen.setTransform(dots, 0, 0, dots, 0, 0);
  pen.clearRect(0, 0, wide, high);
  pen.lineWidth = 1;
  pen.strokeStyle = mixed(ground, ink, 0.085);
  const { floor } = solid;
  const line = (a: Point, b: Point): void => {
    const [p, q] = [see(a), see(b)];
    // Behind the eye.
    if (p[2] < -6 || q[2] < -6) return;
    pen.beginPath();
    pen.moveTo(p[0], p[1]);
    pen.lineTo(q[0], q[1]);
    pen.stroke();
  };
  for (let n = -9; n <= 9; n += 1) {
    line([n * 0.75, floor, -6.75], [n * 0.75, floor, 6.75]);
    line([-6.75, floor, n * 0.75], [6.75, floor, n * 0.75]);
  }
  for (const face of drawnFaces(solid, see)) {
    pen.beginPath();
    face.at.forEach(([x, y], n) => (n === 0 ? pen.moveTo(x, y) : pen.lineTo(x, y)));
    pen.closePath();
    pen.fillStyle = face.lit ? mixed(ground, light, 0.42 + face.light * 0.5) : mixed(ground, ink, 0.1 + face.light * 0.26);
    pen.fill();
    pen.strokeStyle = face.lit ? mixed(ground, light, 0.34 + face.light * 0.42) : mixed(ground, ink, 0.2 + face.light * 0.28);
    pen.stroke();
  }
}

export function PresetPicture({ id, name }: { readonly id: string; readonly name: string }) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const solid = useRef<Solid | undefined>(undefined);
  const held = useRef<{ readonly x: number; readonly y: number; readonly from: Turned } | undefined>(undefined);
  const wanted = useRef(0);
  solid.current ??= solidOf(id);
  const seen = (): Turned => turned.get(id) ?? solid.current?.from ?? [0, 0];
  /** Once for a frame, however often the hand moved in it. */
  const draw = (): void => {
    if (wanted.current !== 0) return;
    wanted.current = requestAnimationFrame(() => {
      wanted.current = 0;
      if (canvas.current !== null && solid.current !== undefined) paint(canvas.current, solid.current, seen());
    });
  };
  const turn = (to: Turned): void => {
    turned.set(id, to);
    draw();
  };
  useEffect(() => {
    const one = canvas.current;
    if (one === null) return undefined;
    const sized = new ResizeObserver(draw);
    sized.observe(one);
    const again = drawnAgain(one, draw);
    // The colours are the theme's: the system may change it as well as the person.
    const dark = matchMedia('(prefers-color-scheme: dark)');
    dark.addEventListener('change', draw);
    const chosen = onPrefs(draw);
    return () => {
      sized.disconnect();
      again();
      dark.removeEventListener('change', draw);
      chosen();
      cancelAnimationFrame(wanted.current);
      wanted.current = 0;
    };
  }, []);
  if (solid.current === undefined) return null;
  const down = (event: PointerEvent<HTMLCanvasElement>): void => {
    if (event.button !== 0) return;
    held.current = { x: event.clientX, y: event.clientY, from: seen() };
    event.currentTarget.setPointerCapture(event.pointerId);
  };
  const move = (event: PointerEvent): void => {
    if (held.current === undefined) return;
    const { x, y, from } = held.current;
    turn([from[0] + (event.clientX - x) * 0.01, tilted(from[1] - (event.clientY - y) * 0.008)]);
  };
  const up = (): void => void (held.current = undefined);
  const keys = (event: KeyboardEvent): void => {
    const by = event.key === 'ArrowLeft' ? [-0.12, 0] : event.key === 'ArrowRight' ? [0.12, 0] : event.key === 'ArrowUp' ? [0, 0.08] : event.key === 'ArrowDown' ? [0, -0.08] : undefined;
    if (by === undefined) return;
    event.preventDefault();
    const [yaw, pitch] = seen();
    turn([yaw + by[0]!, tilted(pitch + by[1]!)]);
  };
  return (
    <div className="ext-view whole">
      <canvas ref={canvas} tabIndex={0} role="img" aria-label={t('{name} 示意图，可拖动旋转', { name })} data-picture={id} onPointerDown={down} onPointerMove={move} onPointerUp={up} onPointerCancel={up} onKeyDown={keys} />
    </div>
  );
}
