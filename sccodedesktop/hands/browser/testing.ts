/** For the browser's tests: whether a browser runs here, a session's pages with a lock of their own, and local servers. */

import { mkdirSync, mkdtempSync, readlinkSync, rmSync } from 'node:fs';
import { createServer, type IncomingMessage, type ServerResponse } from 'node:http';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import type { HandContext, HandResult } from '@sccode/kernel';

import { patience } from '../../limits.ts';
import { browserHands, findBrowser, type BrowserHands, type BrowserSetup } from '../browser.ts';
import { lockOf, type Action, type Mode } from '../lock/lock.ts';
import { placesFor, real } from '../lock/places.ts';
import type { Browsing } from './browsing.ts';
import { chromeFor } from './chrome.ts';

/** Where the browser cannot run its own sandbox (this machine's test environment, a container), the person's switch is passed on. */
const env = { SCCODE_BROWSER_NO_SANDBOX: process.env['SCCODE_BROWSER_NO_SANDBOX'] };
const executable = findBrowser();

const made: string[] = [];
const opened: BrowserHands[] = [];
const servers: (() => void)[] = [];
/** After each test: every browser has a folder of its own, and none is left running. */
export async function cleanUp(): Promise<void> {
  await Promise.all(opened.splice(0).map((one) => one.close()));
  for (const close of servers.splice(0)) close();
  // On Windows a browser that has ended holds its folder for a moment longer.
  for (const dir of made.splice(0)) rmSync(dir, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 });
}

export interface World {
  readonly root: string;
  readonly project: string;
  readonly home: string;
  readonly files: string;
  readonly profile: string;
  readonly browser: BrowserHands;
  readonly gates: unknown[];
  /** What the lock asked the person. */
  readonly asked: Action[];
  setMode(mode: Mode): void;
  call(name: string, args?: unknown, signal?: AbortSignal): Promise<HandResult>;
  /** Another agent at the same pages; without a name the same one, who has them all, with other settings. */
  member(name: string | undefined, more?: Partial<BrowserSetup>): { readonly hands: BrowserHands; call(name: string, args?: unknown): Promise<HandResult> };
}

export function world(more: Partial<BrowserSetup> & { readonly mode?: Mode; readonly root?: string } = {}): World {
  const root = more.root ?? real(mkdtempSync(join(tmpdir(), 'sccode-browser-')));
  if (more.root === undefined) made.push(root);
  const project = join(root, 'project');
  const home = join(root, 'home');
  const files = join(home, 'sessions', 's', 'files');
  const profile = join(home, 'browser');
  mkdirSync(project, { recursive: true });
  mkdirSync(files, { recursive: true });
  let now: Mode = more.mode ?? 'ask';
  const gates: unknown[] = [];
  const asked: Action[] = [];
  const lock = lockOf({
    places: placesFor({ project, home }),
    confinement: { kind: 'none', working: false, why: 'test', wrap: (argv) => [...argv] },
    mode: () => now,
    ask: async ({ action }) => {
      asked.push(action);
      return true;
    },
  });
  const setup: BrowserSetup = { lock, files, profile, executable: executable!, env, ...more };
  const browser = browserHands(setup);
  opened.push(browser);
  const calling = (hands: BrowserHands) => (name: string, args: unknown = {}, signal: AbortSignal = new AbortController().signal): Promise<HandResult> => {
    const ctx: HandContext = { signal, call: 'c1.1.1', gate: (decision) => void gates.push(decision), live: () => {} };
    return hands.hands.find((one) => one.name === `browser.${name}`)!.run(args, ctx);
  };
  return {
    root,
    project,
    home,
    files,
    profile,
    browser,
    gates,
    asked,
    setMode: (mode) => (now = mode),
    call: calling(browser),
    member(name, extra = {}) {
      const hands = browserHands({ ...setup, ...(name === undefined ? {} : { name }), browsing: browser.browsing, ...extra });
      opened.unshift(hands);
      return { hands, call: calling(hands) };
    },
  };
}

