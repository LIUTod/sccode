/** The main process's part of one area: skills and outside services. */

import { dirname, join } from 'node:path';

import { dialog, net, shell, type OpenDialogOptions } from 'electron';

import type { MainKit } from './kit.ts';

export function extend(kit: MainKit): void {
  /**
   * What a skill is installed from. One dialog takes folders and archives where the system has such a dialog; elsewhere
   * a dialog is for one or the other, so `what` says which.
   */
  kit.answer('extend.pick', async (what: unknown) => {
    if (kit.selftest !== undefined) return join(dirname(kit.selftest), 'bring', what === 'folder' ? 'checklists' : 'changelog-check.skill');
    const english = kit.prefs()['language'] === 'en';
    const both = process.platform === 'darwin';
    const properties: OpenDialogOptions['properties'] = both ? ['openDirectory', 'openFile'] : [what === 'folder' ? 'openDirectory' : 'openFile'];
    const options: OpenDialogOptions = {
      title: english ? 'Choose a skill folder or archive' : '选择技能文件夹或压缩包',
      properties,
      ...(both || what !== 'folder' ? { filters: [{ name: english ? 'Skill archives' : '技能压缩包', extensions: ['zip', 'skill'] }] } : {}),
    };
    const window = kit.window();
    const picked = window === undefined ? await dialog.showOpenDialog(options) : await dialog.showOpenDialog(window, options);
    return picked.canceled ? undefined : picked.filePaths[0];
  });

  /** The page where the person signs in to a service, in their browser. */
  kit.answer('extend.sign-in', async (address: unknown) => {
    if (typeof address !== 'string' || !/^https?:\/\//.test(address)) return;
    // No browser opens in the self-test: the address is asked for as one would ask, and the stand-in service sends it on.
    if (kit.selftest !== undefined) await net.fetch(address);
    else await shell.openExternal(address);
  });
}
