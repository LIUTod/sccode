/**
 * Choosing a model service: the catalogue arranged and searched, an address with parts left for the person to fill in,
 * and the name a connection goes by. Plain functions over plain data; `connect.tsx` shows them.
 */

import { cleanKey, sameService, type Reached } from '@sccode/session/keys';
import type { Response, SettingsView } from '@sccode/session/protocol';

import { BESIDES, namesOf, placeOf, titleOf, usualIds } from './known.ts';

export type Provider = Extract<Response, { catalog: unknown }>['catalog'][number];
export type CatalogModel = Provider['models'][number];

/** Models to be offered first: those that can call tools, the newest first; those being taken away last. */
export function arranged(models: readonly CatalogModel[]): CatalogModel[] {
  const weight = (model: CatalogModel): number => (model.deprecated === true ? 2 : 0) + (model.tools === false ? 1 : 0);
  return [...models].sort((a, b) => weight(a) - weight(b) || (b.released ?? '').localeCompare(a.released ?? '') || (a.name ?? a.id).localeCompare(b.name ?? b.id));
}

const onThisComputer = (provider: Provider): boolean => /^https?:\/\/(?:127\.|localhost|\[::1\]|0\.0\.0\.0)/.test(provider.baseUrl ?? '');

/** The services to look through: those already used; the usual ones besides (`known.ts`); all of them by name, in Chinese those with a Chinese name first. Servers on this computer are found another way. */
export function listed(catalog: readonly Provider[], used: readonly string[]): { readonly used: readonly Provider[]; readonly usual: readonly Provider[]; readonly all: readonly Provider[] } {
  const rank = (title: string): number => (/^\p{Script=Han}/u.test(title) ? 0 : /^[a-z]/i.test(title) ? 1 : 2);
  const titled = catalog.filter((provider) => !onThisComputer(provider)).map((provider) => ({ provider, title: titleOf(provider.name).trim() }));
  const all = titled.sort((a, b) => rank(a.title) - rank(b.title) || a.title.localeCompare(b.title, 'zh-CN')).map((one) => one.provider);
  const already = (provider: Provider): boolean => used.includes(provider.name);
  return { used: all.filter(already), usual: usualIds().flatMap((id) => all.filter((provider) => provider.id === id && !already(provider))), all };
}

export interface Hit {
  readonly provider: Provider;
  /** Its models the words are in, when they are not in its own name. */
  readonly models: readonly CatalogModel[];
}
/** Whether Chinese words written together are all in a text, piece by piece, whatever stands between them there: at least one is a name. */
function pieced(text: string, word: string): boolean {
  const from = (at: number, named: boolean): boolean => {
    if (at === word.length) return named;
    for (let end = word.length; end >= at + 2; end -= 1) {
      const piece = word.slice(at, end);
      if (BESIDES.includes(piece) ? from(end, named) : text.includes(piece) && from(end, true)) return true;
    }
    return false;
  };
  return from(0, false);
}
const holds = (text: string, word: string): boolean => text.includes(word) || (/^\p{Script=Han}{3,}$/u.test(word) && pieced(text, word));

/**
 * The services a search finds: by a name people know them by (`known.ts`), the usual ones first; then by a model of
 * theirs; at most `most`. Chinese and Latin letters written together are two words.
 */
export function searched(catalog: readonly Provider[], query: string, most = 60): Hit[] {
  const words = query.toLowerCase().split(/\s+|(?<=\p{Script=Han})(?=[a-z0-9])|(?<=[a-z0-9])(?=\p{Script=Han})/u).filter((word) => word !== '');
  // Said of all of them, they find none.
  if (words.length === 0 || words.every((word) => BESIDES.includes(word))) return [];
  const telling = words.filter((word) => !BESIDES.includes(word));
  const named: Hit[] = [];
  const holding: Hit[] = [];
  for (const provider of catalog) {
    if (onThisComputer(provider)) continue;
    const names = namesOf(provider.id, provider.name);
    if (telling.every((word) => holds(names, word))) named.push({ provider, models: [] });
    else {
      const models = provider.models.filter((model) => telling.every((word) => holds(`${model.id} ${model.name ?? ''} ${names}`.toLowerCase(), word)));
      if (models.length > 0) holding.push({ provider, models });
    }
  }
  const place = ({ provider }: Hit): number => placeOf(provider.id);
  const starts = (hit: Hit): number => (hit.provider.name.toLowerCase().startsWith(words[0]!) ? 0 : 1);
  const byName = (a: Hit, b: Hit): number => titleOf(a.provider.name).localeCompare(titleOf(b.provider.name), 'zh-CN');
  named.sort((a, b) => place(a) - place(b) || starts(a) - starts(b) || byName(a, b));
  // Its maker's own service before those that pass its models on.
  holding.sort((a, b) => place(a) - place(b) || Number(a.provider.baseUrl !== undefined) - Number(b.provider.baseUrl !== undefined) || byName(a, b));
  return [...named, ...holding].slice(0, most);
}

/** The parts of an address the person has to give (`https://api.example/${ACCOUNT_ID}/v1`). */
export const blanksIn = (address: string | undefined): string[] => [...new Set([...(address ?? '').matchAll(/\$\{([A-Za-z0-9_]+)\}/g)].map((found) => found[1]!))];
export const filled = (address: string | undefined, values: Readonly<Record<string, string>>): string | undefined => address?.replace(/\$\{([A-Za-z0-9_]+)\}/g, (whole, name: string) => (values[name] ?? '').trim() || whole);
/** `CLOUDFLARE_ACCOUNT_ID` as words: `Cloudflare account ID`. */
export const wordsOf = (name: string): string => {
  const words = name.toLowerCase().split('_').map((word) => (['id', 'url', 'api', 'ai'].includes(word) ? word.toUpperCase() : word)).join(' ');
  return words.charAt(0).toUpperCase() + words.slice(1);
};

