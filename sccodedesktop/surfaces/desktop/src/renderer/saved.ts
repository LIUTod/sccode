/** What goes out of this window to the person's computer: a page to their browser, the place of a file or a folder, a text saved where they choose. What does not work is said. */

import { bridge } from './bridge.ts';
import { pathThere, shownPath } from './foldername.ts';
import { t } from './i18n.ts';
import { actions } from './store.ts';

export const showWords = (): string => (bridge.platform === 'darwin' ? t('在访达中显示') : t('在文件夹中显示'));

/** From the person's own folder on, as `~`; one on a server with its name before it. */
export function shortPath(path: string): string {
  if (pathThere(path) !== path) return shownPath(path);
  const own = bridge.about.person;
  return own !== undefined && own !== '' && path.startsWith(own) && /^[\\/]/.test(path.slice(own.length)) ? `~${path.slice(own.length)}` : path;
}

export const saidSaved = (path: string): void => actions.done(t('已导出到'), { path: shortPath(path), act: { label: showWords(), run: () => void showPlace(path) } });

const reason = (error: unknown): string => (error instanceof Error ? error.message : String(error));

/** A page, in the person's own browser. Where none opens, its address is there to be copied. */
export const openPage = (address: string): Promise<void> => bridge.openExternal(address).catch((error: unknown) => actions.fail(t('未能打开链接'), reason(error), address));

/** A file or a folder, in the system's file manager. */
export const showPlace = (path: string): Promise<void> => bridge.showFile(path).catch((error: unknown) => actions.fail(t('未能打开所在文件夹'), reason(error), shortPath(path)));

/** A text, where the person chooses. */
export async function saveText(name: string, text: string): Promise<void> {
  try {
    const path = await bridge.saveText(name, text);
    if (path === undefined) return;
    actions.fail(t('未能导出'), undefined);
    saidSaved(path);
  } catch (error) {
    actions.fail(t('未能导出'), reason(error));
  }
}
