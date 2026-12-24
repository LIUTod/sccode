/**
 * The certificates this computer trusts beyond those Node was built with. A company's network, and proxy software that
 * reads what passes, sign with a root of their own; people add it to the system's trust, or name it in
 * NODE_EXTRA_CA_CERTS. Node asks the system only when told to, and a packed app does not read the variable (the fuse
 * that stops it also keeps NODE_OPTIONS out).
 *
 * They are read when a certificate is first not trusted, not at start: most people have none, and how long a full
 * keychain takes is not known. The request is then made once more; the first ended before anything of it was sent. The
 * system's store is read by a process of its own: reading holds the thread it runs on, and one process reads the store
 * only once, so a certificate the person has just added would not be seen until the next start.
 */

import { execFile } from 'node:child_process';
import { X509Certificate } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import * as tls from 'node:tls';

type Fetch = typeof globalThis.fetch;
type Env = Readonly<Record<string, string | undefined>>;

export interface Trusting {
  /** The person's environment as their own terminal has it: an app opened from the Dock or the Start menu does not. */
  readonly environment?: () => Promise<Env>;
  /** What the system trusts now; nothing when it could not be read. */
  readonly system?: () => Promise<readonly string[] | undefined>;
  /** Told, for the log, how many are trusted from now on. */
  readonly said?: (line: string) => void;
}

/**
 * That nobody known signed it: also with one of the same name known, whose key is another (a root made anew). One that has expired, or
 * is for another name, stays so whatever is trusted.
 */
const UNKNOWN: ReadonlySet<unknown> = new Set(['UNABLE_TO_GET_ISSUER_CERT', 'UNABLE_TO_GET_ISSUER_CERT_LOCALLY', 'UNABLE_TO_VERIFY_LEAF_SIGNATURE', 'SELF_SIGNED_CERT_IN_CHAIN', 'DEPTH_ZERO_SELF_SIGNED_CERT', 'CERT_SIGNATURE_FAILURE', 'CERT_UNTRUSTED']);

export function issuerUnknown(error: unknown, deep = 0): boolean {
  if (typeof error !== 'object' || error === null || deep > 5) return false;
  const { code, cause, errors } = error as { code?: unknown; cause?: unknown; errors?: unknown };
  return UNKNOWN.has(code) || issuerUnknown(cause, deep + 1) || (Array.isArray(errors) && errors.some((one) => issuerUnknown(one, deep + 1)));
}

const READ = "process.stdout.write(JSON.stringify(require('node:tls').getCACertificates('system')))";
const READ_MS = 10_000;

/** What the system trusts now: the keychain on macOS, the certificate store on Windows, the files of OpenSSL on Linux. */
export async function systemStore(): Promise<readonly string[] | undefined> {
  const read = new Promise<string>((done, fail) => {
    execFile(process.execPath, ['-e', READ], { env: { ...process.env, ELECTRON_RUN_AS_NODE: '1', NODE_OPTIONS: '' }, timeout: READ_MS, maxBuffer: 64 * 1024 * 1024, windowsHide: true }, (error, out) => (error === null ? done(out) : fail(error)));
  });
  return read.then((out) => JSON.parse(out) as string[]).catch(() => undefined);
}

const CERTIFICATE = /-----BEGIN CERTIFICATE-----[\s\S]+?-----END CERTIFICATE-----/g;
/** Those of a file that has many, with words between them; none of one that cannot be read, as Node itself does. */
const inFile = async (path: string | undefined): Promise<readonly string[]> => (path === undefined || path.trim() === '' ? [] : ((await readFile(path, 'utf8').catch(() => '')).match(CERTIFICATE) ?? []));

/** One that cannot be read would have Node refuse the whole list. */
const whole = (certificate: string): boolean => {
  try {
    return new X509Certificate(certificate).raw.length > 0;
  } catch {
    return false;
  }
};

/** `fetch`, which learns what this computer trusts when it meets a certificate it does not know. */
export function trusting(fetch: Fetch, { environment = async () => ({}), system = systemStore, said = () => undefined }: Trusting = {}): Fetch {
  const builtIn = tls.getCACertificates('default');
  let own: ReadonlySet<string> = new Set();
  let ofSystem: readonly string[] = [];
  /** Raised when they are others than before: one added, or one taken out. */
  let round = 0;
  let reading: Promise<void> | undefined;
  const read = async (): Promise<void> => {
    const theirs = await environment().catch((): Env => ({}));
    const files = new Set([process.env['NODE_EXTRA_CA_CERTS'], theirs['NODE_EXTRA_CA_CERTS']]);
    const [store, ...named] = await Promise.all([system().catch(() => undefined), ...[...files].map(inFile)]);
    ofSystem = store ?? ofSystem;
    const found = [...ofSystem, ...named.flat()] as readonly string[];
    const now = new Set(found.map((one) => one.trim()).filter((one) => !builtIn.includes(one) && whole(one)));
    if (now.size === own.size && [...now].every((one) => own.has(one))) return;
    tls.setDefaultCACertificates([...builtIn, ...now]);
    own = now;
    round += 1;
    said(`trusting ${String(now.size)} certificate${now.size === 1 ? '' : 's'} of this computer’s own`);
  };
  return async (input, init) => {
    const before = round;
    try {
      return await fetch(input, init);
    } catch (error) {
      if (!issuerUnknown(error)) throw error;
      // Another request may have brought them while this one was on its way.
      if (before === round) await (reading ??= read().finally(() => (reading = undefined)));
      const once = (input instanceof Request && input.body !== null) || init?.body instanceof ReadableStream;
      if (before === round || once) throw error;
      return fetch(input, init);
    }
  };
}

/** From here on every `fetch` of this process does so. Called once, first thing. */
export function useOwnCertificates(setup: Trusting = {}): void {
  // Node before 24.5 cannot be told.
  if (typeof tls.setDefaultCACertificates === 'function') globalThis.fetch = trusting(globalThis.fetch, setup);
}