type Route = string | ((request: IncomingMessage, response: ServerResponse) => void);
/** A server on this computer only, with these pages; gives its address. */
export function serve(routes: Readonly<Record<string, Route>>): Promise<string> {
  return new Promise((done) => {
    const server = createServer((request, response) => {
      const route = routes[new URL(request.url ?? '/', 'http://x').pathname];
      if (route === undefined) {
        response.statusCode = 404;
        response.setHeader('content-type', 'text/html; charset=utf-8');
        response.end('<title>Not found</title><h1>Not here</h1>');
      } else if (typeof route === 'string') {
        response.setHeader('content-type', 'text/html; charset=utf-8');
        response.end(`<!doctype html><meta charset="utf-8"><link rel="icon" href="data:,">${route}`);
      } else route(request, response);
    });
    servers.push(() => {
      server.closeAllConnections();
      server.close();
    });
    server.listen(0, '127.0.0.1', () => done(`http://127.0.0.1:${String((server.address() as AddressInfo).port)}`));
  });
}

type Given = string | { readonly status?: number; readonly type?: string; readonly body?: string; /** Where it leads instead. */ readonly location?: string; /** Only after so many ms. */ readonly after?: number } | 'refused';
export type Answer = Given | (() => Given);
/** Answers what a page asks for in the browser itself; each request's headers go to `asked`. */
async function answers({ profile, target, answers: its, asked }: { readonly profile: string; readonly target: string; readonly answers: Readonly<Record<string, Answer>>; readonly asked: Readonly<Record<string, string>>[] }): Promise<void> {
  const { cdp } = await chromeFor({ found: { name: 'browser', path: executable! }, profile, env });
  const { sessionId } = (await cdp.send('Target.attachToTarget', { targetId: target, flatten: true })) as { sessionId: string };
  cdp.hear(sessionId, (method, params) => {
    if (method !== 'Fetch.requestPaused') return;
    const { requestId, request } = params as { requestId: string; request: { url: string; headers: Record<string, string> } };
    asked.push(Object.fromEntries(Object.entries(request.headers).map(([name, value]) => [name.toLowerCase(), value])));
    const url = new URL(request.url);
    const answer = its[`${url.host}${url.pathname}`] ?? its[url.pathname] ?? { status: 404, type: 'text/plain', body: 'none' };
    const given = typeof answer === 'function' ? answer() : answer;
    if (given === 'refused') return cdp.tell('Fetch.failRequest', { requestId, errorReason: 'ConnectionRefused' }, sessionId);
    const { status = 200, type = 'text/html; charset=utf-8', body = '', after = 0, location } = typeof given === 'string' ? { body: `<!doctype html><meta charset="utf-8">${given}` } : given;
    const goes = (): void => cdp.tell('Fetch.fulfillRequest', { requestId, responseCode: status, responseHeaders: [{ name: 'content-type', value: type }, ...(location === undefined ? [] : [{ name: 'location', value: location }])], body: Buffer.from(body).toString('base64') }, sessionId);
    if (after === 0) goes();
    else setTimeout(goes, after).unref();
  });
  await cdp.send('Fetch.enable', { patterns: [{ urlPattern: 'http*' }] }, sessionId);
}
/** The same for every page these open from here on. */
export function answeredIn(browsing: Browsing, profile: string, its: Readonly<Record<string, Answer>>): Readonly<Record<string, string>>[] {
  const asked: Readonly<Record<string, string>>[] = [];
  const open = browsing.open.bind(browsing);
  browsing.open = async (by) => {
    const page = await open(by);
    await answers({ profile, target: page.target, answers: its, asked });
    return page;
  };
  return asked;
}

/**
 * A page whose requests are answered in the browser itself: a site of any name, whatever it answers, with no connection
 * made. The page is opened blank first; an address with no answer gives 404, `refused` a connection turned away. What
 * each request said with it is kept, in the list this gives.
 */
