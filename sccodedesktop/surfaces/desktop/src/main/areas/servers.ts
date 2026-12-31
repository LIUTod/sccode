/** The main process's part of one area: the person's servers. */

import { dirname, join } from 'node:path';

import { dialog, type OpenDialogOptions } from 'electron';

import type { MainKit } from './kit.ts';

export function servers(kit: MainKit): void {
  /** The file of a key: where it is, and nothing of what is in it. Keys are kept in folders the system hides, and have no ending of their own. */
  kit.answer('servers.pick-key', async () => {
    // The one the self-test made for this (`selftest-seed/folders.mjs`).
    if (kit.selftest !== undefined) return join(dirname(kit.selftest), 'beside', 'web.pem');
    const options: OpenDialogOptions = { title: kit.prefs()['language'] === 'en' ? 'Choose a key file' : '选择密钥文件', properties: ['openFile', 'showHiddenFiles'] };
    const window = kit.window();
    const picked = window === undefined ? await dialog.showOpenDialog(options) : await dialog.showOpenDialog(window, options);
    return picked.canceled ? undefined : picked.filePaths[0];
  });
}
