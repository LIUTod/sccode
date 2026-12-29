/**
 * What lies behind the window (设置 → 外观 → 壁纸): one still picture under everything, drawn outside
 * React, and one sheet over all of it that the whole window stands on; its parts have no ground of their own there
 * (`styles/settings.css`, `data-wall`). The picture is measured once; how strong the sheet must be, whether the words on
 * it are dark or light, and their inks, come from `legible.ts` for the window's size.
 *
 * While the blur or the colours are being dragged the picture as it is shown is filtered by the compositor; once they
 * rest, the same is worked into a small copy, so nothing is filtered while the window is drawn. Idle, nothing here runs.
 */

import { useEffect, useRef, useState, useSyncExternalStore } from 'react';

import { bridge } from '../bridge.ts';
import { wear } from '../dress.ts';
import { live } from '../live.ts';
import { offPage } from '../offpage.ts';
import { getPrefs, hungOf, keepNow, NO_BACKING, onPrefs, setPrefs, type Backing } from '../prefs.ts';
import { DRAWN, drawnUrl, type DrawnId } from './drawn.ts';
import { coversFor, cssOf, extremesOf, laidOut, saturated, type Covers, type Extremes, type Size } from './legible.ts';
import { ACCENT_INKS, CLOSE, THEMES } from './themes.ts';

/** Why the window shows no wallpaper although one is chosen. */
export type WallWhy = 'solid' | 'contrast' | 'forced' | 'gone';
/** `covers`: the papers in use, while one is shown. */
export const wallState = live<{ readonly shown: boolean; readonly why?: WallWhy | undefined; readonly covers?: Covers | undefined }>({ shown: false });

export interface Look extends Size {
  readonly url: string;
  /** Its middle colour: under it until it is there, and around it. */
  readonly tone: string;
  /** The picture it is of (`keyOf`): while another is being measured, the last look stays. */
  readonly of: string;
  readonly covers: Covers;
}

/** How wide a picture is measured, how wide when it is blurred, and how wide while the blur is being dragged; at most how wide a blurred copy is made. */
const MEASURED = 1024;
const MEASURED_SMALL = 480;
const MEASURED_QUICK = 240;
const SOFT = 960;
/** From this blur on no single point of a picture stands out any more, and a small measure sees as much as a large one. */
const SOFT_FROM = 2;
/** How long the blur or the colours must rest before a copy is made, and between two measures while they move. */
const REST_MS = 260;
const MEASURE_MS = 70;

/** The theme in front; the words may be light in the light one too (`dress.ts`). */
const darkNow = matchMedia('(prefers-color-scheme: dark)');
const solidNow = matchMedia('(prefers-reduced-transparency: reduce)');
const contrastNow = matchMedia('(prefers-contrast: more)');
const forcedNow = matchMedia('(forced-colors: active)');
/** Two points of the screen or nearly for one of the window: the words' shadow holds together there. */
const sharpNow = matchMedia('(min-resolution: 1.5dppx)');

/** Loaded and decoded: put on the page, it is drawn in the same frame. */
const picture = async (url: string): Promise<HTMLImageElement> => {
  const image = new Image();
  image.src = url;
  await image.decode();
  return image;
};

/** The person's pictures as addresses the page can show; the bytes come from the main process, which keeps them. */
const own = new Map<string, Promise<string | undefined>>();
export const ownUrl = (id: string, small = false): Promise<string | undefined> => {
  const key = `${id}${small ? '-small' : ''}`;
  const found = own.get(key) ?? bridge.call('settings.picture', id, small).then((bytes) => (bytes instanceof Uint8Array ? URL.createObjectURL(new Blob([bytes as BlobPart], { type: 'image/jpeg' })) : undefined));
  own.set(key, found);
  return found;
};
/** A picture taken away: its address is let go. */
export function forgetPicture(id: string): void {
  plains.delete(`own:${id}`);
  known.delete(`own:${id}`);
  for (const key of [id, `${id}-small`]) {
    void own.get(key)?.then((url) => url !== undefined && URL.revokeObjectURL(url));
    own.delete(key);
  }
}

