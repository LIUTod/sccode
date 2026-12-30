/**
 * The computer as the workbench says it: how busy it is and how much of that is this app, how much memory is taken, and
 * under which address it stands in its network, by a proxy or not. All of it is read here; nothing is sent anywhere.
 */

import { createSocket } from 'node:dgram';
import { statfs } from 'node:fs/promises';
import { cpus, freemem, homedir, networkInterfaces, totalmem, type NetworkInterfaceInfo } from 'node:os';

/** A process of the app's: what it has used of the processors since it began, in seconds, and its memory in bytes. */
export interface Part {
  readonly pid: number;
  readonly cpu: number;
  readonly memory: number;
}
/** One reading: the processors' time in all and idle, in ms, and the app's processes. */
export interface Reading {
  readonly at: number;
  readonly all: number;
  readonly idle: number;
  readonly cores: number;
  readonly parts: readonly Part[];
}
export interface Computer {
  /** Shares of all the processors, 0–1. */
  readonly cpu: number;
  readonly own: number;
  /** Bytes. */
  readonly memory: { readonly used: number; readonly all: number; readonly own: number };
  /** Of the disk the person's folder is on; none: it could not be read. */
  readonly disk?: { readonly used: number; readonly all: number };
  /** Its own address in the network it is in; none: it is in none. */
  readonly ip?: string;
  /** The system sends what is asked of the network through a proxy. */
  readonly proxy: boolean;
}

export function readingNow(parts: readonly Part[], now = Date.now()): Reading {
  const cores = cpus();
  let [all, idle] = [0, 0];
  for (const { times } of cores) {
    all += times.user + times.nice + times.sys + times.idle + times.irq;
    idle += times.idle;
  }
  return { at: now, all, idle, cores: Math.max(1, cores.length), parts };
}

const within = (share: number): number => (Number.isFinite(share) ? Math.min(1, Math.max(0, share)) : 0);
/** What was used between two readings. A process told of in one of them only does not count: what it used before is not of this time. */
export function between(before: Reading, now: Reading): { readonly cpu: number; readonly own: number } {
  const had = new Map(before.parts.map((one) => [one.pid, one.cpu]));
  const own = now.parts.reduce((sum, one) => sum + Math.max(0, one.cpu - (had.get(one.pid) ?? one.cpu)), 0);
  return { cpu: within(1 - (now.idle - before.idle) / (now.all - before.all)), own: within(own / (((now.at - before.at) / 1000) * now.cores)) };
}

/** Memory a program could have at once counts as free: macOS and Linux fill what is over with files they can let go of. In kilobytes, as Electron tells it. */
export const usedMemory = ({ total, free, available, fileBacked = 0, purgeable = 0 }: { readonly total: number; readonly free: number; readonly available?: number; readonly fileBacked?: number; readonly purgeable?: number }): number => Math.max(0, total - (available ?? free + fileBacked + purgeable)) * 1024;
/** Windows counts them as free by itself. */
export const memoryNow = (platform: NodeJS.Platform = process.platform): { readonly used: number; readonly all: number } => ({ used: platform === 'win32' ? totalmem() - freemem() : usedMemory(process.getSystemMemoryInfo()), all: totalmem() });

/** What a program of the person's could still write counts as free. */
async function diskNow(): Promise<{ readonly used: number; readonly all: number } | undefined> {
  try {
    const { blocks, bfree, bavail, bsize } = await statfs(homedir());
    return { used: (blocks - bfree) * bsize, all: (blocks - bfree + bavail) * bsize };
  } catch {
    return undefined;
  }
}

/** Made by programs for themselves: containers, virtual machines, the system's own short ways between devices. */
const MADE = /^(docker|br-|veth|virbr|vmnet|vboxnet|bridge|vethernet|awdl|llw|zt|tailscale|utun|tun|tap|wg|ppp)|vmware|virtualbox/i;
const NOWHERE = '00:00:00:00:00:00';
/**
 * The computer's own address. `goes`: the one what it sends leaves by; where that is a tunnel's, the address of the
 * network the computer is in all the same.
 */
export function addressOf(interfaces: Readonly<Record<string, readonly NetworkInterfaceInfo[] | undefined>>, goes?: string): string | undefined {
  const all = Object.entries(interfaces).flatMap(([name, its = []]) => its.flatMap((one) => (one.internal || one.family !== 'IPv4' || one.address.startsWith('169.254.') ? [] : [{ name, address: one.address, real: one.mac !== NOWHERE && !MADE.test(name) }])));
  return all.find((one) => one.real && one.address === goes)?.address ?? all.find((one) => one.real)?.address ?? all.find((one) => one.address === goes)?.address ?? all[0]?.address;
}
/** By which of its addresses it would send something out: a datagram's way is chosen as it is bound to one, and none is sent. */
export const goesBy = (): Promise<string | undefined> =>
  new Promise((done) => {
    const socket = createSocket('udp4');
    const end = (address?: string): void => {
      socket.removeAllListeners('error').on('error', () => undefined);
      socket.close();
      done(address);
    };
    socket.on('error', () => end());
    // An address kept for documents (RFC 5737): it is nobody's.
    socket.connect(9, '192.0.2.1', () => {
      let address: string | undefined;
      try {
        ({ address } = socket.address());
      } catch {
        // It is in no network.
      }
      end(address);
    });
  });

/** The first look, and one after nobody looked for a while, is of a moment, not of all the time between. */
const [FRESH_MS, MOMENT_MS] = [10_000, 400];

/** Reads it each time it is asked. `parts`: the app's processes now; `proxied`: what the system answers for an address (`PROXY …`, `DIRECT`). */
export function watchComputer(parts: () => readonly Part[], proxied: () => Promise<string>): (more: readonly Part[]) => Promise<Computer> {
  let last: Reading | undefined;
  // A process both tell of counts once.
  const allOf = (more: readonly Part[]): readonly Part[] => [...new Map([...more, ...parts()].map((one) => [one.pid, one])).values()];
  return async (more) => {
    if (last === undefined || Date.now() - last.at > FRESH_MS) {
      last = readingNow(allOf(more));
      await new Promise((done) => setTimeout(done, MOMENT_MS));
    }
    const [goes, way, disk] = await Promise.all([goesBy(), proxied().catch(() => 'DIRECT'), diskNow()]);
    const now = readingNow(allOf(more));
    const shares = between(last, now);
    last = now;
    const ip = addressOf(networkInterfaces(), goes);
    return { ...shares, memory: { ...memoryNow(), own: now.parts.reduce((sum, one) => sum + one.memory, 0) }, ...(disk === undefined ? {} : { disk }), ...(ip === undefined ? {} : { ip }), proxy: !/^\s*DIRECT/i.test(way) };
  };
}
