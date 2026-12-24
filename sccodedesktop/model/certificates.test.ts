/** Certificates of this computer's own, read when one is first not trusted: with a network and a store of this test's making. */
import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import * as tls from 'node:tls';

import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest';

import { issuerUnknown, systemStore, trusting } from './certificates.ts';

const root = mkdtempSync(join(tmpdir(), 'sccode-ca-'));
const at = (name: string): string => join(root, name);
const text = (name: string): string => readFileSync(at(name), 'utf8');
/** Certificates are made here, by the system's own tool: a key kept in the sources would be a key made public. */
const made = ((): boolean => {
  try {
    const openssl = (...args: string[]): void => void execFileSync('openssl', args, { cwd: root, stdio: 'ignore' });
    writeFileSync(at('ca.cnf'), '[req]\ndistinguished_name=dn\nx509_extensions=ca\nprompt=no\n[dn]\nCN=A company of this test\n[ca]\nbasicConstraints=critical,CA:true\nsubjectKeyIdentifier=hash\n');
    writeFileSync(at('leaf.cnf'), 'subjectAltName=DNS:far.example\n');
    for (const name of ['ca', 'other']) openssl('req', '-x509', '-newkey', 'rsa:2048', '-nodes', '-keyout', `${name}.key`, '-out', `${name}.pem`, '-days', '2', '-config', 'ca.cnf');
    openssl('req', '-newkey', 'rsa:2048', '-nodes', '-keyout', 'leaf.key', '-out', 'leaf.csr', '-subj', '/CN=far.example');
    openssl('x509', '-req', '-in', 'leaf.csr', '-CA', 'ca.pem', '-CAkey', 'ca.key', '-CAcreateserial', '-out', 'leaf.pem', '-days', '2', '-extfile', 'leaf.cnf');
    return true;
  } catch {
    return false;
  }
})();

const builtIn = tls.getCACertificates('default');
afterEach(() => tls.setDefaultCACertificates(builtIn));
afterAll(() => rmSync(root, { recursive: true, force: true }));

const plain = (certificate: string): string => certificate.replace(/\s+/g, '');
const trusted = (name: string): boolean => tls.getCACertificates('default').some((one) => plain(one) === plain(text(name)));
const untrusted = (code = 'UNABLE_TO_GET_ISSUER_CERT_LOCALLY'): Error => new TypeError('fetch failed', { cause: Object.assign(new Error('unable to get local issuer certificate'), { code }) });
/** A network whose far end shows a certificate of the company's: reached once that is trusted. */
function network(): { readonly asked: string[]; readonly fetch: typeof fetch } {
  const asked: string[] = [];
  return {
    asked,
    fetch: (async (_url: unknown, init?: RequestInit) => {
      asked.push(typeof init?.body === 'string' ? init.body : '');
      if (!trusted('ca.pem')) throw untrusted();
      return new Response('reached');
    }) as typeof fetch,
  };
}
const none = async (): Promise<Record<string, string>> => ({});

describe('what says that the issuer is not known', () => {
  it('is found beneath the error, however deep; an expired certificate or another name is something else', () => {
    expect(issuerUnknown(untrusted())).toBe(true);
    expect(issuerUnknown(new Error('Connection error.', { cause: untrusted('SELF_SIGNED_CERT_IN_CHAIN') }))).toBe(true);
    expect(issuerUnknown(new AggregateError([untrusted()]))).toBe(true);
    for (const code of ['CERT_HAS_EXPIRED', 'ERR_TLS_CERT_ALTNAME_INVALID', 'ECONNREFUSED']) expect(issuerUnknown(untrusted(code))).toBe(false);
    expect(issuerUnknown(undefined)).toBe(false);
  });
});

