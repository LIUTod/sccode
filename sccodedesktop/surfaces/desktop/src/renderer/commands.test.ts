/** What a command opens. */

import { describe, expect, it, vi } from 'vitest';

import { eachAlone } from './storekit.ts';

describe('a command without a word after it', () => {
  eachAlone();

  it('of the theme: opens the settings at how sccode looks, whatever they were left at', async () => {
    // What the page looks like is read before there is one.
    await import('./i18n.ts');
    vi.stubGlobal('document', { hasFocus: () => true, addEventListener: () => undefined });
    vi.doMock('./panels.tsx', () => ({ toggleSmallWindow: () => undefined }));
    vi.doMock('./motion.ts', async (real) => ({ ...(await real<object>()), morph: (change: () => void) => change() }));
    const [{ runCommand }, { goTo, nav }, { getState }] = [await import('./commands.ts'), await import('./settings/nav.ts'), await import('./store.ts')];
    goTo('models');
    runCommand({ id: 'theme' } as Parameters<typeof runCommand>[0], '', {} as Parameters<typeof runCommand>[2]);
    expect(nav.get()).toMatchObject({ section: 'look', row: 'theme' });
    expect(getState().panels[getState().active]?.tool).toBe('settings');
  });
});
