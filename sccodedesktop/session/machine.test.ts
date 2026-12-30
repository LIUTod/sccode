/** What each system says of itself, in its own form and made up, and how the computer is told from it. */

import { describe, expect, it } from 'vitest';

import { patience } from '../limits.ts';
import { asking, machineHere, type Machine, type Says } from './machine.ts';

const GB = 2 ** 30;
/** A system that says this much: `files` by their path, `programs` by their command line. */
const saying = (says: Partial<Says>, files: Readonly<Record<string, string>> = {}, programs: Readonly<Record<string, string>> = {}): Says => ({
  platform: 'linux', arch: 'x64', release: '', version: '', memory: 16 * GB,
  ...says,
  read: (path) => files[path],
  run: (program, args) => Promise.resolve(programs[[program, ...args].join(' ')]),
});

const machineOf = (says: Says): Promise<Machine> => asking(says)();

const VERSION = '/System/Library/CoreServices/SystemVersion.plist';
const plist = (version: string): string => `<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
<dict>
	<key>BuildID</key>
	<string>00000000-0000-0000-0000-000000000000</string>
	<key>ProductBuildVersion</key>
	<string>25B00</string>
	<key>ProductName</key>
	<string>macOS</string>
	<key>ProductUserVisibleVersion</key>
	<string>${version}</string>
	<key>ProductVersion</key>
	<string>${version}</string>
	<key>iOSSupportVersion</key>
	<string>19.1</string>
</dict>
</plist>
`;
const SYSCTL = '/usr/sbin/sysctl -n hw.model machdep.cpu.brand_string';

describe('macOS', () => {
  const mac: Partial<Says> = { platform: 'darwin', arch: 'arm64', release: '25.1.0', version: 'Darwin Kernel Version 25.1.0', memory: 24 * GB };

  it('goes by its own version, not its kernel’s; the model and the chip are two', async () => {
    expect(await machineOf(saying(mac, { [VERSION]: plist('26.1') }, { [SYSCTL]: 'Mac16,8\nApple M4 Pro\n' }))).toEqual({ system: 'macOS 26.1', arch: 'arm64', model: 'Mac16,8', chip: 'Apple M4 Pro', memory: 24 });
  });

  it('an older one has a processor of another maker', async () => {
    const said = 'MacBookPro16,1\nIntel(R) Core(TM) i7-9750H CPU @ 2.60GHz\n';
    expect(await machineOf(saying({ ...mac, arch: 'x64' }, { [VERSION]: plist('15.7.2') }, { [SYSCTL]: said }))).toEqual({ system: 'macOS 15.7.2', arch: 'x64', model: 'MacBookPro16,1', chip: 'Intel Core i7-9750H CPU @ 2.60GHz', memory: 24 });
  });

  it('with sccode translated, the computer is still what it is', async () => {
    expect(await machineOf(saying({ ...mac, arch: 'x64' }, { [VERSION]: plist('26.1') }, { [SYSCTL]: 'Mac16,8\nApple M4 Pro\n' }))).toMatchObject({ arch: 'arm64' });
  });

  it('what cannot be had is not there', async () => {
    expect(await machineOf(saying(mac))).toEqual({ arch: 'arm64', memory: 24 });
    // One of the two alone is not taken for the other.
    expect(await machineOf(saying(mac, {}, { [SYSCTL]: 'Mac16,8\n' }))).toEqual({ arch: 'arm64', model: 'Mac16,8', memory: 24 });
    expect(await machineOf(saying(mac, {}, { [SYSCTL]: 'Apple M4 Pro\n' }))).toEqual({ arch: 'arm64', chip: 'Apple M4 Pro', memory: 24 });
  });
});

const BIOS = 'reg query HKLM\\HARDWARE\\DESCRIPTION\\System\\BIOS';
const CURRENT = 'reg query HKLM\\SOFTWARE\\Microsoft\\Windows NT\\CurrentVersion /v DisplayVersion';
/** What `reg` prints of a key: with lines before, after and between, as wide as its names are. */
const registry = (key: string, values: Readonly<Record<string, string>>): string => `\r\n${key.replace('HKLM', 'HKEY_LOCAL_MACHINE')}\r\n${Object.entries(values).map(([name, value]) => `    ${name}    ${/^0x/.test(value) ? 'REG_DWORD' : 'REG_SZ'}    ${value}\r\n`).join('')}\r\n`;
const bios = (values: Readonly<Record<string, string>>): string => registry('HKLM\\HARDWARE\\DESCRIPTION\\System\\BIOS', { BiosMajorRelease: '0x1', BIOSVendor: 'Maker', ...values });
const display = (version: string): string => registry('HKLM\\SOFTWARE\\Microsoft\\Windows NT\\CurrentVersion', { DisplayVersion: version });

