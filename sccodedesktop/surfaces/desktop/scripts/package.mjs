// Packs the app: production builds of the window and of the host's programs, staged in dist/stage as the app will hold
// them, then made into what each system installs. macOS: a disk image, and a zip for updates; Windows: an installer for
// this user, no administrator; Linux: an AppImage and a deb. Out: dist/packages.
// node scripts/package.mjs for this system, both processors where it has two
// node scripts/package.mjs --dir only the app itself, for this computer, not made into a file
// node scripts/package.mjs --arch arm64 one processor (arm64, x64)
// node scripts/package.mjs --only dmg one kind
// node scripts/package.mjs --platform linux for another system (what it needs is downloaded)
// node scripts/package.mjs --checks only the app itself, with the self-test and its fake model in it, in
// dist/checks: what the self-test of a packed app walks through. What
// goes out has neither.
// What goes out: no self-test, no fake model, no source maps, no names of functions, no comments. The maps stay here, in
// dist/maps/<version>: `where.mjs` reads a place in someone's log with them. Keep them with the release.
// Signing: with a certificate of the person's (CSC_LINK or CSC_NAME, as electron-builder reads them) it is used, and on
// macOS the app is notarized when Apple's variables are there too. Without one the macOS app is signed for no one
// (ad hoc), which arm64 needs to run at all. README.md says what each means for who installs it.

