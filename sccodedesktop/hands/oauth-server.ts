/**
 * A small outside service at an address, for the tests and the window's self-test: it speaks MCP over HTTP and asks for
 * a sign-in, with the authorization server it names beside it on the same port. Everything it is given is checked as a
 * real one's would be: the code's challenge, the client, the address it goes back to, the service it is for.
 * `node oauth-server.ts` prints its address as its first line.
 */

import { createHash, randomUUID } from 'node:crypto';
import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import { pathToFileURL } from 'node:url';

const TOOLS = [
  { name: 'search_docs', description: 'Search the documents.', inputSchema: { type: 'object', properties: { query: { type: 'string' } }, required: ['query'] }, annotations: { readOnlyHint: true } },
  { name: 'add_comment', description: 'Add a comment to a document.', inputSchema: { type: 'object', properties: { document: { type: 'string' }, text: { type: 'string' } }, required: ['document', 'text'] } },
];

export interface ServeOptions {
  /** How long a key it gives is good, in seconds. */
  readonly expiresIn?: number;
  /** Whether a client can register itself. */
  readonly register?: boolean;
  /** Whether it says where its authorization server is, as the protocol now has it. */
  readonly metadata?: boolean;
  /** The person says no on its page. */
  readonly deny?: boolean;
  readonly challenge?: readonly string[];
  /** Whether a client that registers is given a secret. */
  readonly secret?: boolean;
  readonly issuer?: string;
  /** Clients it knows already. */
  readonly clients?: readonly string[];
  readonly port?: number;
}
type Asked = Readonly<Record<string, string>>;

