/**
 * The files of a project on a server, for the hands that read and change them (`files.ts`): the same hands as for one of
 * this computer, with the server's disk under them. A path there is known here by the one that stands for it
 * (`home/store/far.ts`); the model is told, and gives, the path there.
 *
 * What sccode itself keeps for the session (an output too long to show, a picture, a skill) and what the person handed
 * over from this computer stay on its disk, and are read from there by their own paths.
 */

import { randomBytes } from 'node:crypto';
import { posix, resolve } from 'node:path';

import { standsFor, thereOf, type FarPlace } from '@sccode/home/store';

import type { Opened } from '../disk.ts';
import type { Disk } from '../files.ts';
import type { Lookup } from '../lock/danger.ts';
import type { FarMachine } from './machine.ts';
import { FarError, type Sftp } from './sftp.ts';

/** What the lock reads of a file at most: a list of packages. */
const TEXT = 4 * 1024 * 1024;

const NOT_A_FILE: Readonly<Record<'folder' | 'link' | 'pipe' | 'socket' | 'device', string>> = {
  folder: 'it is a folder, not a file',
  link: 'it is a link that leads nowhere',
  pipe: 'it is not a regular file but a pipe',
  socket: 'it is not a regular file but a socket',
  device: 'it is not a regular file but a device',
};

/** Where a path of the model's is there. */
export async function pathThere(machine: FarMachine, folder: string, path: string): Promise<string> {
  const its = path === '~' || path.startsWith('~/') ? `${(await machine.account()).home}${path.slice(1)}` : path;
  return posix.resolve(folder, its);
}

/** How the lock looks up what a command there names. A server that does not answer knows of nothing: what goes is then taken to be there, and the person asked. */
export function farLookup(machine: FarMachine, place: Pick<FarPlace, 'root' | 'folder'>): Lookup {
  const answer = <T>(work: (files: Sftp) => Promise<T>, without: T): Promise<T> => machine.files(work, true).catch(() => without);
  return {
    path: posix,
    inside: (path, folder) => path === folder || path.startsWith(folder.endsWith('/') ? folder : `${folder}/`),
    real: (path) => answer((files) => files.real(path), path),
    kind: (path) => answer(async (files) => ((its) => (its === undefined ? undefined : its.kind === 'folder' ? 'folder' : 'file'))(await files.look(path, true)), 'file' as 'folder' | 'file' | undefined),
    isFolder: (path) => answer(async (files) => (await files.look(path))?.kind === 'folder', true),
    names: (folder) => answer(async (files): Promise<readonly string[] | undefined> => (await files.entries(folder)).map(({ name }) => name), undefined),
    text: (path) =>
      answer(async (files) => {
        const read = await files.read(path, TEXT);
        return 'bytes' in read ? read.bytes.toString('utf8') : undefined;
      }, undefined),
    known: (path) => standsFor(place, path),
  };
}

/** `own`: this computer's disk; `isHere`: a path of this computer's that the model was told of; `folder`: what relative paths are relative to there. */
export function farDisk(machine: FarMachine, place: Pick<FarPlace, 'root' | 'folder'>, own: Disk, isHere: (path: string) => boolean, folder = place.folder): Disk {
  const there = (path: string): string | undefined => thereOf(place, path);
  return {
    async at(path) {
      const given = there(resolve(path)) ?? path;
      if (given === path && isHere(path)) return own.at(path);
      const its = await pathThere(machine, folder, given);
      return standsFor(place, await machine.files((files) => files.real(its), true));
    },
    named: (path) => there(path) ?? own.named(path),
    async entries(path) {
      const its = there(path);
      if (its === undefined) return own.entries(path);
      return machine.files(async (files) => {
        const stat = await files.look(its);
        if (stat?.kind !== 'folder') return stat === undefined ? undefined : 'file';
        return (await files.entries(its)).map(({ name, stat: { kind } }) => (kind === 'folder' ? `${name}/` : name));
      }, true);
    },
    async open(path, limit): Promise<Opened> {
      const its = there(path);
      if (its === undefined) return own.open(path, limit);
      return machine.files(async (files): Promise<Opened> => {
        try {
          const read = await files.read(its, limit);
          if ('tooBig' in read) return { kind: 'refused', why: `it is ${String(read.tooBig)} bytes, more than this hand reads (${String(limit)})` };
          if ('not' in read) return { kind: 'refused', why: read.not === 'file' ? 'it changed while it was being read' : NOT_A_FILE[read.not] };
          return { kind: 'file', bytes: read.bytes, mode: read.stat.mode, changed: read.stat.changed };
        } catch (error) {
          if (!(error instanceof FarError) || error.why === 'gone') throw error;
          return error.why === 'missing' ? { kind: 'missing' } : { kind: 'refused', why: error.message };
        }
      }, true);
    },
    async replace(path, contents, old, decision) {
      const its = there(path);
      if (its === undefined) return own.replace(path, contents, old, decision);
      try {
        await machine.files((files) => files.replace(its, contents, `.sccode-${randomBytes(6).toString('hex')}`));
        return undefined;
      } catch (error) {
        if (!(error instanceof FarError)) throw error;
        const failed = error.why === 'gone' ? `the connection to ${machine.name} broke meanwhile (${error.message}); whether it is there now is not known` : error.message;
        return error.left === undefined ? failed : `${failed}; a temporary file of it may be left there: ${error.left}`;
      }
    },
  };
}
