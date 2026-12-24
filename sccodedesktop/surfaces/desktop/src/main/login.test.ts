import { mkdtempSync, readFileSync, existsSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { afterAll, describe, expect, it } from 'vitest';

import { agentLabel, autostartEntry, launchAgent, loginItem, renewLogin, runItem, SERVICE_ONLY, type LoginPlace } from './login.ts';

const made: string[] = [];
afterAll(() => {
  for (const dir of made) rmSync(dir, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 });
});

describe('starting the service at login', () => {
  const service = { command: ['/Applications/sccode.app/Contents/MacOS/sccode', '/Applications/sccode.app/Contents/Resources/service/main.ts'], home: '/Users/ana & bo/.sccode' };

  it('a LaunchAgent that runs the service with --stay for this home, its paths escaped', () => {
    const plist = launchAgent(service);
    expect(plist).toContain(`<key>Label</key><string>${agentLabel(service.home)}</string>`);
    expect(plist).toContain('<array><string>/Applications/sccode.app/Contents/MacOS/sccode</string><string>/Applications/sccode.app/Contents/Resources/service/main.ts</string><string>--stay</string></array>');
    expect(plist).toContain('<key>SCCODE_HOME</key><string>/Users/ana &amp; bo/.sccode</string>');
    expect(plist).toContain('<key>ELECTRON_RUN_AS_NODE</key><string>1</string>');
    // The person's terminals run in it: not under the limits of a background job.
    expect(plist).toContain('<key>ProcessType</key><string>Interactive</string>');
    expect(agentLabel('/Users/ana/.sccode')).not.toBe(agentLabel('/Users/bo/.sccode'));
  });

  const place = (platform: NodeJS.Platform, systemd = false): LoginPlace => {
    const folder = mkdtempSync(join(tmpdir(), 'sccode-login-'));
    made.push(folder);
    return { platform, agents: join(folder, 'LaunchAgents'), autostart: join(folder, 'autostart'), command: ['/opt/sc code/sccode'], units: { folder: join(folder, 'units'), there: systemd, graphical: () => true } };
  };

  it('macOS: written when turned on, written again when the program moved, removed when turned off', () => {
    const at = place('darwin');
    const item = loginItem(service, at);
    const path = join(at.agents, `${agentLabel(service.home)}.plist`);
    expect(item.on()).toBe(false);
    item.set(true);
    expect(item.on()).toBe(true);
    expect(readFileSync(path, 'utf8')).toBe(launchAgent(service));
    const moved = { ...service, command: ['/Users/ana/Applications/sccode.app/Contents/MacOS/sccode', ...service.command.slice(1)] };
    loginItem(moved, at).set(true);
    expect(readFileSync(path, 'utf8')).toBe(launchAgent(moved));
    item.set(false);
    expect(existsSync(path)).toBe(false);
    item.set(false);
  });

  it('while it is on, a start writes it again for the place the program is in now; off, or run from a place of a moment, it is left alone', () => {
    const at = place('darwin');
    const path = join(at.agents, `${agentLabel(service.home)}.plist`);
    const moved = { ...service, command: ['/Users/ana/Applications/sccode.app/Contents/MacOS/sccode', ...service.command.slice(1)] };
    renewLogin(loginItem(moved, at), moved.command[0]!);
    expect(existsSync(path)).toBe(false);
    loginItem(service, at).set(true);
    renewLogin(loginItem(moved, at), '/private/var/folders/x/AppTranslocation/0A1B/d/sccode.app/Contents/MacOS/sccode');
    expect(readFileSync(path, 'utf8')).toBe(launchAgent(service));
    renewLogin(loginItem(moved, at), moved.command[0]!);
    expect(readFileSync(path, 'utf8')).toBe(launchAgent(moved));
    // One that cannot be written is not the start's failure.
    renewLogin({ on: () => true, set: () => { throw new Error('read-only'); } }, moved.command[0]!);
  });

  it('Linux with systemd: a unit that runs the service with --stay, and no autostart entry', () => {
    const at = place('linux', true);
    const item = loginItem(service, at);
    item.set(true);
    expect(item.on()).toBe(true);
    const unit = readFileSync(join(at.units.folder, `${agentLabel(service.home)}.service`), 'utf8');
    expect(unit).toContain(`ExecStart="${service.command[0]!}" "${service.command[1]!}" "--stay"\n`);
    expect(unit).toContain(`Environment="SCCODE_HOME=${service.home}"`);
    expect(existsSync(at.autostart)).toBe(false);
    item.set(false);
    expect(item.on()).toBe(false);
  });

  it('Linux without it: an autostart entry that runs this program for the service only', () => {
    const at = place('linux');
    const item = loginItem(service, at);
    item.set(true);
    const entry = readFileSync(join(at.autostart, `${agentLabel(service.home)}.desktop`), 'utf8');
    expect(entry).toBe(autostartEntry(at.command));
    expect(entry).toContain(`Exec="/opt/sc code/sccode" "${SERVICE_ONLY}"\n`);
    expect(entry).toContain('Terminal=false');
    expect(autostartEntry(['/a"b$c%d'])).toContain('Exec="/a\\\\"b\\\\$c%%d"');
    // Turned off in the desktop's own list: said so here, and on again from here.
    for (const line of ['Hidden=true', 'X-GNOME-Autostart-enabled=false']) {
      writeFileSync(join(at.autostart, `${agentLabel(service.home)}.desktop`), `${entry}${line}\n`);
      expect(item.on()).toBe(false);
      item.set(true);
      expect(item.on()).toBe(true);
    }
    item.set(false);
    expect(item.on()).toBe(false);
  });

  it('Windows: turned off in Task Manager it is off, and on again from here', () => {
    const asked: object[] = [];
    let [there, allowed] = [false, true];
    const item = runItem({ getLoginItemSettings: (options) => (asked.push(options), { openAtLogin: there, executableWillLaunchAtLogin: there && allowed }), setLoginItemSettings: ({ openAtLogin, enabled }) => void ([there, allowed] = [openAtLogin, enabled]) }, 'C:\\Users\\小明\\AppData\\Local\\Programs\\sccode\\sccode.exe', [SERVICE_ONLY]);
    item.set(true);
    expect(item.on()).toBe(true);
    allowed = false;
    expect(item.on()).toBe(false);
    item.set(true);
    expect(item.on()).toBe(true);
    expect(asked[0]).toEqual({ path: 'C:\\Users\\小明\\AppData\\Local\\Programs\\sccode\\sccode.exe', args: [SERVICE_ONLY] });
  });

  it('Windows: the registry’s own, through the one given', () => {
    let on = false;
    const run = { on: () => on, set: (now: boolean) => void (on = now) };
    const item = loginItem(service, { ...place('win32'), run });
    item.set(true);
    expect(on).toBe(true);
    expect(item.on()).toBe(true);
  });
});
