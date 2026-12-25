/** A computer that slept while the model answered: the connection is gone, and the question is asked again soon after it wakes. */

import { mkdirSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { afterEach, expect, it, vi } from 'vitest';

import { readRecord, sessionFolder } from '@sccode/home/store';
import { connect } from '@sccode/model';

import { openHost, type Host } from './host.ts';
import { posixShell, until } from './testing.ts';

let root: string | undefined;
let host: Host | undefined;
afterEach(async () => {
  await host?.close();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  if (root !== undefined) rmSync(root, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 });
});

const chunk = (delta: object, finish: string | null): string => `data: ${JSON.stringify({ id: 'c', choices: [{ index: 0, delta, finish_reason: finish }] })}\n\n`;
const stream = (text: string, ends: boolean): Response =>
  new Response(new ReadableStream<Uint8Array>({ start: (pipe) => (pipe.enqueue(new TextEncoder().encode(text)), ends ? pipe.close() : undefined) }), { status: 200, headers: { 'content-type': 'text/event-stream' } });

it.each(['after its first words', 'before it answered at all'])('asleep %s', async (when) => {
  let asked = 0;
  vi.stubGlobal('fetch', async (_url: unknown, init?: RequestInit): Promise<Response> => {
    asked += 1;
    if (asked > 1) return stream(`${chunk({ content: 'Whole.' }, null)}${chunk({}, 'stop')}data: [DONE]\n\n`, true);
    if (when === 'after its first words') return stream(chunk({ content: 'Half of' }, null), false);
    return new Promise((_, broken) => init?.signal?.addEventListener('abort', () => broken(new DOMException('Aborted', 'AbortError'))));
  });
  // The clock moves on while nothing runs; the waits after that are not sat through, only begun.
  let slept = 0;
  const now = Date.now.bind(Date);
  vi.spyOn(Date, 'now').mockImplementation(() => now() + slept);
  const timers = globalThis.setTimeout;
  vi.spyOn(globalThis, 'setTimeout').mockImplementation(((what: (...given: unknown[]) => void, ms?: number, ...rest: unknown[]) => timers(() => what(...rest), slept > 0 && (ms ?? 0) >= 1000 && (ms ?? 0) <= 20_000 ? 20 : ms)) as typeof setTimeout);

  root = mkdtempSync(join(tmpdir(), 'sccode-waking-'));
  const project = join(root, 'project');
  mkdirSync(project);
  const { model } = connect({ protocol: 'openai', model: 'm', baseUrl: 'https://conf.example/v1', key: 'k' });
  host = openHost({ home: join(root, '.sccode'), confinement: { kind: 'none', working: false, why: 'test', wrap: (argv) => [...argv] }, connect: () => ({ model }), shell: posixShell, env: process.env, timeZone: 'UTC', scheduleEveryMs: 20 }, () => {});
  await host.handle({ id: 1, kind: 'save-settings', models: { default: 'main', models: { main: { protocol: 'openai', model: 'm' } } } });
  const opened = await host.handle({ id: 2, kind: 'open', project });
  const session = 'session' in opened ? String(opened.session) : '';
  await host.handle({ id: 3, kind: 'send', session, text: 'Hi.' });
  await until(() => asked === 1);
  await new Promise((wait) => timers(wait, 100));
  slept = 10 * 60_000;
  const lines = () => readRecord(sessionFolder(host!.home, session)).lines;
  expect(await until(() => lines().some((line) => line.kind === 'turn-end'))).toBe(true);
  expect(asked).toBe(2);
  expect(lines().filter((line) => line.kind === 'said' && line.who === 'agent')).toMatchObject([{ parts: [{ type: 'text', text: 'Whole.' }] }]);
});
