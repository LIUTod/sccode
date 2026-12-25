/**
 * How long each address of a service is given. Node tries the addresses of a name one after another and leaves each but
 * the last after a quarter of a second. On a network without IPv6 a service further away than that is never reached: its
 * IPv4 address is left too soon, and nothing leads to the other. With more time from the start, everyone whose IPv6 is
 * there and broken would wait at every new connection; so it is given once an address was left that way, and taken back
 * when it did not help. The request is then made once more; the first ended before anything of it was sent.
 */

import { getDefaultAutoSelectFamilyAttemptTimeout, setDefaultAutoSelectFamilyAttemptTimeout } from 'node:net';

type Fetch = typeof globalThis.fetch;

/** Node's own; and enough for a first packet that was lost and sent again. */
const USUAL_MS = 250;
const LONGER_MS = 2500;

/** Whether one of several addresses was left before it answered: by what Node says of each, or of all of them once the last stayed silent. */
export function leftOne(error: unknown, deep = 0): boolean {
  if (typeof error !== 'object' || error === null || deep > 5) return false;
  const { errors, code, message, cause } = error as { errors?: unknown; code?: unknown; message?: unknown; cause?: unknown };
  if (Array.isArray(errors) && errors.length > 1 && errors.some((one) => (one as { code?: unknown } | null)?.code === 'ETIMEDOUT')) return true;
  return (code === 'UND_ERR_CONNECT_TIMEOUT' && /attempted addresses: [^,]+, (?!timeout)/.test(String(message))) || leftOne(cause, deep + 1);
}

/** `fetch`, which gives the addresses of a service longer when one was left too soon. */
export function patient(fetch: Fetch): Fetch {
  return async (input, init) => {
    for (let again = false; ; again = true) {
      const given = getDefaultAutoSelectFamilyAttemptTimeout();
      try {
        return await fetch(input, init);
      } catch (error) {
        if (!leftOne(error)) throw error;
        // By what this one was given: of several asked at once, another may have failed first and changed it since.
        const longer = given < LONGER_MS;
        setDefaultAutoSelectFamilyAttemptTimeout(longer ? LONGER_MS : USUAL_MS);
        if (!longer || again || (input instanceof Request && input.body !== null) || init?.body instanceof ReadableStream) throw error;
      }
    }
  };
}

/** From here on every `fetch` of this process does so. Called once, first thing. */
export function reachFar(): void {
  globalThis.fetch = patient(globalThis.fetch);
}
