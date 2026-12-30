/** What the main process answers the settings: the facts of the system that go into a copied report. */

import { arch, release } from 'node:os';

import type { Machine } from '@sccode/session/machine';
import { expect, it, vi } from 'vitest';

const here = vi.hoisted((): { machine: Machine } => ({ machine: {} }));
vi.mock('electron', () => ({
  app: { isPackaged: false, getVersion: () => '1.0.6', getLocale: () => 'zh-CN' },
  screen: { getPrimaryDisplay: () => ({ size: { width: 1512, height: 982 }, scaleFactor: 2 }) },
  dialog: {},
  nativeImage: {},
  shell: {},
}));
vi.mock('@sccode/session/machine', () => ({ machineHere: async () => here.machine }));

import type { MainKit } from './kit.ts';
import { settings } from './settings.ts';

it('the system is told by the name and version people know, as an export tells it; by its kernel only where those cannot be had', async () => {
  const answers = new Map<string, () => unknown>();
  settings({ answer: (name: string, how: () => unknown) => void answers.set(name, how) } as unknown as MainKit);
  const told = async (): Promise<unknown> => answers.get('settings.system')!();
  here.machine = { system: 'macOS 26.5', arch: 'arm64', model: 'Mac16,8', chip: 'Apple M4 Pro', memory: 24 };
  expect(await told()).toMatchObject({ system: 'macOS 26.5 arm64', locale: 'zh-CN', screen: '1512x982 @2x' });
  here.machine = {};
  expect(await told()).toMatchObject({ system: `${process.platform} ${release()} ${arch()}` });
});
