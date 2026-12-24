/**
 * Finished files a turn made where no snapshot looks: outside the project, or ignored in it. A
 * command that writes `~/Desktop/report.docx` leaves no other trace, so they are found as the turn ends: names of
 * documents in its record (what was run, what came back, what the agent said), and of those the files that are there and
 * were written since the turn began. Read then and kept in the record: later the person's own changes to the file could
 * not be told from the turn's.
 */

import { stat } from 'node:fs/promises';
import { basename, isAbsolute, join, normalize, sep } from 'node:path';

import { inside } from '@sccode/hands';
import type { Line } from '@sccode/home/format';

import { DOCUMENT_ENDINGS, oftenPassing } from './documents.ts';

export interface Looking {
  readonly project: string;
  /** The folders worked in beside it. */
  readonly folders?: readonly string[];
  /** The person's own folder. */
  readonly person: string;
  /** sccode's own, never looked into. */
  readonly home: string;
  /** Where things are put for a while. */
  readonly temp: readonly string[];
  /** When the turn began, in milliseconds. */
  readonly since: number;
  /** Of these files of the project and of those folders, the ones the snapshots do not show. */
  leftOut(paths: readonly string[]): Promise<ReadonlySet<string>>;
}

/** Files kept of one turn, and how many places are looked at for them. */
const MOST = 50;
const MOST_LOOKED = 400;
/** The longest name looked for, and how much of one text is read, from its end: what was made is said there. */
const LONGEST = 300;
const MOST_TEXT = 200_000;

const NAMED = new RegExp(`\\.(?:${DOCUMENT_ENDINGS.join('|')})(?![\\p{L}\\p{N}_])`, 'giu');
/** Where a name may begin in a line: after what stands around names, and where a path begins whatever stands before it. */
const BEGINS = /(?<=[\s"'`()[\]{}<>=:;,|&*，。、；：！？“”‘’「」『』（）《》【】])|(?=~[\\/]|\$\{?HOME|%USERPROFILE%|file:\/\/)|(?<![\w.~%})\\/-])(?=\/)|(?<![A-Za-z])(?=[A-Za-z]:[\\/])/gu;
const OWN = ['Desktop', 'Documents', 'Downloads'];

/** Every string in a call's arguments. */
function strings(value: unknown): string[] {
  if (typeof value === 'string') return [value];
  return typeof value === 'object' && value !== null ? Object.values(value).flatMap(strings) : [];
}

/** What may be a document's name in a text: up to its ending, from every place it may begin at, the longest first. */
function namesIn(text: string): string[] {
  const found = new Set<string>();
  for (const line of text.slice(-MOST_TEXT).split(/\r?\n/)) {
    for (const match of line.matchAll(NAMED)) {
      const end = match.index + match[0].length;
      const from = Math.max(0, end - LONGEST);
      const before = line.slice(from, end);
      for (const at of [0, ...[...before.matchAll(BEGINS)].map((begin) => begin.index)]) if (at < before.length - match[0].length) found.add(before.slice(at));
    }
  }
  return [...found];
}

function decoded(address: string): string {
  try {
    return decodeURIComponent(address);
  } catch {
    return address;
  }
}

/**
 * A path as a shell or a program's text writes it: a space with a stroke before it. On Windows each stroke may be there
 * twice, and a drive as Git's bash names it; a stroke before a sign is that bash's, or begins the name of a folder: both.
 */
export function readings(path: string, windows: boolean): string[] {
  if (!windows) return [path.replace(/\\(.)/g, '$1')];
  const plain = path.replace(/(?!^)\\\\/g, '\\').replace(/^\/([A-Za-z])(?=\/)/, '$1:');
  return [...new Set([plain, plain.replace(/\\(?=[\s'"`()[\]{}&;$!#*?<>|])/g, '')])];
}

/** The files a name may stand for: `own`: the person's folders the turn speaks of. */
function placesOf(name: string, own: readonly string[], { project, person }: Looking): string[] {
  let path = name.trim();
  if (path.startsWith('file://')) path = decoded(path.slice('file://'.length)).replace(/^\/(?=[A-Za-z]:)/, '');
  path = path.replace(/^(?:~|\$HOME|\$\{HOME\}|%USERPROFILE%)(?=[\\/])/, () => person);
  return readings(path, sep !== '/').flatMap((one) => {
    if (one === '' || one.includes('\0')) return [];
    if (isAbsolute(one)) return [normalize(one)];
    return [join(project, one), ...(OWN.some((folder) => one.startsWith(`${folder}/`) || one.startsWith(`${folder}\\`)) ? [join(person, one)] : []), ...(/[\\/]/.test(one) ? [] : own.map((folder) => join(person, folder, one)))];
  });
}

/** `lines`: the turn's. Absolute paths, those the agent said first. */
export async function madeIn(lines: readonly Line[], looking: Looking): Promise<string[]> {
  const done: string[] = [];
  const said: string[] = [];
  for (const line of lines) {
    if (line.kind === 'call') done.push(...strings(line.args));
    else if (line.kind === 'result' && line.text !== undefined) done.push(line.text);
    else if (line.kind === 'said' && line.who === 'agent') said.push(...(line.text === undefined ? [] : [line.text]), ...(line.parts ?? []).flatMap((part) => (part.type === 'text' ? [part.text] : [])));
  }
  const roots = [looking.project, ...(looking.folders ?? [])];
  const ofWork = (path: string): boolean => roots.some((root) => inside(path, root));
  const own = OWN.filter((folder) => [...said, ...done].some((text) => text.includes(folder)));
  const places = new Set<string>();
  /** The agent's own words count for any file they name; elsewhere a picture, a page, or a file in a folder for a while is a step on the way. */
  const look = (texts: readonly string[], counts: (path: string) => boolean): void => {
    for (const text of texts)
      for (const name of namesIn(text)) for (const path of placesOf(name, own, looking)) if (places.size < MOST_LOOKED && !inside(path, looking.home) && !basename(path).startsWith('.') && counts(path)) places.add(path);
  };
  look(said, () => true);
  look(done, (path) => !oftenPassing(path) && (ofWork(path) || !looking.temp.some((folder) => inside(path, folder))));

  const found = await Promise.all(
    [...places].map(async (path) => {
      // Whole numbers of any size: a file's own is longer on Windows than a plain number holds exactly, and two made one
      // after the other would be taken for one.
      const file = await stat(path, { bigint: true }).catch(() => undefined);
      // A copy may keep the time its first was changed; when it was made itself is the later of the two.
      if (file === undefined || !file.isFile() || Number(file.mtimeNs > file.birthtimeNs ? file.mtimeNs : file.birthtimeNs) / 1e6 < looking.since) return undefined;
      return { path, same: file.ino === 0n ? path : `${String(file.dev)}:${String(file.ino)}` };
    }),
  );
  const files = new Map<string, string>();
  for (const file of found) if (file !== undefined && !files.has(file.same)) files.set(file.same, file.path);
  const here = [...files.values()].filter(ofWork);
  const left = here.length === 0 ? new Set<string>() : await looking.leftOut(here);
  return [...files.values()].filter((path) => !here.includes(path) || left.has(path)).slice(0, MOST);
}
