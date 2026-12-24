import type { ProviderRequestAuth } from '#/provider';

/**
 * The key for one request: the request's own, else the configured one.
 * Undefined when neither is there: the client is then built without a key and
 * sends none (a local service, or a gateway that adds its own credential).
 * Keys come only from the configuration, never from the environment.
 */
export function providerApiKey(
  auth: ProviderRequestAuth | undefined,
  defaultApiKey: string | undefined,
): string | undefined {
  const apiKey = auth?.apiKey ?? defaultApiKey;
  return apiKey === undefined || apiKey.length === 0 ? undefined : apiKey;
}

/**
 * The OpenAI and Anthropic SDK constructors merge headers named in an
 * environment variable (`OPENAI_CUSTOM_HEADERS`, `ANTHROPIC_CUSTOM_HEADERS`)
 * into the client's default headers, which then go with every request and
 * win over the key header the SDK computes. This puts back exactly the
 * default headers the client was built with. Relies on the SDKs (versions
 * pinned in `package.json`) keeping their options on the protected
 * `_options` field and reading `_options.defaultHeaders` per request.
 */
export function keepConfiguredHeaders<TClient extends object>(client: TClient, defaultHeaders: unknown): TClient {
  (client as unknown as { _options: { defaultHeaders?: unknown } })._options.defaultHeaders = defaultHeaders;
  return client;
}

export function mergeRequestHeaders(
  defaultHeaders: Record<string, string> | undefined,
  requestHeaders: Record<string, string> | undefined,
): Record<string, string> | undefined {
  const merged: Record<string, string> = {};
  if (defaultHeaders !== undefined) {
    Object.assign(merged, defaultHeaders);
  }
  if (requestHeaders !== undefined) {
    Object.assign(merged, requestHeaders);
  }
  return Object.keys(merged).length > 0 ? merged : undefined;
}

/**
 * Resolve the SDK client to use for a single provider request, applying the
 * standard precedence shared by every provider adapter:
 *
 * 1. If a `clientFactory` was supplied, delegate to it (it receives the
 * per-request {@link ProviderRequestAuth}, defaulting to `{}`).
 * 2. Otherwise, if no per-request auth is needed AND a constructor-time
 * client was cached, reuse the cached instance.
 * 3. Otherwise, call `build(auth)` to construct a fresh client for this
 * request — typically using `requireProviderApiKey` plus
 * `mergeRequestHeaders`.
 *
 * Note: when per-request `auth` is provided (e.g. an OAuth bearer token
 * resolved immediately before each call), step 3 fires and a brand-new SDK
 * client is constructed per request. This is intentional — it keeps short-lived
 * credentials out of any long-lived shared state and avoids racing concurrent
 * requests on a mutable client. The trade-off is that connection-pool / keep-
 * alive state inside the SDK client isn't reused across requests on the OAuth
 * path. For the current agent-CLI workload (one LLM call per turn step) this
 * is fine; if a future host needs high-throughput per-request auth, the
 * obvious optimization is a small LRU keyed on `(apiKey, headers digest)`.
 */
export function resolveAuthBackedClient<TClient>(
  state: {
    readonly cachedClient: TClient | undefined;
    readonly clientFactory: ((auth: ProviderRequestAuth) => TClient) | undefined;
  },
  auth: ProviderRequestAuth | undefined,
  build: (auth: ProviderRequestAuth | undefined) => TClient,
): TClient {
  if (state.clientFactory !== undefined) {
    return state.clientFactory(auth ?? {});
  }
  if (auth === undefined && state.cachedClient !== undefined) {
    return state.cachedClient;
  }
  return build(auth);
}
