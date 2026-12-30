/** The main process's part of one area: changes, undo, review, project files. */

import { copyFile, mkdir, rm, stat, writeFile } from 'node:fs/promises';
import { homedir } from 'node:os';
import { basename, dirname, extname, isAbsolute, join, posix } from 'node:path';

import { app, dialog, shell } from 'electron';

import { ownGround, projectFiles } from '@sccode/session/projectfiles';

import { runsWhenOpened } from '../openwith.ts';
import { fileName, pictureIn } from '../saving.ts';
import type { MainKit } from './kit.ts';

const text = (value: unknown): string => {
  if (typeof value !== 'string') throw new Error('Expected text');
  return value;
};

export function changes(kit: MainKit): void {
  const files = projectFiles(ownGround({ home: process.env['SCCODE_HOME'] ?? join(homedir(), '.sccode'), spare: join(app.getPath('userData'), 'no-repository.git') }));
  // One string, a folder's name with a slash after it: tens of thousands of objects would each be copied over the bridge.
  kit.answer('changes.list', async (project, folder) => (await files.list(text(project), text(folder), false)).map((entry) => (entry.folder ? `${entry.name}/` : entry.name)).join('\0'));
  kit.answer('changes.read', (project, path) => files.read(text(project), text(path)));
  kit.answer('changes.exist', (project, paths) => files.exist(text(project), Array.isArray(paths) ? paths.slice(0, 500).map(text) : []));
  kit.answer('changes.index', (project) => files.index(text(project)));
  kit.answer('changes.head', (project) => files.head(text(project)));
  kit.answer('changes.head-sides', (project, path, from) => files.headSides(text(project), text(path), from === undefined ? undefined : text(from)));
  // A file of the project by its name there; a finished one elsewhere by its whole path.
  const placeOf = (project: unknown, path: unknown): Promise<string> => (isAbsolute(text(path)) ? files.document(text(path)) : files.place(text(project), text(path)));
  kit.answer('changes.sizes', (project, paths) =>
    Promise.all((Array.isArray(paths) ? paths.slice(0, 200) : []).map((path) => placeOf(project, path).then(stat).then((found) => (found.isFile() ? found.size : null), () => null))),
  );
  /** Where the person wants a copy; the self-test, with no one to answer a dialog, in its own folder. */
  const chosenFor = async (name: string): Promise<string | undefined> => {
    if (kit.selftest !== undefined) return join(kit.selftest, `copy-${name}`);
    const [window, ending] = [kit.window(), extname(name).slice(1)];
    const options = { title: kit.prefs()['language'] === 'en' ? 'Save a copy' : '保存副本', defaultPath: join(app.getPath('downloads'), name), ...(ending === '' ? {} : { filters: [{ name: ending.toUpperCase(), extensions: [ending] }] }) };
    const chosen = window === undefined ? await dialog.showSaveDialog(options) : await dialog.showSaveDialog(window, options);
    return chosen.canceled || chosen.filePath === '' ? undefined : chosen.filePath;
  };
  // The path it was copied to; undefined when the person chose none.
  kit.answer('changes.copy', async (project, path) => {
    const place = await placeOf(project, path);
    const to = await chosenFor(basename(place));
    if (to !== undefined && to !== place) await copyFile(place, to);
    return to;
  });
  // Where a file of a server's goes: the service has the way there, and puts it in this place.
  kit.answer('changes.copy-to', (path) => chosenFor(posix.basename(text(path))));
  // The same for a picture the page shows, wherever it is from: one pasted into a message is in no file of the person's.
  kit.answer('changes.save-picture', async (name, address) => {
    const picture = pictureIn(text(address));
    if (picture === undefined) throw new Error('Not a picture');
    const to = await chosenFor(fileName(text(name), picture.ending));
    if (to !== undefined) await writeFile(to, picture.bytes);
    return to;
  });
  kit.answer('changes.reveal', async (project, path) => {
    const place = await placeOf(project, path);
    if (kit.selftest === undefined) shell.showItemInFolder(place);
  });
  // In the application the system has for it; what would run instead of open is shown in its folder, and the page says so.
  kit.answer('changes.open', async (project, path) => {
    const place = await placeOf(project, path);
    const runs = runsWhenOpened(basename(place), (await stat(place)).mode);
    if (kit.selftest !== undefined) return runs ? 'shown' : 'opened';
    if (runs) {
      shell.showItemInFolder(place);
      return 'shown';
    }
    const failed = await shell.openPath(place);
    if (failed !== '') throw new Error(failed);
    return 'opened';
  });
  // What a session kept (`files/<hash>`), by the name it was kept under and no other.
  const kept = (session: unknown, path: unknown): string => {
    if (!/^[\w-]+$/.test(text(session)) || !/^files\/[0-9a-f]{64}(\.[a-z]+)?$/.test(text(path))) throw new Error('Not something a session keeps');
    return join(kit.home, 'sessions', text(session), text(path));
  };
  kit.answer('changes.kept-sizes', (session, paths) => Promise.all((Array.isArray(paths) ? paths.slice(0, 2000) : []).map((path) => stat(kept(session, path)).then((found) => found.size, () => null))));
  kit.answer('changes.kept-reveal', async (session, path) => {
    const place = kept(session, path);
    await stat(place);
    if (kit.selftest === undefined) shell.showItemInFolder(place);
  });
  kit.answer('changes.kept-open', async (session, path) => {
    const place = kept(session, path);
    const runs = runsWhenOpened(basename(place), (await stat(place)).mode);
    if (kit.selftest !== undefined) return runs ? 'shown' : 'opened';
    if (runs) {
      shell.showItemInFolder(place);
      return 'shown';
    }
    const failed = await shell.openPath(place);
    if (failed !== '') throw new Error(failed);
    return 'opened';
  });
  if (kit.selftest === undefined) return;
  // The self-test's own hands: a file changed, made or taken away as an editor would, and the window at another size.
  kit.answer('changes.test-write', async (project, path, content) => writeFile(join(await files.place(text(project), dirname(text(path))), basename(text(path))), text(content)));
  kit.answer('changes.test-remove', async (project, path) => rm(join(await files.place(text(project), dirname(text(path))), basename(text(path))), { force: true }));
  // An empty folder beside the project.
  kit.answer('changes.test-folder', async (project, name) => {
    const made = join(dirname(text(project)), basename(text(name)));
    await mkdir(made, { recursive: true });
    return made;
  });
  kit.answer('changes.test-size', (width, height) => kit.window()?.setSize(Number(width), Number(height)));
  // An input method at work, as the system gives it: letters being put together (`text`), then the words chosen.
  kit.answer('changes.test-compose', async (text, chosen) => {
    const contents = kit.window()?.webContents;
    if (contents === undefined) return;
    const own = !contents.debugger.isAttached();
    if (own) contents.debugger.attach();
    if (typeof text === 'string') await contents.debugger.sendCommand('Input.imeSetComposition', { text, selectionStart: text.length, selectionEnd: text.length });
    if (typeof chosen === 'string') await contents.debugger.sendCommand('Input.insertText', { text: chosen });
    if (own) contents.debugger.detach();
  });
}
