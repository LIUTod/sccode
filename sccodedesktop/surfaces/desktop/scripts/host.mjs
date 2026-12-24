// The relay and the service as an installed app runs them: bundles of plain JavaScript in one folder outside the app's
// archive, with every file they read beside them. While developing they run from their sources; Node takes the types
// out of a source only outside node_modules, and a source finds its neighbours by where it is (`import.meta.url`), so
// neither can be packed as it is.
// What a source names by its own place is found here while bundling, not listed: `new URL('./x', import.meta.url)`.
// Another program of ours (a worker, the service for the relay) becomes a bundle of its own; any other file is copied.
// A name that ends in `/` is a folder of data, taken whole without its programs and hidden files, the files themselves
// where it is a link, and left out when it is not there.
// A package a source loads only when first needed (`require` made with createRequire) is copied whole into a
// node_modules beside the bundles, native parts for the target only. Anything else that depends on its place stops the
// build and says where it is, so a new one cannot be forgotten.

import { createHash } from 'node:crypto';
import { chmodSync, cpSync, existsSync, mkdirSync, readdirSync, readFileSync, realpathSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { builtinModules, createRequire } from 'node:module';
import { basename, dirname, join, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

import { build, transformSync } from 'esbuild';

const desktop = join(dirname(fileURLToPath(import.meta.url)), '..');
const surfaces = join(desktop, '..');
/** The programs the app starts, by the name of their bundle; what they start in turn is found in them. */
export const PROGRAMS = { relay: join(desktop, 'src', 'host', 'index.ts'), service: join(surfaces, 'service', 'main.ts') };
const STAMP = join(surfaces, 'service', 'stamp.ts');
/** Who the program says it is: its version is the app's package's, read when it is packed. */
const IDENTITY = join(surfaces, '..', 'home', 'identity.ts');
const VERSION = JSON.parse(readFileSync(join(desktop, 'package.json'), 'utf8')).version;
/** As long as a stamp is: putting one in moves nothing, so the maps stay right. */
const STAMP_MARK = 'sccode-codestamp';

const BESIDE = /new URL\(\s*(['"])(\.[^'"]*)\1\s*,\s*import\.meta\.url\s*\)/g;
const LOADED = /\brequire\(\s*(['"])([^'".][^'"]*)\1\s*\)/g;
const MAKES_REQUIRE = /createRequire\(\s*import\.meta\.url\s*\)/g;

/** A file beside the bundles, as it goes out: programs without their comments, anything else as it is. */
function copyBare(from, to, minify) {
  if (minify && /\.m?js$/.test(from)) writeFileSync(to, transformSync(readFileSync(from, 'utf8'), { minify: true, legalComments: 'none', target: 'node24' }).code);
  else if (minify && from.endsWith('.py')) writeFileSync(to, bareOfPython(readFileSync(from, 'utf8')));
  else cpSync(from, to);
}

/** Python without the lines that are only a comment. What describes a function stays: `help()` in a session shows it. */
export function bareOfPython(text) {
  return text.split(/("{3}[^]*?"{3})/).map((piece, at) => (at % 2 === 1 ? piece : piece.replace(/^[ \t]*#.*\n/gm, ''))).join('');
}

/** A map, kept elsewhere: its sources named from the repository, whoever packed it and wherever. */
export function keepMap(from, to) {
  const map = JSON.parse(readFileSync(from, 'utf8'));
  const root = realpathSync(join(surfaces, '..'));
  const place = (source) => {
    // A source on another drive than the bundle is named by its address: there is no way there from the map.
    const path = source.startsWith('file:') ? fileURLToPath(source) : resolve(dirname(from), source);
    return existsSync(path) ? realpathSync(path) : path;
  };
  writeFileSync(to, JSON.stringify({ ...map, sources: map.sources.map((source) => relative(root, place(source)).replaceAll('\\', '/')) }));
}

/** What a copied package needs to run: not its sources, types, maps or debug symbols, and native parts for the target only. */
function keepsOf(name, platform, arch) {
  const native = `prebuilds/${platform}-${arch}`;
  return (path) => {
    if (/\.(map|pdb|ts|mts|cts|tsx|md|gyp|gypi|c|cc|cpp|h|hpp|yml)$/i.test(path) || /(^|\/)(test|tests|typings|third_party|node_modules)(\/|$)/.test(path)) return false;
    if (/^prebuilds\//.test(path)) return native === path || native.startsWith(`${path}/`) || path.startsWith(`${native}/`);
    // Built on the computer it is packed on (Linux): the module itself, not what the compiler left.
    if (/^build\//.test(path)) return path === 'build/Release' || /^build\/Release\/[^/]+\.node$/.test(path) || path === 'build/Release/spawn-helper';
    return !/^(src|deps|scripts)(\/|$)/.test(path);
  };
}

/** One package and what it depends on, into `modules`. */
function copyPackage(name, from, modules, platform, arch, done) {
  if (done.has(name)) return;
  done.add(name);
  let folder;
  for (const root of createRequire(from).resolve.paths(name) ?? []) if (existsSync(join(root, name, 'package.json'))) folder ??= realpathSync(join(root, name));
  if (folder === undefined) throw new Error(`${name}, loaded by ${relative(surfaces, from)}, is not installed`);
  const about = JSON.parse(readFileSync(join(folder, 'package.json'), 'utf8'));
  const keeps = keepsOf(name, platform, arch);
  const to = join(modules, name);
  // Files only, so no folder is left empty.
  const walk = (inside) => {
    for (const entry of readdirSync(join(folder, inside), { withFileTypes: true })) {
      const path = inside === '' ? entry.name : `${inside}/${entry.name}`;
      if (!keeps(path)) continue;
      if (entry.isDirectory()) walk(path);
      else {
        mkdirSync(dirname(join(to, path)), { recursive: true });
        cpSync(join(folder, path), join(to, path), { dereference: true });
      }
    }
  };
  walk('');
  if (existsSync(join(folder, 'binding.gyp'))) {
    const native = [join(to, 'prebuilds', `${platform}-${arch}`), join(to, 'build', 'Release')].filter((place) => existsSync(place) && readdirSync(place).some((file) => file.endsWith('.node')));
    if (native.length === 0) throw new Error(`${name} has no native part for ${platform}-${arch}${platform === 'linux' ? ': it is built when installed, on Linux (its install script allowed in pnpm-workspace.yaml)' : ''}`);
    // The one it was built with for this computer is not the target's.
    if (native.length > 1) rmSync(join(to, 'build'), { recursive: true, force: true });
    // The program that starts a shell comes without its execute bit.
    for (const place of native) if (existsSync(join(place, 'spawn-helper'))) chmodSync(join(place, 'spawn-helper'), 0o755);
  }
  for (const other of Object.keys(about.dependencies ?? {})) copyPackage(other, join(folder, 'package.json'), modules, platform, arch, done);
}

/**
 * Bundles the programs into `out`. `programs`: others than the app's, for the tests. Returns the stamp of the code,
 * which the relay and the service both carry: the same code of the same version has the same one.
 * `checks: false`: for what goes out, without what only checks need. `maps`: a folder of whoever packs it, for the maps
 * that turn a place in a log back into a line of the sources (`where.mjs`); they are never beside the bundles.
 */
export async function bundleHost({ out, platform = process.platform, arch = process.arch, programs = PROGRAMS, minify = true, seed = '', checks = true, maps }) {
  rmSync(out, { recursive: true, force: true });
  mkdirSync(out, { recursive: true });
  /** Each file in `out` and the source it is from: two of one name would hide each other. */
  const names = new Map();
  const packages = new Map();
  const waiting = [];
  const named = (name, from) => {
    const before = names.get(name);
    if (before !== undefined && before !== from) throw new Error(`${relative(surfaces, from)} and ${relative(surfaces, before)} would both be packed as ${name}`);
    const known = before !== undefined;
    names.set(name, from);
    return known;
  };
  const program = (path) => {
    const mine = Object.entries(programs).find(([, from]) => from === path)?.[0] ?? basename(path).replace(/\.m?ts$/, '');
    if (!named(`${mine}.mjs`, path)) waiting.push({ name: mine, path });
    return `./${mine}.mjs`;
  };
  const beside = {
    name: 'files found by place',
    setup(building) {
      // A package's own short names (`imports` in its package.json) beginning with `#/`: Node reads them, esbuild does not.
      building.onResolve({ filter: /^#\// }, ({ path, importer }) => ({ path: createRequire(importer).resolve(path) }));
      building.onLoad({ filter: /\.m?ts$/ }, ({ path }) => {
        try {
          return read(path);
        } catch (error) {
          return { errors: [{ text: error.message }] };
        }
      });
      const read = (path) => {
        if (/[\\/]node_modules[\\/]/.test(path)) return undefined;
        // The stamp of the sources is when they changed last; a bundle carries its own (put in below, once all are made).
        if (path === STAMP) return { contents: `export const codeStamp = () => '${STAMP_MARK}';`, loader: 'ts' };
        if (path === IDENTITY) return { contents: `export const VERSION = ${JSON.stringify(VERSION)};\nexport const AGENT = ${JSON.stringify(`sccode/v${VERSION}`)};`, loader: 'ts' };
        const source = readFileSync(path, 'utf8');
        let text = source.replace(BESIDE, (_whole, _quote, name) => {
          const file = fileURLToPath(new URL(name, new URL(`file://${path.replaceAll('\\', '/').replace(/^(?=[A-Za-z]:)/, '/')}`)));
          if (name.endsWith('/') && name !== './' && !/(^|\/)\.\.\/$/.test(name)) {
            const folder = resolve(file);
            if (existsSync(folder) && !named(basename(folder), folder)) cpSync(realpathSync(folder), join(out, basename(folder)), { recursive: true, dereference: true, filter: (from) => !/\.m?ts$|[\\/]\.[^\\/]*$/.test(from) });
            return `new URL('./${basename(folder)}/', import.meta.url)`;
          }
          if (!existsSync(file) || statSync(file).isDirectory()) throw new Error(`${relative(surfaces, path)}: ${name} is ${existsSync(file) ? 'a folder' : 'not there'}; only a file can be packed`);
          const to = /\.m?ts$/.test(file) ? program(file) : `./${basename(file)}`;
          if (!/\.m?ts$/.test(file) && !named(basename(file), file)) copyBare(file, join(out, basename(file)), minify);
          return `new URL('${to}', import.meta.url)`;
        });
        if (MAKES_REQUIRE.test(text)) {
          for (const [, , name] of text.matchAll(LOADED)) {
            const whole = name.split('/').slice(0, name.startsWith('@') ? 2 : 1).join('/');
            if (!name.startsWith('node:') && !builtinModules.includes(name)) packages.set(whole, path);
          }
        }
        MAKES_REQUIRE.lastIndex = 0;
        // Comments may speak of it; code may not use it any other way.
        const left = text.replace(BESIDE, '').replace(MAKES_REQUIRE, '').replace(/\/\*[\s\S]*?\*\/|(^|\s)\/\/.*$/gm, '');
        if (/import\.meta\.(url|dirname|filename)/.test(left)) throw new Error(`${relative(surfaces, path)} finds something by its place in a way this does not know how to pack`);
        return { contents: text, loader: 'ts' };
      };
    },
  };
  for (const path of Object.values(programs)) program(path);
  for (let next = waiting.shift(); next !== undefined; next = waiting.shift()) {
    await build({
      entryPoints: [next.path],
      outfile: join(out, `${next.name}.mjs`),
      bundle: true,
      platform: 'node',
      format: 'esm',
      target: 'node24',
      minify,
      define: { CHECKS: JSON.stringify(checks) },
      ...(maps === undefined ? {} : { sourcemap: 'external' }),
      legalComments: 'none',
      logLevel: 'silent',
      // Packages written the older way ask for Node's own modules with `require`, which a module does not have.
      banner: { js: "import { createRequire as nodeRequire } from 'node:module'; globalThis.require ??= nodeRequire(import.meta.url);" },
      plugins: [beside],
    });
  }
  if (maps !== undefined) {
    mkdirSync(maps, { recursive: true });
    for (const name of readdirSync(out).filter((one) => one.endsWith('.map'))) {
      keepMap(join(out, name), join(maps, name));
      rmSync(join(out, name));
    }
  }
  const done = new Set();
  for (const [name, from] of packages) copyPackage(name, from, join(out, 'node_modules'), platform, arch, done);

  const files = readdirSync(out, { recursive: true, withFileTypes: true }).filter((entry) => entry.isFile()).map((entry) => join(entry.parentPath, entry.name)).sort();
  const hash = createHash('sha256').update(seed);
  for (const file of files) hash.update(relative(out, file).replaceAll('\\', '/')).update('\0').update(readFileSync(file)).update('\0');
  const stamp = hash.digest('hex').slice(0, 16);
  for (const file of files.filter((one) => dirname(one) === out && one.endsWith('.mjs'))) {
    const text = readFileSync(file, 'utf8');
    if (text.includes(STAMP_MARK)) writeFileSync(file, text.replaceAll(STAMP_MARK, stamp));
  }
  return { stamp, files: files.map((file) => relative(out, file).replaceAll('\\', '/')) };
}
