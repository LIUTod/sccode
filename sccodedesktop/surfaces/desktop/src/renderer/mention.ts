/**
 * Naming something in the words with `@`: a file or folder of the project, another session, a note. The
 * rules only: where a name is being typed, what answers to it, what is put in the words, and what goes with them. A
 * file goes as its path, which the agent reads itself; a session and a note go with what they are, as a text beside
 * the words. Drawn by `mentions.tsx`.
 */

/** What is put in the words, and what it stands for. */
export interface Mention {
  /** As it stands in the words, the `@` with it. */
  readonly text: string;
  readonly kind: 'file' | 'folder' | 'session' | 'note' | 'server';
  /** What goes to the agent beside the words: what the name stands for. */
  readonly about?: { readonly name: string; readonly text: string };
}

export interface MentionRow {
  readonly key: string;
  readonly kind: Mention['kind'];
  readonly name: string;
  /** Under the name: the path, the project and how many turns, the kind of note and its day. */
  readonly where: string;
  /** At its end: when it was touched. */
  readonly when?: string | undefined;
  readonly mention: Mention;
  /** Where it is not something to name but a session to write to (`benchbar.ts`): the heading it stands under, and how that session stands, as its dot. */
  readonly to?: { readonly under: string; readonly dot: string };
}

/** The name being typed: where its `@` stands, and what follows it up to the caret. */
export interface Naming {
  readonly from: number;
  readonly query: string;
}

/** The longest that is still taken for a name. */
const LONGEST = 80;

/**
 * The name the caret stands in: an `@` that begins a word, and no space since. A letter or a digit before it makes it an
 * address (`me@example.com`); a Chinese word before it does not, as those are written without spaces.
 */
export function namingAt(text: string, caret: number): Naming | undefined {
  const before = text.slice(Math.max(0, caret - LONGEST - 1), caret);
  const found = /(^|[^A-Za-z0-9._%+@/\\-])@([^\s@]*)$/u.exec(before);
  if (found === null) return undefined;
  const query = found[2]!;
  return { from: caret - query.length - 1, query };
}

/** The words with the name being typed replaced by what was chosen, and where the caret goes: after it and one space. */
export function put(text: string, naming: Naming, caret: number, mention: Mention): { readonly text: string; readonly caret: number } {
  const rest = text.slice(caret);
  const gap = /^\s/.test(rest) ? '' : ' ';
  const head = `${text.slice(0, naming.from)}${mention.text}${gap}`;
  return { text: head + rest, caret: gap === '' ? head.length + 1 : head.length };
}

/** The words without the name being typed: what it was typed for is not in them. */
export function without(text: string, naming: Naming, caret: number): { readonly text: string; readonly caret: number } {
  const head = text.slice(0, naming.from);
  return { text: head + text.slice(caret).replace(/^\s/, /(^|\s)$/.test(head) ? '' : '$&'), caret: head.length };
}

/** A name with a space in it stands in quotation marks, so where it ends is plain. */
export const named = (name: string): string => (/\s/.test(name) ? `@"${name.replaceAll('"', '')}"` : `@${name}`);
/** A folder, as the words name it: by its place in the project, or, of one elsewhere, the whole of it. */
export function ofFolder(path: string, project: string): Mention {
  const inside = project !== '' && /^[\\/]/.test(path.slice(project.length)) && path.startsWith(project);
  return { text: named(`${(inside ? path.slice(project.length + 1) : path).replaceAll('\\', '/')}/`), kind: 'folder' };
}

/** A long name cut to where it can stand in a line of words. */
export const cut = (name: string, most = 24): string => ([...name].length <= most ? name : `${[...name].slice(0, most).join('')}…`);

/** The parts of the words: plain ones, and the names that stand for something. */
export function partsOf(text: string, mentions: readonly Mention[]): { readonly text: string; readonly mention?: Mention }[] {
  const parts: { text: string; mention?: Mention }[] = [];
  let plain = '';
  // The longest first: one name may begin another.
  const known = [...mentions].sort((a, b) => b.text.length - a.text.length);
  for (let at = 0; at < text.length; ) {
    const mention = text[at] === '@' ? known.find((one) => text.startsWith(one.text, at)) : undefined;
    if (mention === undefined) {
      plain += text[at]!;
      at += 1;
      continue;
    }
    if (plain !== '') parts.push({ text: plain });
    plain = '';
    parts.push({ text: mention.text, mention });
    at += mention.text.length;
  }
  if (plain !== '') parts.push({ text: plain });
  return parts;
}

