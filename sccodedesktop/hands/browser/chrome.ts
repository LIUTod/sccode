/**
 * The browser running: one per profile in this process, shared by every session, started when a page is first wanted
 * and ended a while after the last page closes. It is driven over a pipe, so nothing else on this computer reaches it.
 *
 * Every page belongs to an owner (a session's pages, `browsing.ts`). A page that a page opened is given to the owner
 * of the one it came from, held still until that owner has made it ready; one that came from nowhere known is closed.
 */

import { spawn, type ChildProcess } from 'node:child_process';
import { mkdirSync, rmSync } from 'node:fs';
import { join, sep } from 'node:path';
import type { Readable, Writable } from 'node:stream';

import { Cdp, type Params } from './cdp.ts';
import { versionOf, type Env, type Found } from './find.ts';
import { identityOf, type Identity } from './identity.ts';
import { SCREEN } from './page.ts';
import { Sites } from './sites.ts';
import type { Passage } from '../far/passage.ts';

/** A page of the browser: its id there, the session it is spoken to in, and what it tells sites of the browser. */
export interface Attached {
  readonly target: string;
  readonly session: string;
  readonly identity: Identity;
}

export interface Download {
  readonly name: string;
  readonly url: string;
  readonly state: 'running' | 'done' | 'failed';
  readonly received: number;
  readonly total: number;
  /** Where the browser put it, once done: to be moved where it belongs. */
  readonly path?: string;
}

export interface Owner {
  /** A page of this owner's (by its id) opened another. */
  popup(opener: string, page: Attached): void;
  /** A page's title changed. */
  named(target: string, title: string): void;
  /** A page is gone: closed, by itself or by us. */
  closed(target: string): void;
  /** Which of this owner's pages a frame is in, by the page's id; undefined when in none. */
  pageOf(frame: string): string | undefined;
  /** A download of one of this owner's pages begins, comes along, or ends. */
  download(target: string, id: string, download: Download): void;
  /** The browser is gone, and every page with it. */
  ended(why: string): void;
  /** What a site keeps is cleared: this owner's pages of it are closed first, and whoever worked on them is told `why`. */
  clears(site: string, why: string): void;
}

export interface ChromeSetup {
  readonly found: Found;
  readonly profile: string;
  readonly env: Env;
  /** How long it may take to answer as it starts, or as a page is asked of it, before it is ended (ms). */
  readonly answers?: number;
  /** All it opens goes by this, made as it starts and gone with it: the pages of a project on a server. */
  readonly through?: () => Promise<Passage>;
}

const ANSWERS_MS = 30_000;
/** How long what it said last is waited for once it has ended: something it started may hold that open for good. */
const LINGER_MS = 500;
/** How long the browser stays without a page, so the next one opens at once. */
const IDLE_MS = 30_000;
/** The most a browser told to end takes to go: it writes first what it holds, what its pages were signed in with of late too, and on a computer with much to do that takes seconds. */
const GOES_MS = 10_000;
/** What the browser puts aside while downloading, in its own folder. */
const STAGE = 'sccode-downloads';
/** Something there, taken away; open in another program (Windows), it stays until the browser is started again. */
function clear(path: string): void {
  try {
    rmSync(path, { recursive: true, force: true });
  } catch {
    // Left.
  }
}

const running = new Map<string, Promise<Chrome>>();

/** Where the browser cannot run its own sandbox, what turns it off; said with a failure of that kind. */
const NO_SANDBOX = 'Where the browser cannot run its own sandbox (a container), SCCODE_BROWSER_NO_SANDBOX=1 turns it off';

/**
 * What the browser last complained of on its error output, in its own words without where in its code: why pages
 * crash, which the pages themselves are not told. Undefined when it said nothing of the kind.
 */
export function complaintOf(said: string): string | undefined {
  const lines = said.split('\n').map((line) => line.trim());
  // Without its sandbox nothing of it runs right: the first cause, whatever else falls after it.
  const sandbox = lines.find((line) => /^sandbox initialization failed|No usable sandbox/.test(line));
  if (sandbox !== undefined) return `${sandbox.replace(/^\[[^\]]*\]\s*/, '').replace(/\.$/, '')}. ${NO_SANDBOX}`;
  const last = (kind: RegExp): string | undefined => lines.findLast((line) => kind.test(line))?.replace(/^.*?(?:FATAL|ERROR):[^\]]*\]\s*/, '').replace(/\.$/, '');
  return last(/\bFATAL:/) ?? last(/\bERROR:.*(?:process|crash|sandbox)/i);
}

