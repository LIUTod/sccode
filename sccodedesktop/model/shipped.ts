/**
 * The model catalogue that comes with the program, so that the first step has it without a network: as it was when
 * this version was made (`ship-catalog.ts`), trimmed and packed. It is read when it is asked for, and not before.
 */

import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { brotliDecompressSync } from 'node:zlib';

/** A catalogue in its own shape (`readCatalog` reads it), and when it was pulled. */
export interface KeptCatalog {
  readonly at: string;
  readonly catalog: unknown;
}

export function shippedCatalog(): KeptCatalog | undefined {
  try {
    return JSON.parse(brotliDecompressSync(readFileSync(fileURLToPath(new URL('./catalog.json.br', import.meta.url)))).toString('utf8')) as KeptCatalog;
  } catch {
    // Not there, or not whole: as before there was one, it is pulled when it is wanted.
    return undefined;
  }
}