/** Those still in the words, each once. */
export const standing = (text: string, mentions: readonly Mention[]): Mention[] => [...new Map(partsOf(text, mentions).flatMap((part) => (part.mention === undefined ? [] : [[part.mention.text, part.mention] as const]))).values()];

/** Backspace right after a name takes it away whole: what is left, and where the caret goes. */
export function takenBack(text: string, caret: number, mentions: readonly Mention[]): { readonly text: string; readonly caret: number } | undefined {
  let end = 0;
  for (const part of partsOf(text, mentions)) {
    end += part.text.length;
    if (part.mention === undefined || end !== caret) continue;
    const from = end - part.text.length;
    return { text: text.slice(0, from) + text.slice(end), caret: from };
  }
  return undefined;
}

/** A project's files, ready to be looked through: the paths, the same in small letters, the folders with how many files. */
export interface Known {
  readonly paths: readonly string[];
  readonly low: readonly string[];
  /** Where in each its own name begins. */
  readonly names: Uint32Array;
  readonly folders: readonly { readonly path: string; readonly low: string; readonly files: number }[];
  /** When a file was last touched, in milliseconds. */
  readonly recent: ReadonlyMap<string, number>;
  /** The same for each by its place, 0 where that is not known: asked of every file with every key. */
  readonly touched: Float64Array;
}

export function knownOf(index: { readonly paths: string; readonly recent: readonly (readonly [string, number])[] }): Known {
  const paths = index.paths === '' ? [] : index.paths.split('\0');
  const count = (counts: Map<string, number>, path: string, n: number, at = path.lastIndexOf('/')): void => {
    if (at <= 0) return;
    const folder = path.slice(0, at);
    counts.set(folder, (counts.get(folder) ?? 0) + n);
  };
  // The files of a folder together, then each folder once with those above it: tens of thousands are often in a few.
  const own = new Map<string, number>();
  for (const path of paths) count(own, path, 1);
  const folders = new Map<string, number>();
  for (const [path, n] of own) for (let at = path.length; at > 0; at = path.lastIndexOf('/', at - 1)) count(folders, path, n, at);
  const low = paths.map((path) => path.toLowerCase());
  const recent = new Map(index.recent);
  return {
    paths,
    low,
    names: Uint32Array.from(low, (path) => path.lastIndexOf('/') + 1),
    folders: [...folders].map(([path, files]) => ({ path, low: path.toLowerCase(), files })),
    recent,
    touched: recent.size === 0 ? new Float64Array(paths.length) : Float64Array.from(paths, (path) => recent.get(path) ?? 0),
  };
}

/** Whether the letters come in this order, however far apart. */
const inOrder = (text: string, letters: string): boolean => {
  let at = 0;
  for (const letter of letters) {
    at = text.indexOf(letter, at) + 1;
    if (at === 0) return false;
  }
  return true;
};

/** How well a path answers, 0 the best: by its own name first, then by where it is. */
function rankOf(path: string, wanted: string, name = path.lastIndexOf('/') + 1): number | undefined {
  if (path.startsWith(wanted, name)) return path.length === name + wanted.length ? 0 : 1;
  const at = path.indexOf(wanted);
  // Most paths do not hold it: nothing more is asked of them, for this is done to every file with every key.
  if (at < 0) return wanted.length > 1 && inOrder(path, wanted) ? 7 : undefined;
  const inName = path.indexOf(wanted, name);
  if (at === 0) return path.length === wanted.length ? 0 : 2;
  if (inName > name) return /[^\p{L}\p{N}]/u.test(path[inName - 1]!) ? 3 : 4;
  return path.includes(`/${wanted}`) ? 5 : 6;
}

