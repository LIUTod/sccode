/**
 * A path in `far/<server>.<4 signs>/root/` of the home stands for one on a server (`store/far.ts`, which makes such
 * paths). Which, is read off the path alone: for those who only show it, or must not take it for a folder of this
 * computer.
 */
const STANDS = /[\\/]far[\\/]([^\\/]+)\.[0-9a-f]{4}[\\/]root(?=[\\/]|$)/;
const decoded = (name: string): string => name.replace(/%([0-9A-F]{2})/g, (_whole, code: string) => String.fromCharCode(Number.parseInt(code, 16)));

/** The server and the path there; undefined for a path that stands for none. */
export function standIn(path: string): { readonly server: string; readonly there: string } | undefined {
  const found = STANDS.exec(path);
  if (found === null) return undefined;
  const rest = path.slice(found.index + found[0].length).split(/[\\/]/).filter((part) => part !== '');
  return { server: decoded(found[1]!), there: `/${rest.map(decoded).join('/')}` };
}
export const thereIn = (path: string): string | undefined => standIn(path)?.there;
