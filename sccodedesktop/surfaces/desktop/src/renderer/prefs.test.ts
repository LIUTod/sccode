/** What was kept of the person's settings, read with anything missing or unusable as the default. */

import { afterEach, describe, expect, it, vi } from 'vitest';

import { getPrefs, NO_BACKING, readPrefs, setBackings, setPrefs, setTheme, themeChosen, type Backing } from './prefs.ts';

describe('the settings as kept', () => {
  it('nothing kept: the defaults', () => {
    expect(readPrefs({})).toMatchObject({ theme: 'system', textSize: 14, codeSize: 13, density: 'normal', send: 'enter', readings: 'few', stay: false, tellKey: true, backLight: NO_BACKING, pictures: [] });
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
    expect(readPrefs({ textSize: 40, density: 'huge', send: 'space', backLight: { kind: 'own', id: '../../secret', x: 5, zoom: 9, blur: -1, veil: 2, fit: 'stretch', dim: 0.9, saturation: 4, through: 2 } })).toMatchObject({ textSize: 14, density: 'normal', send: 'enter', backLight: NO_BACKING });
    expect(readPrefs({ backDark: { kind: 'own', id: 'p-1', x: 0.2, y: 1, zoom: 2, fit: 'tile', veil: 0, blur: 12, dim: 0.6, saturation: 0, through: 0.4 }, pictures: ['p-1', '/etc', 4] })).toMatchObject({ backDark: { kind: 'own', id: 'p-1', x: 0.2, y: 1, zoom: 2, fit: 'tile', veil: 0, blur: 12, dim: 0.6, saturation: 0, through: 0.4 }, pictures: ['p-1'] });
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
  const own: Backing = { ...NO_BACKING, kind: 'own', id: 'p-1', through: 0.6, veil: 0.2 };
  const dusk: Backing = { ...NO_BACKING, kind: 'drawn', id: 'dusk' };
  const bare = { backApart: false, backLight: NO_BACKING, backDark: NO_BACKING, putAway: null } as const;

  it('a plain theme has no wallpaper; the one there was comes back as it was', () => {
    setPrefs({ ...bare, theme: 'wall', backLight: own, backDark: own });
    for (const plain of ['dark', 'light', 'system'] as const) {
      setTheme(plain);
      expect([themeChosen(getPrefs()), getPrefs().theme, getPrefs().backLight.kind, getPrefs().backDark.kind]).toEqual([plain, plain, 'none', 'none']);
    }
    setTheme('wall');
    expect(getPrefs()).toMatchObject({ theme: 'wall', backApart: false, backLight: own, backDark: own, putAway: null });
  });
  it('one for each theme, and the dark version of one sccode draws, come back too', () => {
    setPrefs({ ...bare, theme: 'dark', backApart: true, backLight: own, backDark: dusk });
    setTheme('light');
    setTheme('wall');
    expect(getPrefs()).toMatchObject({ theme: 'dark', backApart: true, backLight: own, backDark: dusk });
    setPrefs({ ...bare, theme: 'dark', backLight: dusk, backDark: dusk });
    expect(themeChosen(getPrefs())).toBe('wall');
    setTheme('system');
    setTheme('wall');
    expect(getPrefs()).toMatchObject({ theme: 'dark', backLight: dusk, backDark: dusk });
  });
  it('a wallpaper set before there was this choice stays under the theme it had', () => {
    for (const theme of ['system', 'light', 'dark'] as const) {
      const kept = readPrefs({ theme, backLight: own, backDark: own });
      expect([themeChosen(kept), kept.theme]).toEqual(['wall', theme]);
    }
  });
  it('without a wallpaper the theme is the one chosen, and nothing is put away', () => {
    setPrefs({ ...bare, theme: 'light' });
    setTheme('wall');
    expect([themeChosen(getPrefs()), getPrefs().putAway]).toEqual(['wall', null]);
    setTheme('dark');
    expect([themeChosen(getPrefs()), getPrefs().putAway]).toEqual(['dark', null]);
  });
  it('with the last wallpaper taken away it is still the wallpaper that is chosen, whatever lay under it', () => {
    setPrefs({ ...bare, theme: 'dark', backLight: dusk, backDark: dusk });
    setBackings({ backLight: NO_BACKING, backDark: NO_BACKING });
    expect([themeChosen(getPrefs()), getPrefs().theme]).toEqual(['wall', 'wall']);
    setPrefs({ ...bare, theme: 'light', backApart: true, backLight: own, backDark: dusk });
    setBackings({ backLight: NO_BACKING });
    expect(getPrefs().theme).toBe('light');
  });
  it('a plain theme has nothing set apart, and light words over no picture', () => {
    setPrefs({ ...bare, theme: 'wall', backApart: true, lightWords: true, brightPicture: true });
    setTheme('light');
    expect(getPrefs()).toMatchObject({ theme: 'light', backApart: false, lightWords: false, brightPicture: false, putAway: null });
  });
  it('what was put away is kept with the settings', () => {
    setPrefs({ ...bare, theme: 'wall', backLight: own, backDark: own });
    setTheme('dark');
    expect(readPrefs(JSON.parse(JSON.stringify(getPrefs())) as Record<string, unknown>).putAway).toEqual({ theme: 'wall', apart: false, light: own, dark: own });
    expect(readPrefs({ putAway: 'x' }).putAway).toBeNull();
    setPrefs({ ...bare, theme: 'system' });
  });
});