interface Ranked {
  readonly rank: number;
  readonly path: string;
  /** Files in it, for a folder. */
  readonly files?: number;
  readonly touched: number | undefined;
}
const better = (a: Ranked, b: Ranked): number => a.rank - b.rank || (b.touched ?? 0) - (a.touched ?? 0) || a.path.length - b.path.length || (a.path < b.path ? -1 : 1);

/** The best so many, in order; the others are held against the last of these and left: with one letter typed, every file answers. */
function best(most: number): { add(one: Ranked): void; /** Whether one like this is among them so far. */ takes(rank: number, touched: number, path: string): boolean; readonly all: readonly Ranked[] } {
  const all: Ranked[] = [];
  return {
    all,
    takes(rank, touched, path) {
      const last = all[most - 1];
      if (last === undefined) return all.length < most;
      return (rank - last.rank || (last.touched ?? 0) - touched || path.length - last.path.length || (path < last.path ? -1 : 1)) < 0;
    },
    add(one) {
      if (all.length >= most && (most === 0 || better(one, all[most - 1]!) > 0)) return;
      let [low, high] = [0, all.length];
      while (low < high) {
        const middle = (low + high) >> 1;
        if (better(all[middle]!, one) < 0) low = middle + 1;
        else high = middle;
      }
      all.splice(low, 0, one);
      if (all.length > most) all.pop();
    },
  };
}

export interface Found {
  readonly path: string;
  readonly folder: boolean;
  /** Files in a folder, however deep. */
  readonly files?: number;
  readonly touched?: number | undefined;
}

/**
 * The files that answered to what was typed so far, by their places, for each beginning of it: with a letter more only
 * those are looked through again, for whatever holds the longer words holds the shorter; with one less they are known.
 */
const answered = new WeakMap<Known, Map<string, readonly number[]>>();
/** Longer than this, nothing is saved by keeping it. */
const KEPT = 32;
function filesWith(known: Known, wanted: string, see: (at: number, rank: number) => void): void {
  const kept = answered.get(known) ?? new Map<string, readonly number[]>();
  answered.set(known, kept);
  for (const other of kept.keys()) if (!wanted.startsWith(other) && !other.startsWith(wanted)) kept.delete(other);
  let from: readonly number[] | undefined;
  for (let n = wanted.length; n > 0 && from === undefined; n -= 1) from = kept.get(wanted.slice(0, n));
  const found: number[] = [];
  const look = (at: number): void => {
    const rank = rankOf(known.low[at]!, wanted, known.names[at]);
    if (rank === undefined) return;
    found.push(at);
    see(at, rank);
  };
  if (from === undefined) for (let at = 0; at < known.low.length; at += 1) look(at);
  else for (const at of from) look(at);
  if (wanted.length <= KEPT) kept.set(wanted, found);
}

/** The files and folders that answer to it, the best first; with nothing typed, those touched last. */
export function filesFor(known: Known, query: string, most: number): Found[] {
  const wanted = query.toLowerCase().replaceAll('\\', '/').replace(/^\.?\//, '');
  if (wanted === '') {
    const recent = [...known.recent.keys()].slice(0, most);
    const rest = recent.length >= most ? [] : known.paths.filter((path) => !known.recent.has(path)).slice(0, most - recent.length);
    return [...recent, ...rest].map((path) => ({ path, folder: false, touched: known.recent.get(path) }));
  }
  const asFolder = wanted.endsWith('/');
  const bare = asFolder ? wanted.slice(0, -1) : wanted;
  const found = best(most);
  filesWith(known, wanted, (at, rank) => {
    const path = known.paths[at]!;
    if (found.takes(rank, known.touched[at]!, path)) found.add({ path, touched: known.recent.get(path), rank });
  });
  for (const folder of known.folders) {
    const rank = rankOf(folder.low, bare);
    // A folder is found by its name, not by letters scattered over its path; a slash at the end asks for one.
    if (rank !== undefined && rank < 6) found.add({ path: folder.path, files: folder.files, touched: undefined, rank: asFolder && rank === 0 ? -1 : rank + 0.5 });
  }
  return found.all.map(({ path, files, touched }) => (files === undefined ? { path, folder: false, touched } : { path, folder: true, files }));
}
