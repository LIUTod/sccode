/**
 * 壁纸: what lies behind the window. Those sccode draws and the person's own stand in one grid; the
 * window itself shows each change at once, so there is a preview only for what it cannot show: the part of a picture
 * that is chosen, and the theme that is not in front. How much paper the words need is worked out for every picture.
 */

import { useCallback, useEffect, useRef, useState, type CSSProperties, type PointerEvent, type ReactNode } from 'react';

import { bridge } from '../bridge.ts';
import { Segmented, Slider, Switch } from '../controls.tsx';
import { frame } from '../frame.ts';
import { phrase, t } from '../i18n.ts';
import { Icon } from '../icons.tsx';
import { live } from '../live.ts';
import { getPrefs, MOST_BLUR, MOST_DIM, MOST_SATURATION, MOST_VEIL, NO_BACKING, setPrefs, usePrefs, type Backing, type Fit } from '../prefs.ts';
import { More, Part } from '../sections.tsx';
import type { Control, Controls } from './controls.ts';
import { drawnUrl, LIGHTS, MARKS, type DrawnId } from './drawn.ts';
import { entryOf, type EntryId } from './entries.ts';
import { asPapers } from './legible.ts';
import { nav } from './nav.ts';
import { Row, usePointed } from './parts.tsx';
import { takePicture, type PictureWhy } from './picture.ts';
import { THEMES } from './themes.ts';
import { forgetPicture, hiddenBy, ownUrl, placedStyle, shadeOf, softStyle, useLook, variablesOf, viewNow, wallState, type WallWhy } from './wall.ts';

const DRAWN_NAMES: Readonly<Record<DrawnId, string>> = { aurora: phrase('极光'), mist: phrase('雾'), night: phrase('夜'), arc: phrase('弧'), orbit: phrase('轨道'), tide: phrase('潮汐'), dusk: phrase('黄昏'), field: phrase('阵列') };
const WHY_NOT: Readonly<Record<PictureWhy, string>> = {
  format: phrase('不支持此文件。可使用 JPEG、PNG、WebP、AVIF、GIF、BMP 或 HEIC 图片。'),
  heic: phrase('本机无法读取 HEIC 图片，需先转换为 JPEG 或 PNG。'),
  big: phrase('文件超过 120 MB，需先缩小图片。'),
  huge: phrase('图片超过 1.5 亿像素，需先缩小图片。'),
  small: phrase('图片过小：短边至少需要 240 像素。'),
  broken: phrase('图片已损坏，无法打开。'),
  'not-kept': phrase('未能保存图片：磁盘可能已满或不可写。'),
};
const HIDDEN: Readonly<Record<WallWhy, string>> = {
  solid: phrase('系统已降低透明度，不显示壁纸'),
  contrast: phrase('系统已提高对比度，不显示壁纸'),
  forced: phrase('系统正在使用高对比度主题，不显示壁纸'),
  gone: phrase('壁纸图片已不在本机，需重新选择'),
};
/** At most this many of the person's own are kept. */
const MOST = 6;
type Side = 'light' | 'dark';
const percent = (value: number): string => `${String(Math.round(value * 100))}%`;
const hundredth = (value: number): number => Math.round(value * 100) / 100;

