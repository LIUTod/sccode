/** How an address is written in the window. Pure. */

import { addressIn } from '@sccode/session/words';

/** An address's parts as the window writes them: its beginning and its way in grey, where it is in full. A file by its name, its folders in grey: from the project, when it is of it. */
export function partsOf(url: string, project?: string): { readonly before: string; readonly host: string; readonly after: string } {
  if (url.startsWith('file:')) {
    const path = addressIn(url, project);
    const name = /[^/\\]*[/\\]?$/.exec(path)![0];
    return { before: path.slice(0, path.length - name.length), host: name, after: /[?#][\s\S]*$/.exec(url)?.[0] ?? '' };
  }
  const found = /^([a-z][a-z\d+.-]*:\/\/)([^/?#]*)([\s\S]*)$/i.exec(url);
  return found === null ? { before: '', host: url, after: '' } : { before: found[1]!, host: found[2]!, after: found[3] === '/' ? '' : found[3]! };
}
export const hostOf = (url: string): string => partsOf(url).host || url;
