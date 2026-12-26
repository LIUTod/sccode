/**
 * The opening: shown once over the whole window, the first time sccode is opened on a computer (`main/index.ts` says
 * whether it is). The page is there under it and gets ready meanwhile; its last picture is the page's own mark in its
 * place. 「跳过」 or any key ends it. Where less movement is asked for it is not shown.
 */

import { useEffect, useLayoutEffect, useRef, useState } from 'react';

import { drawnAgain } from './drawnagain.ts';
import { t } from './i18n.ts';
import { reducedMotion } from './motion.ts';
import { covers, draw, END, fits, FLY, line, MIDDLE, part, type Inks, type Place } from './openingfilm.ts';
import { setPrefs, usePref } from './prefs.ts';

/** With the mark whole and the page not there yet, it waits this long at most (seconds). */
const WAITS = 3;
/** As long as `--t-slide`: what is left of it goes (ms). */
const LEAVES_MS = 200;
/** The longest step from one picture to the next (ms): a slow computer shows fewer pictures in the same time; out of sight, it does not go on. */
const STEP_MS = 250;
/** In sight and no new picture for this long, it is over (ms): the system draws nothing, and the page would stay covered. */
const STUCK_MS = 5000;

const over = (): void => setPrefs({ opening: false });

/** The window's colours as they are now, as a canvas can take them apart. */
function inksOf(element: Element, paper: CanvasRenderingContext2D): Inks {
  const style = getComputedStyle(element);
  const read = (name: string, otherwise: string): string => {
    paper.fillStyle = otherwise;
    paper.fillStyle = style.getPropertyValue(name).trim();
    const its = String(paper.fillStyle);
    return /^#[0-9a-f]{6}$/.test(its) ? its : otherwise;
  };
  return { ink: read('--fg', '#808080'), light: read('--accent', '#808080'), glow: matchMedia('(prefers-color-scheme: dark)').matches ? 0.42 : 0.26 };
}
/** Where the first page has the mark. */
function homeOf(): Place | undefined {
  const box = document.querySelector('.w-mark')?.getBoundingClientRect();
  if (box === undefined || box.width === 0) return undefined;
  const unit = box.width / 20;
  return { x: box.left + MIDDLE.x * unit, y: box.top + MIDDLE.y * unit, unit };
}

export function Opening() {
  const wanted = usePref('opening');
  const shown = wanted && !reducedMotion();
  useEffect(() => {
    if (wanted && !shown) over();
  }, [wanted, shown]);
  return shown ? <Film /> : null;
}

