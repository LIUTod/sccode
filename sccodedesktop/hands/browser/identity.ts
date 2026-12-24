/**
 * What the browser tells a site of itself. It runs without a window of its own, and would then call itself another
 * product in one line, leave its version and system empty in the next, and give a screen smaller than its window: sites
 * take such a one for no person's browser and turn it away. Here it says everywhere what the same browser says with a
 * window: its own name and version, and this computer's system.
 */

import { readFileSync } from 'node:fs';
import { release } from 'node:os';

import type { Found } from './find.ts';

/** As `Emulation.setUserAgentOverride` takes it. */
export interface Identity {
  readonly userAgent: string;
  readonly userAgentMetadata: {
    readonly brands: readonly { readonly brand: string; readonly version: string }[];
    readonly fullVersionList: readonly { readonly brand: string; readonly version: string }[];
    readonly platform: string;
    readonly platformVersion: string;
    readonly architecture: string;
    readonly bitness: string;
    readonly model: '';
    readonly mobile: false;
    readonly wow64: false;
  };
}

export interface System {
  readonly platform: string;
  readonly arch: string;
  /** Its version as sites are told it. */
  readonly version: string;
}

/** Since which build of Windows its version is told as which number. */
const WINDOWS = [[26100, 19], [22621, 15], [22000, 14], [19041, 10], [18362, 8], [17763, 7]] as const;

export function windowsVersion(said: string): string {
  const build = Number(said.split('.')[2]);
  return `${String(WINDOWS.find(([since]) => build >= since)?.[1] ?? 0)}.0.0`;
}

/** This computer's. Linux is told without a version, as the browser itself does. */
export function systemHere(): System {
  const { platform, arch } = process;
  let version = '';
  if (platform === 'win32') version = windowsVersion(release());
  if (platform === 'darwin') {
    try {
      version = /<key>ProductVersion<\/key>\s*<string>([\d.]+)<\/string>/.exec(readFileSync('/System/Library/CoreServices/SystemVersion.plist', 'utf8'))?.[1] ?? '';
    } catch {
      // Told without one.
    }
  }
  return { platform, arch, version };
}

/** Each system as a browser's own line names it, whatever its version, and as the hints do. */
const SYSTEMS: Readonly<Record<string, readonly [string, string]>> = { darwin: ['Macintosh; Intel Mac OS X 10_15_7', 'macOS'], win32: ['Windows NT 10.0; Win64; x64', 'Windows'] };
/** The names a browser gives beside its engine's; one that is not known gives its engine's alone. */
const BRANDED = ['Google Chrome', 'Microsoft Edge', 'Brave'];

export function identityOf(found: Pick<Found, 'name'>, version: string, system: System = systemHere()): Identity {
  const major = version.split('.')[0]!;
  const edge = found.name === 'Microsoft Edge';
  const [inLine, platform] = SYSTEMS[system.platform] ?? ['X11; Linux x86_64', 'Linux'];
  // Among the names is one of no browser, made of the version as the browser makes it, so that sites do not count on a fixed list.
  const signs = [' ', '(', ':', '-', '.', '/', ')', ';', '=', '?', '_'];
  const seed = Number(major) || 0;
  const nobody = { brand: `Not${signs[seed % signs.length]!}A${signs[(seed + 1) % signs.length]!}Brand`, version: ['8', '99', '24'][seed % 3]! };
  const named = BRANDED.find((name) => found.name.startsWith(name));
  // The engine's own full version is not known where the browser counts its versions apart from it.
  const full = [...(named === undefined ? [] : [{ brand: named, version }]), { brand: nobody.brand, version: `${nobody.version}.0.0.0` }, { brand: 'Chromium', version: edge ? `${major}.0.0.0` : version }];
  return {
    userAgent: `Mozilla/5.0 (${inLine}) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/${major}.0.0.0 Safari/537.36${edge ? ` Edg/${major}.0.0.0` : ''}`,
    userAgentMetadata: {
      brands: full.map((one) => ({ brand: one.brand, version: one.version.split('.')[0]! })),
      fullVersionList: full,
      platform,
      platformVersion: system.version,
      architecture: system.arch.startsWith('arm') ? 'arm' : 'x86',
      bitness: system.arch === 'arm' || system.arch === 'ia32' ? '32' : '64',
      model: '',
      mobile: false,
      wow64: false,
    },
  };
}
