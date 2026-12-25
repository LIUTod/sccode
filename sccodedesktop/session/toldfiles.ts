/**
 * Which files of instructions a session was told (`prompt.ts`), from the words it was told them in: the files may say
 * something else by now, or be gone. Pure: a face reads it from what it shows of the context anyway (`told`).
 */

export interface ToldFiles {
  readonly read: readonly string[];
  /** Left out, all together being longer than the `most` characters that are told. */
  readonly left?: { readonly most: number; readonly files: readonly string[] };
}

/** How a path from the top begins, on any system. */
const TOP = String.raw`(?:/|[A-Za-z]:[\\/]|\\\\)`;
const READ = new RegExp(String.raw`^# Instructions for agents \((${TOP}.*)\)$`, 'gm');
const LEFT = /^Left out, the instructions together being longer than (\d+) characters: (.+)$/m;
const BETWEEN = new RegExp(`, (?=${TOP})`);

export function toldFiles(told: string): ToldFiles {
  const read = [...told.matchAll(READ)].map((found) => found[1]!);
  const left = LEFT.exec(told);
  return { read: [...new Set(read)], ...(left === null ? {} : { left: { most: Number(left[1]), files: left[2]!.split(BETWEEN) } }) };
}
