// Makes a release ready: looks at the packages, writes their checksums and the signed latest.json that installed apps
// read. It publishes nothing: it says what to do next. README.md (發布) tells the whole way.
// node scripts/release.mjs --make-key <file> once: a pair of keys; the private one in that file
// node scripts/release.mjs --key <file> packs for this system, then makes the release ready
// node scripts/release.mjs --key <file> --from <dir> with packages already made (each system's, from the CI)
// … --names <file> words that must not be in the app, one a line
// Notes: changes/<version>.zh.md and changes/<version>.en.md. A version with a tail (1.2.0-preview.1) is a preview.

import { createHash } from 'node:crypto';
import { cpSync, createReadStream, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { basename, dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

import { APP_ID } from '../src/main/platform/programs.ts';
import { unpack } from '../src/main/platform/updates/install.ts';
import { isVersion, makeKeys, publicOf, readManifest, signed } from '../src/main/platform/updates/manifest.ts';
import { PUBLIC_KEY, REPOSITORY } from '../src/main/platform/updates/source.ts';
import { BY_HAND, FILES } from './files.mjs';
import { wrongInside } from './inside.mjs';

const here = join(dirname(fileURLToPath(import.meta.url)), '..');

/** The one-line installer for macOS: the address people were given is this file of the latest release. */
const INSTALLER = 'install-mac.sh';

/** A pair of keys, the private one where the person says, readable by them only; never over one that is there. */
export function makeKey(file) {
  const { publicKey, privateKey } = makeKeys();
  mkdirSync(dirname(resolve(file)), { recursive: true });
  writeFileSync(file, privateKey, { mode: 0o600, flag: 'wx' });
  return publicKey;
}

const sha256 = async (path) => {
  const hash = createHash('sha256');
  for await (const piece of createReadStream(path)) hash.update(piece);
  return hash.digest('hex');
};

export async function makeReady({ version, from, to, notes, key, publicKey, repository, names = [], date = new Date().toISOString().slice(0, 10), say = console.log }) {
  if (repository === '' || publicKey === '') throw new Error('REPOSITORY and PUBLIC_KEY in src/main/platform/updates/source.ts are empty: fill them in first, then pack');
  if (!isVersion(version)) throw new Error(`${version} is not a version (1.2.0, 1.2.0-preview.1)`);
  let own;
  try {
    own = publicOf(key);
  } catch {
    throw new Error('that file holds no private key');
  }
  if (own !== publicKey) throw new Error('that key does not go with PUBLIC_KEY in source.ts: installed apps would refuse the release');
  for (const language of ['zh', 'en']) if ((notes[language] ?? '').trim() === '') throw new Error(`no notes: write changes/${version}.${language}.md`);

  const all = Object.values(FILES).concat(BY_HAND).map((name) => name(version));
  const there = all.filter((name) => existsSync(join(from, name)));
  const missing = all.filter((name) => !there.includes(name));
  if (!Object.values(FILES).some((name) => there.includes(name(version)))) throw new Error(`no packages of ${version} in ${from}`);

  // Opened again where this system can: what an installed app would get, taken the way it takes it.
  if (process.platform === 'darwin') {
    for (const name of there.filter((one) => one.endsWith('.zip'))) {
      const folder = mkdtempSync(join(tmpdir(), 'sccode-release-'));
      try {
        const wrong = wrongInside(await unpack(join(from, name), folder, { id: APP_ID, version, name: 'sccode.app' }), { names, key: publicKey });
        if (wrong.length > 0) throw new Error(`${name} must not go out:\n  ${wrong.join('\n  ')}`);
        say(`${name}: opens, its signature holds, nothing private inside`);
      } finally {
        rmSync(folder, { recursive: true, force: true });
      }
    }
  }

  rmSync(to, { recursive: true, force: true });
  mkdirSync(to, { recursive: true });
  const known = new Map();
  for (const name of there) {
    if (resolve(from) !== resolve(to)) cpSync(join(from, name), join(to, name));
    known.set(name, { name, size: statSync(join(to, name)).size, sha256: await sha256(join(to, name)) });
  }
  const files = Object.fromEntries(Object.entries(FILES).flatMap(([slot, name]) => (known.has(name(version)) ? [[slot, known.get(name(version))]] : [])));
  const channel = version.includes('-') ? 'preview' : 'stable';
  const manifest = signed({ version, channel, date, notes: { zh: notes.zh.trim(), en: notes.en.trim() }, files }, key);
  readManifest(manifest, publicKey);
  writeFileSync(join(to, 'latest.json'), manifest);
  writeFileSync(join(to, 'SHA256SUMS'), [...known.values()].map((file) => `${file.sha256}  ${file.name}\n`).join(''));
  cpSync(join(here, 'scripts', INSTALLER), join(to, INSTALLER));
  if (missing.length > 0) say(`not in this release: ${missing.join(', ')}`);
  return { channel, files: [...there, 'latest.json', 'SHA256SUMS', INSTALLER], missing };
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const value = (name) => (process.argv.includes(name) ? process.argv[process.argv.indexOf(name) + 1] : undefined);
  try {
    const fresh = value('--make-key');
    if (fresh !== undefined) {
      console.log(`Private key: ${resolve(fresh)} (keep a copy somewhere safe, never in the repository; without it installed apps cannot be updated)`);
      console.log(`PUBLIC_KEY in src/main/platform/updates/source.ts: ${makeKey(fresh)}`);
    } else {
      const key = value('--key');
      if (key === undefined) throw new Error('--key <file> is needed: the private key releases are signed with (--make-key <file> makes one)');
      const { pack, version, packages } = await import('./package.mjs');
      const note = (language) => {
        const file = join(here, 'changes', `${version}.${language}.md`);
        return existsSync(file) ? readFileSync(file, 'utf8') : '';
      };
      const list = value('--names');
      const names = list === undefined ? [] : readFileSync(list, 'utf8').split('\n').map((line) => line.trim()).filter((line) => line !== '');
      const asked = { version, notes: { zh: note('zh'), en: note('en') }, key: readFileSync(key, 'utf8'), publicKey: PUBLIC_KEY, repository: REPOSITORY, names };
      const from = value('--from');
      // What can be known before the long part is said before it.
      if (from === undefined) {
        if (REPOSITORY === '' || PUBLIC_KEY === '') throw new Error('REPOSITORY and PUBLIC_KEY in src/main/platform/updates/source.ts are empty: fill them in first');
        await pack({ names });
      }
      const to = join(here, 'dist', 'release', version);
      const { channel, files } = await makeReady({ ...asked, from: from === undefined ? packages : resolve(from), to });
      if (names.length === 0) console.log('names were not looked for (--names <file>)');
      console.log(`\nReady in ${to}: ${files.map((name) => basename(name)).join(', ')}\nNothing was published. Next:`);
      console.log(`  gh release create v${version} ${to}/* --repo ${REPOSITORY} --draft${channel === 'preview' ? ' --prerelease' : ''} --title v${version}`);
      console.log('  look at it, then publish it on its page');
      if (channel === 'preview') console.log(`  gh release upload preview ${to}/latest.json --repo ${REPOSITORY} --clobber   (the release "preview" holds only this file)`);
    }
  } catch (error) {
    console.error(error instanceof Error ? error.message : String(error));
    process.exitCode = 1;
  }
}
