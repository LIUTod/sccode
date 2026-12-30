/**
 * The computer, as far as a fault can depend on it: its system by the name and version people know, its model, its
 * processor and its memory. Nothing that is of one computer alone: no serial number, and not its name, which mostly has
 * the person's in it. (What the model is told of the computer is `computerName` in `prompt.ts`.)
 *
 * What cannot be had is not there; nothing here throws, and no one waits long for it.
 */

import { execFile } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { release, totalmem, version } from 'node:os';

import { printedText } from '@sccode/hands/encoding';
import { programAt } from '@sccode/home/store';

export interface Machine {
  /** "macOS 26.1", "Windows 11 Pro 24H2", "Ubuntu 24.04.2 LTS". */
  readonly system?: string;
  readonly arch?: string;
  /** What its maker calls it, and who that is where the name does not say. */
  readonly model?: string;
  /** Its processor, on a Mac: elsewhere the model says nothing of it, and neither does this. */
  readonly chip?: string;
  /** What is fitted, in GB. */
  readonly memory?: number;
}

/** What a system says of itself, as it says it. */
export interface Says {
  readonly platform: NodeJS.Platform;
  /** What sccode was built for, which another computer may translate. */
  readonly arch: string;
  readonly release: string;
  readonly version: string;
  /** In bytes; Windows and Linux leave out what they keep for the hardware. */
  readonly memory: number;
  /** A file of the system's; undefined where there is none. */
  readonly read: (path: string) => string | undefined;
  /** What a program of the system's prints; undefined where it cannot be asked. */
  readonly run: (program: string, args: readonly string[]) => Promise<string | undefined>;
}

/** A program that answers at all does so in a hundredth of a second, on Windows in a tenth. */
const LIMIT_MS = 5000;
/** Whoever asks waits no longer than this: the rest is there the next time. */
const MOST_MS = 1500;

/** Where a maker's program was not given a name it says so, in words of its own. */
const NO_NAME = /^(?:|system (?:manufacturer|product name|version)|to be filled by o\.?e\.?m\.?|default(?: string)?|not (?:specified|applicable|defined|available)|none|n\/a|unknown|invalid|o\.?e\.?m\.?|all series|empty|product name|[\dx.]{1,4})$/i;
const nameIn = (said: string | undefined): string | undefined => {
  const name = said?.replace(/[\s\u0000]+/g, ' ').trim() ?? '';
  return NO_NAME.test(name) ? undefined : name;
};
interface Named {
  readonly maker?: string | undefined;
  readonly name?: string | undefined;
}
/** The model by its maker and its name; one put together by hand is known by its board. */
function modelOf(system: Named & { readonly version?: string | undefined }, board: Named): string | undefined {
  // This maker's name for it is a number for its shops; the one people know stands as its version.
  const name = (/^lenovo\b/i.test(system.maker ?? '') ? nameIn(system.version) : undefined) ?? nameIn(system.name);
  const [maker, its] = name === undefined ? [nameIn(board.maker), nameIn(board.name)] : [nameIn(system.maker), name];
  if (its === undefined || maker === undefined) return its;
  return its.toLowerCase().startsWith(maker.split(/[\s,.]/)[0]!.toLowerCase()) ? its : `${maker} ${its}`;
}

/** So much is fitted: sizes are even, and a system that counts less keeps the rest for itself. */
const fitted = (bytes: number): number => {
  const gb = bytes / 2 ** 30;
  return Number.isInteger(gb) ? gb : 2 * Math.ceil(gb / 2);
};

type Known = { -readonly [K in keyof Machine]: Machine[K] };
const put = <K extends keyof Machine>(known: Known, key: K, value: Known[K] | undefined): void => {
  if (value !== undefined) known[key] = value;
};

async function askMac({ read, run }: Says, known: Known): Promise<void> {
  // Its own version: the kernel's, which `release` gives, is another number.
  const own = /<key>ProductVersion<\/key>\s*<string>([^<]+)<\/string>/.exec(read('/System/Library/CoreServices/SystemVersion.plist') ?? '')?.[1];
  put(known, 'system', own === undefined ? undefined : `macOS ${own}`);
  const lines = ((await run('/usr/sbin/sysctl', ['-n', 'hw.model', 'machdep.cpu.brand_string'])) ?? '').split('\n').map((line) => line.trim());
  // A line for each that it knows: told apart by their form, not by their place.
  const isModel = (line: string): boolean => /^[A-Za-z]+\d+,\d+$/.test(line);
  put(known, 'model', lines.find(isModel));
  put(known, 'chip', lines.find((line) => line !== '' && !isModel(line))?.replace(/\((?:R|TM)\)/g, ''));
  if (known.chip?.startsWith('Apple') === true) known.arch = 'arm64';
}