export async function serve(options: ServeOptions = {}) {
  const { expiresIn = 3600, register = true, metadata = true, deny = false, challenge = ['S256'], secret = false } = options;
  const clients = new Map<string, { readonly redirects?: readonly string[]; readonly secret?: string }>((options.clients ?? []).map((id) => [id, {}]));
  const codes = new Map<string, Asked>();
  const access = new Set<string>();
  const refresh = new Map<string, string>();
  const seen = { registered: [] as Record<string, unknown>[], authorized: [] as Asked[], tokens: [] as Asked[], revoked: [] as string[], calls: 0 };
  let base = '';

  const issue = (client: string) => {
    const grant = { access_token: `access-${randomUUID()}`, token_type: 'Bearer', expires_in: expiresIn, refresh_token: `refresh-${randomUUID()}`, scope: 'read write' };
    access.add(grant.access_token);
    refresh.set(grant.refresh_token, client);
    return grant;
  };

  const server = createServer((request, response) => {
    let body = '';
    request.setEncoding('utf8');
    request.on('data', (chunk: string) => (body += chunk));
    request.on('end', () => {
      const url = new URL(request.url ?? '/', base);
      const json = (status: number, value: unknown, headers: Record<string, string> = {}): void => {
        response.writeHead(status, { 'content-type': 'application/json', ...headers });
        response.end(value === undefined ? '' : JSON.stringify(value));
      };
      const path = url.pathname;
      if (metadata && path === '/.well-known/oauth-protected-resource/mcp') return json(200, { resource: `${base}/mcp`, authorization_servers: [base], scopes_supported: ['read', 'write'] });
      if (path === '/.well-known/oauth-authorization-server')
        return json(200, {
          issuer: options.issuer ?? base,
          authorization_endpoint: `${base}/authorize`,
          token_endpoint: `${base}/token`,
          revocation_endpoint: `${base}/revoke`,
          ...(register ? { registration_endpoint: `${base}/register` } : {}),
          code_challenge_methods_supported: challenge,
          token_endpoint_auth_methods_supported: secret ? ['client_secret_basic'] : ['none'],
          scopes_supported: ['read', 'write', 'offline_access'],
        });
      if (path === '/register' && register && request.method === 'POST') {
        const asked = JSON.parse(body) as { redirect_uris: string[] };
        const id = `client-${randomUUID()}`;
        clients.set(id, { redirects: asked.redirect_uris, ...(secret ? { secret: 'a secret & more' } : {}) });
        seen.registered.push(asked);
        return json(201, { client_id: id, ...(secret ? { client_secret: 'a secret & more', token_endpoint_auth_method: 'client_secret_basic' } : {}), redirect_uris: asked.redirect_uris });
      }
      if (path === '/authorize') {
        const asked = Object.fromEntries(url.searchParams);
        seen.authorized.push(asked);
        const client = clients.get(asked['client_id'] ?? '');
        const back = new URL(asked['redirect_uri'] ?? 'http://nowhere');
        if (client === undefined || (client.redirects !== undefined && !client.redirects.includes(asked['redirect_uri'] ?? '')) || back.hostname !== '127.0.0.1') return json(400, { error: 'invalid_request' });
        back.searchParams.set('state', asked['state'] ?? '');
        if (deny) back.searchParams.set('error', 'access_denied');
        else {
          const code = randomUUID();
          codes.set(code, asked);
          back.searchParams.set('code', code);
        }
        response.writeHead(302, { location: back.href });
        response.end();
        return;
      }
      if (path === '/token' && request.method === 'POST') {
        const asked = Object.fromEntries(new URLSearchParams(body));
        const basic = /^Basic (.+)$/.exec(request.headers.authorization ?? '')?.[1];
        const [id = '', given] = basic === undefined ? [asked['client_id'], undefined] : Buffer.from(basic, 'base64').toString('utf8').split(':').map((part) => decodeURIComponent(part.replace(/\+/g, ' ')));
        seen.tokens.push(asked);
        const client = clients.get(id);
        if (client === undefined || client.secret !== given) return json(401, { error: 'invalid_client' });
        if (asked['resource'] !== `${base}/mcp`) return json(400, { error: 'invalid_target' });
        if (asked['grant_type'] === 'refresh_token') {
          // Each is good once: the next is given with the new key.
          if (refresh.get(asked['refresh_token'] ?? '') !== id) return json(400, { error: 'invalid_grant' });
          refresh.delete(asked['refresh_token'] ?? '');
          return json(200, issue(id));
        }
        const known = codes.get(asked['code'] ?? '');
        codes.delete(asked['code'] ?? '');
        const matches = known !== undefined && known['client_id'] === id && known['redirect_uri'] === asked['redirect_uri'] && createHash('sha256').update(asked['code_verifier'] ?? '').digest('base64url') === known['code_challenge'];
        return matches ? json(200, issue(id)) : json(400, { error: 'invalid_grant' });
      }
      if (path === '/revoke' && request.method === 'POST') {
        const token = new URLSearchParams(body).get('token') ?? '';
        seen.revoked.push(token);
        access.delete(token);
        refresh.delete(token);
        return json(200, undefined);
      }
      if (path === '/mcp') {
        const key = /^Bearer (.+)$/.exec(request.headers.authorization ?? '')?.[1];
        if (key === undefined || !access.has(key)) return json(401, undefined, { 'www-authenticate': metadata ? `Bearer resource_metadata="${base}/.well-known/oauth-protected-resource/mcp"` : 'Bearer' });
        if (request.method !== 'POST') return json(405, undefined);
        const message = JSON.parse(body) as { id?: number; method: string; params: { protocolVersion?: string; name?: string; arguments?: unknown } };
        if (message.id === undefined) return json(202, undefined);
        const answer = (result: unknown): void => json(200, { jsonrpc: '2.0', id: message.id, result });
        if (message.method === 'initialize') return answer({ protocolVersion: message.params.protocolVersion, capabilities: { tools: {} }, serverInfo: { name: 'docs', version: '1' } });
        if (message.method === 'tools/list') return answer({ tools: TOOLS });
        if (message.method === 'tools/call') {
          seen.calls += 1;
          return answer({ content: [{ type: 'text', text: `${message.params.name ?? ''}: ${JSON.stringify(message.params.arguments)}` }] });
        }
        return json(200, { jsonrpc: '2.0', id: message.id, error: { code: -32601, message: 'no such method' } });
      }
      return json(404, { error: 'not found' });
    });
  });
  await new Promise<void>((done) => server.listen(options.port ?? 0, '127.0.0.1', done));
  base = `http://127.0.0.1:${String((server.address() as AddressInfo).port)}`;
  return {
    url: `${base}/mcp`,
    base,
    seen,
    /** Every key given so far is refused from now on; what brings new ones still does. */
    expire: (): void => access.clear(),
    /** Nothing given so far is good for anything. */
    forget: (): void => (access.clear(), refresh.clear()),
    close: (): Promise<void> => new Promise((done) => (server.closeAllConnections(), server.close(() => done()))),
  };
}

if (process.argv[1] !== undefined && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const { url } = await serve({ port: Number(process.env['PORT'] ?? 0) });
  process.stdout.write(`${url}\n`);
}
