/**
 * A port of a server on this computer: whoever connects to `localhost:3000` here is joined to it there, for as long as
 * it stands open. For the person's own browser and other programs; a session's browser needs none (`passage.ts`).
 */

import { connect, createServer, type Server, type Socket } from 'node:net';

import type { Place, Ports } from './ports.ts';

export interface OpenedPort {
  /** The number it has here. */
  readonly here: number;
  close(): void;
}

const LOOK_MS = 500;
/** Whether something of this computer answers there already, by either of the addresses `localhost` has. */
const answersHere = async (port: number): Promise<boolean> =>
  (
    await Promise.all(
      ['127.0.0.1', '::1'].map(
        (host) =>
          new Promise<boolean>((done) => {
            const socket = connect({ host, port, timeout: LOOK_MS });
            const over = (is: boolean) => (): void => (socket.destroy(), done(is));
            socket.once('connect', over(true)).once('error', over(false)).once('timeout', over(false));
          }),
      ),
    )
  ).includes(true);

const listening = (server: Server, port: number): Promise<number> =>
  new Promise((done, fail) => {
    server.once('error', fail);
    server.listen({ host: '127.0.0.1', port, exclusive: true }, () => {
      server.off('error', fail);
      done((server.address() as { port: number }).port);
    });
  });

/** By the same number where that is free here, else by any other. */
export async function openPort({ join }: Pick<Ports, 'join'>, place: Place): Promise<OpenedPort> {
  const all = new Set<Socket>();
  // Half closed is a connection too: who has asked all may still be answered.
  const server = createServer({ allowHalfOpen: true }, (socket) => {
    all.add(socket);
    socket.on('error', () => undefined).once('close', () => all.delete(socket));
    join(place, socket);
  });
  const here = (await answersHere(place.port)) ? await listening(server, 0) : await listening(server, place.port).catch(() => listening(server, 0));
  server.on('error', () => undefined);
  return {
    here,
    close() {
      server.close();
      for (const socket of all) socket.destroy();
    },
  };
}
