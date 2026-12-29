/**
 * The window in small (设置 → 外观), as the theme, the accent and the wallpaper make it look. The person's own picture is
 * dragged and enlarged on it, and a wallpaper pointed at is tried on here before the window itself puts it on. Without a
 * wallpaper, while the theme follows the system, it is half light and half dark.
 */

import { useEffect, useMemo, useRef, useState, type CSSProperties, type PointerEvent } from 'react';

import { t } from '../i18n.ts';
import { getPrefs, hungOf, NO_BACKING, usePref, usePrefs, type Backing } from '../prefs.ts';
import { editing, larger, MOST_LARGER, setBacking, smaller } from './backing.ts';
import { cssOf, type Covers } from './legible.ts';
import { usePointed } from './parts.tsx';
import { ACCENT_INKS } from './themes.ts';
import { hiddenBy, keyOf, placedStyle, shadeOf, softStyle, useDarkTheme, useLook, usePicture, useView, variablesOf, wallState, type Shown } from './wall.ts';

/** The window with a wallpaper, or in one of the themes without; `half`: only that side of it. */
function Pane({ side, back = NO_BACKING, half }: { readonly side: 'light' | 'dark'; readonly back?: Backing; readonly half?: 'left' | 'right' }) {
  const accent = usePref('accent');
  const shadow = usePref('wordShadow');
  const its = usePref('back');
  const view = useView();
  const dark = side === 'dark';
  // What the window itself shows it has worked out; only the picture is asked for.
  const same = back === its;
  const covers = wallState.use((now) => now.covers);
  const picture = usePicture(same ? back : undefined);
  const look = useLook(same ? undefined : back, `${accent} ${String(shadow)}`);
  /** The last one that was whole stays until the next is. */
  const held = useRef<{ readonly shown: Shown; readonly covers: Covers; readonly back: Backing } | undefined>(undefined);
  const ready = same ? (picture === undefined || covers === undefined ? undefined : { shown: picture, covers }) : look === undefined ? undefined : { shown: look, covers: look.covers };
  if (back.kind === 'none' || hiddenBy() !== undefined) held.current = undefined;
  else if (ready?.shown.of === keyOf(back)) held.current = { ...ready, back };
  const now = held.current;
  // The reading column as wide a share of the page as it is in the window.
  const page = Math.max(1, view.width - (view.width >= 640 ? 48 : 0));
  const style = {
    '--accent': cssOf((ACCENT_INKS[accent] ?? ACCENT_INKS['blue']!)[side]),
    ...(now === undefined ? {} : variablesOf(now.covers)),
    '--text': `${String(Math.min(88, Math.round((776 / page) * 100)))}%`,
  } as CSSProperties;
  const placed = now === undefined ? undefined : placedStyle(now.back);
  // At its own size in the window, it is that share of the small one.
  const size = placed?.backgroundSize === 'auto' && now !== undefined ? `${String((100 * now.shown.width) / view.width)}% auto` : placed?.backgroundSize;
  return (
    <div className={`mini-window${now === undefined ? ' plain' : ''}${half === undefined ? '' : ` ${half}`}`} data-side={side} data-words={now?.covers.dark === true || (now === undefined && dark) ? 'light' : 'dark'} style={style} aria-hidden="true">
      {now === undefined ? null : (
        <span className="mini-wall" style={{ background: now.shown.tone }}>
          <i style={{ backgroundImage: `url("${now.shown.url}")`, ...placed, backgroundSize: size, filter: softStyle(now.back, 240, view.width) }} />
          <i style={{ background: shadeOf(now.back, now.covers) }} />
        </span>
      )}
      <span className="mini-title">
        <svg viewBox="0 0 20 20">
          <path d="M14.61 5.85A6.2 6.2 0 1 0 14.61 14.15" />
          <circle cx="16.3" cy="10" r="1.3" />
        </svg>
        <i />
      </span>
      <span className="mini-rail">
        <i />
        <i />
        <i />
        <i />
      </span>
      <span className="mini-tabs">
        <i className="on" />
        <i />
      </span>
      <span className="mini-page">
        <span className="mini-column">
          <i className="said" />
          <i />
          <i />
          <i className="short" />
          <i className="run" />
        </span>
        <i className="mini-input" />
      </span>
    </div>
  );
}

/** Whether the picture can be moved and enlarged: the person's own, filling the window. */
export const isMovable = ({ kind, fit }: Backing): boolean => kind === 'own' && fit === 'cover';

