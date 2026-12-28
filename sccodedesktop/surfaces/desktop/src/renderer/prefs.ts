/**
 * The person's settings for the window (设置): how it looks, its language, whether it tells them when something is
 * done while they are elsewhere. Kept by the main process; applied here the moment they change, before the first frame
 * at start (the window is shown only once drawn), so nothing flashes in the old look.
 */

import { useSyncExternalStore } from 'react';

import { bridge } from './bridge.ts';

/** `wall`: light or dark as the person's own picture is (`settings/wall.ts`); with one sccode draws, with one for each theme or with none yet, as the system. */
export type Theme = 'system' | 'light' | 'dark' | 'wall';
export type Accent = 'blue' | 'violet' | 'cyan' | 'pink' | 'graphite';
export type Language = 'zh' | 'en';
export type Density = 'compact' | 'normal' | 'relaxed';

export type Fit = 'cover' | 'contain' | 'tile' | 'centre';

/** What lies behind the window in one theme: nothing of its own (a plain ground), one sccode draws, or the person's picture. */
export interface Backing {
  readonly kind: 'none' | 'drawn' | 'own';
  /** Which one: a drawn one's name (`settings/drawn.ts`), or the kept copy of the person's picture (`main/areas/settings.ts`). */
  readonly id: string;
  /** The part of a picture shown, by shares of what is left over, and how much larger than filling the window it is. */
  readonly x: number;
  readonly y: number;
  readonly zoom: number;
  /** How it lies in the window: filling it, whole inside it, repeated, or at its own size in the middle. */
  readonly fit: Fit;
  /** How much of it shows: the rest is the window's own paper over it, at 1 none. */
  readonly through: number;
  /** Over all of it: a thin sheet of the theme's own tone, and black. */
  readonly veil: number;
  readonly dim: number;
  /** In points of the window. */
  readonly blur: number;
  /** How strong its colours are: 1 as they are, 0 none. */
  readonly saturation: number;
}

export interface Prefs {
  readonly theme: Theme;
  readonly accent: Accent;
  /** The size of everything, as a factor. */
  readonly zoom: number;
  readonly language: Language;
  /** System notifications while the window is not in front: an approval waits, an answer waits, a turn ended. */
  readonly tellKey: boolean;
  readonly tellAnswer: boolean;
  readonly tellDone: boolean;
  /** The conversation's running text and its code, in points; the room between things in it. */
  readonly textSize: number;
  readonly codeSize: number;
  readonly density: Density;
  /** Less movement, whatever the system asks for (the system asking is enough by itself). */
  readonly still: boolean;
  /** Which key sends what is typed: Enter, or ⌘/Ctrl with it (Enter is then a new line). */
  readonly send: 'enter' | 'command';
  /** Which readings stand in the tools row beside the context: none, or how the model answers. */
  readonly readings: 'few' | 'all';
  /** The days of tokens in the rail are open (`railusage.tsx`), or folded into their button. */
  readonly railUsage: boolean;
  /** Until something was asked for the first time, what there is to begin with is shown (`welcome.tsx`, `newpage.tsx`); left, it stays away. */
  readonly guide: boolean;
  /** The opening is still to be shown (`opening.tsx`): said by the main process the first time the app is opened, false once it was seen or skipped. */
  readonly opening: boolean;
  /** The icon in the system's bar: how many wait, beside it or on it; what its small window has besides those (`small.tsx`). */
  readonly trayCount: boolean;
  readonly trayWork: boolean;
  readonly trayNext: boolean;
  readonly trayAsk: boolean;
  readonly trayUsed: boolean;
  /** What a file was last opened with (`openers.ts`): an editor by its name there, `system`, or '' before any was chosen. */
  readonly openWith: string;
  /** The service goes on when the window closes. Starting at login is the system's to remember (`main/areas/settings.ts`). */
  readonly stay: boolean;
  /** Set apart for each theme, or the same in both. */
  readonly backApart: boolean;
  readonly backLight: Backing;
  readonly backDark: Backing;
  /** Over the light theme's wallpaper the words are light (`settings/wall.ts`): kept, so that the window and the system's buttons on it begin that way. */
  readonly lightWords: boolean;
  /** The person's own picture decides and is a light one: kept for the main process, which has the light theme in front then. */
  readonly brightPicture: boolean;
  /** How many layers of shadow the words over a wallpaper have; 0: none. */
  readonly wordShadow: number;
  /** The person's own pictures kept, the latest first. */
  readonly pictures: readonly string[];
  /** The wallpaper as it was when a plain theme was chosen: there again with the theme 「壁纸」. */
  readonly putAway: PutAway | null;
}

