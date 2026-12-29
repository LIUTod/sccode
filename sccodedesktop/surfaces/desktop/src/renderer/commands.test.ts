/** What a command opens. */

import { describe, expect, it, vi } from 'vitest';

import { answers, attach, eachAlone } from './storekit.ts';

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

describe('the models a command chooses from', () => {
  eachAlone();

  it.each([['zh', '默认'], ['en', 'Default']] as const)('are named as in the settings, the id and whose it is beside (%s)', async (language, usual) => {
    // Set before there is a page to put it on.
    (await import('./prefs.ts')).setPrefs({ language });
    vi.stubGlobal('document', { hasFocus: () => true, addEventListener: () => undefined });
    vi.doMock('./panels.tsx', () => ({ toggleSmallWindow: () => undefined }));
    const { listsNow } = await import('./commands.ts');
    const connection = { protocol: 'openai', hasKey: true, service: 'Example' };
    const models = { 'Large 4.1 Flash 1214': { ...connection, model: 'large-flash' }, 'small-2026': { ...connection, model: 'small-2026' } };
    await answers(attach(), { said: { settings: { settings: { default: 'Large 4.1 Flash 1214', models } } } });
    expect(listsNow('s1', { modes: [], goal: false }).models).toEqual([
      { value: 'Large 4.1 Flash 1214', name: 'Large 4.1 Flash 1214', hint: `Example · ${usual} · large-flash`, also: ['Large 4.1 Flash 1214', 'large-flash'] },
      { value: 'small-2026', name: 'small-2026', hint: 'Example', also: ['small-2026', 'small-2026'] },
    ]);
  });
});
