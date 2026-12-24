/**
 * What a release says of itself: its version, its notes in both languages, and each file with
 * its size and SHA-256, signed with ed25519. The signature is over the text as it stands, kept as a string in the
 * file, so nobody has to agree on how JSON is written. The public key is in the app; the private one is only the
 * person's who releases. `scripts/release.mjs` signs with the same code that reads it here.
 */

import { createPrivateKey, createPublicKey, generateKeyPairSync, sign, verify } from 'node:crypto';

export type Channel = 'stable' | 'preview';

export interface UpdateFile {
  /** Its name in the release: a name, never a path. */
  readonly name: string;
  readonly size: number;
  readonly sha256: string;
}

export interface Manifest {
  readonly version: string;
  readonly channel: Channel;
  /** The day it was made (`2026-12-23`). */
  readonly date: string;
  readonly notes: { readonly zh: string; readonly en: string };
  /** By system and processor (`darwin-arm64`); a deb has its own name, being opened by hand. */
  readonly files: Readonly<Record<string, UpdateFile>>;
}

/** What went wrong, so the window can say it in the person's language. */
export type Trouble = 'network' | 'signature' | 'damaged' | 'space' | 'install';
export class UpdateTrouble extends Error {
  readonly trouble: Trouble;
  constructor(trouble: Trouble, message: string) {
    super(message);
    this.trouble = trouble;
  }
}

const VERSION = /^(\d+)\.(\d+)\.(\d+)(?:-([0-9A-Za-z-]+(?:\.[0-9A-Za-z-]+)*))?$/;
export const isVersion = (text: unknown): text is string => typeof text === 'string' && VERSION.test(text);

/** Whether `one` comes after `other`: by number, a preview (`1.0.0-preview.2`) before the version it leads to. */
export function newer(one: string, other: string): boolean {
  const [a, b] = [VERSION.exec(one), VERSION.exec(other)];
  if (a === null || b === null) return false;
  for (const at of [1, 2, 3]) if (a[at] !== b[at]) return Number(a[at]) > Number(b[at]);
  if (a[4] === undefined || b[4] === undefined) return a[4] === undefined && b[4] !== undefined;
  const [mine, theirs] = [a[4].split('.'), b[4].split('.')];
  for (let at = 0; at < Math.max(mine.length, theirs.length); at += 1) {
    const [x, y] = [mine[at], theirs[at]];
    if (x === undefined || y === undefined) return y === undefined;
    if (x === y) continue;
    const [m, n] = [/^\d+$/.test(x), /^\d+$/.test(y)];
    if (m && n) return Number(x) > Number(y);
    // A number comes before a word.
    return m === n ? x > y : n;
  }
  return false;
}

const text = (value: unknown): value is string => typeof value === 'string';

function manifestFrom(value: unknown): Manifest {
  const wrong = (what: string): never => {
    throw new UpdateTrouble('signature', `latest.json: ${what}`);
  };
  const said = value as Partial<Manifest> | null;
  if (typeof said !== 'object' || said === null) return wrong('not an object');
  if (!isVersion(said.version)) return wrong('no version');
  if (said.channel !== 'stable' && said.channel !== 'preview') return wrong('no channel');
  if (!text(said.notes?.zh) || !text(said.notes.en)) return wrong('no notes');
  if (typeof said.files !== 'object' || said.files === null) return wrong('no files');
  for (const [where, file] of Object.entries(said.files)) {
    // A name with a folder in it could be written anywhere.
    if (!text(file.name) || !/^[\w][\w.+-]*$/.test(file.name)) return wrong(`${where}: not a file name`);
    if (!Number.isSafeInteger(file.size) || file.size <= 0) return wrong(`${where}: no size`);
    if (!text(file.sha256) || !/^[0-9a-f]{64}$/.test(file.sha256)) return wrong(`${where}: no SHA-256`);
  }
  return { version: said.version, channel: said.channel, date: text(said.date) ? said.date : '', notes: { zh: said.notes.zh, en: said.notes.en }, files: said.files };
}

/** The keys as they are kept: the public one short enough for a constant, the private one a PEM file. */
export function makeKeys(): { readonly publicKey: string; readonly privateKey: string } {
  const pair = generateKeyPairSync('ed25519');
  return { publicKey: pair.publicKey.export({ type: 'spki', format: 'der' }).toString('base64'), privateKey: pair.privateKey.export({ type: 'pkcs8', format: 'pem' }).toString() };
}
/** The public key that goes with a private one, for checking that the app carries it. */
export const publicOf = (privateKey: string): string => createPublicKey(createPrivateKey(privateKey)).export({ type: 'spki', format: 'der' }).toString('base64');

export function signed(manifest: Manifest, privateKey: string): string {
  const said = JSON.stringify(manifestFrom(manifest));
  return `${JSON.stringify({ signed: said, signature: sign(null, Buffer.from(said), createPrivateKey(privateKey)).toString('base64') }, null, 2)}\n`;
}

/** Reads a release's word, or throws: nothing in it is looked at before the signature holds. */
export function readManifest(content: string, publicKey: string): Manifest {
  let said: { signed?: unknown; signature?: unknown };
  try {
    said = JSON.parse(content) as typeof said;
  } catch {
    // A page of a proxy or a sign-in, not the file.
    throw new UpdateTrouble('network', 'latest.json is not JSON');
  }
  if (!text(said?.signed) || !text(said.signature)) throw new UpdateTrouble('signature', 'latest.json is not signed');
  let holds = false;
  try {
    holds = verify(null, Buffer.from(said.signed), createPublicKey({ key: Buffer.from(publicKey, 'base64'), format: 'der', type: 'spki' }), Buffer.from(said.signature, 'base64'));
  } catch {
    // Not a key, or not a signature: it does not hold.
  }
  if (!holds) throw new UpdateTrouble('signature', 'the signature of latest.json does not match');
  return manifestFrom(JSON.parse(said.signed));
}