const canvasOf = (width: number, height: number, read: boolean): { canvas: HTMLCanvasElement; context: CanvasRenderingContext2D } => {
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  return { canvas, context: canvas.getContext('2d', { willReadFrequently: read })! };
};
const highFor = (image: HTMLImageElement | HTMLCanvasElement, width: number): number => {
  const [wide, high] = image instanceof HTMLImageElement ? [image.naturalWidth, image.naturalHeight] : [image.width, image.height];
  return Math.max(1, Math.round((width * high) / wide));
};

/** How much larger a blurred picture is drawn, so its edges, which fade, are outside; the same for the filter and for the copy. */
const enlarged = (blur: number, width: number): number => 1 + (4 * blur) / Math.max(width, 1);
const filterOf = ({ blur, saturation }: Pick<Backing, 'blur' | 'saturation'>, share = 1): string => [blur > 0 ? `blur(${String(blur * share)}px)` : '', saturation === 1 ? '' : `saturate(${String(saturation)})`].filter((one) => one !== '').join(' ');

/** The picture `width` points wide, blurred and coloured as asked; the blur is in the window's points, a window taken as wide as the picture is shown. */
function treated(image: HTMLImageElement | HTMLCanvasElement, back: Backing, width: number, read: boolean): { canvas: HTMLCanvasElement; context: CanvasRenderingContext2D } {
  const height = highFor(image, width);
  const made = canvasOf(width, height, read);
  const larger = enlarged(back.blur, window.innerWidth);
  const filter = filterOf(back, width / Math.max(window.innerWidth, 1));
  if (filter !== '') made.context.filter = filter;
  made.context.drawImage(image, (width * (1 - larger)) / 2, (height * (1 - larger)) / 2, width * larger, height * larger);
  return made;
}

/** A picture as it was made or given, and what is known of it by how it is treated. */
interface Plain {
  readonly url: string;
  readonly image: HTMLImageElement;
  /** Drawn small once: what is measured again and again starts from here, not from the picture, which may be drawn from shapes each time. */
  small?: HTMLCanvasElement;
  /** What was measured of it, by how it was treated. */
  readonly known: Map<string, Extremes>;
  /** The copies with their treatment worked in, as addresses; the latest last. */
  readonly copies: Map<string, string>;
}
const treatment = ({ blur, saturation }: Backing): string => `${String(blur)}/${String(saturation)}`;
const AS_IT_IS = '0/1';

const plains = new Map<string, Promise<Plain | undefined>>();
/** The one behind the window: others looked at beside it do not push it out. */
let hung = '';
/** Measures outlast the pictures: a few numbers each, and chosen again a picture is not measured again. */
const known = new Map<string, Map<string, Extremes>>();
/** At most this many pictures are kept loaded, and this many copies of each. */
const KEPT = 6;
const COPIES = 2;
const letGo = (plain: Plain | undefined): void => plain?.copies.forEach((url) => setTimeout(() => URL.revokeObjectURL(url), 2000));

/** A picture by name. */
export const keyOf = ({ kind, id }: Pick<Backing, 'kind' | 'id'>): string => `${kind}:${id}`;
function plainOf(back: Backing): Promise<Plain | undefined> {
  const key = keyOf(back);
  const had = plains.get(key);
  if (had !== undefined) {
    // The latest used is the last to go.
    plains.delete(key);
    plains.set(key, had);
    return had;
  }
  const made = (async (): Promise<Plain | undefined> => {
    const url = back.kind === 'drawn' ? (DRAWN.includes(back.id as DrawnId) ? drawnUrl(back.id as DrawnId) : undefined) : await ownUrl(back.id);
    if (url === undefined) return undefined;
    const measures = known.get(key) ?? new Map<string, Extremes>();
    known.set(key, measures);
    return { url, image: await picture(url), known: measures, copies: new Map() };
  })().catch(() => undefined);
  plains.set(key, made);
  const oldest = plains.size > KEPT ? [...plains.keys()].find((one) => one !== hung) : undefined;
  if (oldest !== undefined) {
    void plains.get(oldest)?.then(letGo);
    plains.delete(oldest);
  }
  return made;
}