describe('Windows', () => {
  const windows: Partial<Says> = { platform: 'win32', release: '10.0.26100', version: 'Windows 11 Pro', memory: 31.7 * GB };

  it('goes by the name on its box and the version its settings show; memory is what is fitted', async () => {
    const says = saying(windows, {}, { [BIOS]: bios({ SystemManufacturer: 'Framework', SystemProductName: 'Laptop 13 (AMD Ryzen 7040Series)', SystemVersion: 'A7' }), [CURRENT]: display('24H2') });
    expect(await machineOf(says)).toEqual({ system: 'Windows 11 Pro 24H2', arch: 'x64', model: 'Framework Laptop 13 (AMD Ryzen 7040Series)', memory: 32 });
  });

  it('11 calls itself 10 in places: its build tells', async () => {
    expect(await machineOf(saying({ ...windows, version: 'Windows 10 Home China' }))).toMatchObject({ system: 'Windows 11 Home China 10.0.26100' });
    expect(await machineOf(saying({ ...windows, version: 'Windows 10 Home China', release: '10.0.19045' }))).toMatchObject({ system: 'Windows 10 Home China 10.0.19045' });
    expect(await machineOf(saying({ ...windows, version: 'Windows Server 2025 Datacenter' }))).toMatchObject({ system: 'Windows Server 2025 Datacenter 10.0.26100' });
    // One that gives no name of itself still has a version.
    expect(await machineOf(saying({ ...windows, version: '' }))).toMatchObject({ system: 'Windows 10.0.26100' });
  });

  it('one put together by hand has only a board that says who made it', async () => {
    const board = { BaseBoardManufacturer: 'ASUSTeK COMPUTER INC.', BaseBoardProduct: 'PRIME B650M-A' };
    for (const [maker, name] of [['System manufacturer', 'System Product Name'], ['To Be Filled By O.E.M.', 'To Be Filled By O.E.M.'], ['Default string', 'Default string'], ['', ''], ['ASUSTeK COMPUTER INC.', 'All Series']] as const)
      expect((await machineOf(saying(windows, {}, { [BIOS]: bios({ ...board, SystemManufacturer: maker, SystemProductName: name }) }))).model, name).toBe('ASUSTeK COMPUTER INC. PRIME B650M-A');
    expect(await machineOf(saying(windows, {}, { [BIOS]: bios({ SystemManufacturer: 'System manufacturer', SystemProductName: 'System Product Name' }) }))).not.toHaveProperty('model');
  });

  it('a name that begins with its maker’s says it once; one that is a number has its words beside it', async () => {
    const model = async (values: Readonly<Record<string, string>>): Promise<string | undefined> => (await machineOf(saying(windows, {}, { [BIOS]: bios(values) }))).model;
    expect(await model({ SystemManufacturer: 'HP', SystemProductName: 'HP ZBook Power 16 inch G11' })).toBe('HP ZBook Power 16 inch G11');
    expect(await model({ SystemManufacturer: 'LENOVO', SystemProductName: '21KC000QCD', SystemVersion: 'ThinkPad X1 Carbon Gen 12' })).toBe('LENOVO ThinkPad X1 Carbon Gen 12');
    expect(await model({ SystemManufacturer: 'LENOVO', SystemProductName: '21KC000QCD', SystemVersion: 'Not Defined' })).toBe('LENOVO 21KC000QCD');
  });

  it('what the registry does not say, or says of an error, is not there', async () => {
    expect(await machineOf(saying(windows, {}, { [BIOS]: '\r\n错误: 系统找不到指定的注册表项或值。\r\n' }))).toEqual({ system: 'Windows 11 Pro 10.0.26100', arch: 'x64', memory: 32 });
  });
});