/** The browser for this profile: the one running, or one started now. */
export async function chromeFor(setup: ChromeSetup): Promise<Chrome> {
  // One that is ending is waited for: two browsers cannot use the same profile.
  for (let there = running.get(setup.profile); there !== undefined; there = running.get(setup.profile)) {
    const chrome = await there;
    if (!chrome.ending) return chrome;
    await chrome.end();
  }
  const started = Chrome.start(setup);
  running.set(setup.profile, started);
  started.catch(() => running.delete(setup.profile));
  return started;
}

/** Ends the browser of a profile, if one runs, and those whose profiles are within it, and waits until they are gone; `why` is told to those whose pages go with it. */
export async function endChrome(profile: string, why?: string): Promise<void> {
  const those = [...running].flatMap(([one, there]) => (one === profile || one.startsWith(`${profile}${sep}`) ? [there] : []));
  await Promise.all(those.map(async (there) => (await there.catch(() => undefined))?.end(why)));
}

export class Chrome {
  readonly cdp: Cdp;
  readonly name: string;
  readonly version: string;
  readonly identity: Identity;
  /** Which sites were opened in it. */
  readonly sites: Sites;
  /** The way its pages go, where that is not this computer's own. */
  readonly passage: Passage | undefined;
  readonly #child: ChildProcess;
  readonly #profile: string;
  readonly #answers: number;
  /** It was ended because it did not answer: what is said of it. */
  #silent: string | undefined;
  readonly #owners = new Map<string, Owner>();
  /** Pages attached that no one has asked for yet, and those asked for that are not attached yet. */
  readonly #attached = new Map<string, Attached>();
  readonly #wanted = new Map<string, { readonly done: (page: Attached) => void; readonly fail: (error: Error) => void }>();
  readonly #sessions = new Map<string, string>();
  /** The blank page the browser began with, nobody's: it stands in front of all the others (`behind`). */
  #blank: string | undefined;
  /** Downloads under way, each with whose it is: its page may be gone before it is done. */
  readonly #downloads = new Map<string, { readonly owner: Owner | undefined; readonly target: string; readonly name: string; readonly url: string }>();
  #ending: Promise<void> | undefined;
  /** Why it was ended, when it was on purpose. */
  #endedFor: string | undefined;
  #idle: NodeJS.Timeout | undefined;
  #opening = 0;
  readonly #said: () => string;

  private constructor(child: ChildProcess, cdp: Cdp, setup: ChromeSetup, version: string, said: () => string, passage: Passage | undefined) {
    this.passage = passage;
    this.#said = said;
    this.#child = child;
    this.cdp = cdp;
    this.name = setup.found.name;
    this.version = version;
    this.identity = identityOf(setup.found, version);
    this.#profile = setup.profile;
    this.#answers = setup.answers ?? ANSWERS_MS;
    this.sites = new Sites(setup.profile);
  }

