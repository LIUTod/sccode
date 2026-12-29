/** The model catalogue as this computer has it: the one that came with the program until one is pulled, the newer of the two after, and none of it read before something asks. */

import { mkdirSync, mkdtempSync, readFileSync, rmSync, utimesSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { afterEach, expect, it } from 'vitest';

import type { Confinement } from '@sccode/hands';

import { catalogueFile, catalogueOf, ownCatalogue, ownRead } from './catalogue.ts';
import { openHost, type Host } from './host.ts';
import { posixShell } from './testing.ts';

const notShutIn: Confinement = { kind: 'none', working: false, why: 'test', wrap: (argv) => [...argv] };
const made: string[] = [];
const hosts: Host[] = [];
afterEach(async () => {
  for (const host of hosts.splice(0)) await host.close();
  for (const folder of made.splice(0)) rmSync(folder, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 });
});
const service = (id: string) => ({ [id]: { id, name: id, npm: '@ai-sdk/openai-compatible', api: `https://${id}.example/v1`, description: 'not read', models: { m: { id: 'm', limit: { context: 64000 } } } } });
function open(pullCatalog: () => Promise<unknown>, models?: Record<string, unknown>): Host {
  const root = mkdtempSync(join(tmpdir(), 'sccode-catalogue-'));
  made.push(root);
  mkdirSync(join(root, '.sccode'));
  if (models !== undefined) writeFileSync(join(root, '.sccode', 'models.json'), JSON.stringify({ models }));
  const host = openHost({ home: join(root, '.sccode'), confinement: notShutIn, shell: posixShell, env: process.env, timeZone: 'UTC', scheduleEveryMs: 0, pullCatalog }, () => undefined);
  hosts.push(host);
  return host;
}
const ask = async (host: Host, refresh?: true) => (await host.handle({ id: 1, kind: 'catalog', ...(refresh === undefined ? {} : { refresh }) })) as unknown as { ok: boolean; catalog: { id: string }[]; at?: string; problem?: string };

/** First of all here: the one that came with the program is read once in a program, by whoever asks first. */
it('nothing is read for a home with no model, nor for one whose model says for itself what it is', async () => {
  const host = open(async () => ({}), { main: { protocol: 'openai', model: 'large-2026', baseUrl: 'https://x.example/v1', pictures: true, thinks: false } });
  await host.handle({ id: 1, kind: 'settings' });
  await open(async () => ({})).handle({ id: 1, kind: 'settings' });
  expect(ownRead()).toBe(false);
});

it('without a network the one that came with the program is the answer, at once; asked to pull, it says why there is no newer', async () => {
  let pulls = 0;
  const host = open(async () => {
    pulls += 1;
    throw new Error('no network');
  });
  const first = await ask(host);
  expect(first.catalog.length).toBeGreaterThan(200);
  expect(first.at).toBe(ownCatalogue()?.at);
  expect([pulls, first.problem]).toEqual([0, undefined]);
  const again = await ask(host, true);
  expect(pulls).toBe(2);
  expect(again.catalog.length).toBe(first.catalog.length);
  expect(again.problem).toBe('the catalogue could not be pulled now (no network); this is the one from before');
});

it('one pulled takes its place, kept without what is not read; what is no catalogue does not', async () => {
  let gives: unknown = service('new');
  const host = open(async () => gives);
  expect((await ask(host, true)).catalog.map((one) => one.id)).toEqual(['new']);
  expect((await ask(host)).catalog.map((one) => one.id)).toEqual(['new']);
  expect(readFileSync(catalogueFile(host.home), 'utf8')).not.toContain('not read');
  gives = { error: 'sign in to this network first' };
  const refused = await ask(host, true);
  expect(refused.catalog.map((one) => one.id)).toEqual(['new']);
  expect(refused.problem).toContain('is not a catalogue');
});

it('its address is asked each time, and told there is one already: when nothing is newer that one stays, as of now', async () => {
  const told: boolean[] = [];
  const host = open(((had: boolean) => (told.push(had), Promise.resolve(told.length === 1 ? service('new') : undefined))) as never);
  const first = await ask(host, true);
  await new Promise((done) => setTimeout(done, 5));
  const again = await ask(host, true);
  expect(told).toEqual([false, true]);
  expect(again.catalog).toEqual(first.catalog);
  expect(again.problem).toBeUndefined();
  expect(again.at! > first.at!).toBe(true);
});

it('one kept from long ago gives way to the one a newer version came with, and not the other way round', async () => {
  const host = open(async () => ({}));
  mkdirSync(host.home.derived, { recursive: true });
  // All written in one moment, as far as the file's time says: some file systems count in steps of many milliseconds.
  const moment = new Date();
  const put = (text: string): void => (writeFileSync(catalogueFile(host.home), text), utimesSync(catalogueFile(host.home), moment, moment));
  const keep = (at: string): void => put(JSON.stringify({ at, catalog: service('kept') }));
  const own = Date.parse(ownCatalogue()!.at);
  const later = new Date(own + 60 * 86_400_000);
  keep(new Date(own - 86_400_000).toISOString());
  expect(catalogueOf(host.home, later)?.providers.length).toBeGreaterThan(200);
  put(JSON.stringify({ at: new Date(own + 86_400_000).toISOString(), catalog: service('kept-later') }));
  expect(catalogueOf(host.home, later)?.providers.map((one) => one.id)).toEqual(['kept-later']);
  put('{"at":');
  expect(catalogueOf(host.home, later)?.providers.length).toBeGreaterThan(200);
});
