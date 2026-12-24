/**
 * Starting the service at login on a Linux that systemd runs: a unit of the person's own, in place of an autostart
 * entry. It also starts where there is no desktop (a server reached over ssh), its log and state are where the person
 * looks for a service's, and it is stopped in order at logout. Elsewhere the autostart entry stays (`login.ts`).
 *
 * Turned on, it is a file and a link to it in the `.wants` folder of what it starts with, which is all that
 * `systemctl --user enable` does; so what the system has is read from there, and nothing waits for a command.
 */

import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';

export interface Unit {
  /** Without `.service`: one per home (`login.ts`, `agentLabel`). */
  readonly name: string;
  /** The program and its arguments (`programs.ts`), and what its environment has beside the person's. */
  readonly command: readonly string[];
  readonly env: Readonly<Record<string, string>>;
}

/** Quoted as systemd reads it: `%` begins one of its own words, and `$` a variable everywhere but in the program's path. */
const quoted = (text: string): string => `"${text.replaceAll('\\', '\\\\').replaceAll('"', '\\"').replaceAll('%', '%%')}"`;
const argument = (text: string): string => quoted(text).replaceAll('$', '$$$$');

export function unitText({ command: [program = '', ...args], env }: Unit, target: string): string {
  return [
    '[Unit]',
    'Description=sccode in the background',
    `After=${target}`,
    '',
    '[Service]',
    ...Object.entries(env).map(([name, value]) => `Environment=${quoted(`${name}=${value}`)}`),
    `ExecStart=${[quoted(program), ...args.map(argument)].join(' ')}`,
    '',
    '[Install]',
    `WantedBy=${target}`,
    '',
  ].join('\n');
}

export interface UnitPlace {
  /** The person's units (`~/.config/systemd/user`). */
  readonly folder: string;
  /** Whether systemd runs this session. */
  readonly there: boolean;
  /** Whether the desktop tells systemd when it is up (`graphical-session.target`). */
  graphical(): boolean;
}

const TARGETS = ['graphical-session.target', 'default.target'] as const;

/** The unit where systemd is, and `other` (the autostart entry) where it is not; never both. */
export function unitItem(unit: Unit, place: UnitPlace, other: { on(): boolean; set(on: boolean): void }): { on(): boolean; set(on: boolean): void } {
  const file = join(place.folder, `${unit.name}.service`);
  const links = TARGETS.map((target) => join(place.folder, `${target}.wants`, `${unit.name}.service`));
  const remove = (): void => {
    for (const path of [...links, file]) rmSync(path, { force: true });
  };
  return {
    // A link whose file is gone starts nothing: `existsSync` follows it.
    on: () => (place.there && links.some((link) => existsSync(link))) || other.on(),
    set(on) {
      if (!on || !place.there) {
        remove();
        other.set(on);
        return;
      }
      // With the desktop where it says it is up: then the session's own environment (its display, its keys) is there.
      // Where it does not, that target never comes, and the service starts with the login itself.
      const target = place.graphical() ? TARGETS[0] : TARGETS[1];
      const text = unitText(unit, target);
      const link = links[TARGETS.indexOf(target)]!;
      if (!(existsSync(link) && links.filter((one) => existsSync(one)).length === 1 && readFileSync(file, 'utf8') === text)) {
        remove();
        mkdirSync(join(link, '..'), { recursive: true });
        writeFileSync(file, text);
        symlinkSync(join('..', `${unit.name}.service`), link);
      }
      // One kept from before systemd was found: the service would be started twice.
      other.set(false);
    },
  };
}

/** The usual place. */
export const unitPlace = (env: NodeJS.ProcessEnv = process.env): UnitPlace => ({
  folder: join(env['XDG_CONFIG_HOME'] ?? join(homedir(), '.config'), 'systemd', 'user'),
  // The first says that systemd runs the system (sd_booted(3)), the second that it runs this person's part of it.
  there: process.platform === 'linux' && existsSync('/run/systemd/system') && env['XDG_RUNTIME_DIR'] !== undefined && existsSync(join(env['XDG_RUNTIME_DIR'], 'systemd')),
  graphical() {
    try {
      execFileSync('systemctl', ['--user', '--quiet', 'is-active', 'graphical-session.target'], { timeout: 3000, stdio: 'ignore' });
      return true;
    } catch {
      return false;
    }
  },
});