// A slight blur is measured as none: what it would spare is not worth a point missed.
const asMeasured = (back: Backing): Backing => (back.blur >= SOFT_FROM ? back : { ...back, blur: 0 });
const isMeasured = (plain: Plain, back: Backing): boolean => plain.known.has(treatment(asMeasured(back)));

/** The darkest and lightest points as the picture is treated: kept, or measured now; `quick`, for a slider on its way: nearly right, and not kept. */
function extremesFor(plain: Plain, back: Backing, quick = false): Extremes {
  const asked = asMeasured(back);
  const key = treatment(asked);
  const found = plain.known.get(key);
  if (found !== undefined) return found;
  const plainly = quick ? plain.known.get(treatment({ ...asked, saturation: 1 })) : undefined;
  if (plainly !== undefined) return saturated(plainly, asked.saturation);
  const small = Math.min(MEASURED_SMALL, plain.image.naturalWidth);
  const { canvas, context } =
    quick || asked.blur > 0 ? treated((plain.small ??= treated(plain.image, { ...asked, blur: 0, saturation: 1 }, small, true).canvas), asked, quick ? Math.min(MEASURED_QUICK, small) : small, true) : treated(plain.image, asked, Math.min(MEASURED, plain.image.naturalWidth), true);
  const now = extremesOf(context.getImageData(0, 0, canvas.width, canvas.height).data, canvas.width, canvas.height);
  if (quick) return now;
  if (plain.known.size > 60) plain.known.clear();
  plain.known.set(key, now);
  return now;
}

/**
 * Makes the copy with the blur and the colours in it, loaded; says whether it is there. The file of it is made in the
 * page's worker: a page that draws without rest has no idle moment for it, and the filter would stay for seconds, and
 * with it what every frame costs.
 */
async function copied(plain: Plain, back: Backing): Promise<boolean> {
  const key = treatment(back);
  if (plain.copies.has(key)) return true;
  const sharp = Math.ceil(window.innerWidth * window.devicePixelRatio);
  const { canvas } = treated(plain.image, back, Math.min(plain.image.naturalWidth, back.blur >= SOFT_FROM ? SOFT : Math.max(sharp, SOFT)), false);
  const drawn = await createImageBitmap(canvas);
  const blob = await offPage('drawn', { drawn, type: 'image/jpeg' }, [drawn]);
  if (blob === undefined) return false;
  const url = URL.createObjectURL(blob);
  await picture(url);
  plain.copies.set(key, url);
  for (const old of [...plain.copies.keys()].slice(0, -COPIES)) {
    const gone = plain.copies.get(old)!;
    plain.copies.delete(old);
    setTimeout(() => URL.revokeObjectURL(gone), 2000);
  }
  return true;
}

function coversOf(extremes: Extremes, size: Size, back: Backing, view: Size, light = false): Covers {
  const { accent, wordShadow } = getPrefs();
  const inks = ACCENT_INKS[accent] ?? ACCENT_INKS['blue']!;
  const worn = (name: 'light' | 'dark') => ({ ...THEMES[name], close: { ...THEMES[name].close, share: CLOSE[sharpNow.matches ? 'sharp' : 'plain'][wordShadow] ?? 0 }, inks: { ...THEMES[name].inks, accent: inks[name] } });
  return coversFor(extremes, size, back, view, { light: worn('light'), dark: worn('dark') }, back, light);
}
const sizeOf = ({ image }: Plain): Size => ({ width: image.naturalWidth, height: image.naturalHeight });

/** What a window of this size shows with this wallpaper: the picture as it is, the paper over it, the inks. */
export async function lookOf(back: Backing, view: Size): Promise<Look | undefined> {
  if (back.kind === 'none') return undefined;
  const plain = await plainOf(back);
  if (plain === undefined) return undefined;
  const extremes = extremesFor(plain, back);
  return { ...sizeOf(plain), url: plain.url, of: keyOf(back), tone: cssOf(extremes.middle), covers: coversOf(extremes, sizeOf(plain), back, view) };
}