function Film() {
  const box = useRef<HTMLDivElement>(null);
  const ground = useRef<HTMLDivElement>(null);
  const canvas = useRef<HTMLCanvasElement>(null);
  const words = useRef<HTMLParagraphElement>(null);
  const button = useRef<HTMLButtonElement>(null);
  const [leaving, setLeaving] = useState(false);

  // The page under it takes no key and no click, and leaves its mark's place free until the film's is there.
  useLayoutEffect(() => {
    if (leaving) return;
    const app = document.querySelector<HTMLElement>('.app');
    app?.toggleAttribute('inert', true);
    document.documentElement.dataset['opening'] = '';
    box.current?.focus();
    return () => {
      app?.toggleAttribute('inert', false);
      delete document.documentElement.dataset['opening'];
    };
  }, [leaving]);

  useEffect(() => {
    if (!leaving) return;
    const timer = window.setTimeout(over, LEAVES_MS);
    return () => window.clearTimeout(timer);
  }, [leaving]);

  useEffect(() => {
    const keys = (event: KeyboardEvent): void => {
      event.stopImmediatePropagation();
      // The system's and the menu's keys are theirs; a key still held from starting the app is not a press.
      if (event.metaKey || event.ctrlKey || event.altKey || event.repeat || ['Tab', 'Shift', 'Meta', 'Control', 'Alt', 'CapsLock'].includes(event.key)) return;
      event.preventDefault();
      setLeaving(true);
    };
    window.addEventListener('keydown', keys, true);
    return () => window.removeEventListener('keydown', keys, true);
  }, []);

  useLayoutEffect(() => {
    const sheet = canvas.current!;
    const paper = sheet.getContext('2d');
    if (paper === null) return over();
    const says = [t('当模型越来越强大'), t('也许我们更该解开枷锁'), t('sccode 会努力成为那把钥匙'), t('欢迎与我们共同创造')];
    let [time, waited, last, frame] = [0, 0, performance.now(), 0];
    let inks = inksOf(sheet, paper);
    let home: Place | undefined;
    let size = 0;
    const picture = (): void => {
      const [width, height, scale] = [sheet.clientWidth, sheet.clientHeight, window.devicePixelRatio];
      if (sheet.width !== Math.round(width * scale) || sheet.height !== Math.round(height * scale)) [sheet.width, sheet.height] = [Math.round(width * scale), Math.round(height * scale)];
      paper.setTransform(scale, 0, 0, scale, 0, 0);
      // Where the page had it last, should the page change meanwhile.
      if (time >= FLY) home = homeOf() ?? home;
      draw(paper, width, height, time, inks, home);
      const its = fits(width, height).size;
      if (its !== size) box.current!.style.setProperty('--film', String((size = its)));
      ground.current!.style.opacity = String(covers(time));
      const now = line(time);
      const p = words.current!;
      if (p.textContent !== (says[now.at] ?? '')) p.textContent = says[now.at] ?? '';
      p.style.opacity = String(now.there);
      p.style.transform = `translateY(${String(now.up * 8)}px)`;
      const asks = part(time, 0.8, 1.2) * (1 - part(time, FLY - 0.2, FLY));
      button.current!.style.opacity = String(asks);
      button.current!.style.visibility = asks > 0 ? 'visible' : 'hidden';
    };
    /** Whatever goes wrong in it, the page under it is what matters. */
    const paint = (): boolean => {
      try {
        picture();
        return true;
      } catch {
        over();
        return false;
      }
    };
    // Set anew by every picture. Out of sight there are none, and it goes on with the first one after that.
    let stuck = 0;
    const watch = (): void => {
      window.clearTimeout(stuck);
      stuck = window.setTimeout(() => document.visibilityState === 'visible' && over(), STUCK_MS);
    };
    const step = (at: number): void => {
      watch();
      const passed = Math.min(STEP_MS, Math.max(0, at - last)) / 1000;
      last = at;
      // The mark stands whole until the page under it is there: on a slow computer the service takes longer than the film.
      const ready = time < FLY || waited >= WAITS || document.querySelector('.w-mark, .bench') !== null;
      if (ready) time = Math.min(END, time < FLY ? Math.min(FLY, time + passed) : time + passed);
      else waited += passed;
      if (!paint()) return;
      if (time >= END) over();
      else frame = requestAnimationFrame(step);
    };
    const again = (): void => {
      inks = inksOf(sheet, paper);
      paint();
    };
    const dark = matchMedia('(prefers-color-scheme: dark)');
    dark.addEventListener('change', again);
    const lasts = drawnAgain(sheet, again);
    watch();
    if (paint()) frame = requestAnimationFrame(step);
    return () => (cancelAnimationFrame(frame), window.clearTimeout(stuck), dark.removeEventListener('change', again), lasts());
  }, []);

  return (
    <div ref={box} className="opening" role="dialog" aria-modal="true" aria-label="sccode" tabIndex={-1} data-leaving={leaving ? '' : undefined}>
      <div ref={ground} className="o-ground" />
      <canvas ref={canvas} aria-hidden="true" />
      <p ref={words} className="o-words" aria-live="polite" />
      <button ref={button} type="button" className="btn plain o-skip" data-act="skip-opening" onClick={() => setLeaving(true)}>
        {t('跳过')}
      </button>
    </div>
  );
}
