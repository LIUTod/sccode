import { createHash, randomBytes } from 'node:crypto';
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { createServer, type IncomingMessage, type ServerResponse } from 'node:http';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';

import { fetchFile, type Fetch, type Fetching } from './fetching.ts';

const root = mkdtempSync(join(tmpdir(), 'sccode-fetch-'));
const content = randomBytes(300_000);
const file = { name: 'app.zip', size: content.length, sha256: createHash('sha256').update(content).digest('hex') };

/** A file server of releases, whose answers a test changes; `ranges` is what it was asked for. */
let answers: (request: IncomingMessage, response: ServerResponse) => void;
const ranges: (string | undefined)[] = [];
const whole = (request: IncomingMessage, response: ServerResponse, body = content): void => {
  const from = Number(/^bytes=(\d+)-$/.exec(request.headers.range ?? '')?.[1] ?? Number.NaN);
  if (Number.isNaN(from)) return void response.writeHead(200, { 'content-length': body.length }).end(body);
  if (from >= body.length) return void response.writeHead(416).end();
  response.writeHead(206, { 'content-length': body.length - from, 'content-range': `bytes ${String(from)}-${String(body.length - 1)}/${String(body.length)}` }).end(body.subarray(from));
};
const server = createServer((request, response) => {
  ranges.push(request.headers.range);
  answers(request, response);
});
let base = '';
let made = 0;
let to = '';
beforeAll(async () => {
  await new Promise<void>((done) => server.listen(0, '127.0.0.1', done));
  base = `http://127.0.0.1:${String((server.address() as AddressInfo).port)}`;
});
afterAll(() => {
  server.close();
  rmSync(root, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 });
});
beforeEach(() => {
  answers = whole;
  ranges.length = 0;
  to = join(root, String((made += 1)), file.name);
});
const get = (more: Partial<Fetching> = {}): Promise<string> => fetchFile({ fetch: fetch as Fetch, url: `${base}/app.zip`, file, to, free: async () => 1e12, ...more });
const trouble = (run: Promise<unknown>): Promise<string> => run.then(() => 'none', (error: { trouble?: string }) => error.trouble ?? String(error));
/** Sends the first `bytes` of what was asked for, then drops the connection. */
const cutAfter = (bytes: number) => (request: IncomingMessage, response: ServerResponse) => {
  const from = Number(/^bytes=(\d+)-$/.exec(request.headers.range ?? '')?.[1] ?? 0);
  response.writeHead(from > 0 ? 206 : 200, { 'content-length': content.length - from, ...(from > 0 ? { 'content-range': `bytes ${String(from)}-${String(content.length - 1)}/${String(content.length)}` } : {}) });
  response.write(content.subarray(from, from + bytes), () => setTimeout(() => response.destroy(), 20));
};

describe('fetching a release’s file', () => {
  it('is there under its name once it is whole, and says how much came', async () => {
    const seen: number[] = [];
    expect(await get({ progress: (got) => seen.push(got) })).toBe(to);
    expect(readFileSync(to).equals(content)).toBe(true);
    expect(existsSync(`${to}.part`)).toBe(false);
    expect(seen.at(-1)).toBe(file.size);
    // There and right already: nothing is fetched.
    ranges.length = 0;
    await get();
    expect(ranges).toEqual([]);
  });

  it('cut, it goes on from where it was; cut with nothing new, it stops and keeps what came for the next time', async () => {
    let times = 0;
    answers = (request, response) => ((times += 1) < 3 ? cutAfter(100_000)(request, response) : whole(request, response));
    await get();
    expect(readFileSync(to).equals(content)).toBe(true);
    expect(ranges.length).toBe(3);
    expect(ranges.slice(1).every((range) => /^bytes=[1-9]\d*-$/.test(range ?? ''))).toBe(true);

    to = join(root, 'again', file.name);
    times = 0;
    answers = (request, response) => ((times += 1) === 1 ? cutAfter(100_000)(request, response) : void response.destroy());
    expect(await trouble(get())).toBe('network');
    const kept = readFileSync(`${to}.part`).length;
    expect(kept).toBeGreaterThan(0);
    answers = whole;
    ranges.length = 0;
    await get();
    expect(ranges).toEqual([`bytes=${String(kept)}-`]);
    expect(readFileSync(to).equals(content)).toBe(true);
  });

  it('a server that sends only the whole starts over; a piece of another file is thrown away and fetched once more', async () => {
    rmSync(join(to, '..'), { recursive: true, force: true });
    await get();
    writeFileSync(`${to}.part`, content.subarray(0, 1000));
    rmSync(to);
    answers = (_request, response) => void response.writeHead(200).end(content);
    await get();
    expect(readFileSync(to).equals(content)).toBe(true);

    rmSync(to);
    writeFileSync(`${to}.part`, randomBytes(1000));
    answers = whole;
    ranges.length = 0;
    await get();
    expect(ranges).toEqual(['bytes=1000-', undefined]);
    expect(readFileSync(to).equals(content)).toBe(true);
  });

  it('a file changed on the way, or longer than signed, is never given its name', async () => {
    const other = Buffer.from(content);
    other[5] = other[5]! ^ 1;
    answers = (request, response) => whole(request, response, other);
    expect(await trouble(get())).toBe('damaged');
    answers = (request, response) => whole(request, response, Buffer.concat([content, Buffer.from('more')]));
    expect(await trouble(get())).toBe('damaged');
    expect([existsSync(to), existsSync(`${to}.part`)]).toEqual([false, false]);
  });

  it('without room it does not begin; a disk that fills meanwhile gets its room back', async () => {
    expect(await trouble(get({ free: async () => file.size + 10, room: 11 }))).toBe('space');
    expect(ranges).toEqual([]);
    // The write that fails, as a full disk fails it.
    const full: Fetch = async () => {
      const body = (async function* () {
        yield content.subarray(0, 1000);
        throw Object.assign(new Error('no space left on device'), { code: 'ENOSPC' });
      })();
      return { ok: true, status: 200, headers: new Headers(), body } as unknown as Response;
    };
    expect(await trouble(get({ fetch: full }))).toBe('space');
    expect(existsSync(`${to}.part`)).toBe(false);
  });

  it('a server that says nothing for a while, a missing file, and stopping are not waited on', async () => {
    answers = (_request, response) => void response.writeHead(200, { 'content-length': content.length });
    expect(await trouble(get({ quietMs: 80 }))).toBe('network');
    answers = (_request, response) => void response.writeHead(404).end('not found');
    expect(await trouble(get())).toBe('network');
    const stop = new AbortController();
    answers = (request, response) => {
      cutAfter(100_000)(request, response);
      setTimeout(() => stop.abort(), 5);
    };
    expect(await trouble(get({ signal: stop.signal }))).toBe('network');
  });
});