export const viewNow = (): Size => ({ width: window.innerWidth, height: window.innerHeight });

/** Why no wallpaper is shown now, whatever is chosen: the system asks for solid surfaces. */
export const hiddenBy = (): WallWhy | undefined => (forcedNow.matches ? 'forced' : solidNow.matches ? 'solid' : contrastNow.matches ? 'contrast' : undefined);

const share = (value: number): string => String(Math.round(value * 1000) / 1000);
/** The inks as variables, for the window or for a preview of it. */
export const variablesOf = ({ inks, marks }: Covers): Record<string, string> => Object.fromEntries([...Object.entries(inks).map(([name, ink]) => [`--${name}`, cssOf(ink)]), ...Object.entries(marks).map(([name, ink]) => [`--${name}-mark`, cssOf(ink)])]);
/** How a wallpaper lies in its box: filling it, the chosen part of it, enlarged about that part; or in one of the other ways. */
export function placedStyle(back: Backing, larger = 1): { readonly backgroundSize: string; readonly backgroundRepeat: string; readonly backgroundPosition: string; readonly transform: string; readonly transformOrigin: string } {
  const cover = back.fit === 'cover';
  const point = cover ? `${String(Math.round(back.x * 1000) / 10)}% ${String(Math.round(back.y * 1000) / 10)}%` : '50% 50%';
  const scale = (cover ? back.zoom : 1) * larger;
  return {
    backgroundSize: cover ? 'cover' : back.fit === 'contain' ? 'contain' : 'auto',
    backgroundRepeat: back.fit === 'tile' ? 'repeat' : 'no-repeat',
    backgroundPosition: point,
    transform: scale === 1 ? 'none' : `scale(${String(Math.round(scale * 10_000) / 10_000)})`,
    transformOrigin: point,
  };
}
/** What lies over a picture: the sheet the words stand on, and the dimming. */
export const shadeOf = ({ dim }: Pick<Backing, 'dim'>, { window, dark }: Pick<Covers, 'window' | 'dark'>): string => {
  const over = ([r, g, b]: readonly number[], much: number): string => `linear-gradient(rgb(${String(r)} ${String(g)} ${String(b)} / ${share(much)}) 0 0)`;
  return `${over(THEMES[dark ? 'dark' : 'light'].page, window)}, ${over([0, 0, 0], dim)}`;
};
/** What the window shows as a ground (`--wall-seen`): the same picture under the same sheet, each point where it is in the window (`fixed`). What lies over words has it, and hides them. `up`: the view grows upwards, and the picture stays with its foot. */
export const seenAs = (url: string, picture: Size, view: Size, back: Backing, covers: Pick<Covers, 'window' | 'dark'>, tone: string, up = false): string => {
  const { left, top, scale } = laidOut(picture, view, back);
  const px = (value: number): string => `${share(value)}px`;
  return `${shadeOf(back, covers)}, url("${url}") ${px(left)} ${up ? `calc(100vh - ${px(view.height - top)})` : px(top)} / ${px(picture.width * scale)} ${px(picture.height * scale)} ${back.fit === 'tile' ? 'repeat' : 'no-repeat'} fixed ${tone}`;
};
/** The blur and the colours as a filter, in a box `width` wide where the window would be `view` wide. */
export const softStyle = (back: Backing, width: number, view: number): string => filterOf(back, width / Math.max(view, 1)) || 'none';

/** Sets only what changed: every one of these is read by the whole window. */
const set = new Map<string, string>();
function dress(root: HTMLElement, variables: Record<string, string>): void {
  for (const [name, value] of Object.entries(variables)) {
    if (set.get(name) === value) continue;
    set.set(name, value);
    root.style.setProperty(name, value);
  }
}
function undress(root: HTMLElement): void {
  for (const name of set.keys()) root.style.removeProperty(name);
  set.clear();
  root.removeAttribute('data-wall');
  root.removeAttribute('data-close');
}

