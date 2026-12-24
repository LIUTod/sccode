import { mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { afterEach, describe, expect, it } from 'vitest';

import { keepFile } from './keep.ts';

const folder = mkdtempSync(join(tmpdir(), 'sccode 配置 '));
afterEach(() => rmSync(folder, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 }));

describe('a file of the window’s own', () => {
  it('replaces the one before; what cannot be put in its place leaves it, and nothing beside it', () => {
    mkdirSync(folder, { recursive: true });
    const path = join(folder, 'prefs.json');
    writeFileSync(path, '{"theme":"dark"}');
    keepFile(path, '{"theme":"light"}');
    expect(readFileSync(path, 'utf8')).toBe('{"theme":"light"}');
    const taken = join(folder, 'taken');
    mkdirSync(join(taken, 'in it'), { recursive: true });
    expect(() => keepFile(taken, 'x')).toThrow();
    expect(readdirSync(folder).sort()).toEqual(['prefs.json', 'taken']);
  });
});
