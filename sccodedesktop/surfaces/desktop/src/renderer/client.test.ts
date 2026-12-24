/** The page's side of the protocol over ports that come and go. */

import { afterEach, beforeEach, expect, it, vi } from 'vitest';

import { connectClient, type Client } from './client.ts';

interface Sent {
  readonly id: number;
  readonly kind: string;
}
interface Way {
  readonly sent: Sent[];
  answer(at: number): void;
}

let listener: ((event: unknown) => void) | undefined;
/** The main process hands over a new way to the service. */
function attach(): Way {
  const sent: Sent[] = [];
  const port = { onmessage: undefined as ((event: unknown) => void) | undefined, postMessage: (message: Sent) => void sent.push(message), start: () => {}, close: () => {} };
  listener?.({ data: 'sccode:port', ports: [port] });
  return { sent, answer: (at) => port.onmessage?.({ data: { id: sent[at]!.id, ok: true, kind: sent[at]!.kind } }) };
}
const connect = (): Client => connectClient({ notice: () => {}, connected: () => {}, host: () => {} });

beforeEach(() => vi.stubGlobal('window', { addEventListener: (_type: string, its: (event: unknown) => void) => void (listener = its) }));
afterEach(() => void vi.unstubAllGlobals());

it('what is asked before there is a way waits for it, and is answered over it', async () => {
  const client = connect();
  const answer = client.ask({ kind: 'sessions' });
  const way = attach();
  expect(way.sent).toHaveLength(1);
  way.answer(0);
  expect(await answer).toMatchObject({ ok: true });
});

it('what was asked over a way that is gone is answered as failed, once there is a new one', async () => {
  const client = connect();
  attach();
  const answer = client.ask({ kind: 'sessions' });
  const way = attach();
  expect(await answer).toMatchObject({ ok: false });
  expect(way.sent).toHaveLength(0);
});