const FADE_MS = 200;
/** The system has turned the theme by then. */
const TURN_MS = 120;

/** Puts the wallpaper under the page, and keeps it with the settings, the theme, the system's wishes and the window's size. */
export function hangWall(): void {
  const layer = document.createElement('div');
  layer.className = 'wall';
  layer.setAttribute('aria-hidden', 'true');
  // Two sheets: another picture comes up over the one that is there, which goes only then. The last is the shade.
  const sheets = [document.createElement('div'), document.createElement('div')] as const;
  const shade = document.createElement('i');
  layer.append(...sheets, shade);
  document.body.prepend(layer);
  /** As it was left: measured again the picture says the same, and neither a start nor a change of theme shows the other dress first. */
  const asLeft = (): void => wear(!darkNow.matches && getPrefs().lightWords && hungOf(getPrefs()).kind !== 'none' && hiddenBy() === undefined);
  asLeft();
  /** The words over the wallpaper are light, or dark; without one neither. */
  const say = (words?: 'light' | 'dark'): void => {
    const [light, bright] = [words === 'light', words === 'dark'];
    wear(!darkNow.matches && light);
    const { lightWords, brightPicture } = getPrefs();
    if (lightWords !== light || brightPicture !== bright) setPrefs({ lightWords: light, brightPicture: bright });
    // The theme under it turns at once.
    if (brightPicture !== bright) keepNow();
  };

  let front = 0;
  let turn = 0;
  let wasDark: boolean | undefined;
  let measuredAt = 0;
  let last: { readonly plain: Plain; readonly extremes: Extremes } | undefined;
  let later: number | undefined;
  let rests: number | undefined;
  let gone: number | undefined;
  /** The theme set while the wallpaper was last shown; and how long at most it stays when it goes together with that. */
  let under: string | undefined;
  let leaving: number | undefined;

  /** Shows an address, on the sheet in front when it is there already. */
  const put = (url: string, style: Record<string, string>, atOnce: boolean): void => {
    let sheet = sheets[front]!;
    if (sheet.dataset['url'] !== url) {
      const old = sheet;
      const fresh = old.dataset['url'] === undefined;
      front = 1 - front;
      sheet = sheets[front]!;
      window.clearTimeout(gone);
      sheet.classList.remove('on');
      sheet.style.backgroundImage = `url("${url}")`;
      sheet.dataset['url'] = url;
      Object.assign(sheet.style, style);
      sheet.style.zIndex = '1';
      old.style.zIndex = '0';
      const still = atOnce || fresh;
      sheet.classList.toggle('still', still);
      // Begun from nothing in this frame, so the change to full is a movement of its own.
      void sheet.offsetWidth;
      sheet.classList.add('on');
      gone = window.setTimeout(
        () => {
          old.classList.remove('on');
          old.style.backgroundImage = '';
          delete old.dataset['url'];
        },
        still ? 60 : FADE_MS + 60,
      );
      return;
    }
    Object.assign(sheet.style, style);
  };

  const show = async (): Promise<void> => {
    const mine = (turn += 1);
    const root = document.documentElement;
    const dark = darkNow.matches;
    const prefs = getPrefs();
    const back = hungOf(prefs);
    const why = back.kind === 'none' ? undefined : hiddenBy();
    const plain = back.kind === 'none' || why !== undefined ? undefined : await plainOf(back);
    // Of the theme that was: the one in front now has been asked for.
    if (mine !== turn || dark !== darkNow.matches) return;
    window.clearTimeout(rests);
    if (plain === undefined) {
      // Another theme was chosen and is not in front yet: without the picture the one that was would be seen for a moment.
      if (back.kind === 'none' && wallState.get().shown && under !== prefs.theme && leaving === undefined && dark === wasDark) {
        leaving = window.setTimeout(soon, TURN_MS);
        return;
      }
      window.clearTimeout(leaving);
      leaving = undefined;
      layer.classList.remove('there');
      undress(root);
      say();
      wallState.set({ shown: false, why: back.kind === 'none' ? undefined : (why ?? 'gone'), covers: undefined });
      return;
    }
    window.clearTimeout(leaving);
    leaving = undefined;
    hung = keyOf(back);
    // While a slider moves the picture follows it at once, and is measured a few times a second.
    const key = treatment(back);
    const copy = key === AS_IT_IS ? plain.url : plain.copies.get(key);
    let extremes: Extremes;
    window.clearTimeout(later);
    if (last?.plain === plain && !isMeasured(plain, back) && performance.now() - measuredAt < MEASURE_MS) {
      extremes = last.extremes;
      later = window.setTimeout(soon, MEASURE_MS);
    } else {
      extremes = extremesFor(plain, back, copy === undefined);
      measuredAt = performance.now();
      last = { plain, extremes };
    }
    const its = coversOf(extremes, sizeOf(plain), back, viewNow());
    // A light picture while the dark theme is still in front: that goes in a moment, and until then its words are light.
    const covers = dark && !its.dark ? coversOf(extremes, sizeOf(plain), back, viewNow(), true) : its;
    // While the blur or the colours move, what lies over words keeps the picture it had: the filter is the window's alone.
    const tone = cssOf(extremes.middle);
    dress(root, { ...variablesOf(covers), '--wall-seen': seenAs(copy ?? [...plain.copies.values()].at(-1) ?? plain.url, sizeOf(plain), viewNow(), back, covers, tone) });
    root.setAttribute('data-wall', '');
    const { wordShadow } = getPrefs();
    if (wordShadow === 0) root.removeAttribute('data-close');
    else root.setAttribute('data-close', String(wordShadow));
    say(its.dark ? 'light' : 'dark');
    layer.style.backgroundColor = tone;
    shade.style.background = shadeOf(back, covers);
    under = prefs.theme;
    const themeTurned = wasDark !== undefined && wasDark !== dark;
    wasDark = dark;
    // The copy is smaller than its picture: laid out by the picture's size where that is what counts.
    const size = back.fit === 'cover' || back.fit === 'contain' ? {} : { backgroundSize: `${String(sizeOf(plain).width)}px ${String(sizeOf(plain).height)}px` };
    if (copy !== undefined) put(copy, { filter: 'none', ...placedStyle(back), ...size }, themeTurned || !wallState.get().shown);
    else {
      put(plain.url, { filter: filterOf(back), ...placedStyle(back, enlarged(back.blur, window.innerWidth)) }, themeTurned || !wallState.get().shown);
      rests = window.setTimeout(() => {
        extremesFor(plain, back);
        // No copy could be made: the filter stays, and nothing is tried again until something changes.
        void copied(plain, back).then(
          (there) => there && mine === turn && soon(),
          () => undefined,
        );
      }, REST_MS);
    }
    layer.classList.add('there');
    wallState.set({ shown: true, why: undefined, covers });
  };

  let waiting = false;
  const soon = (): void => {
    if (waiting) return;
    waiting = true;
    requestAnimationFrame(() => {
      waiting = false;
      void show();
    });
  };
  onPrefs(soon);
  darkNow.addEventListener('change', asLeft);
  for (const query of [darkNow, solidNow, contrastNow, forcedNow, sharpNow]) query.addEventListener('change', soon);
  // Only while there is one: a window without a wallpaper does nothing when its size changes.
  window.addEventListener('resize', () => wallState.get().shown && soon());
  void show();
}

