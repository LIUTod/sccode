/** What was kept of the person's settings, read with anything missing or unusable as the default. */

import { afterEach, describe, expect, it, vi } from 'vitest';

import { getPrefs, hungOf, NO_BACKING, readPrefs, setPrefs, setTheme, type Backing } from './prefs.ts';
import { asPaper, FULL_VEIL } from './settings/legible.ts';

describe('the settings as kept', () => {
  it('nothing kept: the defaults', () => {
    expect(readPrefs({})).toMatchObject({ theme: 'system', textSize: 14, codeSize: 13, density: 'normal', send: 'enter', readings: 'few', stay: false, tellKey: true, back: NO_BACKING, pictures: [] });
  });
  it('the readings chosen before stay as they were chosen', () => {
    expect(readPrefs({ readings: 'all' }).readings).toBe('all');
  });
  it('the days of tokens in the rail are open until they are folded, and stay as they were left', () => {
    expect(readPrefs({}).railUsage).toBe(true);
    expect(readPrefs({ railUsage: false }).railUsage).toBe(false);
    expect(readPrefs({ railUsage: 'no' }).railUsage).toBe(true);
  });
  it('the first steps are there until they are left, and then stay away', () => {
    expect([readPrefs({}).guide, readPrefs({ guide: false }).guide]).toEqual([true, false]);
    // Only the main process says that it is to be shown.
    expect([readPrefs({}).opening, readPrefs({ opening: true }).opening]).toEqual([false, true]);
  });
  it('the one switch for notifications, kept before there were three, holds for each until it is set', () => {
    expect(readPrefs({ notify: false })).toMatchObject({ tellKey: false, tellAnswer: false, tellDone: false });
    expect(readPrefs({ notify: false, tellKey: true })).toMatchObject({ tellKey: true, tellAnswer: false });
  });
  it('what is out of range, or not a name a picture can have, is not used', () => {
    expect(readPrefs({ textSize: 40, density: 'huge', send: 'space', back: { kind: 'own', id: '../../secret', x: 5, zoom: 9, blur: -1, veil: 2, fit: 'stretch', dim: 0.9, saturation: 4 } })).toMatchObject({ textSize: 14, density: 'normal', send: 'enter', back: NO_BACKING });
    expect(readPrefs({ back: { kind: 'own', id: 'p-1', x: 0.2, y: 1, zoom: 2, fit: 'tile', veil: 0, blur: 12, dim: 0.6, saturation: 0 }, pictures: ['p-1', '/etc', 4] })).toMatchObject({ back: { kind: 'own', id: 'p-1', x: 0.2, y: 1, zoom: 2, fit: 'tile', veil: 0, blur: 12, dim: 0.6, saturation: 0 }, pictures: ['p-1'] });
  });
});

describe('the settings on the page', () => {
  afterEach(() => vi.unstubAllGlobals());
  it('the language is written only when it changes: written again, it has every element styled anew', () => {
    const written: string[] = [];
    let lang = '';
    const root = { style: { setProperty: () => {} }, dataset: {}, toggleAttribute: () => {}, get lang() { return lang; }, set lang(to: string) { written.push(to); lang = to; } };
    vi.stubGlobal('document', { documentElement: root });
    setPrefs({ language: 'en' });
    for (let step = 1; step <= 5; step += 1) setPrefs({ textSize: 11 + step });
    setPrefs({ language: 'zh' });
    expect(written).toEqual(['en', 'zh-CN']);
  });
});

describe('changed just before the window closes', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.resetModules();
  });
  it('the change is sent to be kept then, not with a page that is gone', async () => {
    vi.resetModules();
    const sent: unknown[] = [];
    const closing: (() => void)[] = [];
    const sccode = { prefs: {}, setPrefs: async (patch: unknown) => void sent.push(patch) };
    vi.stubGlobal('window', { sccode, setTimeout: () => 1, clearTimeout: () => {}, addEventListener: (type: string, its: () => void) => type === 'beforeunload' && closing.push(its) });
    const page = await import('./prefs.ts');
    page.setPrefs({ theme: 'dark' });
    page.setPrefs({ textSize: 16 });
    expect(sent).toEqual([]);
    for (const its of closing) its();
    expect(sent).toEqual([{ theme: 'dark', textSize: 16 }]);
    // Sent once.
    for (const its of closing) its();
    expect(sent).toHaveLength(1);
  });
});

