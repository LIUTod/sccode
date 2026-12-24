/** The home's room by kind, its caches cleared, and a copy of it all without keys. */

import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';

import { afterAll, describe, expect, it } from 'vitest';

import { openHome } from '@sccode/home/store';

import { clearCaches, copyHome, roomOf } from './housekeeping.ts';

const made: string[] = [];
afterAll(() => {
  for (const dir of made) rmSync(dir, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 });
});
const NOW = new Date('2026-12-23T08:00:00Z');
function setup() {
  // A name with Chinese in it: a home may be anywhere.
  const root = mkdtempSync(join(tmpdir(), 'sccode-家-'));
  made.push(root);
  const home = openHome(join(root, '.sccode'), 'seed!');
  const put = (path: string, bytes: number): void => {
    mkdirSync(dirname(join(home.root, path)), { recursive: true });
    writeFileSync(join(home.root, path), 'x'.repeat(bytes));
  };
  put('sessions/s1/records.jsonl', 100);
  put('sessions/s1/files/a.png', 20);
  put('sessions/s1/snapshots/objects/aa', 300);
  put('sessions/s1/writer.lock', 3);
  put('trash/s0/records.jsonl', 30);
  put('trash/s0/snapshots/objects/bb', 50);
  put('skill-settings/a.json', 4);
  put('notes/person.md', 7);
  put('keys.json', 11);
  put('mcp.json', 2);
  put('signins.json', 5);
  put('browser/Cookies', 40);
  put('derived/model-catalog.json', 1000);
  put('derived/service-2026-12-01.log', 50);
  put('derived/service-2026-12-23.log', 60);
  put('derived/tidy.jsonl', 5);
  return { root, home };
}

describe('the home, kept', () => {
  it('how much room each kind of thing takes', async () => {
    const { home } = setup();
    expect(Object.fromEntries((await roomOf(home)).map(({ kind, bytes }) => [kind, bytes]))).toEqual({ sessions: 153, undo: 350, copies: 0, knowledge: 16, browser: 40, caches: 1115, other: 18 });
  });

  it('cleared: what is fetched again and old logs; not today’s log, nor what this does not know', async () => {
    const { home } = setup();
    expect(await clearCaches(home, NOW)).toBe(1050);
    expect(existsSync(join(home.derived, 'service-2026-12-23.log'))).toBe(true);
    expect(existsSync(join(home.derived, 'tidy.jsonl'))).toBe(true);
    expect(existsSync(join(home.derived, 'model-catalog.json'))).toBe(false);
    expect(await clearCaches(home, NOW)).toBe(0);
  });

  it('copied whole into a new folder, without keys, sign-ins, deleted sessions or what is made again; a second copy beside the first', async () => {
    const { root, home } = setup();
    const to = join(root, 'out');
    mkdirSync(to);
    const first = await copyHome(home, to, NOW);
    expect(first).toBe(join(to, 'sccode-2026-12-23'));
    expect(readFileSync(join(first, 'sessions/s1/records.jsonl'), 'utf8')).toHaveLength(100);
    expect(readFileSync(join(first, 'seed.md'), 'utf8')).toBe('seed!');
    for (const left of ['keys.json', 'mcp.json', 'signins.json', 'browser', 'derived', 'trash', 'sessions/s1/writer.lock']) expect(existsSync(join(first, left)), left).toBe(false);
    expect(await copyHome(home, to, NOW)).toBe(join(to, 'sccode-2026-12-23-2'));
  });

  it('not into itself, nor into what is not a folder', async () => {
    const { root, home } = setup();
    await expect(copyHome(home, home.notes, NOW)).rejects.toThrow('cannot go into the home itself');
    await expect(copyHome(home, join(root, 'nowhere'), NOW)).rejects.toThrow('is not a folder');
  });
});
