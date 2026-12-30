/** What a file of the project is opened with outside of this window: the person's own editors and terminals (`main/openwith.ts`), the system's application for it, its folder. */

import { bridge } from './bridge.ts';
import { t } from './i18n.ts';
import { live } from './live.ts';
import { favourite, type FileAt, type Opener } from './openchoice.ts';
import { getPrefs, setPrefs } from './prefs.ts';
import { copyOf, isFar } from './reading.ts';
import { saidSaved, showPlace } from './saved.ts';
import { actions } from './store.ts';

export const openers = live<{
  readonly all: readonly Opener[];
  /** In the self-test: what would have been started. */
  readonly launch?: readonly string[] | undefined;
}>({ all: [] });
const AGAIN_MS = 60_000;
let askedAt = -Infinity;
/** Looked for when a place to open one from is shown; again now and then, as one may have been installed. */
export function wantOpeners(): void {
  if (performance.now() - askedAt < AGAIN_MS) return;
  askedAt = performance.now();
  void bridge.call('sessions.openers').then(
    (found) => Array.isArray(found) && openers.set({ all: found as Opener[] }),
    () => undefined,
  );
}

const failed = (error: unknown): void => actions.fail(t('未能打开文件'), error instanceof Error ? error.message : String(error));
const folderFailed = (error: unknown): void => actions.fail(t('未能打开项目文件夹'), error instanceof Error ? error.message : String(error));

/** In this one; an editor chosen so is the one a press opens from then on. */
export function openWith({ id, kind }: Opener, { project, path, line }: FileAt): void {
  if (kind === 'editor' && getPrefs().openWith !== id) setPrefs({ openWith: id });
  void bridge.call('sessions.open-with', project, path, id, line).then((launch) => launch !== undefined && openers.set({ launch: launch as readonly string[] }), path === '' ? folderFailed : failed);
}
/** In the application the system has for it; one that would run instead is shown in its folder. One on a server is copied here, where the person chooses. */
export const openInSystem = ({ project, path }: FileAt): void =>
  void (isFar(project) ? saveCopy({ project, path }) : bridge.call('changes.open', project, path).then((did) => did === 'shown' && actions.say(t('该文件打开后会作为程序运行，已改为在文件夹中显示')), failed));
/** The project's folder itself, in the system's file manager. */
export const showProject = (project: string): void => void showPlace(project);
export const showInFolder = ({ project, path }: FileAt): void => void bridge.call('changes.reveal', project, path).catch(failed);

/** A copy where the person chooses. */
export const saveCopy = ({ project, path }: FileAt): void =>
  void copyOf(project, path).then(
    (to) => typeof to === 'string' && saidSaved(to),
    (error: unknown) => actions.fail(t('未能保存副本'), error instanceof Error ? error.message : String(error)),
  );

/** Straight away, in the editor of the person's choice. */
export function openNow(file: FileAt): void {
  const best = favourite(openers.get().all, getPrefs().openWith);
  if (best === undefined) openInSystem(file);
  else openWith(best, file);
}
