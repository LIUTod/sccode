/**
 * Outside services known beforehand, which the person connects with one press and the agent by name: each only a
 * record of where it comes from, which version, what it is started with, what has to be on this computer, and the one
 * call that shows whether everything behind it answers. Nothing in the program knows any of them by name: how one is
 * mended is worked out from what it says is wrong. Another one is another record here.
 */

import { existsSync } from 'node:fs';
import { join } from 'node:path';

import { expandService, valueOf, type ServiceSettings } from '@sccode/home/store';
import { commandPath, type Environment } from '@sccode/hands';

export interface Preset {
  /** What it is connected as, unless another name is given. */
  readonly id: string;
  /** The program it works in. */
  readonly title: string;
  readonly by: string;
  readonly version: string;
  readonly license: string;
  /** Where its source is. */
  readonly page: string;
  /** Its folders by the variables that say where such are on this computer: filled in when it is connected (`settingsOf`). */
  readonly settings: Extract<ServiceSettings, { readonly command: string }>;
  /** Commands it is started with or brought by, looked for on the PATH; `page`: where each comes from. */
  readonly needs: readonly { readonly command: string; readonly name: string; readonly page: string }[];
  /** The program itself: the oldest version that will do, and where it usually is, by system (a command stands for itself on the PATH). */
  readonly program: { readonly name: string; readonly least: string; readonly page: string; readonly places: Readonly<Partial<Record<NodeJS.Platform, readonly string[]>>> };
  /** What has to be in the program for it to answer. */
  readonly part: { readonly name: string; readonly version: string };
  /** A tool that only looks: its answer comes from the program itself. */
  readonly asks: { readonly tool: string; readonly args: Readonly<Record<string, unknown>> };
  /** What is to be known of the program's side, for the agent: facts, no order of steps. */
  readonly facts: string;
}

/** Where uv keeps the Python it brings, when this computer has none that will do. */
const UV_OWN: readonly string[] = process.platform === 'win32' ? ['${APPDATA:-~/AppData/Roaming}/uv'] : ['${XDG_DATA_HOME:-~/.local/share}/uv'];
const UV = { command: 'uvx', name: 'uv', page: 'https://docs.astral.sh/uv/' };

const GODOT_KEEPS: Readonly<Partial<Record<NodeJS.Platform, string>>> = { darwin: '~/Library/Application Support/godot-ai', win32: '${LOCALAPPDATA:-~/AppData/Local}/godot-ai' };