/** The variables a page of its own was given. */
const given = new WeakMap<HTMLElement, readonly string[]>();
/** Which dressing of it is the latest: a picture that took longer to load does not come over the one chosen after it. */
const dressing = new WeakMap<HTMLElement, number>();
/** As high as the small window gets: the picture is laid out for that, and stays where it is while the window grows. */
const SMALL_HIGH = 640;
/** Dresses a page of its own, the small window at the system's bar, as this window is now: the same picture, sheet and words, laid out for its size; or in none. `up`: it grows upwards. */
export async function wearWall(page: Window, up: boolean): Promise<void> {
  const root = page.document.documentElement;
  const mine = (dressing.get(root) ?? 0) + 1;
  dressing.set(root, mine);
  const back = hungOf(getPrefs());
  const plain = wallState.get().shown ? await plainOf(back) : undefined;
  if (page.closed || mine !== dressing.get(root)) return;
  for (const name of given.get(root) ?? []) root.style.removeProperty(name);
  given.delete(root);
  root.toggleAttribute('data-worn', document.documentElement.hasAttribute('data-worn'));
  const there = plain !== undefined && wallState.get().shown;
  root.toggleAttribute('data-wall', there);
  const { wordShadow } = getPrefs();
  if (there && wordShadow > 0) root.setAttribute('data-close', String(wordShadow));
  else root.removeAttribute('data-close');
  if (!there) return;
  const [size, view] = [sizeOf(plain), { width: page.innerWidth, height: Math.max(SMALL_HIGH, page.innerHeight) }];
  const extremes = extremesFor(plain, back);
  const covers = coversOf(extremes, size, back, view);
  const url = plain.copies.get(treatment(back)) ?? [...plain.copies.values()].at(-1) ?? plain.url;
  const variables = { ...variablesOf(covers), '--wall-seen': seenAs(url, size, view, back, covers, cssOf(extremes.middle), up) };
  for (const [name, value] of Object.entries(variables)) root.style.setProperty(name, value);
  given.set(root, Object.keys(variables));
}

