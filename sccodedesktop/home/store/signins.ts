/**
 * The keys of the outside services the person signed in to, by the
 * service's address. Beside the keys to the model services, and like them read by nothing the agent runs.
 */

import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

import type { Home } from './home.ts';
import { writeSecret } from './secret.ts';

export interface SignIn {
  /** The service it is for. */
  readonly url: string;
  /** Who gives its keys, and where they are renewed and taken back. */
  readonly issuer: string;
  readonly tokenEndpoint: string;
  readonly revocationEndpoint?: string;
  /** sccode as a client there. */
  readonly clientId: string;
  readonly clientSecret?: string;
  readonly authMethod?: string;
  readonly access: string;
  readonly refresh?: string;
  readonly expires?: string;
  readonly scope?: string;
  /** Whose it is, when that was said. */
  readonly email?: string;
  /** When the person signed in; the same through every new key. */
  readonly at: string;
}

const file = (home: Home): string => join(home.root, 'signins.json');

const all = (home: Home): Readonly<Record<string, SignIn>> => {
  if (!existsSync(file(home))) return {};
  try {
    const services = (JSON.parse(readFileSync(file(home), 'utf8')) as { services?: unknown } | null)?.services;
    return typeof services === 'object' && services !== null ? (services as Record<string, SignIn>) : {};
  } catch {
    return {};
  }
};

export function readSignIn(home: Home, url: string): SignIn | undefined {
  const found = Object.entries(all(home)).find(([one]) => one === url)?.[1];
  return typeof found?.access === 'string' ? found : undefined;
}

/** Keeps one, or lets it go. */
export function writeSignIn(home: Home, url: string, grant: SignIn | undefined): void {
  const kept = Object.entries(all(home)).filter(([one]) => one !== url);
  if (grant !== undefined) kept.push([url, grant]);
  writeSecret(file(home), { services: Object.fromEntries(kept) });
}
