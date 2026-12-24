/**
 * Makes the catalogue that comes with the program anew (`shipped.ts`): `node model/ship-catalog.ts [api.json]`, before
 * a release. Pulls the public one, or reads the file given, keeps what the program reads of it, and says what changed.
 * Its licence (`catalog.licence.txt`) goes with it into every package (`surfaces/desktop/licences.mjs`).
 */

import { readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { brotliCompressSync, constants } from 'node:zlib';

import { CATALOG_URL, readCatalog, trimCatalog } from './catalog.ts';
import { shippedCatalog, type KeptCatalog } from './shipped.ts';

const file = process.argv[2];
const pulled = async (): Promise<unknown> => {
  const answer = await fetch(CATALOG_URL, { signal: AbortSignal.timeout(60_000) });
  if (!answer.ok) throw new Error(`${CATALOG_URL} answered ${String(answer.status)}`);
  return answer.json();
};
const whole: unknown = file === undefined ? await pulled() : JSON.parse(readFileSync(file, 'utf8'));
const catalog = trimCatalog(whole);
const [had, has] = [readCatalog(shippedCatalog()?.catalog), readCatalog(catalog)];
// Half of it gone is a fault of the source or of the reading, not news.
if (has.length < Math.max(100, had.length / 2)) throw new Error(`only ${String(has.length)} services could be read; there were ${String(had.length)}`);

const plain = JSON.stringify({ at: new Date().toISOString(), catalog } satisfies KeptCatalog);
const packed = brotliCompressSync(plain, { params: { [constants.BROTLI_PARAM_QUALITY]: 11, [constants.BROTLI_PARAM_LGWIN]: 24, [constants.BROTLI_PARAM_SIZE_HINT]: Buffer.byteLength(plain) } });
writeFileSync(fileURLToPath(new URL('./catalog.json.br', import.meta.url)), packed);
const models = (services: typeof has): number => services.reduce((sum, one) => sum + one.models.length, 0);
console.log(`${String(has.length)} services (${String(had.length)} before), ${String(models(has))} models (${String(models(had))} before); ${String(Math.round(plain.length / 1024))} KB, packed ${String(Math.round(packed.length / 1024))} KB`);
