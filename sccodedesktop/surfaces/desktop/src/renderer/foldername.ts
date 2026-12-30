import { standIn } from '@sccode/session/standinpath';

/** The path itself, there where it is: on this computer, or on the server a project lies on. */
export const pathThere = (path: string): string => standIn(path)?.there ?? path;
/** The last part of a folder's path: its name. */
export const folderName = (path: string): string => pathThere(path).split(/[\\/]/).filter((part) => part !== '').at(-1) ?? pathThere(path);
/** A path as the person reads it: one on a server with its name before it, `web-1:/srv/shop`. */
export function shownPath(path: string): string {
  const its = standIn(path);
  return its === undefined ? path : `${its.server.includes(':') ? `[${its.server}]` : its.server}:${its.there}`;
}
/** What a project is called where it stands alone: its folder, and one on a server with the server's name (`folderNames` for several). */
export function projectName(path: string): string {
  const its = standIn(path);
  return its === undefined ? folderName(path) : `${folderName(path)} — ${its.server}`;
}
