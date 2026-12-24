/**
 * Instructions for agents in folders below the project, or below a folder worked in beside it. Those from the repository's root down to the project are told
 * whole (`prompt.ts`); a large repository has more of them, each for the work in its own folder. Which folders have some
 * is told in a line, by the names of the files, for the model to read when it works there. They are found in what the
 * snapshot before a turn lists anyway (`snapshot.ts`): no folder is walked for them, and none that git ignores is looked in.
 */

/** In each folder, the first of these that is there. */
export const INSTRUCTION_NAMES: readonly string[] = ['AGENTS.md', 'CLAUDE.md'];

/**
 * The files of instructions below such a folder, one in each, relative and with `/`. `printed`: every file of it, as git
 * prints them (`STAGED`).
 */
export function instructedIn(printed: string): string[] {
  const found = new Map<string, string>();
  const names = INSTRUCTION_NAMES.map((name) => name.replace(/\./g, '\\.')).join('|');
  for (const [, folder, name] of printed.matchAll(new RegExp(`\\t([^\\0]+)/(${names})(?=\\0)`, 'g'))) {
    const other = found.get(folder!);
    if (other === undefined || INSTRUCTION_NAMES.indexOf(name!) < INSTRUCTION_NAMES.indexOf(other)) found.set(folder!, name!);
  }
  return [...found].map(([folder, name]) => `${folder}/${name}`);
}

/** So many are named, within so many characters; of the others, how many there are. */
const NAMED = 20;
const NAMED_CHARACTERS = 800;

/** Them in one line's words, the nearest to the project first; undefined when there are none. */
export function instructedWords(paths: readonly string[], characters = NAMED_CHARACTERS): string | undefined {
  const depth = (path: string): number => path.split('/').length;
  // A name with a line break in it would read as a line of its own.
  const all = paths.filter((path) => !/[\p{Cc}\u2028\u2029]/u.test(path)).sort((a, b) => depth(a) - depth(b) || (a < b ? -1 : 1));
  const named: string[] = [];
  let length = 0;
  for (const path of all) {
    if (named.length === NAMED || length + path.length > characters) break;
    named.push(path);
    length += path.length + 2;
  }
  if (named.length === 0) return undefined;
  const more = all.length - named.length;
  return `${named.join(', ')}${more === 0 ? '' : `, and ${String(more)} more`}.`;
}
