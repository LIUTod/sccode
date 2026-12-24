import { describe, expect, it } from 'vitest';

import { isVersion, makeKeys, newer, publicOf, readManifest, signed, type Manifest } from './manifest.ts';

const { publicKey, privateKey } = makeKeys();
const release: Manifest = { version: '0.2.0', channel: 'stable', date: '2026-12-23', notes: { zh: '修复若干问题', en: 'Fixes' }, files: { 'darwin-arm64': { name: 'sccode-0.2.0-mac-arm64.zip', size: 12, sha256: 'a'.repeat(64) } } };
const trouble = (run: () => unknown): string => {
  try {
    run();
    return 'none';
  } catch (error) {
    return (error as { trouble?: string }).trouble ?? 'other';
  }
};

describe('what a release says of itself', () => {
  it('is read with the key it was signed for', () => {
    expect(readManifest(signed(release, privateKey), publicKey)).toEqual(release);
    expect(publicOf(privateKey)).toBe(publicKey);
  });

  it('is refused when one letter of it changed, when another key signed it, and when it is not signed', () => {
    const good = signed(release, privateKey);
    expect(trouble(() => readManifest(good.replace('0.2.0', '0.9.0'), publicKey))).toBe('signature');
    expect(trouble(() => readManifest(signed(release, makeKeys().privateKey), publicKey))).toBe('signature');
    expect(trouble(() => readManifest(JSON.stringify(release), publicKey))).toBe('signature');
    expect(trouble(() => readManifest(JSON.stringify({ signed: JSON.stringify(release), signature: '' }), publicKey))).toBe('signature');
    // No key in the app: nothing is taken.
    expect(trouble(() => readManifest(good, ''))).toBe('signature');
  });

  it('a page that is not the file is a matter of the network', () => {
    expect(trouble(() => readManifest('<html>sign in</html>', publicKey))).toBe('network');
  });

  it('a file’s name can only be a name', () => {
    for (const name of ['../../evil', '/etc/passwd', 'a/b', 'a\\b', '..', '.hidden', 'C:x', '']) expect(trouble(() => signed({ ...release, files: { x: { ...release.files['darwin-arm64']!, name } } }, privateKey)), name).toBe('signature');
  });
});

describe('which version comes after which', () => {
  it('by number, not by letters; a preview before the version it leads to', () => {
    const order = ['0.9.9', '0.10.0-preview.1', '0.10.0-preview.2', '0.10.0-preview.10', '0.10.0', '0.10.1', '1.0.0-1', '1.0.0-alpha', '1.0.0-alpha.1', '1.0.0', '2.0.0'];
    for (const [a, one] of order.entries()) for (const [b, other] of order.entries()) expect(newer(one, other), `${one} after ${other}`).toBe(a > b);
  });

  it('what is no version is after nothing', () => {
    expect(['', '1', '1.0', 'v1.0.0', '1.0.0 ', '1.0.0-'].filter(isVersion)).toEqual([]);
    expect(newer('latest', '0.1.0')).toBe(false);
    expect(newer('9.0.0', '')).toBe(false);
  });
});
