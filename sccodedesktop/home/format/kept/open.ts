/** Homes as released versions left them, and what those versions answered (`make.mjs`), for tests. Nothing in the product uses it. */

import { createHash } from 'node:crypto';
import { chmodSync, mkdirSync, readdirSync, readFileSync, utimesSync, writeFileSync } from 'node:fs';
import { hostname } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = fileURLToPath(new URL('.', import.meta.url));
export const VERSIONS: readonly string[] = readdirSync(HERE, { withFileTypes: true }).flatMap((one) => (one.isDirectory() ? [one.name] : [])).toSorted();

interface Asked {
  readonly kind: string;
  readonly with?: Readonly<Record<string, unknown>>;
  readonly answer: Readonly<Record<string, unknown>>;
}
export interface Answered {
  /** While it was at work, just before it was ended. */
  readonly working: readonly Asked[];
  /** Once it was started again, and when that was: what was due next, and how long ago things were, is by this. */
  readonly asked: readonly Asked[];
  readonly now: string;
  /** One of each kind of thing it told. */
  readonly told: readonly (Readonly<Record<string, unknown>> & { readonly notice: string })[];
}

interface File {
  /** When it was changed, as milliseconds. A name that ends in a slash is a folder with nothing in it. */
  readonly at: number;
  readonly text?: string;
  readonly bytes?: string;
  readonly runs?: true;
}

/** The files named by where a project is, as 1.0.0 to 1.0.2 name them. */
const filled = (text: string, root: string): string => text.replace(/\{(shop|docs)\}/g, (_, project: string) => createHash('sha256').update(join(root, project)).digest('hex').slice(0, 8)).replaceAll('{host}', hostname());
/** The folder's name put in. In JSON a path is as this system writes it. */
const placed = (text: string, root: string, json: boolean): string =>
  filled(text, root).replace(/\{root\}((?:\/[\w.-]+)*)/g, (_, rest: string) => (json ? JSON.stringify(join(root, rest)).slice(1, -1) : `${root}${rest}`.replaceAll('\\', '/')));

/** What a version answered, of a home that is at `root`. */
export const answersOf = (version: string, root: string): Answered => JSON.parse(placed(readFileSync(join(HERE, version, 'answers.json'), 'utf8'), root, true)) as Answered;

/** Its home, and the two projects worked on, put into an empty folder. */
export function layOut(version: string, root: string): { readonly home: string; readonly shop: string } {
  const all = { home: join(root, 'home'), shop: join(root, 'shop') };
  for (const [name, { at, text, bytes, runs }] of Object.entries(JSON.parse(readFileSync(join(HERE, version, 'home.json'), 'utf8')) as Record<string, File>)) {
    const path = join(root, filled(name, root));
    mkdirSync(name.endsWith('/') ? path : dirname(path), { recursive: true });
    if (name.endsWith('/')) continue;
    writeFileSync(path, text === undefined ? Buffer.from(bytes ?? '', 'base64') : placed(text, root, /\.jsonl?$|\.lock$/.test(name)));
    if (runs === true) chmodSync(path, 0o755);
    utimesSync(path, at / 1000, at / 1000);
  }
  return all;
}
