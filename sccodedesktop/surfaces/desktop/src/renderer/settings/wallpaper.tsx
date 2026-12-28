/**
 * 壁纸: what lies behind the window. Those sccode draws and the person's own stand side by side under the window in small
 * (`livewindow.tsx`), which tries on the one pointed at. How much paper the words need is worked out for every picture,
 * and what is set goes as far as they can still be read.
 */

import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react';

import { bridge } from '../bridge.ts';
import { Segmented, Slider, Switch } from '../controls.tsx';
import { phrase, t } from '../i18n.ts';
import { Icon } from '../icons.tsx';
import { getPrefs, MOST_BLUR, MOST_DIM, MOST_SATURATION, MOST_VEIL, NO_BACKING, setBackings, setPrefs, SHADOWS, themeChosen, usePref, usePrefs, type Backing, type Fit, type Theme } from '../prefs.ts';
import { More } from '../sections.tsx';
import { editing, larger, setBacking, smaller, useBacking, type Choice, type Side } from './backing.ts';
import type { Control, Controls } from './controls.ts';
import { drawnUrl, LIGHTS, MARKS, type DrawnId } from './drawn.ts';
import { entryOf, type EntryId } from './entries.ts';
import type { Covers } from './legible.ts';
import { isMovable, LiveWindow } from './livewindow.tsx';
import { nav } from './nav.ts';
import { Piece, Row, Steps, usePointed } from './parts.tsx';
import { takePicture, type PictureWhy } from './picture.ts';
import { forgetPicture, hiddenBy, ownUrl, useLook, wallState, type WallWhy } from './wall.ts';

const DRAWN_NAMES: Readonly<Record<DrawnId, string>> = { aurora: phrase('极光'), mist: phrase('雾'), night: phrase('夜'), arc: phrase('弧'), orbit: phrase('轨道'), tide: phrase('潮汐'), dusk: phrase('黄昏'), field: phrase('阵列') };
const WHY_NOT: Readonly<Record<PictureWhy | 'unread', string>> = {
  format: phrase('不支持此文件。可使用 JPEG、PNG、WebP、AVIF、GIF、BMP 或 HEIC 图片。'),
  heic: phrase('本机无法读取 HEIC 图片，需先转换为 JPEG 或 PNG。'),
  big: phrase('文件超过 120 MB，需先缩小图片。'),
  huge: phrase('图片超过 1.5 亿像素，需先缩小图片。'),
  small: phrase('图片过小：短边至少需要 240 像素。'),
  broken: phrase('图片已损坏，无法打开。'),
  unread: phrase('未能读取图片：文件不存在或没有访问权限。'),
  'not-kept': phrase('未能保存图片：磁盘可能已满或不可写。'),
};
const HIDDEN: Readonly<Record<WallWhy, string>> = {
  solid: phrase('系统已降低透明度，不显示壁纸'),
  contrast: phrase('系统已提高对比度，不显示壁纸'),
  forced: phrase('系统正在使用高对比度主题，不显示壁纸'),
  gone: phrase('壁纸图片已不在本机，需重新选择'),
};
/** With a plain theme there is no wallpaper, and nothing of it to set. */
const CLOSED = phrase('主题选择「壁纸」后可以设置');
/** At most this many of the person's own are kept. */
const MOST = 6;
/** So long a wallpaper is pointed at before it is tried on: passing over them loads nothing. */
const TRY_MS = 80;
const percent = (value: number): string => `${String(Math.round(value * 100))}%`;
const points = (value: number): string => `${String(value)} px`;
const hundredth = (value: number): number => Math.round(value * 100) / 100;

/** What was chosen last for each theme: a picture still being read then is only kept. */
const latest: { light?: object; dark?: object } = {};
function chosenFor(side: Side): object {
  const mine = {};
  if (!getPrefs().backApart) latest.light = latest.dark = mine;
  else latest[side] = mine;
  return mine;
}