describe('a plain theme, or the wallpaper', () => {
  const own: Backing = { ...NO_BACKING, kind: 'own', id: 'p-1', veil: 0.6, blur: 3 };
  it('a plain theme has no wallpaper; the one there was comes back as it was', () => {
    setPrefs({ theme: 'wall', back: own });
    expect(hungOf(getPrefs())).toEqual(own);
    for (const plain of ['dark', 'light', 'system'] as const) {
      setTheme(plain);
      expect([getPrefs().theme, hungOf(getPrefs()).kind]).toEqual([plain, 'none']);
    }
    setTheme('wall');
    expect(getPrefs()).toMatchObject({ theme: 'wall', back: own });
  });
  it('with a plain theme there are no light words over a picture, and no light picture', () => {
    setPrefs({ theme: 'wall', back: own, lightWords: true, brightPicture: true });
    setTheme('light');
    expect(getPrefs()).toMatchObject({ theme: 'light', lightWords: false, brightPicture: false });
  });
  it('without a wallpaper the theme is the one chosen, 「壁纸」 too', () => {
    setPrefs({ theme: 'light', back: NO_BACKING });
    setTheme('wall');
    expect([getPrefs().theme, hungOf(getPrefs()).kind]).toEqual(['wall', 'none']);
    setPrefs({ theme: 'system' });
  });
});

describe('a wallpaper kept by an earlier version', () => {
  const own = { kind: 'own', id: 'p-1', x: 0.2, y: 1, zoom: 2, fit: 'cover', through: 0.9, veil: 0, dim: 0.1, blur: 4, saturation: 0.5 };
  const dusk = { ...own, kind: 'drawn', id: 'dusk' };
  const none = { ...own, kind: 'none', id: '' };
  const its = (kept: Record<string, unknown>, systemDark = false): readonly [string, string] => (({ theme, back }) => [theme, back.id] as const)(readPrefs(kept, systemDark));

  it('stays in front, now as the theme 「壁纸」, whatever theme lay under it', () => {
    for (const theme of ['system', 'light', 'dark', 'wall']) for (const dark of [false, true]) expect(its({ theme, backLight: own, backDark: own }, dark)).toEqual(['wall', 'p-1']);
    expect(readPrefs({ theme: 'dark', backLight: own, backDark: own }).back).toMatchObject({ x: 0.2, y: 1, zoom: 2, fit: 'cover', dim: 0.1, blur: 4, saturation: 0.5 });
  });
  it('with one for each theme, the one in front stays', () => {
    const two = { backApart: true, backLight: own, backDark: dusk };
    expect([its({ theme: 'light', ...two }, true), its({ theme: 'dark', ...two }), its({ theme: 'system', ...two }), its({ theme: 'system', ...two }, true), its({ theme: 'wall', ...two }, true)]).toEqual([['wall', 'p-1'], ['wall', 'dusk'], ['wall', 'p-1'], ['wall', 'dusk'], ['wall', 'dusk']]);
  });
  it('in front of a theme without one there is none after either, and the other is kept', () => {
    const half = { backApart: true, backLight: none, backDark: dusk };
    expect([its({ theme: 'light', ...half }), its({ theme: 'system', ...half }), its({ theme: 'wall', ...half })]).toEqual([['light', 'dusk'], ['system', 'dusk'], ['system', 'dusk']]);
  });
  it('one put away under a plain theme is there again with 「壁纸」', () => {
    const away = { theme: 'dark', backLight: none, backDark: none, putAway: { theme: 'wall', apart: false, light: own, dark: own } };
    expect(its(away)).toEqual(['dark', 'p-1']);
    expect([its({ theme: 'light', putAway: 'x' }), its({ theme: 'wall' }), its({})]).toEqual([['light', ''], ['wall', ''], ['system', '']]);
  });
  it('as much lies over it as did, once it was set; untouched it has the default', () => {
    const cover = (through: number, veil: number): number => asPaper(readPrefs({ theme: 'wall', backLight: { ...own, through, veil } }).back);
    expect(cover(0.9, 0)).toBe(FULL_VEIL);
    for (const [through, veil] of [[1, 0], [0.8, 0], [0.5, 0], [0.45, 0], [0.9, 0.2], [0.3, 0.4], [0.1, 0], [0, 0.7]] as const) expect(cover(through, veil), `${String(through)} ${String(veil)}`).toBeCloseTo(1 - through * (1 - veil), 2);
  });
  it('once kept as it is now, what the earlier version kept says nothing', () => {
    const now = readPrefs({ theme: 'wall', backLight: own, backDark: own });
    expect(readPrefs(JSON.parse(JSON.stringify({ backLight: dusk, backDark: dusk, backApart: true, ...now })) as Record<string, unknown>)).toEqual(now);
    expect(its({ theme: 'dark', back: { ...now.back }, backDark: dusk })).toEqual(['dark', 'p-1']);
  });
});
