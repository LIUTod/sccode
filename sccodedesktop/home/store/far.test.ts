import { existsSync, mkdtempSync, realpathSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { expect, test } from 'vitest';

import { standIn } from '../format/standin.ts';
import { farAt, farName, farPlaces, placeFar, sameServer, standsFor, thereOf } from './far.ts';
import { homeAt } from './home.ts';
import { asCompared } from './within.ts';

const home = () => homeAt(realpathSync.native(mkdtempSync(join(tmpdir(), 'sccode-far-'))));
const web = { server: 'web-1', added: '2026-12-30T10:00:00.000Z', to: 'deploy@192.0.2.9', port: 2222 };

test('a folder here stands for the project there, and is found by any path in it; made once', () => {
  const at = home();
  const place = placeFar(at, web, '/srv/shop/');
  expect(place).toMatchObject({ server: 'web-1', to: 'deploy@192.0.2.9', port: 2222, folder: '/srv/shop' });
  expect(place.id).toMatch(/^web-1\.[0-9a-f]{4}$/);
  expect(place.project).toBe(join(place.root, 'srv', 'shop'));
  expect(existsSync(place.project)).toBe(true);
  if (process.platform !== 'win32') expect(statSync(place.project).mode & 0o222).toBe(0);
  expect(farAt(at, place.project)).toEqual(place);
  expect(farAt(at, join(place.project, 'src', 'a.ts'))).toEqual(place);
  expect(farAt(at, at.root)).toBeUndefined();
  expect(farAt(at, join(at.root, 'far'))).toBeUndefined();
  expect(farAt(at, join(at.root, '..', 'elsewhere'))).toBeUndefined();
  expect(placeFar(at, web, '/srv/shop')).toEqual(place);
  expect(placeFar(at, web, '/srv/Shop').id).not.toBe(place.id);
  expect(farPlaces(at)).toHaveLength(2);
  // Read off the path alone.
  expect(standIn(join(place.project, 'a b', '中文.md'))).toEqual({ server: 'web-1', there: '/srv/shop/a b/中文.md' });
  expect(standIn(placeFar(at, { ...web, server: 'fe80::1' }, '/srv/x').project)).toEqual({ server: 'fe80::1', there: '/srv/x' });
  expect(standIn(join(at.root, 'far', 'notes.md'))).toBeUndefined();
  expect(farName(place)).toBe('shop · web-1');
  expect(farName({ folder: '/', server: 'nas' })).toBe('/ · nas');
});

test('a server of the same name at another address is another one; added again at the same address, the same', () => {
  const later = { ...web, added: '2026-12-31T10:00:00.000Z' };
  expect(sameServer(web, later)).toBe(true);
  expect(sameServer(web, { ...later, to: 'deploy@192.0.2.10' })).toBe(false);
  // Its address was changed by the person: still the one they added.
  expect(sameServer(web, { ...web, to: 'deploy@192.0.2.10' })).toBe(true);
  expect(sameServer(web, { ...web, server: 'web-2' })).toBe(false);
});

test('every path there has one here that a disk takes, and leads back to it', () => {
  const place = { root: join(tmpdir(), 'root'), folder: '/srv/shop' };
  for (const path of ['/', '/srv/shop', '/srv/shop/a b/中文.md', '/etc/nginx/sites:80/a?b*c', '/x/100%/50%25', '/x/con', '/x/NUL.txt', '/x/ends.', '/x/ends ', '/x/back\\slash', '/srv/Shop/a.ts', '/SRV/shop', '/srv/shop-2']) {
    const here = standsFor(place, path);
    expect(thereOf(place, here), path).toBe(path);
    expect(here.slice(place.root.length), path).not.toMatch(process.platform === 'win32' ? /[:*?"<>|]/ : /[:*?"<>|\\]/);
  }
  expect(standsFor(place, '/srv/shop/../x/./y')).toBe(join(place.root, 'srv', 'x', 'y'));
  // Not the project's folder there, so not here either, also where a disk makes nothing of case.
  expect(asCompared(standsFor(place, '/srv/Shop/a.ts')).startsWith(asCompared(standsFor(place, '/srv/shop')))).toBe(false);
  expect(thereOf(place, join(place.root, '..', 'other'))).toBeUndefined();
});

test('one whose note cannot be read is no project of a server', () => {
  const at = home();
  const place = placeFar(at, web, '/srv/shop');
  writeFileSync(join(at.root, 'far', place.id, 'place.json'), '{ "server": 3 }');
  expect(farAt(at, place.project)).toBeUndefined();
  expect(farPlaces(at)).toEqual([]);
});
