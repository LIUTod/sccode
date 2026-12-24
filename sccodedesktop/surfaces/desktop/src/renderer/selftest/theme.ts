/**
 * The theme follows the system until the person chooses one: how a home that is new begins, what is chosen by hand, and
 * the system changed while the app is open. In a start of its own, after the whole walk (`selftest.mjs`), so that nothing
 * before it has chosen one. The system's own is changed only on a computer lent for one run (`platform/systemtheme.ts`);
 * on a person's it is read and no more.
 */

import { bridge } from '../bridge.ts';
import { getPrefs, setPrefs } from '../prefs.ts';
import { pause, type AreaWalk } from './kit.ts';

interface Theme {
  /** The main process's: what the system's own parts of the window are drawn by. */
  readonly dark: boolean;
  readonly source: string;
  /** The icon's shade, and the ink of the system's buttons over the bar: known once the system was turned here. */
  readonly tray?: string;
  readonly ink?: string;
  /** The app was started on a system turned dark. */
  readonly began: boolean;
}
const theme = async (): Promise<Theme> => (await bridge.call('platform.theme')) as Theme;
const dark = (): boolean => matchMedia('(prefers-color-scheme: dark)').matches;
const ink = (): string => getComputedStyle(document.documentElement).getPropertyValue('--fg').trim();
const mac = bridge.platform === 'darwin';

export const walk: AreaWalk = {
  titles: {
    'theme-start': '剛打開，沒有人選過主題', 'theme-unset': '設置是「跟隨系統」', 'theme-same': '頁面和系統一樣深淺', 'theme-began': '系統先調成了深色：打開就是深色',
    'theme-light': '自己選淺色', 'theme-dark': '自己選深色', 'theme-chosen': '頁面和窗口都是選的那個，不管系統是哪個',
    'theme-again': '再選回「跟隨系統」', 'theme-back': '又和系統一樣',
    'theme-start-only': '這台電腦上不能在應用開着時切換系統的深淺：只核對了打開時', 'theme-turned-light': '應用開着，系統換成淺色', 'theme-turned-dark': '應用開着，系統換成深色',
    'theme-page': '頁面跟著換了', 'theme-tray': '托盤圖標換了深淺', 'theme-buttons': '標題欄上系統的按鈕換了顏色',
    'theme-kept': '自己選了深色，系統換成淺色', 'theme-let-go': '再選「跟隨系統」：立刻是系統現在的淺色',
  },
  async run({ step }) {
    /** What it has come to: a change is told a moment later, to each part by itself. */
    const come = async (wanted: boolean): Promise<Theme> => {
      const end = performance.now() + 10_000;
      for (;;) {
        const now = await theme();
        const there = dark() === wanted && now.dark === wanted && (now.tray === undefined || mac || (now.tray === 'dark') === wanted) && (now.ink === undefined || now.ink === ink());
        if (there || performance.now() > end) return now;
        await pause(100);
      }
    };
    const first = await theme();
    await step('theme-start', [
      ['theme-unset', () => getPrefs().theme === 'system' && first.source === 'system'],
      ['theme-same', () => dark() === first.dark],
      ...(first.began ? ([['theme-began', dark]] as const) : []),
    ]);
    for (const chosen of ['light', 'dark'] as const) {
      setPrefs({ theme: chosen });
      const now = await come(chosen === 'dark');
      await step(`theme-${chosen}`, [['theme-chosen', () => dark() === (chosen === 'dark') && now.dark === dark() && now.source === chosen]]);
    }
    setPrefs({ theme: 'system' });
    const again = await come(first.dark);
    await step('theme-again', [['theme-back', () => dark() === first.dark && again.dark === first.dark]]);
    if (!first.began) return;

    const turn = (to: boolean): Promise<boolean> => bridge.call('platform.turn', to) as Promise<boolean>;
    if (!(await turn(false))) {
      console.warn('theme: the system cannot be turned here while the app is open; its start was looked at');
      return step('theme-start-only');
    }
    for (const to of [false, true]) {
      if (to) await turn(to);
      const now = await come(to);
      await step(to ? 'theme-turned-dark' : 'theme-turned-light', [
        ['theme-page', () => dark() === to && now.dark === to],
        // macOS shades both by itself.
        ...(mac ? [] : ([['theme-tray', () => now.tray === (to ? 'dark' : 'light')], ['theme-buttons', () => now.ink === ink()]] as const)),
      ]);
    }
    setPrefs({ theme: 'dark' });
    await come(true);
    await turn(false);
    // As long as it took above, and more: a change that is to do nothing cannot be waited for.
    await pause(2000);
    const kept = await theme();
    await step('theme-kept', [['theme-chosen', () => dark() && kept.dark]]);
    setPrefs({ theme: 'system' });
    const now = await come(false);
    await step('theme-let-go', [['theme-page', () => !dark() && !now.dark]]);
  },
};
