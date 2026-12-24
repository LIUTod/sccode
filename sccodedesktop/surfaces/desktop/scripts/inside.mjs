// What must not be in a package that anyone can download: this computer's folders, keys, source maps (they hold the
// sources and where they were), links out of it, a home's own files, the self-test and its fake model, and names the person gives. Looked for in every byte of the app as
// it is unpacked, the archive of the window among them; `package.mjs` runs it on what each package is made from, so
// nothing is made that did not pass.

import { lstatSync, readdirSync, readFileSync, readlinkSync } from 'node:fs';
import { homedir } from 'node:os';
import { basename, dirname, isAbsolute, join, relative, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';

const REPOSITORY_FOLDER = join(dirname(fileURLToPath(import.meta.url)), '..', '..', '..');

/** Files that are someone's, by name. `*.pem`: a key, or a certificate that has no business here. */
const FILES = [/\.map$/, /\.(pem|key|p12|pfx|keychain|mobileprovision)$/i, /^\.env(\..*)?$/, /^(models|prefs|updates)\.json$/, /^service\.(lock|sock)$/, /^\.DS_Store$/, /\.(jsonl|log)$/, /\.tsbuildinfo$/];
/** In the bytes of any file. */
const EVERYWHERE = [
  ['a private key', /-----BEGIN [A-Z ]*PRIVATE KEY-----(\\n|\s)+[A-Za-z0-9+/=]{40}/],
  ['a key of a model service', /\bsk-(?:ant-|proj-)?[A-Za-z0-9_-]{32,}/],
  ['a token of a code host', /\b(?:gh[pousr]_[A-Za-z0-9]{36}|github_pat_[A-Za-z0-9_]{50,}|glpat-[A-Za-z0-9_-]{20,})/],
  ['a key of a cloud', /\bAKIA[0-9A-Z]{16}\b/],
];
/** In our own files only: the libraries' programs name the folders of whoever built them. */
const OURS = [
  ['a folder of someone’s home', /(?:\/Users\/|\/home\/|[A-Z]:\\{1,2}Users\\{1,2})(?!runner\b)[\w.-]{2,}[/\\]/],
  ['a source map', /sourceMappingURL=(?!data:)[\w./-]+\.map|"sourcesContent"\s*:/],
  ['a folder of the package manager', /node_modules\/\.pnpm\//],
];
/** Of the self-test and the model that answers from a script: in our own files, unless the app is made to be tested. */
const CHECKING = [['something only checks need', /SCCODE_FAKE_MODEL|SCCODE_(?:SELFTEST|SHOT)(?!_)|selftest-seed|sk-selftest/]];
const own = (path) => /(^|[/\\])(app\.asar|service[/\\](?!node_modules[/\\]).+)$/.test(path);

/** Everything in a folder; what a link leads to is not. */
const entries = (folder) => readdirSync(folder, { withFileTypes: true }).flatMap((entry) => [entry, ...(entry.isDirectory() ? entries(join(folder, entry.name)) : [])]);
const files = (folder) => entries(folder).flatMap((entry) => (entry.isFile() ? [join(entry.parentPath, entry.name)] : []));

/**
 * What was made for the app's service (`host.mjs`) and is not in the app, whole: one line each. A module loaded only when
 * first needed is missed by no one until then.
 */
export function missingFrom(host, folder) {
  const packed = entries(folder).find((entry) => entry.isDirectory() && entry.name === 'service' && basename(entry.parentPath).toLowerCase() === 'resources');
  if (packed === undefined) return ['the service is not in it'];
  return files(host)
    .map((path) => relative(host, path))
    .filter((path) => (lstatSync(join(packed.parentPath, 'service', path), { throwIfNoEntry: false })?.size ?? -1) !== lstatSync(join(host, path)).size)
    .map((path) => `${join('service', path)}: made for it, and not in it as it was made`);
}

/** What is wrong in an unpacked app: one line each, saying where. `names`: words that must not be in it, any case; `checks`: made to be tested; `key`: the public key it must know its updates by. */
export function wrongInside(folder, { names = [], checks = false, key, home = homedir(), repository = REPOSITORY_FOLDER } = {}) {
  const wrong = [];
  // A folder's name is looked for as every system writes it: in JavaScript a backslash is written twice.
  // The home of a hosted runner is nobody's, and programs of the libraries, built on one too, name it.
  const places = [...new Set([...(/^runner(admin)?$/.test(basename(home)) ? [] : [home]), repository].flatMap((path) => [path, path.split(sep).join('/'), path.replaceAll('\\', '\\\\')]))].filter((path) => path.length > 3);
  for (const entry of entries(folder)) {
    if (!entry.isSymbolicLink()) continue;
    const to = readlinkSync(join(entry.parentPath, entry.name));
    if (isAbsolute(to) || relative(folder, resolve(entry.parentPath, to)).startsWith('..')) wrong.push(`${relative(folder, join(entry.parentPath, entry.name))}: a link to ${to}, which is not in it`);
  }
  for (const path of files(folder)) {
    const where = relative(folder, path);
    if (FILES.some((name) => name.test(basename(path)))) wrong.push(`${where}: a file that does not belong in a package`);
    if (lstatSync(path).size === 0) continue;
    if (key !== undefined && basename(path) === 'app.asar' && !readFileSync(path, 'latin1').includes(key)) wrong.push(`${where}: packed without PUBLIC_KEY as source.ts has it, so it could never be updated`);
    // Each byte is one letter: programs are read like text, and nothing in them is lost.
    const text = readFileSync(path, 'latin1');
    const utf8 = (word) => Buffer.from(word, 'utf8').toString('latin1');
    for (const place of places) if (text.includes(utf8(place))) wrong.push(`${where}: the folder ${place}`);
    for (const [what, pattern] of [...EVERYWHERE, ...(own(path) ? [...OURS, ...(checks ? [] : CHECKING)] : [])]) {
      const found = pattern.exec(text);
      if (found !== null) wrong.push(`${where}: ${what} (${what.includes('key') || what.includes('token') ? `${found[0].slice(0, 12)}…` : found[0]})`);
    }
    // `service/agents/` is where the other agents a conversation can be brought in from are named.
    if (!own(path) || names.length === 0 || /(^|[/\\])service[/\\]agents[/\\]/.test(path)) continue;
    const lower = text.toLowerCase();
    for (const name of names) if (lower.includes(utf8(name.toLowerCase()))) wrong.push(`${where}: the name ${name}`);
  }
  return wrong;
}