export interface PutAway {
  readonly theme: Theme;
  readonly apart: boolean;
  readonly light: Backing;
  readonly dark: Backing;
}

export const ACCENTS: readonly Accent[] = ['blue', 'violet', 'cyan', 'pink', 'graphite'];
export const ZOOMS: readonly number[] = [0.9, 1, 1.1, 1.25];
export const TEXT_SIZES: readonly number[] = [13, 14, 15, 16];
export const CODE_SIZES: readonly number[] = [12, 13, 14];
export const DENSITIES: readonly Density[] = ['compact', 'normal', 'relaxed'];
const FITS: readonly Fit[] = ['cover', 'contain', 'tile', 'centre'];
/** How far each goes in the settings. */
export const MOST_VEIL = 0.7;
export const MOST_DIM = 0.6;
export const MOST_BLUR = 24;
export const MOST_SATURATION = 1.5;
/** The layers of shadow to choose from. */
export const SHADOWS: readonly number[] = [0, 1, 2, 3, 4];
export const NO_BACKING: Backing = { kind: 'none', id: '', x: 0.5, y: 0.5, zoom: 1, fit: 'cover', through: 0.9, veil: 0, dim: 0, blur: 0, saturation: 1 };
const DEFAULTS: Prefs = {
  theme: 'system', accent: 'blue', zoom: 1, language: 'zh', tellKey: true, tellAnswer: true, tellDone: true,
  textSize: 14, codeSize: 13, density: 'normal', still: false, send: 'enter', readings: 'few', railUsage: true, guide: true, opening: false, trayCount: true, trayWork: true, trayNext: true, trayAsk: true, trayUsed: true, openWith: '', stay: false,
  backApart: false, backLight: NO_BACKING, backDark: NO_BACKING, lightWords: false, brightPicture: false, wordShadow: 0, pictures: [], putAway: null,
};

const share = (value: unknown, fallback: number): number => (typeof value === 'number' && value >= 0 && value <= 1 ? value : fallback);
const one = <T>(value: unknown, allowed: readonly T[], fallback: T): T => (allowed.includes(value as T) ? (value as T) : fallback);

const flag = (value: unknown, fallback: boolean): boolean => (typeof value === 'boolean' ? value : fallback);
const within = (value: unknown, low: number, high: number, fallback: number): number => (typeof value === 'number' && value >= low && value <= high ? value : fallback);
/** The name of a kept picture, or of an editor, as the main process gives them. */
const NAME = /^[a-z0-9-]{1,64}$/;

function backing(value: unknown): Backing {
  const kept = (typeof value === 'object' && value !== null ? value : {}) as Record<string, unknown>;
  const kind = one(kept['kind'], ['none', 'drawn', 'own'] as const, 'none');
  const id = typeof kept['id'] === 'string' && NAME.test(kept['id']) ? kept['id'] : '';
  return {
    kind: id === '' ? 'none' : kind,
    id,
    x: share(kept['x'], NO_BACKING.x),
    y: share(kept['y'], NO_BACKING.y),
    zoom: within(kept['zoom'], 1, 3, NO_BACKING.zoom),
    fit: one(kept['fit'], FITS, NO_BACKING.fit),
    through: share(kept['through'], NO_BACKING.through),
    veil: within(kept['veil'], 0, MOST_VEIL, NO_BACKING.veil),
    dim: within(kept['dim'], 0, MOST_DIM, NO_BACKING.dim),
    blur: within(kept['blur'], 0, MOST_BLUR, NO_BACKING.blur),
    saturation: within(kept['saturation'], 0, MOST_SATURATION, NO_BACKING.saturation),
  };
}

