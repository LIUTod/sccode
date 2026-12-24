import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

import { afterAll, describe, expect, it } from 'vitest';

import { makeKeys, readManifest } from '../src/main/platform/updates/manifest.ts';

interface Asked {
  version: string;
  from: string;
  to: string;
  notes: { zh?: string; en?: string };
  key: string;
  publicKey: string;
  repository: string;
  names?: readonly string[];
  say?: (line: string) => void;
}
const { FILES } = (await import(new URL('./files.mjs', import.meta.url).href)) as { FILES: Readonly<Record<string, (version: string) => string>> };
const { makeKey, makeReady } = (await import(new URL('./release.mjs', import.meta.url).href)) as {
  makeKey: (file: string) => string;
  makeReady: (asked: Asked) => Promise<{ channel: string; files: string[]; missing: string[] }>;
};
const { ABOUT } = (await import(new URL('./package.mjs', import.meta.url).href)) as { ABOUT: Readonly<Record<string, string>> };

const root = mkdtempSync(join(tmpdir(), 'sccode-release-test-'));
afterAll(() => rmSync(root, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 }));
let made = 0;
const { publicKey, privateKey } = makeKeys();
const notes = { zh: '- 修复', en: '- Fixes' };
const asked = (version: string, files: Readonly<Record<string, string>>): Asked => {
  const folder = join(root, String((made += 1)));
  mkdirSync(join(folder, 'from'), { recursive: true });
  for (const [slot, content] of Object.entries(files)) writeFileSync(join(folder, 'from', FILES[slot]?.(version) ?? slot), content);
  return { version, from: join(folder, 'from'), to: join(folder, 'to'), notes, key: privateKey, publicKey, repository: 'owner/name', say: () => undefined };
};

describe('a release made ready', () => {
  it('each file with its size and sum, in a latest.json that an installed app reads', async () => {
    const one = asked('1.2.0', { 'win32-x64': 'installer', 'linux-x64': 'image' });
    const { channel, missing } = await makeReady(one);
    expect(channel).toBe('stable');
    expect(missing).toContain('SCCODE-V1.2.0-MAC.zip');
    const manifest = readManifest(readFileSync(join(one.to, 'latest.json'), 'utf8'), publicKey);
    const sum = createHash('sha256').update('installer').digest('hex');
    expect(manifest).toMatchObject({ version: '1.2.0', channel: 'stable', notes });
    expect(Object.keys(manifest.files)).toEqual(['win32-x64', 'linux-x64']);
    expect(manifest.files['win32-x64']).toEqual({ name: 'SCCODE-V1.2.0-WINDOWS.exe', size: 9, sha256: sum });
    expect(readFileSync(join(one.to, 'SHA256SUMS'), 'utf8')).toContain(`${sum}  SCCODE-V1.2.0-WINDOWS.exe\n`);
    expect(existsSync(join(one.to, 'install-mac.sh'))).toBe(true);
    expect(readFileSync(join(one.to, 'SCCODE-V1.2.0-WINDOWS.exe'), 'utf8')).toBe('installer');
  });

  it('a version with a tail is a preview', async () => {
    expect((await makeReady(asked('1.3.0-preview.1', { 'linux-x64': 'image' }))).channel).toBe('preview');
  });

  it('refuses another key, no key, no address, no notes, no packages', async () => {
    const files = { 'linux-x64': 'image' };
    await expect(makeReady({ ...asked('1.2.0', files), key: makeKeys().privateKey })).rejects.toThrow(/does not go with PUBLIC_KEY/);
    await expect(makeReady({ ...asked('1.2.0', files), key: 'no' })).rejects.toThrow(/no private key/);
    await expect(makeReady({ ...asked('1.2.0', files), repository: '' })).rejects.toThrow(/REPOSITORY/);
    await expect(makeReady({ ...asked('1.2.0', files), notes: { zh: '- 修复' } })).rejects.toThrow(/1\.2\.0\.en\.md/);
    await expect(makeReady({ ...asked('1.2.0', files), version: '1.2.1' })).rejects.toThrow(/no packages of 1\.2\.1/);
  });

  it('the key is written once, for its owner only', () => {
    const file = join(root, 'keys', 'release.pem');
    const its = makeKey(file);
    expect(its).toMatch(/^[A-Za-z0-9+/]+=*$/);
    if (process.platform !== 'win32') expect(statSync(file).mode & 0o777).toBe(0o600);
    const before = readFileSync(file, 'utf8');
    expect(() => makeKey(file)).toThrow(/EEXIST/);
    expect(readFileSync(file, 'utf8')).toBe(before);
  });

  it('run without a key, it says so and does nothing', () => {
    const ran = spawnSync(process.execPath, [fileURLToPath(new URL('./release.mjs', import.meta.url))], { encoding: 'utf8' });
    expect(ran.status).toBe(1);
    expect(ran.stderr).toContain('--key');
  });
});