import { cpSync, existsSync, mkdirSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { createRequire } from 'node:module';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

import { APP_ID } from '../src/main/platform/programs.ts';
import { PUBLIC_KEY, REPOSITORY } from '../src/main/platform/updates/source.ts';
import { answersSsh } from './asks.mjs';
import { named } from './files.mjs';
import { FUSES, wrongFuses } from './fuses.mjs';
import { bundleHost, keepMap } from './host.mjs';
import { writeIcons } from './icons.mjs';
import { missingFrom, wrongInside } from './inside.mjs';

const here = join(dirname(fileURLToPath(import.meta.url)), '..');
const dist = join(here, 'dist');
const stage = join(dist, 'stage');
export const packages = join(dist, 'packages');
/** Where the maps of what was packed stay, for reading a log (`where.mjs`): never in a package, never published. */
const mapsOf = (...parts) => join(dist, 'maps', version, ...parts);
export const version = JSON.parse(readFileSync(join(here, 'package.json'), 'utf8')).version;
const electron = JSON.parse(readFileSync(join(here, 'node_modules/electron/package.json'), 'utf8')).version;

/** Each system's processors and kinds. */
export const TARGETS = {
  darwin: { arch: ['arm64', 'x64'], kinds: ['dmg', 'zip'] },
  win32: { arch: ['x64', 'arm64'], kinds: ['nsis'] },
  linux: { arch: ['x64'], kinds: ['AppImage', 'deb'] },
};

/** The app's own package.json. The home page: a deb is not made without one. */
export const ABOUT = { name: 'sccode', productName: 'sccode', version, description: 'sccode', author: 'sccode', homepage: `https://github.com/${REPOSITORY}`, type: 'module', main: 'out/main.js', desktopName: 'sccode.desktop' };

/** The package of the app before this one (SC CODE), on Linux. */
const FORMER_DEB = 'scream-desktop';

/** The licences of what is bundled: beside the archive, where they can be opened. */
const NOTICES = 'NOTICES.txt';

/** The window's build as it is shipped: no source maps, which hold the sources and where they were. */
function stageWindow(checks) {
  const built = spawnSync(process.execPath, [join(here, 'build.mjs')], { stdio: 'inherit', env: { ...process.env, NODE_ENV: 'production', SCCODE_CHECKS: checks ? '1' : '0' } });
  if (built.status !== 0) throw new Error('the window was not built');
  const app = join(stage, 'app');
  rmSync(app, { recursive: true, force: true });
  mkdirSync(app, { recursive: true });
  cpSync(join(here, 'out'), join(app, 'out'), { recursive: true, filter: (path) => !path.endsWith('.map') && !path.endsWith(NOTICES) });
  if (!checks) {
    rmSync(mapsOf('window'), { recursive: true, force: true });
    mkdirSync(mapsOf('window'), { recursive: true });
    for (const entry of readdirSync(join(here, 'out'), { recursive: true, withFileTypes: true })) if (entry.isFile() && entry.name.endsWith('.map')) keepMap(join(entry.parentPath, entry.name), join(mapsOf('window'), entry.name));
  }
  for (const entry of readdirSync(join(app, 'out'), { recursive: true, withFileTypes: true })) {
    if (!entry.isFile() || !/\.(js|cjs|mjs|css)$/.test(entry.name)) continue;
    const file = join(entry.parentPath, entry.name);
    const text = readFileSync(file, 'utf8');
    const bare = text.replace(/\n?\/\/# sourceMappingURL=\S+\s*$/, '\n').replace(/\n?\/\*# sourceMappingURL=\S+ \*\/\s*$/, '\n');
    if (bare !== text) writeFileSync(file, bare);
  }
  writeFileSync(join(app, 'package.json'), JSON.stringify(ABOUT, null, 2));
  return app;
}

// A secret that is not set reaches a CI step as an empty text: as if it were not there.
for (const name of ['CSC_LINK', 'CSC_KEY_PASSWORD', 'CSC_NAME', 'WIN_CSC_LINK', 'WIN_CSC_KEY_PASSWORD', 'APPLE_ID', 'APPLE_APP_SPECIFIC_PASSWORD', 'APPLE_TEAM_ID']) if (process.env[name] === '') delete process.env[name];
const signed = process.env.CSC_LINK !== undefined || process.env.CSC_NAME !== undefined;

/** The folder of the Electron installed here. Its package comes without the program, which is fetched when it is first asked for. */
function installed() {
  createRequire(import.meta.url)('electron');
  return join(here, 'node_modules/electron/dist');
}

const config = (platform, arch, host, { names, checks, output }) => ({
  appId: APP_ID,
  productName: 'sccode',
  electronVersion: electron,
  // For this computer: the one installed, nothing more to fetch.
  ...(platform === process.platform && arch === process.arch ? { electronDist: installed() } : {}),
  directories: { output, buildResources: join(dist, 'icons') },
  files: ['**/*'],
  // The folder the service's stands in, not the service's own: a `node_modules` at the top of what is copied is left out.
  extraResources: [{ from: dirname(host), to: '.', filter: ['**/*'] }, { from: join(here, 'out', NOTICES), to: NOTICES }],
  asar: true,
  electronFuses: FUSES,
  // Electron's own page for an app that is not there.
  afterExtract: ({ appOutDir }) => {
    for (const place of ['Electron.app/Contents/Resources', 'resources']) rmSync(join(appOutDir, place, 'default_app.asar'), { force: true });
  },
  // Before it is signed or made into a file: what must not go out stops it here (`inside.mjs`).
  afterPack: ({ appOutDir }) => {
    const wrong = [...wrongInside(appOutDir, { names, checks }), ...missingFrom(host, appOutDir)];
    if (wrong.length > 0) throw new Error(`the app must not go out:\n  ${wrong.join('\n  ')}`);
  },
  npmRebuild: false,
  publish: null,
  electronLanguages: ['en', 'en-US', 'zh_CN', 'zh-CN'],
  artifactName: `${named(`${platform}-${arch}`, version)}.\${ext}`,
  toolsets: { appimage: '1.0.3' },
  mac: {
    icon: join(dist, 'icons/icon.icns'),
    category: 'public.app-category.developer-tools',
    darkModeSupport: true,
    // The hardened runtime is what notarizing asks for; signed for no one, it would refuse the app's own libraries.
    ...(signed ? { hardenedRuntime: true } : { identity: '-', hardenedRuntime: false, notarize: false }),
  },
  dmg: { sign: false, writeUpdateInfo: false },
  win: { icon: join(dist, 'icons/icon.ico') },
  nsis: { oneClick: true, perMachine: false, allowElevation: false, deleteAppDataOnUninstall: false, differentialPackage: false, packElevateHelper: false, multiLanguageInstaller: true, installerLanguages: ['zh_CN', 'en_US'], include: join(here, 'scripts/installer.nsh'), shortcutName: 'sccode' },
  linux: { icon: join(dist, 'icons/icons'), executableName: 'sccode', category: 'Development', synopsis: 'sccode', maintainer: 'sccode <noreply@sccode.invalid>', vendor: 'sccode' },
  // The package of the app before this one goes when this one comes.
  // What a tray icon needs goes by a new name in newer systems: either will do. bubblewrap: what shuts commands in.
  deb: { recommends: ['libayatana-appindicator3-1 | libappindicator3-1', 'bubblewrap'], fpm: ['--replaces', FORMER_DEB, '--conflicts', FORMER_DEB, '--provides', FORMER_DEB] },
});

const bytes = (path) => (statSync(path).isDirectory() ? readdirSync(path, { withFileTypes: true }).reduce((sum, entry) => sum + (entry.isSymbolicLink() ? 0 : bytes(join(path, entry.name))), 0) : statSync(path).size);

/** What is packed on a tag goes out (the CI's packages): without the key, those who install it could never update. */
export function needsKey(key = PUBLIC_KEY, env = process.env) {
  if (key === '' && env.GITHUB_REF_TYPE === 'tag') throw new Error('PUBLIC_KEY in src/main/platform/updates/source.ts is empty: fill it in first, then pack for a release');
}

/** Packs for one system; returns what was made. */
export async function pack({ platform = process.platform, archs, kinds, checks = false, dir = checks, names = [] } = {}) {
  const target = TARGETS[platform];
  if (target === undefined) throw new Error(`nothing is packed for ${platform}`);
  if (!checks) needsKey();
  const { build, Platform, Arch } = createRequire(import.meta.url)('electron-builder');
  const system = { darwin: Platform.MAC, win32: Platform.WINDOWS, linux: Platform.LINUX }[platform];
  writeIcons(join(dist, 'icons'));
  stageWindow(checks);
  const output = checks ? join(dist, 'checks') : packages;
  const made = [];
  for (const arch of archs ?? (dir ? [process.arch] : target.arch)) {
    const host = join(stage, `resources-${platform}-${arch}`, 'service');
    // Which Electron it runs in is part of the code it runs: its Node is.
    await bundleHost({ out: host, platform, arch, seed: electron, checks, ...(checks ? {} : { maps: mapsOf(`service-${platform}-${arch}`) }) });
    made.push(...(await build({ targets: system.createTarget(dir ? ['dir'] : (kinds ?? target.kinds), Arch[arch]), projectDir: join(stage, 'app'), publish: 'never', config: config(platform, arch, host, { names, checks, output }) })));
  }
  const folder = { darwin: /^mac/, win32: /^win.*unpacked$/, linux: /^linux.*unpacked$/ }[platform];
  const apps = readdirSync(output).filter((name) => folder.test(name)).map((name) => (platform === 'darwin' ? join(output, name, 'sccode.app') : join(output, name))).filter((path) => existsSync(path));
  for (const app of apps) {
    const wrong = wrongFuses(app);
    if (wrong.length > 0) throw new Error(`${app} must not go out:\n  ${wrong.join('\n  ')}`);
    // One for another system or processor does not start here.
    if (platform !== process.platform || /arm64/.test(app.slice(output.length)) !== (process.arch === 'arm64')) continue;
    const program = { darwin: 'Contents/MacOS/sccode', win32: 'sccode.exe', linux: 'sccode' }[platform];
    if (!(await answersSsh(join(app, program)))) throw new Error(`${app} must not go out: what ssh asks does not come through it`);
  }
  if (dir) return apps;
  return made.filter((file) => /\.(dmg|zip|exe|AppImage|deb)$/.test(file));
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const value = (name) => (process.argv.includes(name) ? process.argv[process.argv.indexOf(name) + 1] : undefined);
  const list = (name) => value(name)?.split(',');
  const made = await pack({ platform: value('--platform'), archs: list('--arch'), kinds: list('--only'), ...(process.argv.includes('--checks') ? { checks: true } : { dir: process.argv.includes('--dir') }) });
  for (const file of made) console.log(`${file}  ${(bytes(file) / 1024 / 1024).toFixed(1)} MB`);
}