const THEMES = ['system', 'light', 'dark', 'wall'] as const;
function putAway(value: unknown): PutAway | null {
  if (typeof value !== 'object' || value === null) return null;
  const kept = value as Record<string, unknown>;
  return { theme: one(kept['theme'], THEMES, 'wall'), apart: flag(kept['apart'], false), light: backing(kept['light']), dark: backing(kept['dark']) };
}

/** What was kept, with anything missing or unusable as the default. */
export function readPrefs(kept: Record<string, unknown>): Prefs {
  return {
    theme: one(kept['theme'], THEMES, DEFAULTS.theme),
    accent: one(kept['accent'], ACCENTS, DEFAULTS.accent),
    zoom: one(kept['zoom'], ZOOMS, DEFAULTS.zoom),
    language: one(kept['language'], ['zh', 'en'] as const, DEFAULTS.language),
    // One switch for all three was kept before there were three.
    tellKey: flag(kept['tellKey'], flag(kept['notify'], DEFAULTS.tellKey)),
    tellAnswer: flag(kept['tellAnswer'], flag(kept['notify'], DEFAULTS.tellAnswer)),
    tellDone: flag(kept['tellDone'], flag(kept['notify'], DEFAULTS.tellDone)),
    textSize: one(kept['textSize'], TEXT_SIZES, DEFAULTS.textSize),
    codeSize: one(kept['codeSize'], CODE_SIZES, DEFAULTS.codeSize),
    density: one(kept['density'], DENSITIES, DEFAULTS.density),
    still: flag(kept['still'], DEFAULTS.still),
    send: one(kept['send'], ['enter', 'command'] as const, DEFAULTS.send),
    readings: one(kept['readings'], ['few', 'all'] as const, DEFAULTS.readings),
    railUsage: flag(kept['railUsage'], DEFAULTS.railUsage),
    guide: flag(kept['guide'], DEFAULTS.guide),
    opening: flag(kept['opening'], DEFAULTS.opening),
    trayCount: flag(kept['trayCount'], DEFAULTS.trayCount),
    trayWork: flag(kept['trayWork'], DEFAULTS.trayWork),
    trayNext: flag(kept['trayNext'], DEFAULTS.trayNext),
    trayAsk: flag(kept['trayAsk'], DEFAULTS.trayAsk),
    trayUsed: flag(kept['trayUsed'], DEFAULTS.trayUsed),
    openWith: typeof kept['openWith'] === 'string' && NAME.test(kept['openWith']) ? kept['openWith'] : DEFAULTS.openWith,
    stay: flag(kept['stay'], DEFAULTS.stay),
    backApart: flag(kept['backApart'], DEFAULTS.backApart),
    backLight: backing(kept['backLight']),
    backDark: backing(kept['backDark']),
    lightWords: flag(kept['lightWords'], DEFAULTS.lightWords),
    brightPicture: flag(kept['brightPicture'], DEFAULTS.brightPicture),
    wordShadow: one(kept['wordShadow'], SHADOWS, DEFAULTS.wordShadow),
    pictures: Array.isArray(kept['pictures']) ? kept['pictures'].filter((id): id is string => typeof id === 'string' && NAME.test(id)).slice(0, 6) : [],
    putAway: putAway(kept['putAway']),
  };
}

let prefs = readPrefs(bridge.prefs);
const listeners = new Set<() => void>();

/** The system asks for less movement: the same as asking for it here, everywhere (`styles/settings.css`, `data-still`). */
const lessMovement = typeof matchMedia === 'undefined' ? undefined : matchMedia('(prefers-reduced-motion: reduce)');
lessMovement?.addEventListener('change', () => apply(prefs));

