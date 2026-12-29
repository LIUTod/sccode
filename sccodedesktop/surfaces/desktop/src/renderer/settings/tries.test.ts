/** A connection tried again before it answered: what stands is the answer to what was asked last. */

import { beforeEach, describe, expect, it, vi } from 'vitest';

import type { Connection } from './blocks.ts';

/** The questions still open, each answered when the test says so. */
const asked = vi.hoisted(() => [] as { readonly to: string; readonly answer: (answered: boolean) => Promise<void> }[]);
vi.mock('../store.ts', () => ({
  BENCH: 'bench',
  getState: () => ({}),
  setSettings: () => {},
  useStore: () => undefined,
  onNotice: () => () => {},
  onConnected: () => () => {},
  actions: {
    ask: ({ settings }: { settings: { baseUrl: string } }) =>
      new Promise((done) => {
        asked.push({
          to: settings.baseUrl,
          answer: async (answered) => {
            done({ ok: true, tried: answered ? { answered, ms: 5 } : { answered, why: 'timeout', detail: '' } });
            await new Promise((later) => setTimeout(later));
          },
        });
      }),
  },
}));

const { tries, tryConnection } = await import('./models.tsx');

const at = (baseUrl: string): Connection => ({ protocol: 'openai', model: 'm', baseUrl, hasKey: true }) as unknown as Connection;
const stands = (): unknown => {
  const tried = tries.get().of['house'];
  return typeof tried === 'object' ? tried.answered : tried;
};

beforeEach(() => {
  asked.length = 0;
  tries.set({ of: {} });
});

describe('a connection that is tried', () => {
  it('stands as it answered', async () => {
    void tryConnection('house', at('https://a.example/v1'));
    expect(stands()).toBe('busy');
    await asked[0]!.answer(true);
    expect(stands()).toBe(true);
  });

  it('at another address before the first one was given up: the late answer of the old address says nothing', async () => {
    void tryConnection('house', at('https://nowhere.example/v1'));
    void tryConnection('house', at('https://a.example/v1'));
    await asked[1]!.answer(true);
    await asked[0]!.answer(false);
    expect(stands()).toBe(true);
  });

  it('the old one first: it is still being tried', async () => {
    void tryConnection('house', at('https://nowhere.example/v1'));
    void tryConnection('house', at('https://a.example/v1'));
    await asked[0]!.answer(false);
    expect(stands()).toBe('busy');
    await asked[1]!.answer(true);
    expect(stands()).toBe(true);
  });

  it('its key replaced meanwhile, and another model asked: nothing is said by the old key', async () => {
    void tryConnection('house', at('https://a.example/v1'));
    tries.set({ of: {} });
    await asked[0]!.answer(false);
    expect(stands()).toBeUndefined();
  });
});