/** Whether the dark theme is in front; follows the system and the theme chosen, not what the window wears over a picture. */
export const useDarkTheme = (): boolean => useSyncExternalStore(onTheme, () => darkNow.matches);
const onTheme = (changed: () => void): (() => void) => {
  darkNow.addEventListener('change', changed);
  return () => darkNow.removeEventListener('change', changed);
};
/** The window's size, as it changes. */
export function useView(): Size {
  const size = useSyncExternalStore(onSize, () => `${String(window.innerWidth)} ${String(window.innerHeight)}`);
  const [width = 0, height = 0] = size.split(' ').map(Number);
  return { width, height };
}
const onSize = (changed: () => void): (() => void) => {
  window.addEventListener('resize', changed);
  return () => window.removeEventListener('resize', changed);
};

/** A picture to be shown small. */
export type Shown = Pick<Look, 'url' | 'tone' | 'of' | 'width' | 'height'>;
/** The picture itself, for where the window has worked out the rest already; the last one stays until the next is there. */
export function usePicture(back: Backing | undefined): Shown | undefined {
  const [picture, setPicture] = useState<Shown | undefined>();
  const [kind, id] = [back?.kind ?? 'none', back?.id ?? ''];
  useEffect(() => {
    let mounted = true;
    if (kind === 'none') return;
    const back = { ...NO_BACKING, kind, id };
    void plainOf(back).then((plain) => {
      if (!mounted || plain === undefined) return;
      setPicture({ ...sizeOf(plain), url: plain.url, of: keyOf(back), tone: cssOf(extremesFor(plain, NO_BACKING).middle) });
    });
    return () => {
      mounted = false;
    };
  }, [kind, id]);
  return picture;
}

/** A look for a preview, worked out again when what it depends on changes, a few times a second while a slider moves; undefined until it is there, or when there is none. */
export function useLook(back: Backing | undefined, again: unknown): Look | undefined {
  const [look, setLook] = useState<Look | undefined>();
  const last = useRef(0);
  useEffect(() => {
    if (back === undefined) return setLook(undefined);
    let mounted = true;
    const timer = window.setTimeout(() => {
      last.current = performance.now();
      void lookOf(back, viewNow()).then((found) => mounted && setLook(found));
    }, Math.max(0, MEASURE_MS - (performance.now() - last.current)));
    return () => {
      mounted = false;
      window.clearTimeout(timer);
    };
  }, [back, again]);
  return look;
}
