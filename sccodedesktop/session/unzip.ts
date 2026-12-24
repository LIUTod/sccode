/**
 * Reads a zip whole (a skill is a small one: `.skill`, `.zip`), with nothing but the platform. From the list at its
 * end, as every reader does, not from the parts in front, which may say something else. An archive comes from
 * outside: a path that leads out of it, a link, and anything past the limit are refused, and nothing is written here.
 */

import { inflateRawSync } from 'node:zlib';

export interface Unzipped {
  /** With `/` between folders, inside the archive. */
  readonly path: string;
  readonly data: Buffer;
  /** Marked as a program where it was made. */
  readonly runs: boolean;
}

/** Why an archive is not taken. */
export class BadArchive extends Error {
  readonly kind: 'not-archive' | 'unsafe' | 'too-big';
  constructor(kind: 'not-archive' | 'unsafe' | 'too-big', message: string) {
    super(message);
    this.kind = kind;
  }
}

const utf8 = new TextDecoder('utf-8', { fatal: true });
/** A name's bytes: UTF-8 when marked so or when they are; otherwise as Chinese Windows wrote them. */
function nameOf(bytes: Buffer): string {
  try {
    return utf8.decode(bytes);
  } catch {
    return new TextDecoder('gb18030').decode(bytes);
  }
}

export function unzip(bytes: Buffer, limit: { readonly files: number; readonly bytes: number }): Unzipped[] {
  const not = (): never => {
    throw new BadArchive('not-archive', 'it is not a zip archive, or not a whole one');
  };
  let end = -1;
  for (let at = bytes.length - 22; at >= 0 && at >= bytes.length - 22 - 65_535; at -= 1) {
    if (bytes.readUInt32LE(at) === 0x06054b50) {
      end = at;
      break;
    }
  }
  if (end === -1) return not();
  const count = bytes.readUInt16LE(end + 10);
  let at = bytes.readUInt32LE(end + 16);
  // Sizes past 4 GB are written elsewhere: far more than a skill.
  if (count === 0xffff || at === 0xffffffff) throw new BadArchive('too-big', `it holds more than ${String(limit.files)} files`);
  const found: Unzipped[] = [];
  let total = 0;
  try {
    for (let n = 0; n < count; n += 1) {
      if (bytes.readUInt32LE(at) !== 0x02014b50) return not();
      const flags = bytes.readUInt16LE(at + 8);
      const method = bytes.readUInt16LE(at + 10);
      const packed = bytes.readUInt32LE(at + 20);
      const size = bytes.readUInt32LE(at + 24);
      const [nameLength, extraLength, commentLength] = [bytes.readUInt16LE(at + 28), bytes.readUInt16LE(at + 30), bytes.readUInt16LE(at + 32)];
      const mode = bytes.readUInt32LE(at + 38) >>> 16;
      const start = bytes.readUInt32LE(at + 42);
      const path = nameOf(bytes.subarray(at + 46, at + 46 + nameLength)).replaceAll('\\', '/');
      at += 46 + nameLength + extraLength + commentLength;
      if (path.startsWith('/') || /^[A-Za-z]:/.test(path) || path.split('/').includes('..') || path.includes('\0')) throw new BadArchive('unsafe', `it holds a path that leads outside it (${path})`);
      if (path.endsWith('/') || path.startsWith('__MACOSX/') || path.endsWith('.DS_Store')) continue;
      if ((mode & 0o170000) === 0o120000) throw new BadArchive('unsafe', `it holds a link (${path})`);
      if ((flags & 1) !== 0) throw new BadArchive('not-archive', 'it is locked with a password');
      if (found.length >= limit.files) throw new BadArchive('too-big', `it holds more than ${String(limit.files)} file${limit.files === 1 ? '' : 's'}`);
      total += size;
      if (total > limit.bytes) throw new BadArchive('too-big', `it holds more than ${String(Math.round(limit.bytes / 1_048_576))} MB`);
      const from = start + 30 + bytes.readUInt16LE(start + 26) + bytes.readUInt16LE(start + 28);
      const body = bytes.subarray(from, from + packed);
      if (body.length !== packed || (method !== 0 && method !== 8)) return not();
      // Held to the size it says: one that unpacks to more is not what its list claims.
      const data = method === 0 ? Buffer.from(body) : inflateRawSync(body, { maxOutputLength: Math.max(1, size) });
      if (data.length !== size) return not();
      found.push({ path, data, runs: (mode & 0o111) !== 0 && (mode & 0o170000) !== 0 });
    }
  } catch (error) {
    if (error instanceof BadArchive) throw error;
    return not();
  }
  return found;
}