describe('Linux', () => {
  const of = (files: Readonly<Record<string, string>>, says: Partial<Says> = {}): Promise<Machine> => machineOf(saying({ release: '6.8.0-41-generic', memory: 15.4 * GB, ...says }, files));
  const dmi = (values: Readonly<Record<string, string>>): Record<string, string> => Object.fromEntries(Object.entries(values).map(([name, value]) => [`/sys/class/dmi/id/${name}`, `${value}\n`]));

  it('goes by the name of its distribution', async () => {
    const release = 'PRETTY_NAME="Ubuntu 24.04.2 LTS"\nNAME="Ubuntu"\nVERSION_ID="24.04"\nVERSION="24.04.2 LTS (Noble Numbat)"\nID=ubuntu\nID_LIKE=debian\n';
    expect(await of({ '/etc/os-release': release, ...dmi({ sys_vendor: 'Dell Inc.', product_name: 'XPS 13 9340', product_version: '' }) })).toEqual({ system: 'Ubuntu 24.04.2 LTS', arch: 'x64', model: 'Dell Inc. XPS 13 9340', memory: 16 });
  });

  it('in each way the file is written, and where it is', async () => {
    expect(await of({ '/usr/lib/os-release': "NAME=Fedora\nPRETTY_NAME='Fedora Linux 43 (Workstation Edition)'\n" })).toMatchObject({ system: 'Fedora Linux 43 (Workstation Edition)' });
    expect(await of({ '/etc/os-release': 'NAME="Arch Linux"\nPRETTY_NAME=Arch\\ Linux\n' })).toMatchObject({ system: 'Arch Linux' });
    expect(await of({ '/etc/os-release': 'NAME="Gentoo"\nVERSION_ID="2.17"\n' })).toMatchObject({ system: 'Gentoo 2.17' });
    expect(await of({})).toEqual({ system: 'Linux 6.8.0-41-generic', arch: 'x64', memory: 16 });
  });

  it('a small one has no maker to ask, but says what it is', async () => {
    expect(await of({ '/etc/os-release': 'PRETTY_NAME="Debian GNU/Linux 13 (trixie)"\n', '/proc/device-tree/model': 'Raspberry Pi 5 Model B Rev 1.0\u0000' }, { arch: 'arm64', memory: 7.6 * GB })).toEqual({ system: 'Debian GNU/Linux 13 (trixie)', arch: 'arm64', model: 'Raspberry Pi 5 Model B Rev 1.0', memory: 8 });
  });
});

describe('on this computer', () => {
  it('its system, processor and memory are there, and nothing that is of this one alone', async () => {
    const here = await machineHere();
    expect(here.system).toMatch(process.platform === 'darwin' ? /^macOS \d+\.\d/ : process.platform === 'win32' ? /^Windows / : /\S/);
    expect(here.arch).toMatch(/^(?:arm64|x64|ia32|arm)$/);
    expect(here.memory).toBeGreaterThan(0);
    expect(Object.keys(here).every((key) => ['system', 'arch', 'model', 'chip', 'memory'].includes(key))).toBe(true);
  });

  it('is asked once, and waited for no longer than said: what comes late is there the next time', async () => {
    let [asked, answer] = [0, (_said: string): void => {}];
    const slow: Says = { ...saying({ platform: 'darwin', arch: 'arm64' }, { [VERSION]: plist('26.1') }), run: () => ((asked += 1), new Promise((done) => (answer = done))) };
    const here = asking(slow);
    const began = performance.now();
    expect(await here(20)).toEqual({ system: 'macOS 26.1', arch: 'arm64', memory: 16 });
    expect(performance.now() - began).toBeLessThan(patience(5000, 1000));
    answer('Mac16,8\nApple M4 Pro\n');
    expect(await here(20)).toEqual({ system: 'macOS 26.1', arch: 'arm64', model: 'Mac16,8', chip: 'Apple M4 Pro', memory: 16 });
    await here(20);
    expect(asked).toBe(1);
  });

  it('a system that says nothing at all is no fault', async () => {
    const broken: Says = { ...saying({ platform: 'win32', release: '', version: '' }), run: () => Promise.reject(new Error('no such program')) };
    expect(await asking(broken)(20)).toEqual({ system: 'Windows', arch: 'x64', memory: 16 });
  });
});