/** The name a connection goes by: the model's own, made fit for the record (no brackets), told apart from those there are. */
export function nameFor(model: string, service: string | undefined, taken: readonly string[]): string {
  const clean = (text: string): string => text.replace(/\([^)]*\)/g, ' ').replace(/[()\n\r\t]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 48).trim();
  const plain = clean(model.split('/').at(-1) ?? model);
  const base = plain === '' || /^\d+$/.test(plain) ? `model ${plain}`.trim() : plain;
  const free = (name: string): boolean => !taken.includes(name);
  if (free(base)) return base;
  const withService = service === undefined ? base : `${base} · ${clean(service)}`.slice(0, 58);
  if (free(withService)) return withService;
  for (let n = 2; ; n += 1) if (free(`${withService.slice(0, 56)} ${String(n)}`)) return `${withService.slice(0, 56)} ${String(n)}`;
}

/** How much a model listed by its name alone can read at once, as most services of the catalogue have it; where they are even, the least. */
export function windowOf(catalog: readonly Provider[], id: string): number | undefined {
  const bare = (name: string): string => name.toLowerCase().split('/').at(-1)!;
  const times = new Map<number, number>();
  for (const { models } of catalog) for (const model of models) if (model.window !== undefined && bare(model.id) === bare(id)) times.set(model.window, (times.get(model.window) ?? 0) + 1);
  return [...times].sort(([one, often], [other, oftener]) => oftener - often || one - other)[0]?.[0];
}

/** What an address lists (`models-at`). */
export type Listed = Extract<Response, { readonly found: unknown }>['found'][number];
/** How much each model of a list can read at once: as the address itself says, else as the catalogue has it. */
export function windowsOf(listed: Listed | undefined, catalog: readonly Provider[] = []): ReadonlyMap<string, number> {
  const beside = (listed?.models ?? []).flatMap((id) => {
    const size = windowOf(catalog, id);
    return size === undefined ? [] : [[id, size] as const];
  });
  return new Map([...beside, ...Object.entries(listed?.windows ?? {})]);
}

/** A key already kept for a service: which connection to take it from, how it is shown, and everything that goes by it. */
export interface SavedKey {
  readonly from: string;
  readonly mask: string;
  readonly names: readonly string[];
}
/** The keys the connections there are have for this service, each once. */
export function savedKeys(models: SettingsView['models'], to: Reached): SavedKey[] {
  const found: SavedKey[] = [];
  for (const [name, one] of Object.entries(models)) {
    if (!one.hasKey || !sameService(one, to) || found.some((key) => key.names.includes(name))) continue;
    found.push({ from: name, mask: one.keyMask ?? '····', names: [name, ...(one.keyWith ?? [])] });
  }
  return found;
}

/** What is wrong with a pasted key that no service would take; undefined when nothing is. What came along around it is taken off by itself. */
export function keyFault(key: string): 'spaces' | 'letters' | undefined {
  const its = cleanKey(key);
  if (/\s/.test(its)) return 'spaces';
  return /[^\x21-\x7e]/.test(its) ? 'letters' : undefined;
}

/** An address as it is used: `https://` added when only a host was given (`http://` for one of the person's own network), the endpoint's own path taken off its end. Undefined when it is not one: a word alone is a computer's name only with its scheme or a port. */
export function addressOf(text: string): string | undefined {
  const given = text.trim();
  if (given === '' || /\s/.test(given)) return undefined;
  const schemed = /^https?:\/\//i.test(given);
  const local = /^(?:localhost|127\.|\d+\.\d+\.\d+\.\d+|[^./:]+:\d)/.test(given);
  try {
    const url = new URL(schemed ? given : `${local ? 'http' : 'https'}://${given}`);
    if (!/^https?:$/.test(url.protocol) || (!schemed && url.port === '' && !url.host.includes('.') && !/^(?:localhost|\[)/.test(url.host))) return undefined;
    return `${url.origin}${url.pathname}`.replace(/\/+$/, '').replace(/\/(?:chat\/completions|completions|responses|messages)$/, '');
  } catch {
    return undefined;
  }
}
/** What is typed where a service is looked for, when it is an address; `sure`: it can be nothing else, neither a service's name nor a model's. */
export function addressIn(typed: string): { readonly address: string; readonly sure: boolean } | undefined {
  const address = addressOf(typed);
  if (address === undefined) return undefined;
  const sure = /[/:]/.test(typed);
  return sure || /\.[a-z]{2,}$/i.test(new URL(address).host) ? { address, sure } : undefined;
}
/** The services of the catalogue whose models answer at the host of an address. */
export function servedAt(catalog: readonly Provider[], address: string): Hit[] {
  const { host } = new URL(address);
  const hosts = (one: { readonly baseUrl?: string | undefined }): boolean => one.baseUrl !== undefined && addressOf(one.baseUrl) !== undefined && new URL(addressOf(one.baseUrl)!).host === host;
  return catalog.filter((provider) => !onThisComputer(provider) && hosts(provider)).sort((a, b) => placeOf(a.id) - placeOf(b.id)).map((provider) => ({ provider, models: [] }));
}
/**
 * A known service whose address stands as it is known: only there is a key given sent by itself. An address being typed
 * may at any moment be someone else's.
 */
export function atItsOwn(known: { readonly baseUrl: string } | undefined, address: string | undefined): boolean {
  return known !== undefined && address !== undefined && address === addressOf(known.baseUrl);
}
