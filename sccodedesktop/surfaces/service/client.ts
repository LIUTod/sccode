/**
 * A face's end of the socket: send the protocol's requests, take what comes back (answers and notices) as it comes.
 * When there is no service yet, `reachService` starts one (the caller says how) and waits for it to listen.
 */

import { connect, type Socket } from 'node:net';

import { readLines, writeLine } from './wire.ts';

export { keepDebuggerShut, servicePlace } from '@sccode/session/place';
export { withoutImage } from './image.ts';
export { codeStamp } from './stamp.ts';
export { logLine } from './log.ts';
export { SERVICE_FELL, startApart } from './start.ts';
export { watchStrain, type Strain } from './strain.ts';

export interface ServiceLink {
  send(message: unknown): void;
  /** Says this last, and closes once it is on its way. */
  leave(message: unknown): void;
  close(): void;
}

export function connectService(socket: string, take: (message: unknown) => void, closed: () => void): Promise<ServiceLink> {
  return new Promise((resolve, reject) => {
    const link: Socket = connect(socket);
    link.once('error', reject);
    link.once('connect', () => {
      link.off('error', reject);
      link.on('error', () => undefined);
      link.once('close', closed);
      readLines(link, take);
      resolve({ send: (message) => writeLine(link, message), leave: (message) => (writeLine(link, message), link.end()), close: () => link.destroy() });
    });
  });
}

/** Between two tries (ms): what is asked of the system for one is next to nothing, and the window waits for it. */
const AGAIN_MS = 10;

/**
 * Connects; when nothing listens, calls `start` and tries again for up to `waitMs`. `held`: whether a service still has
 * its place. One that is leaving listens no more and has its place for a while yet, and one started then ends at once:
 * another is started when the place is free, and has as long.
 */
export async function reachService(socket: string, start: () => void, take: (message: unknown) => void, closed: () => void, { held = () => false, waitMs = 8000 }: { readonly held?: () => boolean; readonly waitMs?: number } = {}): Promise<ServiceLink> {
  try {
    return await connectService(socket, take, closed);
  } catch {
    // Started below.
  }
  let behind = held();
  start();
  // One that leaves has up to ten seconds for it (`service.ts`).
  let until = Date.now() + waitMs + (behind ? 4000 : 0);
  for (;;) {
    try {
      return await connectService(socket, take, closed);
    } catch (error) {
      if (behind && !held()) {
        behind = false;
        start();
        until = Date.now() + waitMs;
      }
      if (Date.now() > until) throw error;
      await new Promise((resolve) => setTimeout(resolve, AGAIN_MS));
    }
  }
}
