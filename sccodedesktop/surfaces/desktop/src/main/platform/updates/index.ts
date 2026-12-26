/**
 * Updates in the app: the updater (`updater.ts`) with this computer's files, network and programs, and the page's way
 * to it (`updates.*`). There are none while developing, in a self-test, and until the releases have an address
 * (`source.ts`): the page then says nothing of them.
 */

import { spawn } from 'node:child_process';
import { writeFileSync } from 'node:fs';
import { join } from 'node:path';

import { app, net } from 'electron';

import { withoutImage } from '@sccode/service/client';

import type { MainKit } from '../../areas/kit.ts';
import { APP_ID } from '../programs.ts';
import { proxyEnvironment } from '../proxy.ts';
import { atWork, gone } from '../service.ts';
import type { Fetch } from './fetching.ts';
import { installerCommand, placeOf, runnable, swapCommand, unpack } from './install.ts';
import { eitherNetwork } from './network.ts';
import { fileAddress, manifestAddress, pageAddress, PREVIEWS, PUBLIC_KEY, REPOSITORY } from './source.ts';
import { Updater } from './updater.ts';

export interface Updates {
  /** Before there is a window: puts a fetched version in place. Whether this process is leaving for it. */
  beforeWindow(): Promise<boolean>;
  /** The window is drawn: this version works. */
  drawn(): void;
  /** The window came to the front: a moment to look, once a day. */
  front(): void;
  /** What ran, or waited for the person, has ended. */
  settled(): void;
}

/** `waits`: something waits for the person, whose answer would be lost if the window went away for a while. */
export function updates(kit: MainKit, waits: () => boolean, leave: () => void): Updates | undefined {
  if (!app.isPackaged || kit.selftest !== undefined || REPOSITORY === '' || PUBLIC_KEY === '') {
    kit.answer('updates.state', () => undefined);
    return undefined;
  }
  const folder = join(app.getPath('userData'), 'updates');
  const mark = join(folder, 'started');
  const appImage = process.env['APPIMAGE'];
  const place = placeOf({ platform: process.platform, exe: process.execPath, appImage });
  const windows = place.how === 'installer';
  const updater = new Updater({
    current: app.getVersion(),
    slot: `${process.platform}-${process.arch}`,
    place,
    key: PUBLIC_KEY,
    previews: PREVIEWS,
    folder,
    address: { manifest: (channel) => manifestAddress(channel), file: (version, name) => fileAddress(version, name) },
    fetch: eitherNetwork(((url, init) => net.fetch(url, init as RequestInit)) as Fetch, async () => {
      const { useThisNetwork } = await import('@sccode/session/network');
      useThisNetwork({ env: { ...process.env, ...(await proxyEnvironment()), NODE_USE_ENV_PROXY: undefined } });
      return fetch as Fetch;
    }),
    tell: (state) => kit.tell('updates.state', state),
    prepare: (file, version) => (place.how === 'bundle' ? unpack(file, join(folder, 'files', version), { id: APP_ID, version, name: 'sccode.app' }) : place.how === 'image' ? runnable(file) : Promise.resolve(file)),
    settled: async () => !waits() && (!windows || (await atWork(kit.home)) === 0),
    install: (ready) => {
      const { command, args } = windows ? installerCommand(ready) : swapCommand({ pid: process.pid, place, fresh: ready, mark });
      const run = (): void => {
        spawn(command, args, { detached: true, stdio: 'ignore', windowsHide: true, env: withoutImage(process.env) }).unref();
        leave();
      };
      if (!windows) return run();
      // The installer stops whatever runs from the app's folder; the service leaves by itself before that. One that began
      // something in this very moment is stopped with it: its turn is carried on when it runs again.
      kit.letGo();
      void gone(kit.home)
        .catch(() => false)
        .then(run);
    },
  });
  if (updater.first) {
    // Whoever waits for this version to start can stop it, should it hang.
    try {
      writeFileSync(`${mark}.pid`, String(process.pid));
    } catch {
      // Then it can only be waited for.
    }
  }
  kit.answer('updates.state', () => updater.now);
  kit.answer('updates.check', () => updater.check());
  kit.answer('updates.download', () => updater.download());
  kit.answer('updates.install', () => updater.install());
  kit.answer('updates.later', () => updater.later());
  kit.answer('updates.wait', () => updater.wait());
  kit.answer('updates.set', (change: unknown) => {
    const { auto, channel, remind } = (change ?? {}) as { auto?: unknown; channel?: unknown; remind?: unknown };
    return updater.set({ ...(typeof auto === 'boolean' ? { auto } : {}), ...(typeof remind === 'boolean' ? { remind } : {}), ...(channel === 'stable' || channel === 'preview' ? { channel } : {}) });
  });
  kit.answer('updates.page', () => (updater.now.version === undefined ? undefined : pageAddress(updater.now.version)));
  return {
    beforeWindow: () => updater.beforeWindow(),
    drawn: () => {
      if (!updater.started()) return;
      try {
        writeFileSync(mark, updater.now.current);
      } catch {
        // The old one comes back after its wait; nothing is lost.
      }
    },
    front: () => updater.daily(),
    settled: () => void updater.settledNow(),
  };
}
