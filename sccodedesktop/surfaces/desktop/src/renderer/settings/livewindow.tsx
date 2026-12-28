/**
 * The window in small (设置 → 外观), as the theme, the accent and the wallpaper make it look. The person's own picture is
 * dragged and enlarged on it, and a wallpaper pointed at is tried on here before the window itself puts it on. While the
 * theme follows the system it is half light and half dark.
 */

import { useEffect, useMemo, useRef, useState, type CSSProperties, type PointerEvent } from 'react';

import { t } from '../i18n.ts';
import { usePref, usePrefs, type Backing } from '../prefs.ts';
import { backingOf, editing, larger, MOST_LARGER, setBacking, smaller, useBacking, type Side } from './backing.ts';
import { cssOf, type Covers } from './legible.ts';
import { usePointed } from './parts.tsx';
import { ACCENT_INKS } from './themes.ts';
import { goesAlone, hiddenBy, keyOf, placedStyle, shadeOf, softStyle, useDarkTheme, useLook, usePicture, useView, variablesOf, wallState, type Shown } from './wall.ts';

/** One theme's window with a wallpaper; `half`: only that side of it. */
function Pane({ side, back, half, alone = false }: { readonly side: Side; readonly back: Backing; /** The picture decides whether it is light or dark. */ readonly alone?: boolean; readonly half?: 'left' | 'right' | undefined }) {
  const accent = usePref('accent');
  const shadow = usePref('wordShadow');
  const its = usePref(side === 'dark' ? 'backDark' : 'backLight');
  const view = useView();
  const dark = side === 'dark';
  // What the window itself shows it has worked out; only the picture is asked for.
  const same = useDarkTheme() === dark && back === its;
  const covers = wallState.use((now) => now.covers);
  const picture = usePicture(same ? back : undefined, dark);
  const look = useLook(same ? undefined : back, dark, `${accent} ${String(shadow)}`, alone);
  /** The last one that was whole stays until the next is. */
  const held = useRef<{ readonly shown: Shown; readonly covers: Covers; readonly back: Backing } | undefined>(undefined);
  const ready = same ? (picture === undefined || covers === undefined ? undefined : { shown: picture, covers }) : look === undefined ? undefined : { shown: look, covers: look.covers };
  if (back.kind === 'none' || hiddenBy() !== undefined) held.current = undefined;
  else if (ready?.shown.of === keyOf(back, dark)) held.current = { ...ready, back };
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
  const { side, back } = useBacking();
  const tried = editing.use((now) => now.tried);
  const view = useView();
  const box = usePointed<HTMLDivElement>('place');
  const [held, setHeld] = useState(false);
  /** Where the pointer was last, and whose picture it moves. */
  const last = useRef({ x: 0, y: 0, side });
  const [light, dark] = useMemo(() => {
    const worn = (one: Side): Backing => {
      const its = backingOf(one, prefs);
      return tried === undefined || (prefs.backApart && one !== side) || (tried.kind === its.kind && tried.id === its.id) ? its : { ...its, ...tried, x: 0.5, y: 0.5, zoom: 1 };
    };
    return [worn('light'), worn('dark')];
  }, [prefs, side, tried]);
  // Pointed at, a picture of the person's own is shown as it will be once it is chosen.
  const alone = goesAlone(tried === undefined ? prefs : { ...prefs, theme: 'wall' }, light);
  const whole = !alone && (prefs.theme === 'system' || prefs.theme === 'wall');
  const movable = isMovable(back);
  const picture = usePicture(movable ? back : undefined, side === 'dark');

  const move = (one: Side, dx: number, dy: number): void => {
    const [size, its] = [box.current, backingOf(one)];
    if (size === null || picture === undefined || !isMovable(its)) return;
    // What is left over on each side, in the small window's points; the picture follows the hand.
    const scale = Math.max(size.clientWidth / picture.width, size.clientHeight / picture.height) * its.zoom;
    const over = { x: picture.width * scale - size.clientWidth, y: picture.height * scale - size.clientHeight };
    const to = (value: number, by: number, room: number): number => (room < 1 ? value : Math.max(0, Math.min(1, value - by / room)));
    setBacking(one, { x: to(its.x, dx, over.x), y: to(its.y, dy, over.y) });
  };
  const drag = (event: PointerEvent<HTMLDivElement>): void => {
    if (event.button !== 0) return;
    const at = event.currentTarget.getBoundingClientRect();
    // Each half is a theme's: pressed, it is the one being set.
    const one: Side = !whole ? side : event.clientX < at.left + at.width / 2 ? 'light' : 'dark';
    if (prefs.backApart && one !== side) editing.set({ side: one });
    if (!isMovable(backingOf(one))) return;
    event.currentTarget.setPointerCapture(event.pointerId);
    last.current = { x: event.clientX, y: event.clientY, side: one };
    setHeld(true);
  };
  // Pinched, or with the key held, or once it is pressed: else the wheel goes on scrolling the page.
  useEffect(() => {
    const size = box.current;
    if (size === null || !movable) return;
    const wheel = (event: WheelEvent): void => {
      const pinched = event.ctrlKey || event.metaKey;
      if (!pinched && document.activeElement !== size) return;
      const { zoom } = backingOf(side);
      const next = Math.round(Math.max(1, Math.min(MOST_LARGER, zoom * Math.exp(-event.deltaY * (pinched ? 0.01 : 0.002)))) * 1000) / 1000;
      if (!pinched && next === zoom) return;
      event.preventDefault();
      setBacking(side, { zoom: next });
    };
    size.addEventListener('wheel', wheel, { passive: false });
    return () => size.removeEventListener('wheel', wheel);
  }, [movable, side]);

  const said = whole ? t('浅色和深色主题的预览') : side === 'dark' ? t('深色主题的预览') : t('浅色主题的预览');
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
        const { x, y, side: one } = last.current;
        move(one, event.clientX - x, event.clientY - y);
        last.current = { x: event.clientX, y: event.clientY, side: one };
      }}
      onPointerUp={() => setHeld(false)}
      onPointerCancel={() => setHeld(false)}
      onKeyDown={(event) => {
        if (!movable || event.metaKey || event.ctrlKey || event.altKey) return;
        const step = { ArrowLeft: [-8, 0], ArrowRight: [8, 0], ArrowUp: [0, -8], ArrowDown: [0, 8] }[event.key];
        const zoom = event.key === '+' || event.key === '=' ? larger(back.zoom) : event.key === '-' ? smaller(back.zoom) : undefined;
        if (step === undefined && zoom === undefined) return;
        event.preventDefault();
        if (step !== undefined) move(side, -step[0]!, -step[1]!);
        else if (zoom !== undefined) setBacking(side, { zoom });
      }}
    >
      {whole ? (
        <>
          <Pane side="light" back={light} half="left" />
          <Pane side="dark" back={dark} half="right" />
        </>
      ) : (
        <Pane side={alone ? 'light' : side} back={side === 'dark' ? dark : light} alone={alone} />
      )}
    </div>
  );
}