export const PRESETS: readonly Preset[] = [
  {
    id: 'blender',
    title: 'Blender',
    by: 'Blender Lab',
    version: '1.0.3',
    license: 'GPL-3.0-or-later',
    page: 'https://projects.blender.org/lab/blender_mcp',
    settings: {
      command: 'uvx',
      args: ['--from', 'git+https://projects.blender.org/lab/blender_mcp.git@2cea8d566dde07fbac28a61d698909d69724e853#subdirectory=mcp', 'blender-mcp'],
      writes: UV_OWN,
      preset: 'blender',
    },
    needs: [UV, { command: 'git', name: 'Git', page: 'https://git-scm.com/downloads' }],
    program: {
      name: 'Blender',
      least: '5.1',
      page: 'https://www.blender.org/download/',
      places: { darwin: ['/Applications/Blender.app', '~/Applications/Blender.app', 'blender'], win32: ['%ProgramFiles%\\Blender Foundation', 'blender'], linux: ['blender', '/snap/bin/blender', '/var/lib/flatpak/app/org.blender.Blender'] },
    },
    part: { name: 'MCP', version: '1.0.3' },
    asks: { tool: 'get_objects_summary', args: {} },
    facts:
      'It reaches a running Blender (5.1 or later) at localhost:9876, where the add-on "mcp" 1.0.3 listens once it is enabled and online access is allowed (Preferences > System; --online-mode for one start). It looks whether it is allowed when Blender starts: allowed in one that is open, it listens from the next start on, or once Start MCP Bridge Server is pressed in its preferences. Without a window it is `blender --background --online-mode <file> --command blender_mcp`; screenshots are not available then. The add-on is the folder addon/blender_mcp_addon of https://projects.blender.org/lab/blender_mcp at the tag v1.0.3, brought by git. Blender\'s own command line builds and installs it: `blender --command extension build --source-dir <folder> --output-dir <folder>`, `blender --command extension install-file --repo user_default --enable <zip>`; on macOS the program is Blender.app/Contents/MacOS/Blender. Tools whose names end in _for_cli start Blender themselves, from BLENDER_PATH or the PATH, and need no add-on. What its tools do in Blender happens outside the sandbox and is not part of a checkpoint.',
  },
  {
    id: 'godot',
    title: 'Godot',
    by: 'hi-godot',
    version: '4.6.6',
    license: 'MIT',
    page: 'https://github.com/hi-godot/godot-ai',
    settings: {
      command: 'uvx',
      // The versions of Python it is made for: uv takes the newest there is, whatever upper bound a package names.
      args: ['--python', '>=3.11,<3.15', '--from', 'godot-ai==4.6.6', 'godot-ai', 'attach', '--disable-telemetry'],
      // Nothing is told of how it is used, and no newer version of what it is made with is asked for.
      env: { GODOT_AI_DISABLE_TELEMETRY: 'true', FASTMCP_CHECK_FOR_UPDATES: 'off' },
      writes: [...UV_OWN, GODOT_KEEPS[process.platform] ?? '${XDG_CONFIG_HOME:-~/.config}/godot-ai'],
      preset: 'godot',
    },
    needs: [UV],
    program: {
      name: 'Godot',
      least: '4.7',
      page: 'https://godotengine.org/download/',
      places: { darwin: ['/Applications/Godot.app', '~/Applications/Godot.app', '/Applications/Godot_mono.app', 'godot'], win32: ['godot', '%ProgramFiles%\\Godot'], linux: ['godot', '/var/lib/flatpak/app/org.godotengine.Godot'] },
    },
    part: { name: 'Godot AI', version: '4.6.6' },
    asks: { tool: 'editor_state', args: {} },
    facts:
      'It reaches the Godot editor (4.7 or later) that has a project open, not in headless mode, with the plugin Godot AI 4.6.6 enabled in that project. The plugin is the folder addons/godot_ai of https://github.com/hi-godot/godot-ai/releases/download/v4.6.6/godot-ai-v4-plugin.zip (sha256 b4a56d4409966e98faa13c44a32f5d414457147735f7ff822b24bc19747aae8f), put beside project.godot; it is enabled in Project Settings > Plugins, which project.godot keeps as enabled=PackedStringArray("res://addons/godot_ai/plugin.cfg") under [editor_plugins], read when the project is opened. Enabled, it adds an autoload of its own, _mcp_game_helper, to project.godot. The plugin connects to the service at ports 8642 and 9500 of this computer. It tells its makers how it is used unless that is turned off, in its dock (Clients & Tools > Settings > Telemetry) or with GODOT_AI_DISABLE_TELEMETRY=true where the editor is started. What its tools change in the open project is in its files once the scene is saved.',
  },
];

export const presetOf = (id: string | undefined): Preset | undefined => (id === undefined ? undefined : PRESETS.find((one) => one.id === id));

/** What it is connected with on this computer. */
export const settingsOf = (preset: Preset, env: Environment): Preset['settings'] => expandService(preset.settings, env).settings as Preset['settings'];

/** `~/…` and `%NAME%` as this computer has them: on Windows one name whatever its case, and some shells hand it on in capitals. */
const placeIn = (path: string, env: Environment): string => path.replace(/^~(?=\/)/, env['HOME'] ?? env['USERPROFILE'] ?? '~').replace(/%(\w+)%/g, (whole, name: string) => valueOf(env, name) ?? whole);

/** Where a program is, of the places it usually is in; undefined when it is in none of them, which does not say it is not there. */
export function seenAt(places: readonly string[], env: Environment): string | undefined {
  for (const place of places) {
    if (!/[\\/]/.test(place)) {
      const found = commandPath(place, env, '/');
      if (found !== undefined) return found;
      continue;
    }
    const path = join(placeIn(place, env));
    if (existsSync(path)) return path;
  }
  return undefined;
}
