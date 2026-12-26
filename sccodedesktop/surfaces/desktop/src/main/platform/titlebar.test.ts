import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

import { describe, expect, it } from 'vitest';

import { frame, lights, overlay, ownsBar } from './titlebar.ts';

const asked = { dark: true, zoom: 1, systemBar: false } as const;

describe('the window’s frame on each system (prototype 1.9)', () => {
  it('macOS: its three buttons on the app’s bar, in the middle of it at every size', () => {
    expect(frame({ ...asked, platform: 'darwin' })).toMatchObject({ titleBarStyle: 'hiddenInset', trafficLightPosition: { x: 16, y: 13 }, backgroundColor: '#1c1e25' });
    // The press that brings the window to the front is a press on what is under it too.
    expect(frame({ ...asked, platform: 'darwin' })).toMatchObject({ acceptFirstMouse: true });
    expect(lights(1.25)).toEqual({ x: 16, y: 18 });
    // The option is Linux's: elsewhere it changes nothing.
    expect(ownsBar({ platform: 'darwin', systemBar: true })).toBe(true);
    expect(ownsBar({ platform: 'win32', systemBar: true })).toBe(true);
  });

  it('Windows: caption buttons over the app’s bar, clear, so that a wallpaper goes on under them', () => {
    expect(frame({ ...asked, platform: 'win32', dark: false })).toEqual({ titleBarStyle: 'hidden', backgroundColor: '#f1f3f7', titleBarOverlay: { color: '#00000000', symbolColor: '#12151c', height: 40 } });
    // The bar grows with the size of everything; its buttons with it. In high contrast their ink is the system's.
    expect(overlay({ ...asked, platform: 'win32', zoom: 1.25, forcedInk: '#ffff00' })).toEqual({ color: '#00000000', symbolColor: '#ffff00', height: 50 });
  });

  it('Linux: the same buttons over a solid bar, or the system’s own title bar and none of ours', () => {
    expect(frame({ ...asked, platform: 'linux' })).toEqual({ titleBarStyle: 'hidden', backgroundColor: '#1c1e25', titleBarOverlay: { color: '#1c1e25', symbolColor: '#edeff4', height: 40 } });
    expect(frame({ ...asked, platform: 'linux', systemBar: true })).toEqual({ backgroundColor: '#1c1e25' });
  });

  it('the colours are the window’s own', () => {
    const css = readFileSync(fileURLToPath(new URL('../../renderer/styles/app.css', import.meta.url)), 'utf8');
    expect(css).toContain('--solid-window: #f1f3f7;');
    expect(css).toContain('--solid-window: #1c1e25;');
    expect(css).toContain('--fg: #12151c;');
    expect(css).toContain('--fg: #edeff4;');
    expect(css).toMatch(/\.titlebar \{ height: 40px;/);
  });
});
