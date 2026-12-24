import { mkdtempSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { afterAll, describe, expect, it } from 'vitest';

import { openHome } from './home.ts';
import { readSignIn, writeSignIn, type SignIn } from './signins.ts';

const made: string[] = [];
afterAll(() => {
  for (const dir of made) rmSync(dir, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 });
});
const grant = (url: string): SignIn => ({ url, issuer: 'https://id.example', tokenEndpoint: 'https://id.example/token', clientId: 'c', access: `a of ${url}`, refresh: 'r', at: '2026-12-23T01:00:00.000Z' });

describe('the keys of the services signed in to', () => {
  it('kept by the service’s address, readable by the person alone; signed out, gone', () => {
    const dir = mkdtempSync(join(tmpdir(), 'sccode-signins-'));
    made.push(dir);
    const home = openHome(join(dir, '.sccode'), '');
    const path = join(home.root, 'signins.json');
    // There from the beginning and written where it stands: what covers it from a command already running still does.
    const { ino } = statSync(path);
    expect(readSignIn(home, 'https://docs.example/mcp')).toBeUndefined();
    writeSignIn(home, 'https://docs.example/mcp', grant('https://docs.example/mcp'));
    writeSignIn(home, 'https://other.example/mcp', grant('https://other.example/mcp'));
    if (process.platform !== 'win32') expect(statSync(path).mode & 0o777).toBe(0o600);
    expect(readSignIn(home, 'https://docs.example/mcp')).toEqual(grant('https://docs.example/mcp'));
    writeSignIn(home, 'https://docs.example/mcp', undefined);
    expect(readSignIn(home, 'https://docs.example/mcp')).toBeUndefined();
    expect(readSignIn(home, 'https://other.example/mcp')?.access).toBe('a of https://other.example/mcp');
    writeSignIn(home, 'https://other.example/mcp', undefined);

    expect(readFileSync(path, 'utf8')).toBe('{\n  "services": {}\n}\n');
    expect(statSync(path).ino).toBe(ino);

    // One that cannot be read is no sign-in, not a fault: the person signs in again.
    writeFileSync(path, '{ half');
    expect(readSignIn(home, 'https://docs.example/mcp')).toBeUndefined();
    writeSignIn(home, 'https://docs.example/mcp', grant('https://docs.example/mcp'));
    expect(JSON.parse(readFileSync(path, 'utf8'))).toHaveProperty(['services', 'https://docs.example/mcp']);
  });
});