function apply(now: Prefs): void {
  // Tested under Node, there is no page to apply them to.
  if (typeof document === 'undefined') return;
  dress(document.documentElement, now);
}
/** A page as they say: its size, its accent, its words' size, its movement, its language. */
export function dress(root: HTMLElement, now = prefs): void {
  root.style.setProperty('--zoom', String(now.zoom));
  root.dataset['accent'] = now.accent;
  root.style.setProperty('--say', `${String(now.textSize)}px`);
  root.style.setProperty('--code', `${String(now.codeSize)}px`);
  root.dataset['density'] = now.density;
  root.toggleAttribute('data-still', now.still || lessMovement?.matches === true);
  // Set again, though the same, it has every element's style worked out anew: at each step of a slider.
  const lang = now.language === 'en' ? 'en' : 'zh-CN';
  if (root.lang !== lang) root.lang = lang;
}
apply(prefs);

/** Told why settings could not be written, undefined once they were: they hold until the app closes. */
let tellKept: (why: string | undefined) => void = () => {};
export const onKept = (tell: typeof tellKept): void => void (tellKept = tell);
/** Has the main process write them. */
export const keepPrefs = (patch: Record<string, unknown>): Promise<void> => bridge.setPrefs(patch).then(() => tellKept(undefined), (error: unknown) => tellKept(error instanceof Error ? error.message : String(error)));

let sending: number | undefined;
let unsent: Partial<Prefs> = {};
/** Sends what was changed and not sent yet. */
export function keepNow(): void {
  if (sending === undefined) return;
  window.clearTimeout(sending);
  sending = undefined;
  void keepPrefs(unsent);
  unsent = {};
}
// Closing, there is no moment later.
if (typeof window !== 'undefined') window.addEventListener('beforeunload', keepNow);
/** Applied at once; sent to be kept a moment later, so dragging a slider does not write the file at every step. */
export function setPrefs(patch: Partial<Prefs>): void {
  prefs = { ...prefs, ...patch };
  apply(prefs);
  for (const listener of listeners) listener();
  if (typeof window === 'undefined') return;
  unsent = { ...unsent, ...patch };
  window.clearTimeout(sending);
  sending = window.setTimeout(keepNow, 200);
}

export const getPrefs = (): Prefs => prefs;

/** The theme as the person chose it: with a wallpaper it is always that, whichever of the two themes lies under it. */
export const themeChosen = ({ theme, backLight, backDark }: Prefs): Theme => (backLight.kind !== 'none' || backDark.kind !== 'none' ? 'wall' : theme);

/** Hangs one, or takes it away: with the last of them gone the theme is still 「壁纸」, and what lies under it the system's. */
export function setBackings(change: Partial<Pick<Prefs, 'backApart' | 'backLight' | 'backDark' | 'pictures'>>): void {
  const { backLight, backDark } = { ...prefs, ...change };
  setPrefs({ ...change, ...(backLight.kind === 'none' && backDark.kind === 'none' && themeChosen(prefs) === 'wall' ? { theme: 'wall' } : {}) });
}

/** A plain theme has no wallpaper: the one there is put away, and is there again as it was with 「壁纸」. */
export function setTheme(to: Theme): void {
  const { theme, backApart, backLight, backDark, putAway: kept } = prefs;
  const from = themeChosen(prefs);
  if (to === from) return;
  if (to !== 'wall') setPrefs({ theme: to, backApart: false, lightWords: false, brightPicture: false, ...(backLight.kind === 'none' && backDark.kind === 'none' ? {} : { putAway: { theme, apart: backApart, light: backLight, dark: backDark }, backLight: NO_BACKING, backDark: NO_BACKING }) });
  else if (kept === null) setPrefs({ theme: to });
  else setPrefs({ theme: kept.theme, putAway: null, backApart: kept.apart, backLight: kept.light, backDark: kept.dark });
  // The window turns with the page, not a moment after it.
  keepNow();
}
/** Follows every change, for what is drawn outside React (`settings/wall.ts`); returns: stop. */
export const onPrefs = (listener: () => void): (() => void) => {
  listeners.add(listener);
  return () => listeners.delete(listener);
};

/** One of them: drawn again only when this one changes. A slider being dragged changes another sixty times a second. */
export const usePref = <Name extends keyof Prefs>(name: Name): Prefs[Name] => useSyncExternalStore(onPrefs, () => prefs[name]);

export function usePrefs(): Prefs {
  return useSyncExternalStore(
    (listener) => {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    () => prefs,
  );
}
