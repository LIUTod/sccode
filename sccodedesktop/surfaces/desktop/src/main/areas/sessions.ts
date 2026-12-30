/** The main process's part of one area: history, search, projects, schedules, usage, the workbench; opening a file of the project, or its folder, in the person's own editor. */

import { mkdtemp, stat } from 'node:fs/promises';
import { homedir } from 'node:os';
import { dirname, join } from 'node:path';

import { app, dialog } from 'electron';

import { ownGround, projectFiles } from '@sccode/session/projectfiles';

import { findOpeners, launchOf, start, thisComputer, type Opener } from '../openwith.ts';
import { writeBeside } from '../saving.ts';
import type { MainKit } from './kit.ts';

/** Looked for again after this long: one may have been installed meanwhile. */
const KNOWN_MS = 60_000;
/** In the self-test the same ones everywhere, and none is started. */
const TESTED: readonly Opener[] = [
  { id: 'vscode', name: 'VS Code', kind: 'editor', at: '/Applications/Visual Studio Code.app' },
  { id: 'zed', name: 'Zed', kind: 'editor', at: '/Applications/Zed.app' },
  { id: 'terminal', name: 'Terminal', kind: 'terminal', at: '/System/Applications/Utilities/Terminal.app' },
];

export function sessions(kit: MainKit): void {
  const files = projectFiles(ownGround({ home: process.env['SCCODE_HOME'] ?? join(homedir(), '.sccode'), spare: join(app.getPath('userData'), 'no-repository.git') }));
  const computer = kit.selftest === undefined ? thisComputer() : { ...thisComputer(), platform: 'darwin' as const, exists: () => true };
  let known: { readonly at: number; readonly openers: Promise<readonly Opener[]> } | undefined;
  const openers = (): Promise<readonly Opener[]> => {
    if (kit.selftest !== undefined) return Promise.resolve(TESTED);
    if (known === undefined || performance.now() - known.at > KNOWN_MS) known = { at: performance.now(), openers: findOpeners(computer) };
    return known.openers;
  };
  // Several sessions saved at once: into the folder chosen here, and nowhere else the page may name.
  let into: string | undefined;
  kit.answer('sessions.export-to', async () => {
    into = undefined;
    // The self-test has no one to answer a dialog.
    if (kit.selftest !== undefined) return (into = await mkdtemp(join(kit.selftest, 'exports-')));
    const window = kit.window();
    const options = { title: kit.prefs()['language'] === 'en' ? 'Export to a folder' : '导出到文件夹', properties: ['openDirectory' as const, 'createDirectory' as const], defaultPath: app.getPath('documents') };
    const picked = window === undefined ? await dialog.showOpenDialog(options) : await dialog.showOpenDialog(window, options);
    return (into = picked.canceled ? undefined : picked.filePaths[0]);
  });
  kit.answer('sessions.export-file', (title, markdown) => {
    if (into === undefined || typeof title !== 'string' || typeof markdown !== 'string') throw new Error('Expected a chosen folder and text');
    return writeBeside(into, title, 'md', markdown);
  });
  kit.answer('sessions.openers', async () => (await openers()).map(({ id, name, kind, files: only }) => ({ id, name, kind, ...(only === true ? { files: only } : {}) })));
  // Only a file or a folder of the project (its own: an empty path), where it really is (`project.ts`: sccode's own home and its keys stay closed), and only in one found here.
  kit.answer('sessions.open-with', async (project, path, id, line) => {
    if (typeof project !== 'string' || typeof path !== 'string') throw new Error('Expected text');
    const opener = (await openers()).find((one) => one.id === id);
    if (opener === undefined) throw new Error(`${String(id)} is not on this computer`);
    const place = await files.place(project, path);
    const folder = (await stat(place)).isDirectory();
    if (folder && opener.files === true) throw new Error(`${path} is a folder`);
    const launch = launchOf(opener, { path: place, folder: folder ? place : dirname(place), ...(Number.isSafeInteger(line) && Number(line) > 0 ? { line: Number(line) } : {}) }, computer);
    if (kit.selftest !== undefined) return [launch.command, ...launch.args];
    await start(launch);
    return undefined;
  });
}
