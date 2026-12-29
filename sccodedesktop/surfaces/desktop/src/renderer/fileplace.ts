/** A place in a file as words name it: `src/auth/session.ts:42`, `src/a.ts:12-20`, `./src/a.ts#L42`. */

import { within } from './changed.ts';

export interface FilePlace {
  /** Within the project, with `/`. */
  readonly path: string;
  readonly line?: number;
  readonly to?: number;
}

/** What a piece of code in an answer may name; whether there is such a file is asked of the disk. */
export function placeOf(words: string, project: string): FilePlace | undefined {
  const text = words.trim();
  if (text === '' || text.length > 300 || /[\n*?"<>|]|:\/\//.test(text)) return undefined;
  const parts = /^(.+?)(?::(\d+)(?:[-–](\d+)|:\d+)?|#L(\d+)(?:-L?(\d+))?)?$/.exec(text)!;
  const path = within(parts[1]!, project).replaceAll('\\', '/').replace(/^@/, '').replace(/^\.\//, '');
  // Outside the project, or a folder; a bare word without an ending is a name of something else.
  if (/^(?:\/|~|[A-Za-z]:|\.\.(?:\/|$))/.test(path) || path.endsWith('/') || (!path.includes('/') && !/[^.]\.[A-Za-z][A-Za-z0-9]{0,11}$|^\.[a-z]/.test(path))) return undefined;
  const line = Number(parts[2] ?? parts[4] ?? 0);
  const to = Number(parts[3] ?? parts[5] ?? 0);
  return { path, ...(line > 0 ? { line } : {}), ...(line > 0 && to > line ? { to } : {}) };
}

const undone = (part: string): string => {
  try {
    return decodeURIComponent(part);
  } catch {
    return part;
  }
};
/** What a link or a picture in an answer names, when it is a file: its path, and what stands after it (`#L42`). `file:` addresses and paths with a drive are files too. */
export function fileOf(address: string): { readonly path: string; readonly after: string } | undefined {
  const [, whole = '', after = ''] = /^([^?#]*)([?#][\s\S]*)?$/.exec(address)!;
  const file = /^file:\/\/(?:localhost)?(\/.*)$/i.exec(whole)?.[1];
  if (file === undefined && (whole === '' || /^(?:[a-z][a-z0-9+.-]+:|\/\/)/i.test(whole))) return undefined;
  const path = undone(file ?? whole);
  return { path: file === undefined ? path : path.replace(/^\/(?=[A-Za-z]:)/, ''), after };
}

/** The picture an answer shows by its address, as a file of the project; undefined for one elsewhere, and for what is no picture. */
export function pictureAt(address: string, project: string): string | undefined {
  const path = fileOf(address)?.path.replaceAll('\\', '/');
  const place = path === undefined ? undefined : placeOf(path, project.replaceAll('\\', '/'))?.path;
  return place !== undefined && /\.(?:png|jpe?g|gif|webp|bmp|ico|avif|svg)$/i.test(place) ? place : undefined;
}

/** The project's pictures an answer shows in its own words. */
export const picturesIn = (words: string, project: string): readonly string[] =>
  [...words.matchAll(/!\[[^\]]*\]\(\s*(?:<([^>\n]+)>|([^\s)]+))/g)].flatMap(([, bare, plain]) => pictureAt(bare ?? plain!, project) ?? []);

/** A fence's first line: its language, and the file it is from when it names one (`ts src/a.ts`, `ts:src/a.ts`, `ts title="a.ts"`). */
export function fenceInfo(info: string): { readonly language?: string; readonly file?: string } {
  const [first = '', ...rest] = info.trim().split(/\s+/);
  const [language = '', after] = /^([\w+#.-]+):(.+)$/.exec(first)?.slice(1) ?? [first];
  const said = /(?:title|file|filename|path)=(?:"([^"]+)"|'([^']+)'|(\S+))/.exec(info);
  const named = said?.[1] ?? said?.[2] ?? said?.[3] ?? after ?? rest.find((word) => !/[={]/.test(word) && placeOf(word, '') !== undefined);
  return { ...(language === '' ? {} : { language }), ...(named === undefined ? {} : { file: named }) };
}
