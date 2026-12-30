/**
 * A path in `far/<id>/root/` of the home stands for one on a server (`store/far.ts`, which makes such paths). Read off
 * the path alone, for those who only show it or must not take it for a folder of this computer.
 */
const STANDS = /[\\/]far[\\/](\d{4}-[0-9a-f]{4})[\\/]root(?=[\\/]|$)/;

/** The path there; undefined for a path that stands for none. */
export function thereIn(path: string): string | undefined {
  const found = STANDS.exec(path);
  if (found === null) return undefined;
  const rest = path.slice(found.index + found[0].length).split(/[\\/]/).filter((part) => part !== '');
  return `/${rest.map((part) => part.replace(/%([0-9A-F]{2})/g, (_whole, code: string) => String.fromCharCode(Number.parseInt(code, 16)))).join('/')}`;
}
