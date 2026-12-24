/**
 * A model service's key as it is handled around the settings: as it was pasted, as it may be shown, and which service
 * it is for. Plain functions over plain data; the window reads this file too.
 */

/** Space, quotes and signs that cannot be seen, as they come along with a key copied from a page or a file. */
const AROUND = '[\\s\\u200b-\\u200d\\u2060\\ufeff"\'`\\u201c\\u201d\\u2018\\u2019]';
const BEFORE = new RegExp(`^${AROUND}+`);
const AFTER = new RegExp(`(?:${AROUND}|[,;])+$`);
/** A pasted key without what came along with it. No key begins or ends with any of these. */
export const cleanKey = (pasted: string): string => pasted.replace(BEFORE, '').replace(AFTER, '');

/** What a face shows of a key: what kind it is by its first letters and its last four, so one is told from another; a short key gives nothing away. */
export const maskOf = (key: string): string => (key.length < 16 ? '····' : `${/^[A-Za-z]{2,4}-/.exec(key)?.[0] ?? ''}····${key.slice(-4)}`);

export interface Reached {
  readonly protocol: string;
  readonly baseUrl?: string | undefined;
  readonly service?: string | undefined;
}
/** Where each interface is served when no address is given (`model/wire`). */
const OWN: Readonly<Record<string, string>> = { anthropic: 'api.anthropic.com', 'google-genai': 'generativelanguage.googleapis.com', openai: 'api.openai.com', openai_responses: 'api.openai.com' };
/** The host a connection's requests go to; undefined for an address that is not one. */
export function hostAt({ protocol, baseUrl }: Reached): string | undefined {
  if (baseUrl === undefined) return OWN[protocol];
  try {
    return new URL(baseUrl).host;
  } catch {
    return undefined;
  }
}
/** The same as an address with its scheme, as a proxy is asked for. */
export function originAt({ protocol, baseUrl }: Reached): string | undefined {
  const address = baseUrl ?? (OWN[protocol] === undefined ? '' : `https://${OWN[protocol]}`);
  return URL.canParse(address) ? new URL(address).origin : undefined;
}
/** Whether a key for one is a key for the other: the same service of the catalogue, or the same host. */
export function sameService(one: Reached, other: Reached): boolean {
  const host = hostAt(one);
  return (one.service !== undefined && one.service === other.service) || (host !== undefined && host === hostAt(other));
}
