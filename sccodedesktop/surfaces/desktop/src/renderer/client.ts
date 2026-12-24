/**
 * The page's side of the protocol (`session/protocol.ts`), over the port the main process hands over. Requests wait
 * for a port; when a new one comes (the page reloaded, the host restarted), the requests still waiting are answered
 * as failed and the page connects again.
 */

import type { Notice, Request, Response } from '@sccode/session/protocol';

import { t } from './i18n.ts';

/** A request without its id: the client numbers them. */
export type Asking = Request extends infer R ? (R extends Request ? Omit<R, 'id'> : never) : never;

export interface Client {
  ask(request: Asking): Promise<Response>;
  /** The service's own word, outside the protocol: whether it goes on with no window. */
  stay(on: boolean): void;
}

export function connectClient(handlers: { readonly notice: (notice: Notice) => void; readonly connected: () => void; readonly host: (state: { running: boolean; fell?: boolean }) => void }): Client {
  let port: MessagePort | undefined;
  let next = 1;
  const waiting = new Map<number, (response: Response) => void>();
  const queued: Request[] = [];

  const attach = (given: MessagePort): void => {
    port?.close();
    // Those not sent yet go over this one.
    const unsent = new Set(queued.map((request) => request.id));
    for (const [id, done] of waiting) {
      if (unsent.has(id)) continue;
      waiting.delete(id);
      done({ id, ok: false, error: t('与后台服务的连接已恢复') });
    }
    port = given;
    given.onmessage = (event: MessageEvent<unknown>) => {
      const message = event.data as Notice | Response;
      if ('notice' in message) {
        handlers.notice(message);
        return;
      }
      const done = waiting.get(message.id);
      waiting.delete(message.id);
      done?.(message);
    };
    given.start();
    for (const request of queued.splice(0)) given.postMessage(request);
    handlers.connected();
  };

  window.addEventListener('message', (event: MessageEvent<unknown>) => {
    if (event.data === 'sccode:port' && event.ports[0] !== undefined) attach(event.ports[0]);
    else if (typeof event.data === 'object' && event.data !== null && 'sccodeHost' in event.data) handlers.host((event.data as { sccodeHost: { running: boolean; fell?: boolean } }).sccodeHost);
  });

  return {
    stay: (on) => port?.postMessage({ service: 'stay', value: on }),
    ask(asking) {
      const request = { ...asking, id: next++ } as Request;
      return new Promise((done) => {
        waiting.set(request.id, done);
        if (port === undefined) queued.push(request);
        else port.postMessage(request);
      });
    },
  };
}

/** The way to the service fell before it answered: whether it was done is not known. */
export const cutOff = (response: Response): boolean => failure(response) === t('与后台服务的连接已恢复');

/** The failure in a response, if it is one. */
export const failure = (response: Response): string | undefined => (response.ok ? undefined : response.error);
