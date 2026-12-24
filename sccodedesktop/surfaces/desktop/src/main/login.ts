/**
 * Starting the service at login (设置 → 后台服务): on macOS a LaunchAgent that runs it with
 * `--stay`; on Linux a systemd unit that does the same (`platform/unit.ts`); on Windows (the registry's Run) and a
 * Linux without systemd (an autostart entry) this program itself with `SERVICE_ONLY`, which starts the service as a
 * process of its own and leaves without a window. Written when the person turns the setting on, and again at a start
 * where the program is in another place by then; removed when they turn it off.
 */

import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';

import { startApart } from '@sccode/service/client';

import { unitItem, unitPlace, type UnitPlace } from './platform/unit.ts';

export interface ServiceProgram {
  /** The program and its arguments, run as Node (`platform/programs.ts`). */
  readonly command: readonly string[];
  /** The home it serves. */
  readonly home: string;
}

const xml = (text: string): string => text.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;').replaceAll('"', '&quot;');

/** One label per home, so two homes' services never replace each other's. */
export const agentLabel = (home: string): string => `sccode.service.${createHash('sha256').update(home).digest('hex').slice(0, 8)}`;

/** `Interactive`: the person's terminals and the answers they read come from it, and what it starts goes by its limits; as any other kind of job the system would hold all of that back. At rest it uses nothing. */
export function launchAgent(service: ServiceProgram): string {
  const string = (text: string): string => `<string>${xml(text)}</string>`;
  return `<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
<dict>
  <key>Label</key>${string(agentLabel(service.home))}
  <key>ProgramArguments</key>
  <array>${[...service.command, '--stay'].map(string).join('')}</array>
  <key>EnvironmentVariables</key>
  <dict>
    <key>ELECTRON_RUN_AS_NODE</key>${string('1')}
    <key>SCCODE_HOME</key>${string(service.home)}
  </dict>
  <key>RunAtLoad</key><true/>
  <key>ProcessType</key>${string('Interactive')}
</dict>
</plist>
`;
}

/** Given to this program by the login item where the item cannot start the service itself: no window, only the service. */
export const SERVICE_ONLY = '--sccode-service';

/** The service started as a process of its own, to stay with no window; this one can leave. */
export const startServiceOnly = (service: ServiceProgram): void => void startApart(service.home, [...service.command, '--stay']);

/** An argument in an autostart entry's `Exec`, quoted the way the desktop entry specification reads it. */
const execArg = (text: string): string => `"${text.replaceAll('\\', '\\\\\\\\').replaceAll('"', '\\\\"').replaceAll('`', '\\\\`').replaceAll('$', '\\\\$').replaceAll('%', '%%')}"`;

/** The autostart entry on Linux: this program (`command`) with `SERVICE_ONLY`. */
export const autostartEntry = (command: readonly string[]): string =>
  ['[Desktop Entry]', 'Type=Application', 'Name=sccode', 'Comment=Keeps sccode running in the background', `Exec=${[...command, SERVICE_ONLY].map(execArg).join(' ')}`, 'Terminal=false', 'NoDisplay=true', ''].join('\n');

/** Whether this system can start the service at login. */
export const canStay = (platform: NodeJS.Platform = process.platform): boolean => ['darwin', 'win32', 'linux'].includes(platform);

export interface LoginItem {
  /** Whether the system has it, read from the system itself. */
  on(): boolean;
  set(on: boolean): void;
}

/** The part of Electron's app that reads and writes the registry's Run (Windows). */
interface Registry {
  getLoginItemSettings(options: { path: string; args: string[] }): { readonly openAtLogin: boolean; readonly executableWillLaunchAtLogin: boolean };
  setLoginItemSettings(settings: { openAtLogin: boolean; enabled: boolean; path: string; args: string[] }): void;
}
/** Windows: on when the entry is there and was not turned off in the system's own list of startup apps; turned on here, it is on there too. */
export const runItem = (app: Registry, path: string, args: readonly string[]): LoginItem => ({
  on() {
    const { openAtLogin, executableWillLaunchAtLogin } = app.getLoginItemSettings({ path, args: [...args] });
    return openAtLogin && executableWillLaunchAtLogin;
  },
  set: (on) => app.setLoginItemSettings({ openAtLogin: on, enabled: on, path, args: [...args] }),
});

/** Where each system keeps its login items, and how this program is started again: given, so tests write elsewhere. */
export interface LoginPlace {
  readonly platform: NodeJS.Platform;
  /** macOS: the person's LaunchAgents. */
  readonly agents: string;
  /** Linux: the autostart folder. */
  readonly autostart: string;
  /** Linux: where systemd keeps the person's units. */
  readonly units: UnitPlace;
  /** Windows: the registry's Run, through Electron. */
  readonly run?: LoginItem;
  /** This program, and what it needs to be started again (its folder, while developing). */
  readonly command: readonly string[];
}

export function loginItem(service: ServiceProgram, place: LoginPlace): LoginItem {
  if (place.platform === 'win32' && place.run !== undefined) return place.run;
  const [folder, path, text] =
    place.platform === 'darwin'
      ? [place.agents, join(place.agents, `${agentLabel(service.home)}.plist`), launchAgent(service)]
      : [place.autostart, join(place.autostart, `${agentLabel(service.home)}.desktop`), autostartEntry(place.command)];
  const file: LoginItem = {
    // A desktop's own list of startup programs turns an entry off by a line in it.
    on: () => existsSync(path) && !/^(?:Hidden\s*=\s*true|X-GNOME-Autostart-enabled\s*=\s*false)\s*$/im.test(readFileSync(path, 'utf8')),
    set(on) {
      if (on) {
        // Written again only when it says something else: the program moved, or was updated.
        if (existsSync(path) && readFileSync(path, 'utf8') === text) return;
        mkdirSync(folder, { recursive: true });
        writeFileSync(path, text);
      } else rmSync(path, { force: true });
    },
  };
  if (place.platform !== 'linux') return file;
  return unitItem({ name: agentLabel(service.home), command: [...service.command, '--stay'], env: { ELECTRON_RUN_AS_NODE: '1', SCCODE_HOME: service.home } }, place.units, file);
}

/**
 * While it is on, it starts this program from where it is now: moved or replaced since, the item would start nothing.
 * `exe` in a folder macOS makes for one run of a program it was not told to trust: that place is gone after it.
 */
export function renewLogin(item: LoginItem, exe: string): void {
  if (exe.includes('/AppTranslocation/')) return;
  try {
    if (item.on()) item.set(true);
  } catch {
    // Left as it was: the setting says what is wrong when it is opened.
  }
}

/** The usual places, for this system. */
export const loginPlace = (command: readonly string[], run?: LoginItem): LoginPlace => ({
  platform: process.platform,
  agents: join(homedir(), 'Library', 'LaunchAgents'),
  autostart: join(process.env['XDG_CONFIG_HOME'] ?? join(homedir(), '.config'), 'autostart'),
  units: unitPlace(),
  ...(run === undefined ? {} : { run }),
  command,
});