describe('packing for a release', () => {
  it('is refused with no key, before anything is built; packing for oneself is not', async () => {
    const { needsKey } = (await import(new URL('./package.mjs', import.meta.url).href)) as { needsKey: (key: string, env: Readonly<Record<string, string>>) => void };
    expect(() => needsKey('', { GITHUB_REF_TYPE: 'tag' })).toThrow(/PUBLIC_KEY.*is empty/);
    needsKey(publicKey, { GITHUB_REF_TYPE: 'tag' });
    needsKey('', {});
  });
});

describe('the names of a release', () => {
  // How the app before this one picks its update from a release (its `update-files.ts`).
  const picks = { macOS: /-MAC\.dmg$/i, Windows: /-WINDOWS\.exe$/i, Linux: /-LINUX\.deb$/i };
  it('give the app before this one exactly one file for each system', async () => {
    const { BY_HAND } = (await import(new URL('./files.mjs', import.meta.url).href)) as { BY_HAND: readonly ((version: string) => string)[] };
    const names = [...Object.values(FILES), ...BY_HAND].map((name) => name('1.0.0'));
    expect(new Set(names).size).toBe(names.length);
    expect(Object.values(picks).map((ends) => names.filter((name) => ends.test(name)))).toEqual([['SCCODE-V1.0.0-MAC.dmg'], ['SCCODE-V1.0.0-WINDOWS.exe'], ['SCCODE-V1.0.0-LINUX.deb']]);
  });
});

describe.runIf(process.platform === 'darwin')('the macOS zip, opened again', () => {
  const zipped = (version: string, inside: string): string => {
    const app = join(root, `app${String((made += 1))}`, 'sccode.app');
    mkdirSync(join(app, 'Contents', 'MacOS'), { recursive: true });
    mkdirSync(join(app, 'Contents', 'Resources'), { recursive: true });
    writeFileSync(join(app, 'Contents', 'Info.plist'), `<?xml version="1.0" encoding="UTF-8"?><plist version="1.0"><dict><key>CFBundleIdentifier</key><string>com.scream.desktop</string><key>CFBundleExecutable</key><string>sccode</string><key>CFBundleShortVersionString</key><string>${version}</string></dict></plist>`);
    writeFileSync(join(app, 'Contents', 'MacOS', 'sccode'), '#!/bin/sh\n');
    chmodSync(join(app, 'Contents', 'MacOS', 'sccode'), 0o755);
    writeFileSync(join(app, 'Contents', 'Resources', 'app.asar'), inside);
    spawnSync('/usr/bin/codesign', ['--force', '--sign', '-', app]);
    const zip = `${app}.zip`;
    spawnSync('/usr/bin/ditto', ['-c', '-k', '--keepParent', app, zip]);
    return readFileSync(zip, 'latin1');
  };
  const ask = (version: string, inside: string): Asked => {
    const one = asked(version, {});
    writeFileSync(join(one.from, FILES['darwin-arm64']!(version)), Buffer.from(zipped('1.2.0', inside), 'latin1'));
    return one;
  };

  it('goes out when it is whole, of this version, and holds nothing private', async () => {
    const one = ask('1.2.0', `the window ${publicKey}`);
    await makeReady(one);
    expect(Object.keys(readManifest(readFileSync(join(one.to, 'latest.json'), 'utf8'), publicKey).files)).toEqual(['darwin-arm64']);
  });

  it('does not when it was packed without the key it is signed with: installed, it could never be updated', async () => {
    const one = ask('1.2.0', 'the window');
    await expect(makeReady(one)).rejects.toThrow(/packed without PUBLIC_KEY/);
    expect(existsSync(one.to)).toBe(false);
  });

  it('does not, with someone’s folder or a given name inside, or another version', async () => {
    const one = ask('1.2.0', 'at /Users/someone/x.ts');
    await expect(makeReady(one)).rejects.toThrow(/must not go out/);
    expect(existsSync(one.to)).toBe(false);
    await expect(makeReady({ ...ask('1.2.0', 'like Somebody'), names: ['somebody'] })).rejects.toThrow(/the name somebody/);
    await expect(makeReady(ask('1.2.1', 'the window'))).rejects.toThrow(/1\.2\.0/);
  });
});

describe('the app’s own package.json', () => {
  it('has a home page: the Linux package is not made without one', () => {
    expect(ABOUT['homepage']).toBe('https://github.com/LIUTod/sccode');
    expect(ABOUT['version']).toMatch(/^\d+\.\d+\.\d+/);
  });
});