/** The theme being set, when each has a wallpaper of its own. */
const editing = live<{ readonly side?: Side | undefined }>({});
const sideNow = (): Side => (matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light');
/** What is being set: the theme's own, or the one both have; and whether the window shows it. */
function useBacking(): { readonly side: Side; readonly back: Backing; readonly shown: boolean } {
  const prefs = usePrefs();
  const chosen = editing.use((now) => now.side);
  const now = sideNow();
  const side = (prefs.backApart ? chosen : undefined) ?? now;
  return { side, back: side === 'dark' ? prefs.backDark : prefs.backLight, shown: side === now };
}

/** Puts what is chosen in the theme being set, or in both. */
function setBacking(side: Side, change: Partial<Backing>): void {
  const { backApart, backLight, backDark } = getPrefs();
  if (backApart) setPrefs(side === 'dark' ? { backDark: { ...backDark, ...change } } : { backLight: { ...backLight, ...change } });
  else {
    const next = { ...(side === 'dark' ? backDark : backLight), ...change };
    setPrefs({ backLight: next, backDark: next });
  }
}

/** The window in small, as a wallpaper makes it look in a theme; a picture in it is dragged, or moved with the arrow keys. */
function Mini({ side, back }: { readonly side: Side; readonly back: Backing }) {
  const { accent } = usePrefs();
  const look = useLook(back, side === 'dark', accent);
  const box = useRef<HTMLDivElement>(null);
  const [held, setHeld] = useState(false);
  const last = useRef({ x: 0, y: 0 });
  const view = viewNow();
  const movable = back.kind === 'own' && back.fit === 'cover' && look?.of === back.id;
  const move = (dx: number, dy: number): void => {
    const size = box.current;
    if (size === null || look === undefined) return;
    // What is left over on each side, in the small window's points; the picture follows the hand.
    const scale = Math.max(size.clientWidth / look.width, size.clientHeight / look.height) * back.zoom;
    const over = { x: look.width * scale - size.clientWidth, y: look.height * scale - size.clientHeight };
    const to = (value: number, by: number, room: number): number => (room < 1 ? value : Math.max(0, Math.min(1, value - by / room)));
    setBacking(side, { x: to(back.x, dx, over.x), y: to(back.y, dy, over.y) });
  };
  const drag = (event: PointerEvent<HTMLDivElement>): void => {
    if (!movable) return;
    event.currentTarget.setPointerCapture(event.pointerId);
    last.current = { x: event.clientX, y: event.clientY };
    setHeld(true);
  };
  // The reading column as wide a share of the page as it is in the window (`styles/settings.css`).
  const page = Math.max(1, view.width - (view.width >= 640 ? 48 : 0));
  const style = { ...(look === undefined ? {} : variablesOf(look.covers)), '--text': `${String(Math.min(88, Math.round((776 / page) * 100)))}%`, aspectRatio: `${String(Math.max(0.9, Math.min(1.9, view.width / view.height)))}` } as CSSProperties;
  const said = side === 'dark' ? t('深色主题的预览') : t('浅色主题的预览');
  const placed = placedStyle(back);
  // At its own size in the window, it is that share of the small one.
  const size = placed.backgroundSize === 'auto' && look !== undefined ? `${String((100 * look.width) / view.width)}% auto` : placed.backgroundSize;
  return (
    <div className="mini" data-side={side}>
      <div
        ref={box}
        className={`mini-window${look === undefined ? ' plain' : ''}${movable ? ' movable' : ''}${held ? ' held' : ''}`}
        style={style}
        {...(movable ? { tabIndex: 0, role: 'group', 'aria-label': `${said} · ${t('拖动或按方向键移动图片')}` } : { role: 'img', 'aria-label': said })}
        onPointerDown={drag}
        onPointerMove={(event) => {
          if (!event.currentTarget.hasPointerCapture(event.pointerId)) return;
          move(event.clientX - last.current.x, event.clientY - last.current.y);
          last.current = { x: event.clientX, y: event.clientY };
        }}
        onPointerUp={() => setHeld(false)}
        onPointerCancel={() => setHeld(false)}
        onKeyDown={(event) => {
          const step = { ArrowLeft: [-8, 0], ArrowRight: [8, 0], ArrowUp: [0, -8], ArrowDown: [0, 8] }[event.key];
          if (step === undefined || !movable) return;
          event.preventDefault();
          move(-step[0]!, -step[1]!);
        }}
      >
        {look === undefined ? null : (
          <span className="mini-wall" style={{ background: look.tone }}>
            <i style={{ backgroundImage: `url("${look.url}")`, ...placed, backgroundSize: size, filter: softStyle(back, 242, view.width) }} />
            <i style={{ background: shadeOf(back, side === 'dark') }} />
          </span>
        )}
        <span className="mini-title">
          <svg viewBox="0 0 20 20" aria-hidden="true">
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
            <i className="input" />
          </span>
        </span>
      </div>
    </div>
  );
}

/** One of the pictures to choose from. */
function Thumb({ on, name, picture, onPick, onRemove }: { readonly on: boolean; readonly name: string; readonly picture: string | undefined; readonly onPick: () => void; readonly onRemove?: (() => void) | undefined }) {
  return (
    <span className="wall-pick">
      <button type="button" role="radio" aria-checked={on} aria-label={name} tabIndex={on ? 0 : -1} onClick={onPick}>
        <span className={`wall-thumb${picture === undefined ? ' none' : ''}`} style={picture === undefined ? undefined : { backgroundImage: `url("${picture}")` }} />
        <span className="ell">{name}</span>
      </button>
      {onRemove === undefined ? null : (
        <button type="button" className="wall-x" aria-label={t('移除 {name}', { name })} title={t('移除')} onClick={onRemove}>
          <Icon name="x" />
        </button>
      )}
    </span>
  );
}

function OwnThumb({ id, ...rest }: { readonly id: string; readonly on: boolean; readonly name: string; readonly onPick: () => void; readonly onRemove: () => void }) {
  const [url, setUrl] = useState<string | undefined>();
  useEffect(() => {
    let mounted = true;
    void ownUrl(id, true).then((found) => mounted && setUrl(found));
    return () => {
      mounted = false;
    };
  }, [id]);
  return <Thumb picture={url} {...rest} />;
}

/** Why the wallpaper's own settings do nothing now, for a person who wonders. */
const offBecause = (): string | undefined => {
  const why = hiddenBy();
  return why === undefined ? undefined : t(HIDDEN[why]);
};

/** The contrast the running text has on it, at its worst place. */
function Contrast({ side, back, shown }: ReturnType<typeof useBacking>) {
  const { why, covers } = wallState.use((now) => now);
  const { accent } = usePrefs();
  const look = useLook(shown ? undefined : back, side === 'dark', accent);
  const worst = shown ? covers : look?.covers;
  if (shown && why !== undefined) return <span className="set-legible">{t(HIDDEN[why])}</span>;
  if (worst === undefined) return null;
  return (
    <span className="set-legible" title={t('壁纸上最难辨认处的对比度，要求不低于 4.5 : 1')}>
      <i className="dot ok still" />
      {t('正文对比度 {ratio} : 1', { ratio: worst.contrast.toFixed(1) })}
    </span>
  );
}

/** The wallpapers to choose from, and the person's own: chosen, dropped anywhere on them, or pasted while the settings are open. */
function Wallpaper() {
  const prefs = usePrefs();
  const { pictures } = prefs;
  const now = useBacking();
  const { side, back } = now;
  const [problem, setProblem] = useState<string | undefined>();
  const [busy, setBusy] = useState(false);
  const [over, setOver] = useState(false);
  const picker = useRef<HTMLInputElement>(null);
  const box = usePointed<HTMLDivElement>('background');

  const take = useCallback(
    async (files: readonly File[]): Promise<void> => {
      const file = files[0];
      if (file === undefined) return;
      setProblem(undefined);
      setBusy(true);
      const taken = await takePicture(file);
      setBusy(false);
      if ('why' in taken) return setProblem(t(WHY_NOT[taken.why]));
      const { pictures: kept, backLight, backDark } = getPrefs();
      const all = [taken.id, ...kept];
      // The oldest beyond the most kept goes, unless it is in use.
      const used = [backLight.id, backDark.id];
      const gone = all.slice(MOST).filter((id) => !used.includes(id));
      for (const id of gone) void bridge.call('settings.drop-picture', id);
      setPrefs({ pictures: all.filter((id) => !gone.includes(id)) });
      choose({ kind: 'own', id: taken.id });
    },
    [side],
  );
  // Pasted anywhere in the settings, unless it is words going into a field.
  useEffect(() => {
    const paste = (event: ClipboardEvent): void => {
      const files = [...(event.clipboardData?.files ?? [])];
      if (files.length === 0 || (event.target instanceof Element && event.target.closest('.capsule') !== null)) return;
      event.preventDefault();
      void take(files);
    };
    window.addEventListener('paste', paste);
    return () => window.removeEventListener('paste', paste);
  }, [take]);

  /** Another picture keeps how it is shown; which part of it is chosen begins in the middle again. */
  function choose(which: Pick<Backing, 'kind' | 'id'>): void {
    setProblem(undefined);
    setBacking(side, { ...which, x: 0.5, y: 0.5, zoom: 1 });
  }
  const remove = (id: string): void => {
    const { pictures: kept, backLight, backDark } = getPrefs();
    setPrefs({ pictures: kept.filter((one) => one !== id), ...(backLight.id === id ? { backLight: NO_BACKING } : {}), ...(backDark.id === id ? { backDark: NO_BACKING } : {}) });
    void bridge.call('settings.drop-picture', id);
    forgetPicture(id);
  };
  const pick = (): void => picker.current?.click();
  const drawn = (id: DrawnId) => ({ key: id as string, on: back.kind === 'drawn' && back.id === id, pick: () => choose({ kind: 'drawn', id }), name: t(DRAWN_NAMES[id]), picture: drawnUrl(id, side === 'dark') as string | undefined, own: false });
  const own = (id: string, index: number) => ({ key: id, on: back.kind === 'own' && back.id === id, pick: () => choose({ kind: 'own', id }), name: index === 0 ? t('自定义') : t('图片 {n}', { n: index + 1 }), picture: undefined as string | undefined, own: true });
  const [latest, ...older] = pictures;
  // The first row as the drawing has it; then the marks; then what else the person brought.
  const choices = [
    { key: 'none', on: back.kind === 'none', pick: () => choose({ kind: 'none', id: '' }), name: t('无|background'), picture: undefined as string | undefined, own: false },
    ...LIGHTS.map(drawn),
    ...(latest === undefined ? [] : [own(latest, 0)]),
    ...MARKS.map(drawn),
    ...older.map((id, index) => own(id, index + 1)),
  ];
  const at = choices.findIndex((one) => one.on);
  const thumb = (one: (typeof choices)[number]): ReactNode =>
    one.own ? <OwnThumb key={one.key} id={one.key} on={one.on} name={one.name} onPick={one.pick} onRemove={() => remove(one.key)} /> : <Thumb key={one.key} on={one.on} name={one.name} picture={one.picture} onPick={one.pick} />;
  const first = 1 + LIGHTS.length + (latest === undefined ? 0 : 1);
  return (
    <div
      ref={box}
      className={`wallpapers${over ? ' over' : ''}`}
      data-row="background"
      onDragOver={(event) => {
        if (!event.dataTransfer.types.includes('Files')) return;
        event.preventDefault();
        setOver(true);
      }}
      onDragLeave={(event) => !event.currentTarget.contains(event.relatedTarget as Node | null) && setOver(false)}
      onDrop={(event) => {
        setOver(false);
        if (event.dataTransfer.files.length === 0) return;
        event.preventDefault();
        event.stopPropagation();
        void take([...event.dataTransfer.files]);
      }}
    >
      <div
        className="walls"
        role="radiogroup"
        aria-label={t('壁纸')}
        onKeyDown={(event) => {
          const step = { ArrowRight: 1, ArrowDown: 5, ArrowLeft: -1, ArrowUp: -5 }[event.key];
          if (step === undefined) return;
          event.preventDefault();
          const next = at + step < 0 || at + step >= choices.length ? (Math.abs(step) === 5 ? at : (at + step + choices.length) % choices.length) : at + step;
          choices[next]?.pick();
          (event.currentTarget.querySelectorAll<HTMLElement>('[role="radio"]')[next])?.focus();
        }}
      >
        {choices.slice(0, first).map(thumb)}
        {latest !== undefined ? null : (
          <span className="wall-pick add">
            <button type="button" onClick={pick} disabled={busy}>
              <span className="wall-thumb">{busy ? <span className="late"><i className="dot running" /></span> : <Icon name="plus" />}</span>
              <span className="ell">{busy ? t('正在读取…') : t('自定义')}</span>
            </button>
          </span>
        )}
        {choices.slice(first).map(thumb)}
        <span className="wall-drop" aria-hidden="true">
          {t('松开以设为壁纸')}
        </span>
      </div>
      <input
        ref={picker}
        type="file"
        hidden
        accept="image/*,.heic,.heif"
        onChange={(event) => {
          void take([...(event.target.files ?? [])]);
          event.target.value = '';
        }}
      />
      {problem === undefined ? null : (
        <p className="set-problem" role="alert">
          <Icon name="warn" />
          {problem}
        </p>
      )}
      {back.kind === 'none' && pictures.length === 0 ? null : (
        <div className="wall-acts">
          {pictures.length === 0 ? null : (
            <button type="button" className="btn quiet small" disabled={busy} onClick={pick}>
              {busy ? t('正在读取…') : back.kind === 'own' ? t('更换…') : t('选择图片…')}
            </button>
          )}
          {back.kind !== 'own' ? null : (
            <button type="button" className="btn quiet small" onClick={() => remove(back.id)}>
              {t('移除')}
            </button>
          )}
          <span className="spacer" />
          <Contrast {...now} />
        </div>
      )}
    </div>
  );
}

/** A slider of the wallpaper: a share of its way, and what it is written as. */
const slider = (id: EntryId & ('veil' | 'blur' | 'dim' | 'saturation'), most: number, shown: (value: number) => string, round: (value: number) => number): Control =>
  function WallSlider({ query }) {
    const { side, back } = useBacking();
    const off = offBecause();
    const none = back.kind === 'none' ? t('选择壁纸后可以调整') : undefined;
    return (
      // Why is said once, by the wallpapers; a row found by a search stands alone and says it itself.
      <Row id={id} query={query ?? ''} note={none ?? (query === undefined ? undefined : off)} off={(none ?? off) !== undefined}>
        <Slider label={t(entryOf(id).name)} value={back[id] / most} shown={() => shown(back[id])} onChange={(value) => setBacking(side, { [id]: round(value * most) })} />
      </Row>
    );
  };

const FITS: readonly { readonly value: Fit; readonly name: string }[] = [
  { value: 'cover', name: phrase('铺满|fit') },
  { value: 'contain', name: phrase('适应') },
  { value: 'tile', name: phrase('平铺') },
  { value: 'centre', name: phrase('居中') },
];

export const wallControls = {
  apart: ({ query }) => {
    const { backApart } = usePrefs();
    const { back } = useBacking();
    return (
      <Row id="apart" query={query ?? ''}>
        <Switch
          label={t(entryOf('apart').name)}
          on={backApart}
          onChange={(next) => {
            editing.set({ side: undefined });
            setPrefs(next ? { backApart: true } : { backApart: false, backLight: back, backDark: back });
          }}
        />
      </Row>
    );
  },
  fit: ({ query }) => {
    const { side, back } = useBacking();
    const none = back.kind === 'own' ? undefined : t('用于自定义图片');
    return (
      <Row id="fit" query={query ?? ''} note={none} off={none !== undefined}>
        <Segmented<Fit> label={t(entryOf('fit').name)} options={FITS.map(({ value, name }) => ({ value, name: t(name) }))} value={back.fit} onChange={(fit) => setBacking(side, { fit })} />
      </Row>
    );
  },
  through: ({ query }) => {
    const { side, back, shown } = useBacking();
    const covers = wallState.use((now) => now.covers);
    const label = t(entryOf('through').name);
    if (back.kind === 'none') return null;
    const off = offBecause();
    const theme = THEMES[side];
    const asked = asPapers(back, theme);
    const more = shown && covers !== undefined && (covers.frame > asked.frame + 0.005 || covers.page > asked.page + 0.005);
    const real = covers === undefined ? 0 : Math.max(0, Math.min(1 - covers.frame, (1 - covers.page) / theme.lets));
    return (
      <Row id="through" query={query ?? ''} note={(query === undefined ? undefined : off) ?? (more ? t('界面透出壁纸的程度；按文字对比度要求，此壁纸上最多 {most}', { most: percent(real) }) : undefined)} off={off !== undefined}>
        <Slider label={label} value={back.through} shown={percent} onChange={(value) => setBacking(side, { through: hundredth(value) })} />
      </Row>
    );
  },
  veil: slider('veil', MOST_VEIL, percent, hundredth),
  blur: slider('blur', MOST_BLUR, (value) => `${String(value)} px`, Math.round),
  dim: slider('dim', MOST_DIM, percent, hundredth),
  saturation: slider('saturation', MOST_SATURATION, percent, hundredth),
} satisfies Controls;

/** What a wallpaper is adjusted by. */
const ADJUSTS: readonly EntryId[] = ['fit', 'place', 'enlarge', 'veil', 'blur', 'dim', 'saturation', 'apart'];

export function Wallpapers() {
  const { side, back, shown } = useBacking();
  const { apart: Apart, fit: Fits, through: Through, veil: Veil, blur: Blur, dim: Dim, saturation: Saturation } = wallControls;
  const { backApart: apart } = usePrefs();
  const own = back.kind === 'own';
  const asked = nav.use((now) => ADJUSTS.includes(now.row as EntryId));
  return (
    <Part
      name={t('壁纸')}
      note={t(entryOf('background').note!)}
      side={
        apart ? (
          <Segmented<Side>
            label={t('正在设置的主题')}
            options={[
              { value: 'light', name: t('浅色') },
              { value: 'dark', name: t('深色') },
            ]}
            value={side}
            onChange={(next) => editing.set({ side: next })}
          />
        ) : null
      }
    >
      <Wallpaper />
      {back.kind === 'none' ? null : (
        <More name={t('调整壁纸')} open={asked}>
          {own ? <Fits /> : null}
          {shown && !(own && back.fit === 'cover') ? null : (
            <Row id="place" note={shown ? undefined : side === 'dark' ? t('窗口当前为浅色，此处显示深色主题的效果') : t('窗口当前为深色，此处显示浅色主题的效果')}>
              <Mini side={side} back={back} />
            </Row>
          )}
          {own && back.fit === 'cover' ? (
            <Row id="enlarge">
              <Slider label={t(entryOf('enlarge').name)} value={(back.zoom - 1) / 2} shown={() => percent(back.zoom)} onChange={(value) => setBacking(side, { zoom: hundredth(1 + value * 2) })} />
            </Row>
          ) : null}
          <Through />
          <Veil />
          <Blur />
          <Dim />
          <Saturation />
          <Apart />
        </More>
      )}
    </Part>
  );
}
