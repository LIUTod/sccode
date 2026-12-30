/**
 * Files between this computer and a project on a server, one at a time. The hands that read and write are there, while
 * Python, the browser and what the person hands over are here: a table there is brought for a program here, a picture
 * made here is put into the project. The lock judges both ends, and what is put there is kept for an undo like any
 * other file the hands wrote.
 */

import { extname } from 'node:path';

import type { Hand, HandResult } from '@sccode/kernel';

import type { Disk } from '../files.ts';
import { toGate } from '../gate.ts';
import { keep, type Kept } from '../keep.ts';
import type { Lock } from '../lock/lock.ts';
import { FarError } from './sftp.ts';

export interface CarryingSetup {
  readonly lock: Lock;
  /** The server's name. */
  readonly on: string;
  /** The project's files, on the server; and those of this computer. */
  readonly disk: Disk;
  readonly own: Disk;
  /** The session's `files/`. */
  readonly files: string;
  /** The time the code this is asked from was given stands still until it is done. */
  readonly still?: <T>(answer: Promise<T>) => Promise<T>;
}

/** One is held whole on its way. */
const CARRIED = 256 * 1024 * 1024;

export function carryingHands({ lock, on, disk, own, files, still = (answer) => answer }: CarryingSetup): readonly Hand[] {
  const no = (text: string): HandResult => ({ ok: false, text });
  const bytesOf = (count: number): string => `${count.toLocaleString('en-US')} bytes`;
  const reaching = async (not: string, work: () => Promise<HandResult>): Promise<HandResult> => {
    try {
      return await still(work());
    } catch (error) {
      if (!(error instanceof FarError)) throw error;
      return no(`${not}: ${error.message}.`);
    }
  };
  return [
    {
      name: 'project.get',
      description: `Copy a file from ${on} to this computer, for Python, browser.upload or another program here. The path it has here comes back; what is done to the copy does not reach the project.`,
      parameters: {
        type: 'object',
        properties: { path: { type: 'string', description: `The file on ${on}, relative to the project or absolute.` } },
        required: ['path'],
        additionalProperties: false,
      },
      concurrent: true,
      async run(raw, ctx) {
        const { path: asked } = raw as { readonly path?: unknown };
        if (typeof asked !== 'string' || asked === '') return no('Not copied: give the path of a file.');
        return reaching('Not copied', async () => {
          const path = await disk.at(asked);
          const decision = await lock.check({ kind: 'read', path }, ctx.signal);
          await ctx.gate(toGate(decision));
          if (!decision.allow) return no(`Not copied. ${decision.note ?? 'The lock said no.'}`);
          const found = await disk.open(path, CARRIED);
          if (found.kind !== 'file') return no(`Not copied: ${found.kind === 'missing' ? `there is no file ${disk.named(path)}` : found.why}.`);
          if (ctx.signal.aborted) return no('Not copied: stopped.');
          const kept = keep(files, found.bytes, /^\.\w{1,12}$/.test(extname(path)) ? extname(path) : '');
          return { ok: true, text: `Copied ${disk.named(path)} (${bytesOf(found.bytes.length)}): ${kept.absolute}` };
        });
      },
    },
    {
      name: 'project.put',
      description: `Copy a file of this computer into the project on ${on}: one the person gave, one Python made, one the browser saved. An undo takes it back.`,
      parameters: {
        type: 'object',
        properties: {
          from: { type: 'string', description: 'The file on this computer, by its whole path.' },
          path: { type: 'string', description: `Where it goes on ${on}, relative to the project or absolute, with the name it gets.` },
          replace: { type: 'boolean', description: 'Put it in the place of a file that is there already.' },
        },
        required: ['from', 'path'],
        additionalProperties: false,
      },
      concurrent: false,
      async run(raw, ctx) {
        const { from, path: to, replace } = raw as { readonly from?: unknown; readonly path?: unknown; readonly replace?: unknown };
        if (typeof from !== 'string' || from === '' || typeof to !== 'string' || to === '') return no('Not copied: give the file here (from) and where it goes (path).');
        return reaching('Not copied', async () => {
          const source = await own.at(from);
          const reads = await lock.check({ kind: 'read', path: source }, ctx.signal);
          if (!reads.allow) {
            await ctx.gate(toGate(reads));
            return no(`Not copied. ${reads.note ?? 'The lock said no.'}`);
          }
          const given = await own.open(source, CARRIED);
          if (given.kind !== 'file') return no(`Not copied: ${given.kind === 'missing' ? `there is no file ${source} on this computer` : given.why}.`);
          const path = await disk.at(to);
          const named = disk.named(path);
          const writes = await lock.check({ kind: 'write', path }, ctx.signal);
          await ctx.gate(toGate(writes));
          if (!writes.allow) return no(`Not copied. ${writes.note ?? 'The lock said no.'}`);
          const old = await disk.open(path, CARRIED);
          if (old.kind === 'refused') return no(`Not copied: ${named}: ${old.why}.`);
          if (old.kind === 'file' && replace !== true) return no(`Not copied: ${named} exists (${bytesOf(old.bytes.length)}, last changed ${old.changed.toISOString()}). replace puts this one in its place.`);
          if (ctx.signal.aborted) return no('Not copied: stopped.');
          // Kept before it is touched, as every file the hands change is.
          let before: Kept | undefined;
          let after: Kept;
          try {
            before = old.kind === 'file' ? keep(files, old.bytes) : undefined;
            after = keep(files, given.bytes);
          } catch (error) {
            return no(`Not copied: it could not be kept for an undo: ${error instanceof Error ? error.message : String(error)}.`);
          }
          const refused = await disk.replace(path, given.bytes, old.kind === 'file' ? old : undefined, writes);
          if (refused !== undefined) return no(`Not copied: ${named}: ${refused}.`);
          return { ok: true, text: `Copied to ${named} (${bytesOf(given.bytes.length)}).`, changed: [{ path, ...(before === undefined ? {} : { before: before.path }), after: after.path }] };
        });
      },
    },
  ];
}
