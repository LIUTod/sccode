/**
 * Pages of a session whose project lies on a server: `localhost` is that server, in its browser and in what it reads
 * of the web, as it is for its commands. The browser keeps the sign-ins of such pages apart, for each server its own:
 * what serves `localhost:3000` there is another site than what serves it here.
 */

import { createHash } from 'node:crypto';
import { join } from 'node:path';

import { fetchThere, openPassage, type Passage, type Ports } from '@sccode/hands';
import type { Environment } from '@sccode/hands/shell';
import type { FarServer, Home } from '@sccode/home/store';

import { proxyFor } from './systemproxy.ts';

export interface FarPages {
  /** The browser's own folder for that server. */
  readonly profile: string;
  readonly through: () => Promise<Passage>;
  readonly fetch: typeof fetch;
}

export function farPages(setup: { readonly home: Home; readonly place: FarServer; readonly ports: Ports; readonly names: () => readonly string[]; readonly env?: Environment }): FarPages {
  const { home, place, ports, names, env } = setup;
  const id = createHash('sha256').update(JSON.stringify([place.server, place.added])).digest('hex').slice(0, 12);
  return {
    // Within the browser's folder: closed to commands and left out of copies with it, and cleared with it.
    profile: join(home.root, 'browser', 'servers', id),
    through: () => openPassage({ server: place.server, ports, names, wayOut: (origin) => proxyFor(origin, env) }),
    fetch: fetchThere({ server: place.server, ports, names }),
  };
}
