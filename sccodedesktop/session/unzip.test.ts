/** Archives of skills (.zip, .skill), read without a dependency: what they hold, and what is refused. */

import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { afterAll, describe, expect, it } from 'vitest';

import { zipOf } from './testing.ts';
import { unzip } from './unzip.ts';

const made: string[] = [];
afterAll(() => {
  for (const dir of made) rmSync(dir, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 });
});
const LIMIT = { files: 100, bytes: 1_000_000 };
const names = (bytes: Buffer): string[] => unzip(bytes, LIMIT).map((file) => file.path);

describe('an archive', () => {
  it('its files, stored or deflated, with whether they run; folders and a Mac’s own files left out', () => {
    const files = unzip(
      zipOf([
        { path: 'check/', data: '' },
        { path: 'check/SKILL.md', data: '说明\n'.repeat(500) },
        { path: 'check/run.sh', data: 'echo ok\n', mode: 0o100755, stored: true },
        { path: '__MACOSX/check/._SKILL.md', data: 'x' },
        { path: 'check/.DS_Store', data: 'x' },
      ]),
      LIMIT,
    );
    expect(files.map((file) => [file.path, file.runs])).toEqual([['check/SKILL.md', false], ['check/run.sh', true]]);
    expect(files[0]!.data.toString('utf8')).toBe('说明\n'.repeat(500));
  });

  it('one the system’s own program made', () => {
    const dir = mkdtempSync(join(tmpdir(), 'sccode-zip-'));
    made.push(dir);
    mkdirSync(join(dir, '技能'));
    writeFileSync(join(dir, '技能', 'SKILL.md'), 'a'.repeat(10_000));
    const ran = spawnSync('zip', ['-r', '-q', 'out.zip', '技能'], { cwd: dir });
    if (ran.status !== 0) return;
    const files = unzip(readFileSync(join(dir, 'out.zip')), LIMIT);
    expect(files.map((file) => [file.path, file.data.length])).toEqual([['技能/SKILL.md', 10_000]]);
  });

  it('a name in the old Chinese encoding, without the mark for UTF-8', () => {
    expect(names(zipOf([{ path: Buffer.from([0xbc, 0xbc, 0xc4, 0xdc, 0x2f, 0x61]), data: 'x' }]))).toEqual(['技能/a']);
    expect(names(zipOf([{ path: 'a\\b\\SKILL.md', data: 'x' }]))).toEqual(['a/b/SKILL.md']);
  });

  it('refused: a path that leads out of it, a link, more than it may hold, and what is no archive', () => {
    for (const path of ['../out', 'a/../../out', '/etc/x', 'C:\\x', 'a/..\\..\\x']) expect(() => names(zipOf([{ path, data: 'x' }])), path).toThrow(/leads outside/);
    expect(() => names(zipOf([{ path: 'link', data: '/etc/passwd', mode: 0o120777 }]))).toThrow(/a link/);
    expect(() => unzip(zipOf([{ path: 'a', data: 'x'.repeat(2000) }]), { files: 10, bytes: 1000 })).toThrow(/more than/);
    expect(() => unzip(zipOf([{ path: 'a', data: 'x' }, { path: 'b', data: 'x' }]), { files: 1, bytes: 1000 })).toThrow(/more than 1 file/);
    expect(() => names(Buffer.from('not an archive at all, only words'))).toThrow(/not a zip/);
    const whole = zipOf([{ path: 'a', data: 'x'.repeat(5000) }]);
    expect(() => names(whole.subarray(20))).toThrow();
    // Says it is small, and is not: held to what it says.
    expect(() => unzip(zipOf([{ path: 'a', data: 'x'.repeat(5000), says: 10 }]), LIMIT)).toThrow();
  });
});