/** One of the pictures to choose from; pointed at for a moment, it is tried on. */
function Thumb({ on, name, picture, onPick, onRemove, onTry }: { readonly on: boolean; readonly name: string; readonly picture: string | undefined; readonly onPick: () => void; readonly onRemove?: (() => void) | undefined; readonly onTry: () => void }) {
  const waits = useRef<number | undefined>(undefined);
  const stop = (): void => window.clearTimeout(waits.current);
  useEffect(() => stop, []);
  return (
    <span className="wall-pick" onPointerEnter={(event) => event.pointerType === 'mouse' && (stop(), (waits.current = window.setTimeout(onTry, TRY_MS)))} onPointerLeave={stop}>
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

function OwnThumb({ id, ...rest }: { readonly id: string; readonly on: boolean; readonly name: string; readonly onPick: () => void; readonly onRemove: () => void; readonly onTry: () => void }) {
  const [url, setUrl] = useState<string | undefined>();
  useEffect(() => {
    let mounted = true;
    void ownUrl(id, true).then((found) => mounted && setUrl(found));
    return () => {
      mounted = false;
    };
  }, [id]);
  return <Thumb {...rest} picture={url} />;
}

/** Why the wallpaper's own settings do nothing now, for a person who wonders. */
const offBecause = (): string | undefined => {
  const why = hiddenBy();
  return why === undefined ? undefined : t(HIDDEN[why]);
};

/** The papers over what is being set: the window's own where it shows that, else worked out for it. */
function useCovers({ side, back, shown }: ReturnType<typeof useBacking>): Covers | undefined {
  const accent = usePref('accent');
  const shadow = usePref('wordShadow');
  const now = wallState.use(({ covers }) => covers);
  const look = useLook(shown || back.kind === 'none' ? undefined : back, side === 'dark', `${accent} ${String(shadow)}`);
  return shown ? now : look?.covers;
}

/** How much of the wallpaper the window lets through: at 100 % all of it, with nothing laid over it, but for a light picture in the dark theme. */
function Through() {
  const its = useBacking();
  const { side, back } = its;
  const covers = useCovers(its);
  return (
    <Slider
      label={t(entryOf('through').name)}
      value={back.through}
      shown={percent}
      says={covers === undefined ? undefined : t('正文对比度 {ratio} : 1', { ratio: covers.contrast.toFixed(1) })}
      onChange={(share) => setBacking(side, { through: Math.round(share * 100) / 100 })}
    />
  );
}

/** Under the small window: what can be done with the picture, or why none is shown; and how large it is. */
function Under({ side, back, shown }: ReturnType<typeof useBacking>) {
  const why = wallState.use((now) => now.why);
  const theme = usePref('theme');
  const light = wallState.use(({ covers }) => covers?.dark === true);
  const off = back.kind === 'none' ? undefined : shown ? why : hiddenBy();
  const movable = off === undefined && isMovable(back);
  const elsewhere = shown || theme === 'system' || theme === 'wall' ? undefined : side === 'dark' ? t('当前使用浅色主题，此处显示深色主题的效果') : t('当前使用深色主题，此处显示浅色主题的效果');
  const none = themeChosen(usePrefs()) !== 'wall' ? t(CLOSED) : back.kind === 'none' ? t('尚未选择壁纸，当前跟随系统') : (elsewhere ?? t(entryOf('background').note!));
  const [less, more] = [smaller(back.zoom), larger(back.zoom)];
  const zoom = (to: number | undefined) => (to === undefined ? undefined : () => setBacking(side, { zoom: to }));
  return (
    <div className="looks-under">
      <p title={movable ? elsewhere : undefined}>{off !== undefined ? t(HIDDEN[off]) : movable ? shown && side === 'light' && light ? t('拖动图片选择显示的部分。壁纸较暗，文字显示为浅色。') : t('拖动图片选择显示的部分') : none}</p>
      {movable ? <Steps id="enlarge" name={t('放大')} shown={percent(back.zoom)} less={zoom(less)} more={zoom(more)} /> : null}
    </div>
  );
}

/**
 * The window in small with what is chosen beside it (`beside`), and the wallpapers under it. A picture is chosen here,
 * dropped anywhere on it, or pasted while the settings are open.
 */
export function Wallpapers({ beside }: { readonly beside: ReactNode }) {
  const prefs = usePrefs();
  const { pictures, backApart: apart } = prefs;
  const closed = themeChosen(prefs) !== 'wall';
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
      const mine = chosenFor(side);
      // One that cannot be read (its drive is gone, no right to it) has no reason of its own.
      const taken = await takePicture(file).catch(() => ({ why: 'unread' as const }));
      setBusy(false);
      if ('why' in taken) return setProblem(t(WHY_NOT[taken.why]));
      const { pictures: kept, backLight, backDark, putAway } = getPrefs();
      const all = [taken.id, ...kept];
      // The oldest beyond the most kept goes, unless it is in use.
      const used = [backLight.id, backDark.id, putAway?.light.id, putAway?.dark.id];
      const gone = all.slice(MOST).filter((id) => !used.includes(id));
      for (const id of gone) void bridge.call('settings.drop-picture', id);
      setPrefs({ pictures: all.filter((id) => !gone.includes(id)) });
      // Meanwhile a plain theme may have been chosen: then it is only kept.
      if (latest[side] === mine && themeChosen(getPrefs()) === 'wall') put({ kind: 'own', id: taken.id });
    },
    [side],
  );
  // Pasted anywhere in the settings, unless it is words going into a field.
  useEffect(() => {
    if (closed) return;
    const paste = (event: ClipboardEvent): void => {
      const files = [...(event.clipboardData?.files ?? [])];
      if (files.length === 0 || (event.target instanceof Element && event.target.closest('.capsule') !== null)) return;
      event.preventDefault();
      void take(files);
    };
    window.addEventListener('paste', paste);
    return () => window.removeEventListener('paste', paste);
  }, [take, closed]);
  // Nothing goes on being tried on once the page is left.
  useEffect(() => () => editing.set({ tried: undefined }), []);

  /** Another picture keeps how it is shown; which part of it is chosen begins in the middle again. The one there already stays as it is. */
  function put(which: Choice): void {
    setProblem(undefined);
    editing.set({ tried: undefined });
    const { kind, id } = getPrefs()[side === 'dark' ? 'backDark' : 'backLight'];
    if (kind === which.kind && id === which.id) return;
    setBacking(side, { ...which, x: 0.5, y: 0.5, zoom: 1 });
    // The person's own picture says by itself whether it is light or dark.
    if (which.kind === 'own' && !getPrefs().backApart) setPrefs({ theme: 'wall' });
  }
  const remove = (id: string): void => {
    const { pictures: kept, backLight, backDark } = getPrefs();
    editing.set({ tried: undefined });
    setBackings({ pictures: kept.filter((one) => one !== id), ...(backLight.id === id ? { backLight: NO_BACKING } : {}), ...(backDark.id === id ? { backDark: NO_BACKING } : {}) });
    void bridge.call('settings.drop-picture', id);
    forgetPicture(id);
  };
  const choice = (which: Choice, name: string, picture?: string) => ({
    which,
    name,
    picture,
    on: back.kind === which.kind && (which.kind === 'none' || back.id === which.id),
    onPick: () => (chosenFor(side), put(which)),
    onTry: () => editing.set({ tried: which }),
  });
  const drawn = (id: DrawnId) => choice({ kind: 'drawn', id }, t(DRAWN_NAMES[id]), drawnUrl(id, side === 'dark'));
  const choices = [
    choice({ kind: 'none', id: '' }, t('无|background')),
    ...pictures.map((id, index) => choice({ kind: 'own', id }, index === 0 ? t('自定义') : t('图片 {n}', { n: index + 1 }))),
    ...LIGHTS.map(drawn),
    ...MARKS.map(drawn),
  ];
  const at = choices.findIndex((one) => one.on);
  return (
    <div
      ref={box}
      className={`wallpapers${over ? ' over' : ''}`}
      data-row="background"
      onDragOver={(event) => {
        if (closed || !event.dataTransfer.types.includes('Files')) return;
        event.preventDefault();
        setOver(true);
      }}
      onDragLeave={(event) => !event.currentTarget.contains(event.relatedTarget as Node | null) && setOver(false)}
      onDrop={(event) => {
        setOver(false);
        if (closed || event.dataTransfer.files.length === 0) return;
        event.preventDefault();
        event.stopPropagation();
        void take([...event.dataTransfer.files]);
      }}
    >
      <div className="looks-top">
        <div className="looks-window">
          <LiveWindow />
          <span className="wall-drop" aria-hidden="true">
            {t('松开以设为壁纸')}
          </span>
        </div>
        <div className="looks-beside">
          {beside}
          {back.kind === 'none' ? null : (
            <Piece id="through" off={offBecause() !== undefined}>
              <Through />
            </Piece>
          )}
        </div>
      </div>
      <Under {...now} />
      {apart && !closed ? (
        <Segmented<Side>
          label={t('正在设置的主题')}
          options={[
            { value: 'light', name: t('浅色主题的壁纸') },
            { value: 'dark', name: t('深色主题的壁纸') },
          ]}
          value={side}
          onChange={(next) => editing.set({ side: next })}
        />
      ) : null}
      <div
        className="walls"
        inert={closed}
        role="radiogroup"
        aria-label={t('壁纸')}
        onPointerLeave={() => editing.set({ tried: undefined })}
        onKeyDown={(event) => {
          const radios = [...event.currentTarget.querySelectorAll<HTMLElement>('[role="radio"]')];
          // As many in a row as there is room for.
          const top = radios[0]?.getBoundingClientRect().top;
          const row = Math.max(1, radios.filter((one) => one.getBoundingClientRect().top === top).length);
          const step = { ArrowRight: 1, ArrowDown: row, ArrowLeft: -1, ArrowUp: -row }[event.key];
          if (step === undefined || !(event.target instanceof Element) || event.target.getAttribute('role') !== 'radio') return;
          event.preventDefault();
          const to = at + step;
          const next = to >= 0 && to < choices.length ? to : Math.abs(step) === 1 ? (to + choices.length) % choices.length : at;
          choices[next]?.onPick();
          radios[next]?.focus();
        }}
      >
        {choices.map(({ which, ...one }) => (which.kind === 'own' ? <OwnThumb key={which.id} id={which.id} {...one} onRemove={() => remove(which.id)} /> : <Thumb key={which.id} {...one} />))}
        <span className="wall-pick add">
          <button type="button" onClick={() => picker.current?.click()} disabled={busy} title={t(entryOf('background').note!)}>
            <span className="wall-thumb">{busy ? <span className="late"><i className="dot running" /></span> : <Icon name="plus" />}</span>
            <span className="ell">{busy ? t('正在读取…') : t('选择…|picture')}</span>
          </button>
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
      <Adjusts {...now} />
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

const layers = (value: number): string => (value === 0 ? t('关闭|shadow') : t('{n} 层', { n: value }));

export const wallControls = {
  shadow: ({ query }) => {
    const { back } = useBacking();
    const shadow = usePref('wordShadow');
    const off = offBecause();
    const none = back.kind === 'none' ? t('选择壁纸后可以调整') : undefined;
    return (
      <Row id="shadow" query={query ?? ''} note={none ?? (query === undefined ? undefined : off)} off={(none ?? off) !== undefined}>
        <Segmented<string> label={t(entryOf('shadow').name)} options={SHADOWS.map((value) => ({ value: String(value), name: layers(value) }))} value={String(shadow)} onChange={(next) => setPrefs({ wordShadow: Number(next) })} />
      </Row>
    );
  },
  apart: ({ query }) => {
    const prefs = usePrefs();
    const { backApart } = prefs;
    const { back } = useBacking();
    const closed = themeChosen(prefs) !== 'wall';
    return (
      <Row id="apart" query={query ?? ''} note={closed ? t(CLOSED) : undefined} off={closed}>
        <Switch
          label={t(entryOf('apart').name)}
          on={backApart}
          onChange={(next) => {
            editing.set({ side: undefined });
            setBackings(next ? { backApart: true } : { backApart: false, backLight: back, backDark: back });
          }}
        />
      </Row>
    );
  },
  tone: ({ query }) => {
    const { theme, backApart, backLight, backDark } = usePrefs();
    const { back } = useBacking();
    const none = backLight.kind === 'none' && backDark.kind === 'none' ? t('选择壁纸后可以调整') : undefined;
    // One picture of the person's own can decide by itself; else 「壁纸」 is what the system is.
    const alone = back.kind === 'own' && !backApart;
    return (
      <Row id="tone" query={query ?? ''} note={none} off={none !== undefined}>
        <Segmented<Theme>
          label={t(entryOf('tone').name)}
          options={[
            ...(alone ? [{ value: 'wall' as const, name: t('跟随图片') }] : []),
            { value: 'system', name: t('跟随系统') },
            { value: 'light', name: t('浅色') },
            { value: 'dark', name: t('深色') },
          ]}
          value={theme === 'wall' && !alone ? 'system' : theme}
          onChange={(next) => setPrefs({ theme: next })}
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
    const { back } = useBacking();
    const none = back.kind === 'none' ? t('选择壁纸后可以调整') : undefined;
    const off = none ?? offBecause();
    return (
      <Row id="through" query={query ?? ''} note={off} off={off !== undefined}>
        <Through />
      </Row>
    );
  },
  veil: slider('veil', MOST_VEIL, percent, hundredth),
  blur: slider('blur', MOST_BLUR, points, Math.round),
  dim: slider('dim', MOST_DIM, percent, hundredth),
  saturation: slider('saturation', MOST_SATURATION, percent, hundredth),
} satisfies Controls;

/** What is set less often than which wallpaper it is. */
const ADJUSTS: readonly EntryId[] = ['tone', 'fit', 'blur', 'dim', 'saturation', 'veil', 'shadow', 'apart'];

function Adjusts({ back }: ReturnType<typeof useBacking>) {
  const { tone: Tone, shadow: Shadow, apart: Apart, fit: Fits, veil: Veil, blur: Blur, dim: Dim, saturation: Saturation } = wallControls;
  const prefs = usePrefs();
  const apart = prefs.backApart;
  const shadow = usePref('wordShadow');
  const asked = nav.use((now) => ADJUSTS.includes(now.row as EntryId));
  if (themeChosen(prefs) !== 'wall' || (back.kind === 'none' && !apart)) return null;
  const own = back.kind === 'own';
  // What was changed, read without opening it.
  const changed = [
    own && back.fit !== NO_BACKING.fit ? t(FITS.find(({ value }) => value === back.fit)!.name) : undefined,
    ...(['blur', 'dim', 'saturation', 'veil'] as const).map((id) => (back.kind === 'none' || back[id] === NO_BACKING[id] ? undefined : `${t(entryOf(id).name)} ${id === 'blur' ? points(back.blur) : percent(back[id])}`)),
    shadow > 0 && back.kind !== 'none' ? `${t(entryOf('shadow').name)} ${layers(shadow)}` : undefined,
  ].filter((one) => one !== undefined);
  return (
    <div className="part-body">
      <More name={t('调整壁纸')} {...(changed.length === 0 ? {} : { now: changed.join(' · ') })} open={asked}>
        {/* The picture; then what helps the words on it; then the two themes, where there are two. */}
        <Tone />
        {own ? <Fits /> : null}
        <Blur />
        <Dim />
        <Saturation />
        <Veil />
        <Shadow />
        <Apart />
      </More>
    </div>
  );
}
