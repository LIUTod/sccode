/** A file or a folder on the person's computer: the words for showing where it is, and saying that one was saved. */

import { bridge } from './bridge.ts';
import { t } from './i18n.ts';
import { actions } from './store.ts';

export const showWords = (): string => (bridge.platform === 'darwin' ? t('在访达中显示') : t('在文件夹中显示'));

/** From the person's own folder on, as `~`. */
export function shortPath(path: string): string {
  const own = bridge.about.person;
  return own !== undefined && own !== '' && path.startsWith(own) && /^[\\/]/.test(path.slice(own.length)) ? `~${path.slice(own.length)}` : path;
}

export const saidSaved = (path: string): void => actions.done(t('已导出到'), { path: shortPath(path), act: { label: showWords(), run: () => void bridge.showFile(path) } });
