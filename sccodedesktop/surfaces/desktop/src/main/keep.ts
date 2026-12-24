/** A small file of the window's own, written whole or not at all: beside it first, then in its place. A computer that stops in the middle leaves the one before. */

import { closeSync, fsyncSync, openSync, rmSync, writeFileSync } from 'node:fs';

import { renameOver } from '@sccode/session/over';

export function keepFile(path: string, text: string): void {
  const aside = `${path}.new`;
  try {
    const file = openSync(aside, 'w', 0o600);
    try {
      writeFileSync(file, text);
      fsyncSync(file);
    } finally {
      closeSync(file);
    }
    renameOver(aside, path);
  } catch (error) {
    rmSync(aside, { force: true });
    throw error;
  }
}
