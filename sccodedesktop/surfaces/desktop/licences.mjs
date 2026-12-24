// What is bundled with the desktop, each with its licence, as a text beside the app (many licences ask that their words
// go with every copy): the packages esbuild took into the window's
// files (from its own account of them), those the service runs from source (its dependencies, and theirs), the
// program that runs it all, and the model catalogue. Written to out/NOTICES.txt when the desktop is built; `package.mjs` puts it in the app's
// folder of resources, outside the archive, where it can be opened.

import { existsSync, readdirSync, readFileSync, realpathSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';

const read = (path) => JSON.parse(readFileSync(path, 'utf8'));

/** The folder of the package a file belongs to. */
function packageOf(file) {
  const at = file.lastIndexOf('node_modules/');
  if (at < 0) return undefined;
  const [first, second] = file.slice(at + 'node_modules/'.length).split('/');
  return join(file.slice(0, at), 'node_modules', first.startsWith('@') ? join(first, second) : first);
}

/** What a folder says of itself: name, version, licence, and the licence's text when it carries one. */
function said(folder) {
  const about = read(join(folder, 'package.json'));
  const file = readdirSync(folder).find((name) => /^(licen[cs]e|copying)/i.test(name));
  const licence = typeof about.license === 'string' ? about.license : (about.license?.type ?? about.licenses?.map((one) => one.type).join(' OR ') ?? '');
  return { name: about.name, version: about.version, licence, ...(file === undefined ? {} : { text: readFileSync(join(folder, file), 'utf8').trim() }) };
}

export function writeLicences(metafiles, here, out) {
  const folders = new Set();
  for (const { inputs } of metafiles) for (const file of Object.keys(inputs)) {
    const folder = packageOf(resolve(here, file).replaceAll('\\', '/'));
    if (folder !== undefined && existsSync(join(folder, 'package.json'))) folders.add(realpathSync(folder));
  }
  // The service's: from each of our own packages that has any, down through what each of those needs.
  const root = join(here, '..', '..');
  const follow = (folder, needs) => {
    for (const name of Object.keys(needs ?? {})) {
      if (name.startsWith('@sccode/')) continue;
      for (let up = folder; ; up = dirname(up)) {
        const found = join(up, 'node_modules', name);
        if (existsSync(join(found, 'package.json'))) {
          const real = realpathSync(found);
          if (!folders.has(real)) {
            folders.add(real);
            follow(real, read(join(real, 'package.json')).dependencies);
          }
          break;
        }
        if (dirname(up) === up) break;
      }
    }
  };
  for (const name of ['home', 'kernel', 'model', 'hands', 'session', 'ruler', 'surfaces/service']) {
    const file = join(root, name, 'package.json');
    if (existsSync(file)) follow(join(root, name), read(file).dependencies);
  }
  folders.add(realpathSync(join(here, 'node_modules/electron')));
  const all = [...folders].map(said).filter((one) => one.name !== undefined && !String(one.name).startsWith('@sccode/'));
  const once = [...new Map(all.map((one) => [`${one.name}@${one.version}`, one])).values()].sort((a, b) => a.name.localeCompare(b.name));
  const catalogue = readFileSync(join(root, 'model/catalog.licence.txt'), 'utf8').trim();
  const line = '='.repeat(80);
  const of = ({ name, version, licence, text }) => [line, `${name} ${version}${licence === '' ? '' : ` (${licence.replace(/^\(|\)$/g, '')})`}`, line, '', text ?? 'The package names its licence and carries no text of it.', ''].join('\n');
  writeFileSync(join(out, 'NOTICES.txt'), `sccode is built with the software below. Each part keeps its own licence.\n\n${[...once.map(of), [line, 'The model catalogue', line, '', catalogue, ''].join('\n')].join('\n')}`);
}
