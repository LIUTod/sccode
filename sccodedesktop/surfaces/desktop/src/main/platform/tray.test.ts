import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

/** Windows as it is to the icon: what the system has written of its two shades, and what Electron knows of them. */
const system = vi.hoisted(() => {
  const told = new Set<() => void>();
  return {
    told,
    /** In the registry; undefined: never chosen. */
    taskbar: 'dark' as 'dark' | 'light' | undefined,
    asked: 0,
    /** What the icon hears, by its name. */
    hears: {} as Record<string, (event: object) => void>,
    did: [] as string[],
    theme: {
      shouldUseDarkColors: true,
      shouldUseDarkColorsForSystemIntegratedUI: true,
      on: (_name: string, listener: () => void) => void told.add(listener),
    },
    /** The programs' shade is written, which is told at once. */
    programs(dark: boolean): void {
      this.theme.shouldUseDarkColors = dark;
      for (const listener of told) listener();
    },
  };
});
const here = vi.hoisted(() => {
  const { platform } = process;
  Object.defineProperty(process, 'platform', { value: 'win32' });
  return platform;
});
vi.mock('electron', () => {
  const image = { addRepresentation: () => {}, setTemplateImage: () => {} };
  class Tray {
    on(name: string, listener: (event: object) => void): void {
      system.hears[name] = listener;
    }
    setImage(): void {}
    setToolTip(): void {}
    setContextMenu(): void {}
    destroy(): void {}
  }
  return { app: {}, Menu: { buildFromTemplate: () => ({}) }, nativeImage: { createEmpty: () => image }, nativeTheme: system.theme, Tray };
});
vi.mock('node:child_process', async (original) => ({
  ...(await original<typeof import('node:child_process')>()),
  execFile: (_command: string, args: readonly string[], _options: unknown, done: (error: Error | null, out: string) => void) => {
    system.asked += 1;
    if (system.taskbar === undefined || !args.includes('SystemUsesLightTheme')) done(new Error('not there'), '');
    else done(null, `\r\n    SystemUsesLightTheme    REG_DWORD    0x${system.taskbar === 'light' ? '1' : '0'}\r\n`);
  },
}));

import { TrayIcon } from './tray.ts';

Object.defineProperty(process, 'platform', { value: here });

const standing = { waiting: [], counted: true, going: [], running: 0, jobs: 0, programs: 0, goals: 0, later: 0 };
const made = (): TrayIcon => {
  const icon = new TrayIcon({ open: () => void system.did.push('open'), session: () => {}, fresh: () => {}, settings: () => {}, quit: () => {}, small: () => void system.did.push('small') });
  icon.show(standing, 'zh');
  return icon;
};

describe('Windows: the icon is drawn for the taskbar, which has a shade of its own', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    system.told.clear();
    Object.assign(system, { taskbar: 'dark', asked: 0 });
    Object.assign(system.theme, { shouldUseDarkColors: true, shouldUseDarkColorsForSystemIntegratedUI: true });
  });
  afterEach(() => void vi.useRealTimers());

  it('both switched at once: the programs’ is told before the taskbar’s is written, and nothing after it', async () => {
    const icon = made();
    expect(icon.shade).toBe('dark');
    system.programs(false);
    system.taskbar = 'light';
    await vi.advanceTimersByTimeAsync(3000);
    expect(icon.shade).toBe('light');
    system.programs(true);
    system.taskbar = 'dark';
    await vi.advanceTimersByTimeAsync(3000);
    expect(icon.shade).toBe('dark');
  });
});

describe('Windows: a press on the icon', () => {
  it('opens the small window, two quick ones the app; the menu is the system’s own, on the other button', () => {
    made();
    system.hears['click']?.({});
    system.hears['double-click']?.({});
    expect(system.did).toEqual(['small', 'open']);
    expect(system.hears['right-click']).toBeUndefined();
  });
});