describe.skipIf(!made)('certificates of this computer’s own', () => {
  it('are read when one is not trusted, not before; the request is made once more and goes through', async () => {
    const { asked, fetch } = network();
    let reads = 0;
    const said: string[] = [];
    const ask = trusting(fetch, { environment: none, system: async () => ((reads += 1), [text('ca.pem')]), said: (line) => said.push(line) });
    expect(reads).toBe(0);
    expect(await (await ask('https://far.example', { method: 'POST', body: 'once' })).text()).toBe('reached');
    expect(asked).toEqual(['once', 'once']);
    await ask('https://far.example');
    expect(reads).toBe(1);
    expect(said).toEqual(['trusting 1 certificate of this computer’s own']);
    // Those Node was built with stay.
    expect(tls.getCACertificates('default')).toHaveLength(builtIn.length + 1);
  });

  it('one added to the system’s trust after a failure is there at the next try, without starting again', async () => {
    const { fetch } = network();
    const store: string[] = [];
    const ask = trusting(fetch, { environment: none, system: async () => store });
    const failed = await ask('https://far.example').catch((error: unknown) => error);
    expect(issuerUnknown(failed)).toBe(true);
    store.push(text('ca.pem'));
    expect((await ask('https://far.example')).ok).toBe(true);
  });

  it('one taken out of the system’s trust is trusted no more after the next reading; a store that cannot be read changes nothing', async () => {
    let store: readonly string[] | undefined = [text('ca.pem'), text('other.pem')];
    let knows = false;
    const ask = trusting((async () => {
      if (!knows) throw untrusted();
      return new Response('reached');
    }) as typeof fetch, { environment: none, system: async () => store });
    await ask('https://far.example').catch(() => undefined);
    expect([trusted('ca.pem'), trusted('other.pem')]).toEqual([true, true]);
    store = undefined;
    await ask('https://far.example').catch(() => undefined);
    expect([trusted('ca.pem'), trusted('other.pem')]).toEqual([true, true]);
    store = [text('ca.pem')];
    await ask('https://far.example').catch(() => undefined);
    expect([trusted('ca.pem'), trusted('other.pem')]).toEqual([true, false]);
    knows = true;
    expect((await ask('https://far.example')).ok).toBe(true);
  });

  it('several at once wait for one reading', async () => {
    const { asked, fetch } = network();
    let reads = 0;
    const ask = trusting(fetch, { environment: none, system: () => ((reads += 1), new Promise((done) => setTimeout(() => done([text('ca.pem')]), 30))) });
    const answers = await Promise.all([1, 2, 3].map(() => ask('https://far.example')));
    expect(answers.every((one) => one.ok)).toBe(true);
    expect(reads).toBe(1);
    expect(asked).toHaveLength(6);
  });

  it('nothing new, or another trouble: the error as it came, asked once', async () => {
    const { asked, fetch } = network();
    const ask = trusting(fetch, { environment: none, system: async () => [text('other.pem').replace(/[A-Za-z0-9]{20}/, 'x')] });
    await expect(ask('https://far.example')).rejects.toThrow('fetch failed');
    expect(asked).toHaveLength(1);
    let reads = 0;
    const down = trusting((async () => { throw untrusted('ECONNREFUSED'); }) as unknown as typeof fetch, { environment: none, system: async () => ((reads += 1), []) });
    await expect(down('https://far.example')).rejects.toThrow('fetch failed');
    expect(reads).toBe(0);
  });

  it('NODE_EXTRA_CA_CERTS, of this process or of the person’s own shell: words between them and a broken one do not matter', async () => {
    writeFileSync(at('bundle.pem'), `# of the company\n${text('other.pem')}\n-----BEGIN CERTIFICATE-----\nnot one\n-----END CERTIFICATE-----\n${text('ca.pem')}`);
    const { fetch } = network();
    const ask = trusting(fetch, { environment: async () => ({ NODE_EXTRA_CA_CERTS: at('bundle.pem') }), system: async () => [] });
    expect((await ask('https://far.example')).ok).toBe(true);
    expect(trusted('other.pem')).toBe(true);
    tls.setDefaultCACertificates(builtIn);
    const gone = trusting(network().fetch, { environment: async () => ({ NODE_EXTRA_CA_CERTS: at('gone.pem') }), system: async () => [text('ca.pem')] });
    expect((await gone('https://far.example')).ok).toBe(true);
  });

  it('a body that can be read only once is not sent again; the next request goes through', async () => {
    const { asked, fetch } = network();
    const ask = trusting(fetch, { environment: none, system: async () => [text('ca.pem')] });
    await expect(ask('https://far.example', { method: 'POST', body: new Blob(['x']).stream(), duplex: 'half' } as RequestInit)).rejects.toThrow('fetch failed');
    expect(asked).toHaveLength(1);
    expect((await ask('https://far.example')).ok).toBe(true);
  });

  it('the system’s store as a process of its own reads it: what this one reads', async () => {
    expect([...((await systemStore()) ?? ['not read'])].sort()).toEqual([...tls.getCACertificates('system')].sort());
  });
});

describe.skipIf(!made || process.platform === 'win32')('with Node’s own network', () => {
  const socket = at('s');
  let server: tls.Server;
  beforeAll(async () => {
    server = tls.createServer({ key: text('leaf.key'), cert: text('leaf.pem') }, (its) => {
      its.on('error', () => undefined);
      its.once('data', () => its.end('HTTP/1.1 200 OK\r\ncontent-length: 7\r\nconnection: close\r\n\r\nreached'));
    });
    server.on('tlsClientError', () => undefined);
    await new Promise<void>((done) => server.listen(socket, done));
  });
  afterAll(() => new Promise((done) => server.close(done)));

  it('a server whose certificate a company signed is reached once the company is in the system’s store', async () => {
    // The network's own way to a socket instead of a port, which a test may not be allowed.
    await fetch('data:,').catch(() => undefined);
    const Way = ((globalThis as Record<symbol, unknown>)[Symbol.for('undici.globalDispatcher.1')] as object).constructor as new (options: object) => unknown;
    const init = (): RequestInit => ({ dispatcher: new Way({ connect: { socketPath: socket } }) }) as RequestInit;
    // A root made anew under the same name: the old one is known, and is not the one that signed. Then it is replaced.
    let store = 'other.pem';
    const ask = trusting(fetch, { environment: none, system: async () => [text(store)] });
    const failed = await ask('https://far.example/', init()).catch((error: unknown) => error as Error);
    // Which of the two is said depends on what the system's store holds.
    expect(['CERT_SIGNATURE_FAILURE', 'UNABLE_TO_VERIFY_LEAF_SIGNATURE']).toContain((failed as { cause?: { code?: unknown } }).cause?.code);
    expect(issuerUnknown(failed)).toBe(true);
    store = 'ca.pem';
    expect(await (await ask('https://far.example/', init())).text()).toBe('reached');
  });
});
