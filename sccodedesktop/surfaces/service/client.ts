/**
 * A face's end of the socket: send the protocol's requests, take what comes back (answers and notices) as it comes.
 * When there is no service yet, `reachService` starts one (the caller says how) and waits for it to listen.
 */

import { connect, type Socket } from 'node:net';

import { readLines, writeLine } from './wire.ts';

export { keepDebuggerShut, servicePlace } from '@sccode/session/place';
export { withoutImage } from './image.ts';
export { codeStamp } from './stamp.ts';
export { SERVICE_FELL, startApart } from './start.ts';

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

/** Connects; when nothing listens, calls `start` once and tries again for up to `waitMs`. */
export async function reachService(socket: string, start: () => void, take: (message: unknown) => void, closed: () => void, waitMs = 8000): Promise<ServiceLink> {
  try {
    return await connectService(socket, take, closed);
  } catch {
    start();
  }
  const until = Date.now() + waitMs;
  for (;;) {
    try {
      return await connectService(socket, take, closed);
    } catch (error) {
      if (Date.now() > until) throw error;
      await new Promise((resolve) => setTimeout(resolve, 100));
    }
  }
}