export async function answered({ call, browser, profile }: Pick<World, 'call' | 'browser' | 'profile'>, its: Readonly<Record<string, Answer>>): Promise<Readonly<Record<string, string>>[]> {
  const asked: Readonly<Record<string, string>>[] = [];
  const blank = await call('open', { url: 'about:blank' });
  if (!blank.ok) throw new Error(blank.text);
  await answers({ profile, target: browser.browsing.page(1)!.target, answers: its, asked });
  return asked;
}

/**
 * From here on a new page's own process answers only `ms` later, as on a computer that is busy: the browser's page
 * processes are held as the page is made, and let go. Not on Windows, where a process is not held by a signal.
 */
export async function answersLate({ profile }: Pick<World, 'profile'>, ms: number): Promise<void> {
  const chrome = await chromeFor({ found: { name: 'browser', path: executable! }, profile, env });
  const open = chrome.open.bind(chrome);
  chrome.open = async (owner) => {
    const page = await open(owner);
    const { processInfo } = (await chrome.cdp.send('SystemInfo.getProcessInfo')) as unknown as { processInfo: { type: string; id: number }[] };
    const held = processInfo.filter(({ type }) => type === 'renderer').map(({ id }) => id);
    const each = (signal: NodeJS.Signals): void => {
      for (const id of held) {
        try {
          process.kill(id, signal);
        } catch {
          // Gone meanwhile.
        }
      }
    };
    each('SIGSTOP');
    setTimeout(() => each('SIGCONT'), ms);
    return page;
  };
}

/**
 * Whether this computer's browser can open a page here: where it cannot run its own sandbox (this machine's test
 * environment, a container) it can only with SCCODE_BROWSER_NO_SANDBOX=1. When it cannot, these tests are skipped
 * and say so, rather than counting the environment as a fault of the code.
 */
export async function browserWorks(): Promise<boolean> {
  if (executable === undefined) {
    console.warn('browser tests skipped: no Chrome-family browser here');
    return false;
  }
  const probe = world();
  const answer = await Promise.race([probe.call('open', { url: 'data:text/html,<title>ok</title>' }), new Promise<undefined>((done) => setTimeout(() => done(undefined), 15_000))]);
  await Promise.race([probe.browser.close(), new Promise((done) => setTimeout(done, 5000))]);
  if (answer?.ok !== true) console.warn('browser tests skipped: the browser could not open a page here (where it cannot run its own sandbox, SCCODE_BROWSER_NO_SANDBOX=1)');
  return answer?.ok === true;
}

/** The number of the element a page's text shows as `<role> "<name>"`. */
export const ref = (text: string | undefined, element: string): string => new RegExp(`\\[(e\\d+) ${element.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}`).exec(text ?? '')?.[1] ?? `none: ${element}`;

/**
 * Looks from here on whether the browser of a profile runs, for what is said when a check fails: one that is slow and
 * one that died both answer nothing. Its number is in a link the browser keeps in its folder; Windows has none.
 */
export function standing(profile: string): () => string {
  const from = Date.now();
  let [first, last] = [-1, -1];
  const look = (): void => {
    try {
      process.kill(Number(/-(\d+)$/.exec(readlinkSync(join(profile, 'SingletonLock')))?.[1]), 0);
      last = Date.now() - from;
      if (first < 0) first = last;
    } catch {
      // Not there: not yet, or no more.
    }
  };
  setInterval(look, 200).unref();
  return () => (process.platform === 'win32' ? 'whether its browser ran is not known here' : first < 0 ? `its browser was never there in ${String(Date.now() - from)} ms` : `its browser was there from ${String(first)} to ${String(last)} ms of ${String(Date.now() - from)}`);
}

export { until } from '../../limits.ts';
/** Whether it comes to be: for what may not, where the check says itself what that means. All else is waited for with `until`. */
export const comes = async (holds: () => boolean, ms = patience(25_000, 5000)): Promise<boolean> => {
  for (const end = Date.now() + ms; !holds(); await new Promise((done) => setTimeout(done, 20))) if (Date.now() > end) return false;
  return true;
};
