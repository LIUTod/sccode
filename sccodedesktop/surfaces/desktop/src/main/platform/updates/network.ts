/**
 * The network an update comes over: the browser's own, which knows the system's proxy, and the certificates the system
 * trusts on macOS and Windows. On Linux it knows only a store of its own kind, and nowhere those NODE_EXTRA_CA_CERTS
 * names; where it does not know who signed one, Node's network asks again, which knows both. What comes is checked
 * against this app's key either way (`manifest.ts`).
 */

import type { Fetch } from './fetching.ts';

export function eitherNetwork(browser: Fetch, node: () => Promise<Fetch>): Fetch {
  let ready: Promise<Fetch> | undefined;
  return async (url, init) => {
    try {
      return await browser(url, init);
    } catch (error) {
      if (!String(error).includes('ERR_CERT_AUTHORITY_INVALID')) throw error;
      return (await (ready ??= node()))(url, init);
    }
  };
}