const BIOS = 'HKLM\\HARDWARE\\DESCRIPTION\\System\\BIOS';
const CURRENT = 'HKLM\\SOFTWARE\\Microsoft\\Windows NT\\CurrentVersion';
async function askWindows({ version, release, run }: Says, known: Known): Promise<void> {
  // 11 may call itself 10: its builds begin at 22000.
  const own = version.startsWith('Windows') ? (Number(release.split('.')[2]) >= 22_000 ? version.replace(/^Windows 10\b/, 'Windows 11') : version) : 'Windows';
  known.system = `${own} ${release}`.trim();
  const values = async (...args: readonly string[]): Promise<(name: string) => string | undefined> => {
    const printed = (await run('reg', ['query', ...args])) ?? '';
    return (name) => new RegExp(`^[ \\t]*${name}[ \\t]+REG_SZ[ \\t]*(.*?)[ \\t\\r]*$`, 'im').exec(printed)?.[1];
  };
  const [bios, current] = await Promise.all([values(BIOS), values(CURRENT, '/v', 'DisplayVersion')]);
  // As its settings show it; older ones have none.
  const shown = nameIn(current('DisplayVersion'));
  if (shown !== undefined) known.system = `${own} ${shown}`;
  put(known, 'model', modelOf({ maker: bios('SystemManufacturer'), name: bios('SystemProductName'), version: bios('SystemVersion') }, { maker: bios('BaseBoardManufacturer'), name: bios('BaseBoardProduct') }));
}

function askLinux({ release, read }: Says, known: Known): void {
  const file = read('/etc/os-release') ?? read('/usr/lib/os-release') ?? '';
  // As a shell would read it.
  const value = (name: string): string | undefined => new RegExp(`^${name}=(.*)$`, 'm').exec(file)?.[1]?.trim().replace(/^(["'])(.*)\1$/, '$2').replace(/\\(.)/g, '$1');
  const own = value('NAME');
  known.system = value('PRETTY_NAME') ?? (own === undefined ? `Linux ${release}` : [own, value('VERSION_ID')].filter((one) => one !== undefined).join(' '));
  const dmi = (name: string): string | undefined => read(`/sys/class/dmi/id/${name}`);
  put(known, 'model', modelOf({ maker: dmi('sys_vendor'), name: dmi('product_name'), version: dmi('product_version') }, { maker: dmi('board_vendor'), name: dmi('board_name') }) ?? nameIn(read('/proc/device-tree/model')));
}

/** Puts what a system says of itself into `known`: what its files say at once, the rest as its programs answer. */
async function ask(says: Says, known: Known): Promise<void> {
  const { platform, arch, release, memory } = says;
  known.arch = arch;
  known.memory = fitted(memory);
  if (platform === 'darwin') await askMac(says, known);
  else if (platform === 'win32') await askWindows(says, known);
  else if (platform === 'linux') askLinux(says, known);
  else known.system = `${platform} ${release}`;
}

/** Asks once; each time it is called, what is known by then, after no more than `most` ms. */
export function asking(says: Says): (most?: number) => Promise<Machine> {
  const known: Known = {};
  let asked: Promise<void> | undefined;
  return async (most = MOST_MS) => {
    asked ??= ask(says, known).catch(() => undefined);
    let timer: NodeJS.Timeout | undefined;
    await Promise.race([asked, new Promise<void>((done) => (timer = setTimeout(done, most)))]);
    clearTimeout(timer);
    return { ...known };
  };
}

const read = (path: string): string | undefined => {
  try {
    return readFileSync(path, 'utf8');
  } catch {
    return undefined;
  }
};
const run = (program: string, args: readonly string[]): Promise<string | undefined> =>
  new Promise((done) => {
    // What it printed counts, also where it did not know everything it was asked for.
    execFile(programAt(program), [...args], { encoding: 'buffer', timeout: LIMIT_MS, killSignal: 'SIGKILL', windowsHide: true }, (_error, out) => done(printedText(out)));
  });

/** This computer. */
export const machineHere = asking({ platform: process.platform, arch: process.arch, release: release(), version: version(), memory: totalmem(), read, run });
