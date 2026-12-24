// Reads the places in someone's log or error report: what goes out has short names and no maps, and the maps made when
// it was packed (dist/maps/<version>) say which line of the sources each place is.
// node scripts/where.mjs <folder of maps> < log
// The folder: `window`, or `service-<system>-<processor>`, of the version the log is from.

import { existsSync, readFileSync } from 'node:fs';
import { SourceMap } from 'node:module';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

/** The log with each `<file>.js:<line>:<column>` the maps know as the place in the sources, and the name there when it had one. */
export function where(log, maps) {
  const known = new Map();
  const mapOf = (name) => {
    if (!known.has(name)) known.set(name, existsSync(join(maps, `${name}.map`)) ? new SourceMap(JSON.parse(readFileSync(join(maps, `${name}.map`), 'utf8'))) : undefined);
    return known.get(name);
  };
  return log.replace(/(?:[\w.+-]+:\/\/)?(?:[^\s():]|:(?=[\\/]))*?([\w-]+\.(?:m|c)?js):(\d+):(\d+)/g, (whole, name, line, column) => {
    const found = mapOf(name)?.findEntry(Number(line) - 1, Number(column) - 1);
    if (found?.originalSource === undefined) return whole;
    return `${found.originalSource}:${String(found.originalLine + 1)}:${String(found.originalColumn + 1)}${found.name === undefined ? '' : ` [${found.name}]`}`;
  });
}

if (process.argv[1] === fileURLToPath(import.meta.url)) process.stdout.write(where(readFileSync(0, 'utf8'), process.argv[2] ?? '.'));
