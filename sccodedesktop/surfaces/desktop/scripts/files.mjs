// The names of a release's files. Fixed: the app before this one (SC CODE) looks for its update by the end of the name
// (`-MAC.dmg`, `-WINDOWS.exe`, `-LINUX.deb`), so these three are what it must be given; the others end otherwise.

const ENDS = {
  'darwin-arm64': '-MAC',
  'darwin-x64': '-MAC-INTEL',
  'win32-x64': '-WINDOWS',
  'win32-arm64': '-WINDOWS-ARM64',
  'linux-x64': '-LINUX',
};

/** A file of one system and processor (`darwin-arm64`), without its kind. */
export const named = (slot, version) => `SCCODE-V${version}${ENDS[slot]}`;

/** The file each computer's update is (`updater.ts`, `slot`), and those a person downloads by hand. */
export const FILES = Object.fromEntries(Object.entries({ 'darwin-arm64': 'zip', 'darwin-x64': 'zip', 'win32-x64': 'exe', 'win32-arm64': 'exe', 'linux-x64': 'AppImage' }).map(([slot, kind]) => [slot, (version) => `${named(slot, version)}.${kind}`]));
export const BY_HAND = [['darwin-arm64', 'dmg'], ['darwin-x64', 'dmg'], ['linux-x64', 'deb']].map(([slot, kind]) => (version) => `${named(slot, version)}.${kind}`);
