/**
 * What goes over the socket: the protocol's messages (`session/protocol.ts`), one JSON object per line. JSON never
 * holds a raw newline, so a line is always one message; a message cut across reads is put back together.
 */

import type { Socket } from 'node:net';

/** Calls `take` with each whole message that arrives; a line that is not JSON is dropped, never thrown. */
export function readLines(socket: Socket, take: (message: unknown) => void): void {
  // Kept in pieces until the line is whole: a session's record comes in hundreds, and looking through what came
  // before again with each of them takes longer than everything else about opening it.
  let pending: string[] = [];
  socket.setEncoding('utf8');
  socket.on('data', (chunk: string) => {
    let from = 0;
    for (let end = chunk.indexOf('\n'); end >= 0; end = chunk.indexOf('\n', from)) {
      pending.push(chunk.slice(from, end));
      from = end + 1;
      const line = pending.join('');
      pending = [];
      if (line.trim() === '') continue;
      let message: unknown;
      try {
        message = JSON.parse(line) as unknown;
      } catch {
        message = undefined;
      }
      if (message !== undefined) take(message);
    }
    if (from < chunk.length) pending.push(chunk.slice(from));
  });
}

export function writeLine(socket: Socket, message: unknown): void {
  if (!socket.destroyed && socket.writable) socket.write(`${JSON.stringify(message)}\n`);
}
