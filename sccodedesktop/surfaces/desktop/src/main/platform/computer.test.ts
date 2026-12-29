/** What the workbench says of the computer, from readings of it. */

import type { NetworkInterfaceInfo } from 'node:os';

import { describe, expect, it } from 'vitest';

import { addressOf, between, goesBy, readingNow, usedMemory, type Reading } from './computer.ts';

const at = (address: string, more: Partial<NetworkInterfaceInfo> = {}): NetworkInterfaceInfo => ({ address, netmask: '255.255.255.0', family: 'IPv4', mac: '3c:22:fb:00:00:01', internal: false, cidr: null, ...more }) as NetworkInterfaceInfo;
const tunnel = (address: string): NetworkInterfaceInfo => at(address, { mac: '00:00:00:00:00:00' });

describe('the computer', () => {
  it('is as busy as it was between two readings, and the app by its processes, those told of in both', () => {
    const before: Reading = { at: 0, all: 80_000, idle: 60_000, cores: 8, parts: [{ pid: 1, cpu: 10, memory: 1 }, { pid: 2, cpu: 50, memory: 1 }] };
    const now: Reading = { at: 2000, all: 96_000, idle: 72_000, cores: 8, parts: [{ pid: 1, cpu: 10.6, memory: 1 }, { pid: 3, cpu: 0.2, memory: 1 }] };
    expect(between(before, now)).toEqual({ cpu: 0.25, own: expect.closeTo(0.0375, 5) as unknown });
    // One that has run for long, not told of the last time: what it used before is not of this moment.
    expect(between({ ...before, parts: [] }, now).own).toBe(0);
    // Asked twice within one step of the clock.
    expect(between(now, now)).toEqual({ cpu: 0, own: 0 });
  });
  it('counts as free what the system keeps files in and can let go of', () => {
    expect(usedMemory({ total: 1000, free: 100, fileBacked: 300, purgeable: 50 })).toBe(550 * 1024);
    expect(usedMemory({ total: 1000, free: 100 })).toBe(900 * 1024);
    // Linux says it in one number.
    expect(usedMemory({ total: 1000, free: 100, available: 640 })).toBe(360 * 1024);
  });
  it('has the address it sends by; behind a tunnel, that of the network it is in; not a container\'s; none where there is none', () => {
    const home = { lo0: [at('127.0.0.1', { internal: true })], en0: [at('fe80::1', { family: 'IPv6' } as never), at('192.168.1.8')], en7: [at('10.0.0.4')] };
    expect(addressOf(home, '10.0.0.4')).toBe('10.0.0.4');
    expect(addressOf({ utun4: [tunnel('198.18.0.1')], ...home }, '198.18.0.1')).toBe('192.168.1.8');
    expect(addressOf({ docker0: [at('172.17.0.1')], 'vEthernet (WSL)': [at('172.28.0.1')], 'Wi-Fi': [at('192.168.1.9')] })).toBe('192.168.1.9');
    // Windows says them by the program they are of, and lists them before the network's own.
    expect(addressOf({ 'VMware Network Adapter VMnet8': [at('192.168.80.1')], 'VirtualBox Host-Only Network': [at('192.168.56.1')], WLAN: [at('192.168.1.9')], Meta: [tunnel('198.18.0.1')] }, '198.18.0.1')).toBe('192.168.1.9');
    expect(addressOf({ en0: [at('169.254.3.4')], utun4: [tunnel('10.8.0.2')] }, '10.8.0.2')).toBe('10.8.0.2');
    expect(addressOf({ lo: [at('127.0.0.1', { internal: true })] })).toBeUndefined();
  });
  it('is read on this computer', async () => {
    const reading = readingNow([]);
    expect(reading.all).toBeGreaterThan(reading.idle);
    expect(await goesBy()).toSatisfy((address: unknown) => address === undefined || typeof address === 'string');
  });
});
