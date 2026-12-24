// The switches built into the packed program (Electron's fuses): what it does not need is off for good, so nobody who
// can only start it, or set its environment, gets a debugger or code of their own into it. electron-builder flips them
// before it signs; `wrongFuses` reads them back from the program that came out.

import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';

export const FUSES = {
  // The service and the relay are this program run as Node (`src/main/platform/programs.ts`).
  runAsNode: true,
  // NODE_OPTIONS and NODE_EXTRA_CA_CERTS: a way to load any code into the window's process and the service.
  enableNodeOptionsEnvironmentVariable: false,
  // --inspect and its like, and the signal (SIGUSR1) that opens the same port.
  enableNodeCliInspectArguments: false,
  // The app is `app.asar` and nothing else, and its contents are the ones packed (macOS and Windows check it; Linux does not).
  onlyLoadAppFromAsar: true,
  enableEmbeddedAsarIntegrityValidation: true,
  // Stays on: the window is a page of `app.asar` opened from `file://`, which is not found without it (tried on
  // Electron 45: ERR_FILE_NOT_FOUND, an empty window). The page runs only its own scripts (`index.html`) and goes nowhere.
  grantFileProtocolExtraPrivileges: true,
};

/** Their places in the program, after a mark, a version byte and their number. */
const MARK = Buffer.from('dL7pKGdnNz796PbbjQWNKmHXBZaB9tsX');
const PLACE = { runAsNode: 0, enableNodeOptionsEnvironmentVariable: 2, enableNodeCliInspectArguments: 3, enableEmbeddedAsarIntegrityValidation: 4, onlyLoadAppFromAsar: 5, grantFileProtocolExtraPrivileges: 7 };

/** How one program's switches stand; undefined where there are none. */
export function fusesIn(program) {
  const at = program.indexOf(MARK);
  if (at < 0) return undefined;
  const from = at + MARK.length + 2;
  return Object.fromEntries(Object.entries(PLACE).map(([name, place]) => [name, program[from + place] === '1'.charCodeAt(0)]));
}

const files = (folder) =>
  readdirSync(folder, { withFileTypes: true }).flatMap((entry) => {
    const path = join(folder, entry.name);
    return entry.isDirectory() ? files(path) : entry.isFile() ? [path] : [];
  });

/** What stands otherwise than it should in an unpacked app: one line each. */
export function wrongFuses(folder) {
  // The program with the switches is the largest file by far.
  const found = files(folder)
    .filter((path) => statSync(path).size > 40 * 1024 * 1024)
    .map((path) => fusesIn(readFileSync(path)))
    .find((fuses) => fuses !== undefined);
  if (found === undefined) return ['no switches found in the program'];
  return Object.entries(FUSES).flatMap(([name, on]) => (found[name] === on ? [] : [`${name} is ${found[name] ? 'on' : 'off'}`]));
}