export function LiveWindow() {
  const prefs = usePrefs();
  const back = hungOf(prefs);
  const tried = editing.use((now) => now.tried);
  const view = useView();
  const box = usePointed<HTMLDivElement>('place');
  const [held, setHeld] = useState(false);
  /** Where the pointer was last. */
  const last = useRef({ x: 0, y: 0 });
  const worn = useMemo((): Backing => (tried === undefined || (tried.kind === back.kind && tried.id === back.id) ? back : { ...back, ...tried, x: 0.5, y: 0.5, zoom: 1 }), [back, tried]);
  const none = worn.kind === 'none';
  const front = useDarkTheme() ? 'dark' : 'light';
  const side = prefs.theme === 'light' || prefs.theme === 'dark' ? prefs.theme : front;
  const whole = none && (prefs.theme === 'system' || prefs.theme === 'wall');
  const movable = isMovable(back);
  const picture = usePicture(movable ? back : undefined);

  const move = (dx: number, dy: number): void => {
    const [size, its] = [box.current, hungOf(getPrefs())];
    if (size === null || picture === undefined || !isMovable(its)) return;
    // What is left over on each side, in the small window's points; the picture follows the hand.
    const scale = Math.max(size.clientWidth / picture.width, size.clientHeight / picture.height) * its.zoom;
    const over = { x: picture.width * scale - size.clientWidth, y: picture.height * scale - size.clientHeight };
    const to = (value: number, by: number, room: number): number => (room < 1 ? value : Math.max(0, Math.min(1, value - by / room)));
    setBacking({ x: to(its.x, dx, over.x), y: to(its.y, dy, over.y) });
  };
  const drag = (event: PointerEvent<HTMLDivElement>): void => {
    if (event.button !== 0 || !movable) return;
    event.currentTarget.setPointerCapture(event.pointerId);
    last.current = { x: event.clientX, y: event.clientY };
    setHeld(true);
  };
  // Pinched, or with the key held, or once it is pressed: else the wheel goes on scrolling the page.
  useEffect(() => {
    const size = box.current;
    if (size === null || !movable) return;
    const wheel = (event: WheelEvent): void => {
      const pinched = event.ctrlKey || event.metaKey;
      if (!pinched && document.activeElement !== size) return;
      const { zoom } = getPrefs().back;
      const next = Math.round(Math.max(1, Math.min(MOST_LARGER, zoom * Math.exp(-event.deltaY * (pinched ? 0.01 : 0.002)))) * 1000) / 1000;
      if (!pinched && next === zoom) return;
      event.preventDefault();
      setBacking({ zoom: next });
    };
    size.addEventListener('wheel', wheel, { passive: false });
    return () => size.removeEventListener('wheel', wheel);
  }, [movable]);

  const said = whole ? t('浅色和深色主题的预览') : !none ? t('壁纸的预览') : side === 'dark' ? t('深色主题的预览') : t('浅色主题的预览');
  const ratio = Math.max(0.9, Math.min(1.9, view.width / view.height));
  return (
    <div
      ref={box}
      className={`mini${movable ? ' movable' : ''}${held ? ' held' : ''}`}
      data-row="place"
      style={{ '--ratio': String(ratio) } as CSSProperties}
      {...(movable ? { tabIndex: 0, role: 'group', 'aria-label': `${said} · ${t('拖动或按方向键移动图片，按 + 和 - 缩放')}` } : { role: 'img', 'aria-label': said })}
      onPointerDown={drag}
      onPointerMove={(event) => {
        if (!event.currentTarget.hasPointerCapture(event.pointerId)) return;
        const { x, y } = last.current;
        move(event.clientX - x, event.clientY - y);
        last.current = { x: event.clientX, y: event.clientY };
      }}
      onPointerUp={() => setHeld(false)}
      onPointerCancel={() => setHeld(false)}
      onKeyDown={(event) => {
        if (!movable || event.metaKey || event.ctrlKey || event.altKey) return;
        const step = { ArrowLeft: [-8, 0], ArrowRight: [8, 0], ArrowUp: [0, -8], ArrowDown: [0, 8] }[event.key];
        const zoom = event.key === '+' || event.key === '=' ? larger(back.zoom) : event.key === '-' ? smaller(back.zoom) : undefined;
        if (step === undefined && zoom === undefined) return;
        event.preventDefault();
        if (step !== undefined) move(-step[0]!, -step[1]!);
        else if (zoom !== undefined) setBacking({ zoom });
      }}
    >
      {whole ? (
        <>
          <Pane side="light" half="left" />
          <Pane side="dark" half="right" />
        </>
      ) : (
        <Pane side={side} back={worn} />
      )}
    </div>
  );
}
