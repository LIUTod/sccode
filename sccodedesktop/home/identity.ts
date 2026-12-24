/** Who the program says it is, to every service it asks something of: the model services, the ones the person connected, a site. */

import { readFileSync } from 'node:fs';

/**
 * The app's version, written in one place: its package. The names of the packages, the updates, the release's tag and
 * notes and the page about the app are made from it too. A packed program has it put in (`surfaces/desktop/scripts/host.mjs`).
 */
export const VERSION = (JSON.parse(readFileSync(new URL('../surfaces/desktop/package.json', import.meta.url), 'utf8')) as { readonly version: string }).version;
export const AGENT = `sccode/v${VERSION}`;
