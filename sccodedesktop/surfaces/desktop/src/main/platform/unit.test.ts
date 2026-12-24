import { existsSync, mkdtempSync, readFileSync, readlinkSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { afterAll, describe, expect, it } from 'vitest';

import { unitItem, unitText, type UnitPlace } from './unit.ts';

const root = mkdtempSync(join(tmpdir(), 'sccode-unit-'));
afterAll(() => rmSync(root, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 }));
let made = 0;
const unit = { name: 'sccode.service.1234abcd', command: ['/opt/sccode/sccode', '/opt/sccode/resources/service/service.mjs', '--stay'], env: { ELECTRON_RUN_AS_NODE: '1', SCCODE_HOME: '/home/人/.sccode' } };
const place = (more: Partial<UnitPlace> = {}): UnitPlace => ({ folder: join(root, String((made += 1)), 'systemd', 'user'), there: true, graphical: () => true, ...more });
const entry = (): { on: () => boolean; set: (on: boolean) => void; now: boolean } => {
  const it = { now: false, on: () => it.now, set: (on: boolean) => void (it.now = on) };
  return it;
};

describe('the service as a unit of the person’s systemd', () => {
  it('says what runs, with what, and when it starts', () => {
    expect(unitText(unit, 'default.target')).toBe(`[Unit]
Description=sccode in the background
After=default.target

[Service]
Environment="ELECTRON_RUN_AS_NODE=1"
Environment="SCCODE_HOME=/home/人/.sccode"
ExecStart="/opt/sccode/sccode" "/opt/sccode/resources/service/service.mjs" "--stay"

[Install]
WantedBy=default.target
`);
  });

  it('quotes what systemd would read as its own', () => {
    const text = unitText({ ...unit, command: ['/home/a b/100%/$x/sccode.AppImage', '-e', `import(process.env.APPDIR + "\\n$HOME%u")`], env: { SCCODE_HOME: '/home/a "b"/50%$' } }, 'default.target');
    expect(text).toContain('Environment="SCCODE_HOME=/home/a \\"b\\"/50%%$"\n');
    // A dollar in the program's path is only itself; in an argument it is written twice.
    expect(text).toContain('ExecStart="/home/a b/100%%/$x/sccode.AppImage" "-e" "import(process.env.APPDIR + \\"\\\\n$$HOME%%u\\")"\n');
  });

  it.runIf(process.platform !== 'win32')('turned on it is a file and its link, once; turned off neither is left', () => {
    const at = place();
    const autostart = entry();
    autostart.now = true;
    const item = unitItem(unit, at, autostart);
    item.set(true);
    const link = join(at.folder, 'graphical-session.target.wants', `${unit.name}.service`);
    expect(readlinkSync(link)).toBe(`../${unit.name}.service`);
    expect(readFileSync(link, 'utf8')).toBe(unitText(unit, 'graphical-session.target'));
    expect([item.on(), autostart.now]).toEqual([true, false]);

    // The program moved, and this desktop does not say when it is up.
    const moved = unitItem({ ...unit, command: ['/elsewhere/sccode'] }, { ...at, graphical: () => false }, autostart);
    moved.set(true);
    expect(existsSync(link)).toBe(false);
    expect(readFileSync(join(at.folder, 'default.target.wants', `${unit.name}.service`), 'utf8')).toContain('ExecStart="/elsewhere/sccode"');

    moved.set(false);
    expect([moved.on(), existsSync(join(at.folder, `${unit.name}.service`))]).toEqual([false, false]);
  });

  it.runIf(process.platform !== 'win32')('a link whose file the person removed starts nothing: it is off', () => {
    const at = place();
    const item = unitItem(unit, at, entry());
    item.set(true);
    rmSync(join(at.folder, `${unit.name}.service`));
    expect(item.on()).toBe(false);
    item.set(true);
    expect(item.on()).toBe(true);
    writeFileSync(join(at.folder, `${unit.name}.service`), 'changed');
    item.set(true);
    expect(readFileSync(join(at.folder, `${unit.name}.service`), 'utf8')).toContain('ExecStart=');
  });

  it('without systemd it is the autostart entry', () => {
    const at = place({ there: false });
    const autostart = entry();
    const item = unitItem(unit, at, autostart);
    item.set(true);
    expect([autostart.now, item.on(), existsSync(at.folder)]).toEqual([true, true, false]);
    item.set(false);
    expect(item.on()).toBe(false);
  });
});
