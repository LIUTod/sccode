import { mkdtempSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { afterEach, describe, expect, it, vi } from 'vitest';

/** A disk with so much room left (`room`), which says so when it is written or (`late`) when it is flushed; `over`: bytes that may still be written where a file has some already. `seen`: after every step on an open file. */
const disk = vi.hoisted(() => ({ room: Infinity, over: Infinity, late: false, seen: undefined as ((file: number) => void) | undefined }));
vi.mock('node:fs', async (original) => {
  const fs = await original<typeof import('node:fs')>();
  const full = (): never => {
    throw Object.assign(new Error('ENOSPC: no space left on device, write'), { code: 'ENOSPC' });
  };
  const over = {
    ...fs,
    writeSync: (file: number, bytes: Uint8Array, from = 0, length = bytes.length - from, at?: number | null): number => {
      const size = fs.fstatSync(file).size;
      const start = at ?? size;
      const [old, fresh] = [Math.max(0, Math.min(length, size - start)), Math.max(0, start + length - Math.max(size, start))];
      const fits = Math.min(old, disk.over) + (old <= disk.over ? Math.min(fresh, disk.late ? Infinity : disk.room) : 0);
      if (fits === 0 && length > 0) {
        // Refused once: what was given up since is room again.
        disk.over = Infinity;
        return full();
      }
      disk.over -= Math.min(old, disk.over);
      if (!disk.late) disk.room -= Math.max(0, fits - old);
      const put = fs.writeSync(file, bytes, from, fits, at);
      disk.seen?.(file);
      return put;
    },
    ftruncateSync: (file: number, length?: number): void => {
      fs.ftruncateSync(file, length);
      disk.seen?.(file);
    },
    fsyncSync: (file: number): void => (disk.late ? full() : fs.fsyncSync(file)),
    writeFileSync: (path: string, bytes: string | Uint8Array, options?: object): void => {
      // As the system does it: the file is made, and then there is no room for what is in it.
      if (disk.room < bytes.length) {
        fs.writeFileSync(path, '', options);
        full();
      }
      fs.writeFileSync(path, bytes, options);
    },
  };
  return { ...over, default: over };
});

const { changeModels, changeService, homeModels, openHome, readServices, readSignIn, writeSecret, writeSignIn } = await import('./index.ts');

afterEach(() => void Object.assign(disk, { room: Infinity, over: Infinity, late: false, seen: undefined }));

const fresh = (): string => mkdtempSync(join(tmpdir(), 'home-'));
const home = (): ReturnType<typeof openHome> => {
  const seed = join(fresh(), 'seed.md');
  writeFileSync(seed, '');
  return openHome(join(fresh(), 'home'), seed);
};
type Home = ReturnType<typeof home>;
const grant = (url: string, access: string): Parameters<typeof writeSignIn>[2] => ({ url, issuer: 'https://sign.example', tokenEndpoint: 'https://sign.example/token', clientId: 'sccode', access, at: '2026-12-26T00:00:00.000Z' });

/** Every file with keys in it: something put into it, and what of it can be read. */
const FILES: readonly { readonly name: string; put(at: Home, name: string): void; read(at: Home): readonly (string | undefined)[] }[] = [
  {
    name: 'keys.json',
    put: (at, name) => changeModels(at, (settings, keys) => {
      settings.models[name] = { protocol: 'openai', model: 'm', baseUrl: 'https://x.example/v1' };
      keys[name] = `sk-${name}-key`;
    }),
    read: (at) => Object.values(homeModels(at).models).map((one) => one.key),
  },
  {
    name: 'mcp.json',
    put: (at, name) => changeService(at, name, { command: 'node', args: ['server.mjs'], env: { TOKEN: `sk-${name}-key` } }),
    read: (at) => Object.values(readServices(at).services).map((one) => ('command' in one ? one.env?.['TOKEN'] : undefined)),
  },
  {
    name: 'signins.json',
    put: (at, name) => writeSignIn(at, `https://${name}.example`, grant(`https://${name}.example`, `sk-${name}-key`)),
    read: (at) => ['one', 'two', 'three'].flatMap((name) => readSignIn(at, `https://${name}.example`)?.access ?? []),
  },
];
/** How the disk is when there is no room. */
const FULL = {
  'no room at all': () => Object.assign(disk, { room: 0 }),
  'room for some of it': () => Object.assign(disk, { room: 20 }),
  'said only when it is flushed': () => Object.assign(disk, { room: 0, late: true }),
};

describe.each(FILES)('$name on a full disk', ({ name, put, read }) => {
  it.each(Object.keys(FULL) as (keyof typeof FULL)[])('%s: what it holds stays, and the next change is kept', (how) => {
    const at = home();
    const path = join(at.root, name);
    for (const one of ['one', 'two']) put(at, one);
    const [had, { ino }, models] = [readFileSync(path, 'utf8'), statSync(path), readFileSync(at.models, { encoding: 'utf8', flag: 'a+' })];
    FULL[how]();
    expect(() => put(at, 'three')).toThrow(/ENOSPC/);
    Object.assign(disk, { room: Infinity, over: Infinity, late: false });
    expect(readFileSync(path, 'utf8')).toBe(had);
    expect(readFileSync(at.models, 'utf8')).toBe(models);
    expect(read(at)).toEqual(['sk-one-key', 'sk-two-key']);
    put(at, 'three');
    expect(read(at)).toEqual(['sk-one-key', 'sk-two-key', 'sk-three-key']);
    expect(statSync(path).ino).toBe(ino);
    if (process.platform !== 'win32') expect(statSync(path).mode & 0o777).toBe(0o600);
  });
});

it('whoever reads it while it is written finds the one or the other whole, longer or shorter', () => {
  const path = join(fresh(), 'keys.json');
  const states = [{ a: 'x' }, { a: 'x', b: 'y'.repeat(9000) }, { b: 'z' }, {}];
  writeSecret(path, states[0]);
  for (const [n, state] of states.entries()) {
    if (n === 0) continue;
    let steps = 0;
    disk.seen = () => {
      steps += 1;
      expect([states[n - 1], state]).toContainEqual(JSON.parse(readFileSync(path, 'utf8')));
    };
    writeSecret(path, state);
    disk.seen = undefined;
    expect(steps).toBeGreaterThan(0);
    expect(readFileSync(path, 'utf8')).toBe(`${JSON.stringify(state, null, 2)}\n`);
  }
});

it('refused in the middle of writing over the old words: they are put back', () => {
  const path = join(fresh(), 'keys.json');
  writeSecret(path, { a: 'x'.repeat(200) });
  disk.over = 40;
  expect(() => writeSecret(path, { b: 'y'.repeat(90) })).toThrow(/ENOSPC/);
  expect(JSON.parse(readFileSync(path, 'utf8'))).toEqual({ a: 'x'.repeat(200) });
});

it('a model taken away on a full disk keeps its key with it', () => {
  const at = home();
  FILES[0]!.put(at, 'one');
  Object.assign(disk, { room: 0 });
  const away = (): void => changeModels(at, (settings, keys) => {
    delete settings.models['one'];
    delete keys['one'];
  });
  expect(away).toThrow(/ENOSPC/);
  expect(FILES[0]!.read(at)).toEqual(['sk-one-key']);
  disk.room = Infinity;
  away();
  expect(readFileSync(at.keys, 'utf8')).toBe('{}\n');
});

it('one that could not be made is not there: made whole the next time', () => {
  const root = join(fresh(), 'home');
  const seed = join(fresh(), 'seed.md');
  writeFileSync(seed, '');
  disk.room = 1;
  expect(() => openHome(root, seed)).toThrow(/ENOSPC/);
  disk.room = Infinity;
  const at = openHome(root, seed);
  FILES[0]!.put(at, 'one');
  expect(FILES[0]!.read(at)).toEqual(['sk-one-key']);
});
