/** The main process's part of one area: steps as they run, background commands, failures and retries. */

import { renameSync, writeFileSync } from 'node:fs';
import { basename, join } from 'node:path';

import type { MainKit } from './kit.ts';

/**
 * What the window's self-test measures and the page cannot see of itself: the renderer's own counters (time in
 * scripts, layouts, the heap after a collection), and a place for its numbers beside the pictures. Nothing outside a
 * self-test answers here.
 */
export function work(kit: MainKit): void {
  const { selftest } = kit;
  if (selftest === undefined) return;
  const counters = async (collect: boolean): Promise<Record<string, number> | undefined> => {
    const page = kit.window()?.webContents;
    if (page === undefined) return undefined;
    if (!page.debugger.isAttached()) page.debugger.attach('1.3');
    await page.debugger.sendCommand('Performance.enable');
    if (collect) await page.debugger.sendCommand('HeapProfiler.collectGarbage');
    const { metrics } = (await page.debugger.sendCommand('Performance.getMetrics')) as { metrics: { name: string; value: number }[] };
    return Object.fromEntries(metrics.map((one) => [one.name, one.value]));
  };
  kit.answer('work.counters', (collect: unknown) => counters(collect === true));
  // The page at a fraction of this computer's speed: what a slower one would feel (4: about an ordinary laptop).
  kit.answer('work.slow', async (rate: unknown) => {
    const page = kit.window()?.webContents;
    if (page === undefined) return;
    if (!page.debugger.isAttached()) page.debugger.attach('1.3');
    await page.debugger.sendCommand('Emulation.setCPUThrottlingRate', { rate: typeof rate === 'number' && rate >= 1 ? rate : 1 });
  });
  // The page as it is with its window in front, which one drawn off the screen never is: what shows only for the focus.
  kit.answer('work.focused', async (on: unknown) => {
    const page = kit.window()?.webContents;
    if (page === undefined) return;
    if (!page.debugger.isAttached()) page.debugger.attach('1.3');
    await page.debugger.sendCommand('Emulation.setFocusEmulationEnabled', { enabled: on === true });
  });
  // Where the page's time goes, as a profile beside the pictures (opened in the developer tools).
  kit.answer('work.profile', async (name: unknown) => {
    const page = kit.window()?.webContents;
    if (page === undefined) return;
    if (!page.debugger.isAttached()) page.debugger.attach('1.3');
    if (name === undefined) {
      await page.debugger.sendCommand('Profiler.enable');
      await page.debugger.sendCommand('Profiler.start');
      return;
    }
    const { profile } = (await page.debugger.sendCommand('Profiler.stop')) as { profile: unknown };
    writeFileSync(join(selftest, `${String(name)}.cpuprofile`), JSON.stringify(profile));
  });
  // The window at a size, and back at its own.
  let usual: readonly [number, number] | undefined;
  kit.answer('work.size', (width: unknown, height: unknown) => {
    const window = kit.window();
    if (window === undefined) return;
    usual ??= [window.getSize()[0]!, window.getSize()[1]!];
    window.setSize(typeof width === 'number' ? width : usual[0], typeof height === 'number' ? height : usual[1]);
  });
  // The record of a session that cannot be written, as on a drive that is gone, and one that can be again.
  kit.answer('work.shut', (session: unknown, shut: unknown) => {
    const lock = join(kit.home, 'sessions', basename(String(session)), 'writer.lock');
    if (shut === true) renameSync(lock, `${lock}.away`);
    else renameSync(`${lock}.away`, lock);
  });
  const numbers: Record<string, unknown> = {};
  kit.answer('work.numbers', (name: unknown, value: unknown) => {
    numbers[String(name)] = value;
    writeFileSync(join(selftest, 'smooth.json'), JSON.stringify(numbers, null, 2));
    process.stdout.write(`measured ${String(name)}: ${JSON.stringify(value)}\n`);
  });
}
