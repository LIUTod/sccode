/**
 * The public model catalogue (`model/catalog.ts`) as this computer has it: the one pulled last, kept in `derived/`, or
 * the one that came with the program (`model/shipped.ts`). Either is read when something is first asked of it, once for
 * the whole program; so the list of services is there at once, on a first day without a network too, and the face asks
 * for a newer one behind it.
 */

import { mkdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

import type { Home } from '@sccode/home/store';
import { readCatalog, shippedCatalog, trimCatalog, type CatalogProvider, type KeptCatalog } from '@sccode/model';

export interface Catalogue {
  /** When it was pulled. */
  readonly at: string;
  readonly providers: readonly CatalogProvider[];
}

/** One pulled within a day is as good as a new one. */
export const CATALOGUE_FRESH_MS = 86_400_000;

export const catalogueFile = (home: Home): string => join(home.derived, 'model-catalog.json');

let kept: { readonly file: string; readonly mark: string; readonly catalogue: Catalogue | undefined } | undefined;
/** The one pulled last; read again when another took its place. */
export function keptCatalogue(home: Home): Catalogue | undefined {
  const file = catalogueFile(home);
  const found = statSync(file, { throwIfNoEntry: false });
  if (found === undefined) return undefined;
  const mark = `${String(found.size)} ${String(found.mtimeMs)}`;
  if (kept?.file !== file || kept.mark !== mark) {
    let catalogue: Catalogue | undefined;
    try {
      const { at, catalog } = JSON.parse(readFileSync(file, 'utf8')) as KeptCatalog;
      catalogue = { at, providers: readCatalog(catalog) };
    } catch {
      // Not whole: as if there were none.
    }
    kept = { file, mark, catalogue };
  }
  return kept.catalogue;
}

let shipped: Catalogue | null | undefined;
/** The one that came with this version of the program. */
export function ownCatalogue(): Catalogue | undefined {
  if (shipped === undefined) {
    const own = shippedCatalog();
    shipped = own === undefined ? null : { at: own.at, providers: readCatalog(own.catalog) };
  }
  return shipped ?? undefined;
}
/** Whether that one was read yet. */
export const ownRead = (): boolean => shipped !== undefined;

/** The best there is without the network: the one pulled within a day, else the newer of the two. */
export function catalogueOf(home: Home, now: Date = new Date()): Catalogue | undefined {
  const pulled = keptCatalogue(home);
  if (pulled !== undefined && now.getTime() - Date.parse(pulled.at) < CATALOGUE_FRESH_MS) return pulled;
  const own = ownCatalogue();
  return pulled === undefined || (own !== undefined && own.at > pulled.at) ? own : pulled;
}

/** Keeps one just pulled in place of the one there was; what holds no service is not a catalogue, and is refused. */
export function keepCatalogue(home: Home, pulled: unknown, now: Date = new Date()): Catalogue {
  const catalog = trimCatalog(pulled);
  const providers = readCatalog(catalog);
  if (providers.length === 0) throw new Error('what came from its address is not a catalogue');
  const at = now.toISOString();
  mkdirSync(home.derived, { recursive: true });
  writeFileSync(catalogueFile(home), JSON.stringify({ at, catalog } satisfies KeptCatalog));
  return { at, providers };
}