  static async start(setup: ChromeSetup): Promise<Chrome> {
    const { found, profile, env } = setup;
    mkdirSync(profile, { recursive: true, mode: 0o700 });
    const stage = join(profile, STAGE);
    clear(stage);
    mkdirSync(stage, { recursive: true });
    const known = await versionOf(found);
    const passage = await setup.through?.();
    const proxy = env['HTTPS_PROXY'] ?? env['https_proxy'] ?? env['HTTP_PROXY'] ?? env['http_proxy'];
    const noProxy = env['NO_PROXY'] ?? env['no_proxy'];
    // The browser's own sandbox stays on: pages are not to be trusted. Only where it cannot run (a container) is it
    // turned off, and only when the person said so (SCCODE_BROWSER_NO_SANDBOX=1).
    const noSandbox = env['SCCODE_BROWSER_NO_SANDBOX'] === '1';
    const args = [
      '--headless=new',
      ...(noSandbox ? ['--no-sandbox'] : []),
      '--remote-debugging-pipe',
      `--user-data-dir=${profile}`,
      // What runs beside the pages is told only this line; a page is told all of it (`Page`).
      ...(known === undefined ? [] : [`--user-agent=${identityOf(found, known).userAgent}`]),
      // Told to sites of a browser that a program runs for no one; this one is the person's, in their hands and their agent's.
      '--disable-blink-features=AutomationControlled',
      '--no-first-run',
      '--no-default-browser-check',
      // This profile is sccode's own: no extensions of its own running beside the pages, and no prompt for the system's keychain.
      '--disable-extensions',
      '--disable-component-extensions-with-background-pages',
      // On macOS each start makes a copy of the browser and its end takes it away: another started in between, the person's
      // own too, may be looked for in the one just gone, and cannot open. Ended by force, the copies stay.
      ...(process.platform === 'darwin' ? ['--disable-features=MacAppCodeSignClone'] : []),
      '--use-mock-keychain',
      '--password-store=basic',
      `--window-size=${String(SCREEN.width)},${String(SCREEN.height)}`,
      // Without this line in its list, `localhost` would be this computer all the same.
      ...(passage !== undefined ? [`--proxy-server=${passage.address}`, '--proxy-bypass-list=<-loopback>'] : proxy === undefined || proxy === '' ? [] : [`--proxy-server=${proxy.replace(/\/\/[^@/]*@/, '//')}`, ...(noProxy === undefined || noProxy === '' ? [] : [`--proxy-bypass-list=${noProxy.replaceAll(',', ';')}`])]),
      'about:blank',
    ];
    const child = spawn(found.path, args, { stdio: ['ignore', 'ignore', 'pipe', 'pipe', 'pipe'], windowsHide: true });
    let said = '';
    child.stderr?.on('data', (chunk: Buffer) => (said = (said + chunk.toString('utf8')).slice(-2000)));
    const saidAll = new Promise<void>((done) => void child.stderr?.once('close', done));
    const cdp = new Cdp(child.stdio[3] as Writable, child.stdio[4] as Readable);
    let made: Chrome | undefined;
    const limit = setup.answers ?? ANSWERS_MS;
    let silent: string | undefined;
    const late = setTimeout(() => {
      silent = `the browser did not answer within ${String(limit / 1000)} s and was ended`;
      child.kill('SIGKILL');
    }, limit);
    const gone = new Promise<never>((_done, fail) => {
      child.on('error', (error) => {
        passage?.close();
        clearTimeout(late);
        const why = `the browser could not start: ${error.message}`;
        cdp.end(why);
        fail(new Error(why));
      });
      child.on('exit', (code, signal) => {
        passage?.close();
        clearTimeout(late);
        const over = (): void => {
          // What the browser itself said when it gave up.
          const complaint = complaintOf(said);
          const why = silent ?? (made === undefined ? undefined : made.#silent) ?? `the browser ended (${signal ?? `exit code ${String(code)}`})${complaint === undefined ? '' : `: ${complaint}`}${noSandbox || made !== undefined || complaint?.includes(NO_SANDBOX) === true ? '' : `. ${NO_SANDBOX}`}`;
          cdp.end(why);
          running.delete(profile);
          if (made !== undefined) made.#ended(made.#endedFor ?? why);
          fail(new Error(why));
        };
        // Ended from here: why is known.
        if (silent !== undefined || (made !== undefined && (made.#silent !== undefined || made.ending))) return over();
        // Ended by itself: what it said last may still be on its way. Whoever asks for a page meanwhile waits for that too, and has a new one.
        const told = new Promise<void>((done) => {
          const long = setTimeout(done, LINGER_MS);
          void saidAll.then(() => (clearTimeout(long), done()));
        }).then(over);
        if (made !== undefined) made.#ending = told;
      });
    });
    gone.catch(() => {});
    const { product } = (await Promise.race([cdp.send('Browser.getVersion'), gone])) as { product: string };
    made = new Chrome(child, cdp, setup, known ?? product.replace(/^[^/]*\//, ''), () => said, passage);
    await Promise.race([made.#begin(stage), gone]);
    clearTimeout(late);
    return made;
  }

  async #begin(stage: string): Promise<void> {
    this.cdp.hear('', (method, params) => this.#heard(method, params));
    // Downloads are kept aside under names of the browser's making, then moved to the session they were asked in.
    this.cdp.tell('Browser.setDownloadBehavior', { behavior: 'allowAndName', downloadPath: stage, eventsEnabled: true });
    await this.cdp.send('Target.setAutoAttach', { autoAttach: true, waitForDebuggerOnStart: true, flatten: true, filter: [{ type: 'page' }, { exclude: true }] });
    this.#rest();
  }

  #heard(method: string, params: Params): void {
    switch (method) {
      case 'Target.attachedToTarget': {
        const { sessionId, targetInfo } = params as { sessionId: string; targetInfo: { targetId: string; openerId?: string } };
        const page: Attached = { target: targetInfo.targetId, session: sessionId, identity: this.identity };
        this.#sessions.set(sessionId, page.target);
        const wanted = this.#wanted.get(page.target);
        if (wanted !== undefined) {
          this.#wanted.delete(page.target);
          wanted.done(page);
          return;
        }
        if (targetInfo.openerId === undefined) {
          // Before any is asked for, it is the one it began with.
          if (this.#opening === 0 && this.#owners.size === 0) this.#blank ??= page.target;
          else this.#attached.set(page.target, page);
          return;
        }
        const owner = this.#owners.get(targetInfo.openerId);
        if (owner === undefined) return this.cdp.tell('Target.closeTarget', { targetId: page.target });
        this.#owners.set(page.target, owner);
        owner.popup(targetInfo.openerId, page);
        return;
      }
      case 'Target.targetInfoChanged': {
        const { targetInfo } = params as { targetInfo: { targetId: string; title: string } };
        this.#owners.get(targetInfo.targetId)?.named(targetInfo.targetId, targetInfo.title);
        return;
      }
      case 'Target.detachedFromTarget': {
        const { sessionId } = params as { sessionId: string };
        // It is ending, and its pages with it: said once, with why, when it has (`#ended`).
        if (this.ending) return;
        const target = this.#sessions.get(sessionId);
        this.cdp.drop(sessionId);
        this.#sessions.delete(sessionId);
        if (target === undefined) return;
        this.#attached.delete(target);
        const owner = this.#owners.get(target);
        this.#owners.delete(target);
        owner?.closed(target);
        this.#blankFirst();
        this.#rest();
        return;
      }
      case 'Browser.downloadWillBegin': {
        const { frameId, guid, url, suggestedFilename } = params as { frameId: string; guid: string; url: string; suggestedFilename: string };
        // Begun in a page, or in a frame of one.
        const owner = this.#owners.get(frameId) ?? [...new Set(this.#owners.values())].find((one) => one.pageOf(frameId) !== undefined);
        this.#downloads.set(guid, { owner, target: owner?.pageOf(frameId) ?? frameId, name: suggestedFilename, url });
        this.#told(guid, 'running', 0, 0);
        return;
      }
      case 'Browser.downloadProgress': {
        const { guid, state, receivedBytes, totalBytes, filePath } = params as { guid: string; state: string; receivedBytes: number; totalBytes: number; filePath?: string };
        this.#told(guid, state === 'completed' ? 'done' : state === 'canceled' ? 'failed' : 'running', receivedBytes, totalBytes, state === 'completed' ? (filePath ?? join(this.#profile, STAGE, guid)) : undefined);
        if (state !== 'inProgress') {
          this.#downloads.delete(guid);
          this.#rest();
        }
        return;
      }
      default:
    }
  }

  #told(id: string, state: Download['state'], received: number, total: number, path?: string): void {
    const known = this.#downloads.get(id);
    if (known === undefined) return;
    if (known.owner !== undefined) known.owner.download(known.target, id, { name: known.name, url: known.url, state, received, total, ...(path === undefined ? {} : { path }) });
    else if (path !== undefined) clear(path);
  }

  /** A new page, blank and held still until its owner lets it go on. */
  async open(owner: Owner): Promise<Attached> {
    this.#opening += 1;
    clearTimeout(this.#idle);
    try {
      const late = setTimeout(() => {
        this.#silent = `the browser did not answer within ${String(this.#answers / 1000)} s and was ended`;
        this.#child.kill('SIGKILL');
      }, this.#answers);
      const { targetId, page } = await (async () => {
        const { targetId } = (await this.cdp.send('Target.createTarget', { url: 'about:blank' })) as { targetId: string };
        return { targetId, page: this.#attached.get(targetId) ?? (await new Promise<Attached>((done, fail) => this.#wanted.set(targetId, { done, fail }))) };
      })().finally(() => clearTimeout(late));
      this.#attached.delete(targetId);
      this.#owners.set(targetId, owner);
      return page;
    } finally {
      this.#opening -= 1;
    }
  }

  /** Closes a page at once; it is not asked whether it may be left, and is its owner's no more. */
  close(target: string): void {
    this.#owners.delete(target);
    this.cdp.tell('Target.closeTarget', { targetId: target });
    this.#rest();
  }

  /**
   * Puts a page behind the blank one. The page in front of a browser runs at its full pace whether anyone looks or not:
   * one that moves would take a share of a core for as long as it is open. Behind, it is slowed as in any browser, and
   * runs in full again when it is told to (`Page.awake`). A page in a window of its own has its window made small.
   */
  async behind(target: string): Promise<void> {
    if (this.#blank === undefined) return;
    try {
      const [its, first] = (await Promise.all([target, this.#blank].map((targetId) => this.cdp.send('Browser.getWindowForTarget', { targetId })))) as { windowId: number }[];
      if (its!.windowId === first!.windowId) this.#blankFirst();
      else this.cdp.tell('Browser.setWindowBounds', { windowId: its!.windowId, bounds: { windowState: 'minimized' } });
    } catch {
      // Closed meanwhile, and what comes in front then is seen to there.
    }
  }
  #blankFirst(): void {
    if (this.#blank !== undefined) this.cdp.tell('Target.activateTarget', { targetId: this.#blank });
  }

  /** Every owner of a page in it, each once. */
  get owners(): ReadonlySet<Owner> {
    return new Set(this.#owners.values());
  }

  /** One of those who used it is done: what still comes in for it is given up, and it ends now if no one else uses it. */
  async over(owner: Owner): Promise<void> {
    for (const [guid, its] of this.#downloads) {
      if (its.owner !== owner) continue;
      this.#downloads.delete(guid);
      this.cdp.tell('Browser.cancelDownload', { guid });
    }
    if (!this.used) await this.end();
  }

  /** With no page open and nothing coming in for a while, the browser goes. */
  #rest(): void {
    clearTimeout(this.#idle);
    if (this.used) return;
    this.#idle = setTimeout(() => void this.end(), IDLE_MS);
    this.#idle.unref();
  }

  #ended(why: string): void {
    clearTimeout(this.#idle);
    for (const { fail } of this.#wanted.values()) fail(new Error(why));
    this.#wanted.clear();
    for (const guid of this.#downloads.keys()) this.#told(guid, 'failed', 0, 0);
    this.#downloads.clear();
    const owners = new Set(this.#owners.values());
    this.#owners.clear();
    for (const owner of owners) owner.ended(why);
  }

  /** What the browser last complained of (`complaintOf`). */
  get complaint(): string | undefined {
    return complaintOf(this.#said());
  }

  get ending(): boolean {
    return this.#ending !== undefined;
  }

  /** Whether any page is open in it, or a file of one still on its way. */
  get used(): boolean {
    return this.#owners.size > 0 || this.#opening > 0 || this.#downloads.size > 0;
  }

  /** Ends it (`why`, for those whose pages go with it), and waits until it is gone: its profile is not written to after this. */
  end(why?: string): Promise<void> {
    clearTimeout(this.#idle);
    this.#endedFor ??= why;
    this.#ending ??= (async () => {
      const child = this.#child;
      if (child.exitCode !== null || child.signalCode !== null) return;
      const gone = new Promise<void>((done) => child.once('exit', () => done()));
      this.cdp.tell('Browser.close');
      const killer = setTimeout(() => child.kill('SIGKILL'), GOES_MS);
      await gone;
      clearTimeout(killer);
    })();
    return this.#ending;
  }
}
