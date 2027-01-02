/**
 * The pages of a session, and the person beside them. Each page has a number, never used again; it says who opened it
 * (the person, the agent, a member by its name) and from which page it came. Which one is in front of the person is
 * decided here, by the rules in `front.ts`; the window only follows. The person can take the pages into their hands at
 * any moment: from then on nothing the agent asks for is done, until they give them back.
 *
 * A session has one of these; its members' pages are in it too, in the background. It says when something changed
 * (`on`), and the picture of the page in front while someone looks.
 */

import { closeSync, copyFileSync, existsSync, mkdirSync, openSync, renameSync, rmSync, statSync } from 'node:fs';
import { extname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

import { writeWhole } from '../disk.ts';
import type { Lock } from '../lock/lock.ts';
import { readable } from '../lock/places.ts';
import { firstOf } from '../output.ts';
import { chromeFor, endChrome, type Attached, type Chrome, type Download, type Owner } from './chrome.ts';
import { browserOn, type Env, type Found } from './find.ts';
import { born, choose, closed, dueAt, follow, freeAt, hold, NOTHING, PERSON_MS, pin, settled, show, speak, use, type Front } from './front.ts';
import { Page, VIEW, type Box, type Choices, type Dialog, type Keeper, type Layout } from './page.ts';
import type { HandedOver, Pointed } from './pointing.ts';
import { Proof, proofSaid, type AsksPerson, type ProofEnd } from './proof.ts';
import { clearSite, everKept, sitesIn, type SiteView } from './sites.ts';
import type { Passage } from '../far/passage.ts';

export interface PageView {
  readonly page: number;
  readonly title: string;
  readonly url: string;
  /** Its favicon, as a data address. */
  readonly icon?: string;
  /** Who opened it: the person, the session's agent, or one of its members. */
  readonly by: 'person' | 'agent' | { readonly member: string };
  /** The page it was opened from. */
  readonly from?: number;
  readonly state: 'loading' | 'ready' | 'failed';
  /** Why it is not shown: the browser's own code (`net::ERR_…`), or a few words. */
  readonly error?: string;
  /** Opened, and never in front yet. */
  readonly unseen?: true;
  readonly back: boolean;
  readonly forward: boolean;
  /** The size it is laid out in: places on it are in this measure. */
  readonly size: { readonly width: number; readonly height: number };
  /** It is laid out as on a phone or a tablet. */
  readonly phone?: true;
  /** Only the person ever used it: it is laid out in their window's room. */
  readonly own?: true;
  /** When something was last done on it (ISO time). */
  readonly used: string;
  /** What it asks and waits for. */
  readonly dialog?: Dialog;
  readonly files?: { readonly several: boolean };
  /** Its files have changed since it was loaded, and it was not loaded again: something was put in on it (`entered`), or its own file is gone. */
  readonly behind?: 'entered' | 'gone';
  /** It asks for proof that a person is there, and an agent met it. */
  readonly proof?: true;
  /** It wants a user name and password (HTTP authentication): the site that does. */
  readonly signIn?: string;
}

export type StepKind = 'open' | 'read' | 'errors' | 'wait' | 'click' | 'hover' | 'drag' | 'scroll' | 'type' | 'choose' | 'press' | 'back' | 'forward' | 'reload' | 'size' | 'save' | 'picture' | 'script' | 'show' | 'close' | 'dialog' | 'files' | 'held';

/** One thing done on a page, for the list under the picture. */
export interface StepView {
  readonly id: number;
  readonly what: StepKind;
  readonly page: number | undefined;
  /** The member that did it; the session's own agent, or the person for `held`, when absent. */
  readonly member?: string;
  /** What it was done to: its number and name on the page; for a key, a file, an address, that. */
  readonly ref?: string;
  readonly name?: string;
  /** What was typed; never in a field that hides it. */
  readonly text?: string;
  readonly state: 'running' | 'done' | 'failed';
  readonly at: string;
  readonly ms?: number;
  /** Where the page was afterwards, when that changed. */
  readonly to?: string;
  readonly why?: string;
}

/**
 * An agent's pointer: where it acts on a page, and on what. In the page's own measure (`PageView.size`). None once the
 * page is at another address or was loaded again.
 */
export interface ActView {
  readonly page: number;
  readonly n: number;
  /** The step it belongs to (`StepView.id`): what is done, the thing's name, which member. */
  readonly step: number;
  readonly ref?: string;
  readonly box?: Box;
  readonly x: number;
  readonly y: number;
  /** How often the button went down in this act so far: a press shorter than two tellings is counted too. */
  readonly presses: number;
  /** The button is held down now. */
  readonly down: boolean;
  /** Its step is running. */
  readonly now: boolean;
}
/** Where an act is, as it is told: `box` is all of what is acted on. */
export type Spot = Pick<ActView, 'x' | 'y' | 'ref' | 'box'>;

export interface FileView {
  readonly name: string;
  readonly state: Download['state'];
  readonly received: number;
  readonly total: number;
  readonly path?: string;
}

export interface BrowserView {
  /** The browser on this computer; none when there is none. */
  readonly browser?: { readonly name: string; readonly version?: string };
  readonly starting: boolean;
  /** Why it could not start, when it could not. */
  readonly problem?: string;
  readonly pages: readonly PageView[];
  /** Pages closed because they could not be reached, or gone by themselves; the latest few. */
  readonly gone: readonly { readonly page: number; readonly what: string; readonly why: string }[];
  readonly front?: number;
  readonly pinned: boolean;
  /** The person has the pages in their hands: since when, and whether the agent waits for them. */
  readonly held?: { readonly since: string; readonly waiting: boolean };
  /** A page the agent asked to be shown, while the person keeps another in front. */
  readonly asked?: number;
  /** The page the agent last worked on, and whether it does now. */
  readonly working?: { readonly page: number; readonly now: boolean };
  readonly act?: ActView;
  readonly steps: readonly StepView[];
  readonly downloads: readonly FileView[];
}

export type BrowsingEvent =
  /** Something shown changed (told at most a few times a frame). */
  | { readonly kind: 'view'; readonly view: BrowserView }
  /** The page in front as it looks now (JPEG, base64); the next one comes once `drawn(frame)` is said. */
  | { readonly kind: 'picture'; readonly page: number; readonly frame: number; readonly jpeg: string };

export interface AgentSetup {
  readonly lock: Lock;
  /** The session's `files/`: what its pages download goes there. */
  readonly files: string;
  /** A member's name; the session's own agent when absent. */
  readonly name?: string;
  /** News for this agent when it is not waiting for an answer: given before its next question, or (`wake`) at once. */
  readonly tell?: (told: string, wake: boolean) => void;
  /** Puts it to the person that a page asks for proof that they are there; without it no one is asked. */
  readonly person?: AsksPerson;
}

export interface BrowsingSetup {
  /** The browser's own folder (sign-ins kept between sessions): the home's `browser/`. */
  readonly profile: string;
  readonly env?: Env;
  /** The browser to run; looked for on this computer by default. */
  readonly found?: Found;
  /** How long something asked for waits for the person to give the pages back, before it is turned away. */
  readonly patience?: number;
  /** How long the browser may take to answer as it starts, or as a page is asked of it, before it is ended. */
  readonly answers?: number;
  /** The way its pages go, where that is not this computer's own (`hands/far/passage.ts`). */
  readonly through?: () => Promise<Passage>;
}

/** An agent at the pages: a session's own, or a member. */
export interface Agent extends AgentSetup {
  /** The pages it worked on, the latest last. */
  readonly recent: number[];
  /** What happened that it has not been told yet: said with its next result. */
  readonly news: string[];
  used: boolean;
  /** Something it asked for was turned away while the person had the pages. */
  turnedAway: boolean;
  waiting: number;
}

/** Who looks, at how much room (in the window's points, each `scale` of the screen's), and at which other page beside the one in front. */
export interface Look {
  readonly width: number;
  readonly height: number;
  readonly scale?: number;
  readonly second?: number;
  /** A small picture over the conversation: what is shown there is still to be looked at. */
  readonly glance?: true;
}

interface Entry {
  readonly page: Page;
  readonly by: Agent | 'person';
  readonly from: number | undefined;
  unseen: boolean;
  used: number;
  /** When an agent last did something on it, and when the person's hands last did; 0: never. */
  worked: number;
  handled: number;
  /** Which of its documents the person's hands were on last. */
  handledOn?: number;
  /** The size it was given, by an agent or the person; none: the usual one (`#cast`). It is the page's, whatever is opened in it. */
  size?: Layout | undefined;
  /** Its first address is on its way: whether it is kept is decided by whoever opened it. */
  opening: boolean;
  /** It asked for proof that a person is there, or does now. */
  proof?: Proof;
}

export interface Held {
  readonly since: number;
  readonly until: number;
}

/** The most a session may have open at once: each is a program of its own on this computer. */
export const MOST = 24;
const PATIENCE_MS = 90_000;
/** Held with no window looking for this long, the pages go back to the agent by themselves. */
const LEFT_MS = 120_000;
/** A page an agent works on runs at its full pace this long after the last thing done on it. */
const AWAKE_MS = 30_000;
const VIEW_MS = 40;
const STEPS = 40;
/** The most that is kept to be told to an agent at once. */
const NEWS = 20;
/** How often the picture may change: while the agent works, and while the person's own hands are on it. */
const PACE_MS = { watching: 80, held: 33 };
/** No picture for this long: the page has stopped moving. */
const QUIET_MS = 200;
/** A change this long after the last one stands alone (a letter typed, the cursor): it is not a page in motion. */
const ALONE_MS = 90;
/** A page that changed is asked for its name this much later, at most once meanwhile. */
const NAME_MS = 600;

/** The least room a page is laid out in, and the most: below it most sites fall apart. */
const LEAST = { width: 320, height: 120 };
const MOST_WIDE = 2560;
/** What a page is laid out in where nothing else is asked for. */
const USUAL: Layout = { ...VIEW, scale: 1 };
/** A phone of today; and up to what width a screen is one that is touched. */
const PHONE: Layout = { width: 390, height: 844, scale: 2, phone: true };
const TOUCHED = 900;
/** What pauses are measured by: it goes on evenly when the computer's clock is set. What is shown with a time has the computer's own. */
const clock = (): number => performance.timeOrigin + performance.now();
const between = (n: number, least: number, most: number): number => Math.round(Math.min(most, Math.max(least, n)));
/** The layout for a size asked for, within what can be; without a height, a phone's or the usual one. Undefined: that is the usual size. */
export function layoutOf(width: number = VIEW.width, height?: number): Layout | undefined {
  const wide = between(width, LEAST.width, MOST_WIDE);
  const touched = wide <= TOUCHED;
  const size = { width: wide, height: between(height ?? (touched ? PHONE.height : VIEW.height), LEAST.height, MOST_WIDE) };
  return touched ? { ...PHONE, ...size } : size.width === VIEW.width && size.height === VIEW.height ? undefined : { ...USUAL, ...size };
}

/** Words that read as an address and are the name of a file or a library: looked for, not opened. */
const FILE_LIKE = /^[\w-]+\.(?:js|ts|jsx|tsx|mjs|json|css|html|yml|yaml|toml|txt|log|lock|exe|dll)$/i;

/** The most bytes in a file's name: a disk takes 255, and one with the same name gets a number. */
const NAME_BYTES = 240;
/** A file's name as every system can keep it, whatever the site called it. A long one is cut before its ending, which says what it is. */
function safeName(name: string): string {
  const safe = name.replace(/[\u0000-\u001f<>:"/\\|?*]+/g, '_').replace(/^\.+/, '_').replace(/[. ]+$/, '');
  if (Buffer.byteLength(safe) <= NAME_BYTES) return safe || 'download';
  const ending = /\.[^. ]{1,12}$/.exec(safe)?.[0] ?? '';
  let left = NAME_BYTES - Buffer.byteLength(ending);
  let kept = '';
  for (const letter of safe) {
    left -= Buffer.byteLength(letter);
    if (left < 0) break;
    kept += letter;
  }
  return `${kept}${ending}`;
}

export class Browsing implements Owner, Keeper {
  readonly #setup: BrowsingSetup;
  readonly #env: Env;
  readonly #entries = new Map<number, Entry>();
  readonly #listeners = new Set<(event: BrowsingEvent) => void>();
  readonly #agents = new Set<Agent>();
  #chrome: Chrome | undefined;
  #starting = 0;
  /** Its session is closed (`end`). */
  #over = false;
  #problem: string | undefined;
  #last = 0;
  #gone: { page: number; what: string; why: string }[] = [];
  #front: Front = NOTHING;
  #due: NodeJS.Timeout | undefined;
  #asked: number | undefined;
  #held: number | undefined;
  /** The same as the computer's clock said it, to be shown. */
  #heldAt = '';
  #left: NodeJS.Timeout | undefined;
  /** When they last gave them back (`performance.now`). */
  #returned = 0;
  readonly #waiters = new Set<(held: Held) => void>();
  readonly #looking = new Map<string, Look>();
  /** The last act, and the page as it was then: which loading of it, at which address. */
  #act: (ActView & { readonly document: number; readonly url: string }) | undefined;
  #acts = 0;
  #steps: StepView[] = [];
  #counted = 0;
  readonly #downloads = new Map<string, FileView & { readonly agent: Agent | undefined; readonly told: boolean }>();
  #working: { page: number; now: number } | undefined;
  /** The agents a turn of which runs. */
  readonly #atWork = new Set<Agent>();
  #telling: NodeJS.Timeout | undefined;
  #sleep: NodeJS.Timeout | undefined;
  #frame = 0;
  /** When the last picture let the next one come. */
  #paced = 0;
  /** How many pictures are drawn and have not let the next one come yet. */
  #pacing = 0;
  #dropped = false;
  #quiet: NodeJS.Timeout | undefined;
  readonly #drawn = new Map<number, () => void>();

  constructor(setup: BrowsingSetup) {
    this.#setup = setup;
    this.#env = setup.env ?? process.env;
    this.#folder();
  }
  /** The browser's folder is there from the start: what is not there yet cannot be hidden from a command already running. */
  #folder(): void {
    try {
      mkdirSync(this.#setup.profile, { recursive: true, mode: 0o700 });
    } catch {
      // The browser says so itself when it is started.
    }
  }

  // ---------- who is at the pages

  agent(setup: AgentSetup): Agent {
    const agent: Agent = { ...setup, recent: [], news: [], used: false, turnedAway: false, waiting: 0 };
    this.#agents.add(agent);
    return agent;
  }
  /** An agent is done (its session closes): its own pages go with it. */
  leave(agent: Agent): void {
    for (const [number, entry] of this.#entries) if (entry.by === agent) this.close(number);
    this.#agents.delete(agent);
    this.#atWork.delete(agent);
  }
  get #lead(): Agent | undefined {
    return [...this.#agents].find((agent) => agent.name === undefined);
  }

  on(listener: (event: BrowsingEvent) => void): () => void {
    this.#listeners.add(listener);
    return () => this.#listeners.delete(listener);
  }
  #say(event: BrowsingEvent): void {
    for (const listener of this.#listeners) listener(event);
  }
  /** Something shown changed: told once, a moment later, with whatever else changes meanwhile. */
  #changed(): void {
    if (this.#listeners.size === 0) return;
    this.#telling ??= setTimeout(() => this.#tell(), VIEW_MS);
  }
  #tell(): void {
    clearTimeout(this.#telling);
    this.#telling = undefined;
    if (this.#listeners.size > 0) this.#say({ kind: 'view', view: this.view() });
  }

  // ---------- opening and closing

  found(): Found | undefined {
    return this.#setup.found ?? browserOn(process.platform, this.#env);
  }

  async #browser(): Promise<Chrome> {
    const found = this.found();
    if (found === undefined) throw new Error('no Chrome-family browser (Chrome, Edge, Chromium, Brave) was found on this computer');
    this.#starting += 1;
    this.#problem = undefined;
    if (this.#chrome === undefined) this.#changed();
    try {
      this.#chrome = await chromeFor({ found, profile: this.#setup.profile, env: this.#env, ...(this.#setup.answers === undefined ? {} : { answers: this.#setup.answers }), ...(this.#setup.through === undefined ? {} : { through: this.#setup.through }) });
      return this.#chrome;
    } catch (error) {
      this.#problem = error instanceof Error ? error.message : String(error);
      throw error;
    } finally {
      this.#starting -= 1;
      this.#changed();
    }
  }

  meant(url: string, error: string): string {
    return this.#chrome?.passage?.meant(url, error) ?? error;
  }
  async whyNot(url: string, error: string): Promise<string> {
    return (await this.#chrome?.passage?.whyNot(url, error)) ?? error;
  }

  /** What the browser itself last complained of, when one runs: why a page crashed. */
  get complaint(): string | undefined {
    return this.#chrome?.complaint;
  }

  /** A new blank page, numbered; `opening` until whoever opened it says how its first address went. */
  async open(by: Agent | 'person'): Promise<Page> {
    const chrome = await this.#browser();
    const at = await chrome.open(this);
    // Its session closed while the page was on the way.
    if (this.#over) {
      chrome.close(at.target);
      await chrome.over(this);
      throw new Error('the session is closed');
    }
    const page = this.#add(at, by, undefined, false);
    this.#entries.get(page.number)!.opening = true;
    return page;
  }
  opened(page: Page): void {
    const entry = this.#entries.get(page.number);
    if (entry !== undefined) entry.opening = false;
  }

  #add(at: Attached, by: Agent | 'person', from: number | undefined, guarded: boolean): Page {
    this.#last += 1;
    const page = new Page(this.#last, at, this.#chrome!.cdp, this, guarded);
    this.#entries.set(page.number, { page, by, from, unseen: true, used: Date.now(), worked: 0, handled: 0, opening: false });
    this.#changed();
    return page;
  }

  popup(opener: string, at: Attached): void {
    const from = this.#at(opener);
    if (from === undefined) return this.#chrome?.close(at.target);
    if (this.#entries.size >= MOST) {
      this.#news(from.by, `Page ${String(from.page.number)} tried to open another page; ${String(MOST)} are open, so it was not.`);
      return this.#chrome?.close(at.target);
    }
    const page = this.#add(at, from.by, from.page.number, from.page.guarded);
    if (from.by !== 'person') from.by.recent.unshift(page.number);
    // The person's own doing, the last on that page being theirs: they go where they went. Else it comes in front of the
    // page it came from, never of another.
    if (from.handled > from.worked) this.#to(choose(this.#front, page.number, clock()));
    else if (this.#leads(from.by)) this.#to(born(this.#front, page.number, from.page.number, clock()));
    this.#popups.add(page.number);
    this.#wakeful();
  }
  /** Pages opened by pages that their agent has not been told of yet. */
  readonly #popups = new Set<number>();

  /** Closes a page now. `why`: it is not closed because someone wanted it to be. */
  close(number: number, why?: string): void {
    const entry = this.#entries.get(number);
    if (entry === undefined) return;
    this.#chrome?.close(entry.page.target);
    this.#removed(entry, why);
  }

  #removed(entry: Entry, why: string | undefined): void {
    const { number } = entry.page;
    if (!this.#entries.delete(number)) return;
    entry.page.ended();
    this.#popups.delete(number);
    this.#plain.delete(number);
    for (const agent of this.#agents) {
      const at = agent.recent.indexOf(number);
      if (at !== -1) agent.recent.splice(at, 1);
    }
    if (why !== undefined) this.#gone = [...this.#gone, { page: number, what: entry.page.title || entry.page.url, why }].slice(-4);
    if (this.#asked === number) this.#asked = undefined;
    if (this.#act?.page === number) this.#act = undefined;
    if (this.#working?.page === number) this.#working = undefined;
    this.#to(closed(this.#front, number, [...this.#entries.keys()], clock()));
    // Nothing is left in the person's hands.
    if (this.#entries.size === 0 && this.#held !== undefined) this.giveBack();
    this.#changed();
  }

  #at(target: string): Entry | undefined {
    for (const entry of this.#entries.values()) if (entry.page.target === target) return entry;
    return undefined;
  }

  // ---------- what the browser says (`Owner`)

  named(target: string, title: string): void {
    this.#at(target)?.page.named(title);
  }
  pageOf(frame: string): string | undefined {
    for (const { page } of this.#entries.values()) if (page.has(frame)) return page.target;
    return undefined;
  }
  closed(target: string): void {
    const entry = this.#at(target);
    if (entry === undefined) return;
    this.#news(entry.by, `Page ${String(entry.page.number)} closed itself.`);
    this.#removed(entry, 'it closed itself');
  }
  ended(why: string): void {
    this.#chrome = undefined;
    if (this.#entries.size === 0) return;
    const numbers = [...this.#entries.keys()];
    for (const agent of this.#agents) if (agent.used) agent.news.push(`The pages (${numbers.join(', ')}) are gone: ${why}.`);
    for (const entry of [...this.#entries.values()]) this.#removed(entry, why);
  }
  download(target: string, id: string, download: Download): void {
    const entry = this.#at(target);
    const known = this.#downloads.get(id);
    const agent = known?.agent ?? (entry === undefined || entry.by === 'person' ? this.#lead : entry.by);
    let { path } = download;
    let { state } = download;
    if (path !== undefined) {
      // From where the browser put it to the session's own folder, under the name the site gave it.
      try {
        path = agent === undefined ? undefined : this.#keep(path, download.name, agent.files);
        if (path === undefined) state = 'failed';
      } catch {
        state = 'failed';
        path = undefined;
      }
    }
    this.#downloads.set(id, { name: safeName(download.name), state, received: download.received, total: download.total, ...(path === undefined ? {} : { path }), agent, told: false });
    while (this.#downloads.size > 12) this.#downloads.delete(this.#downloads.keys().next().value!);
    this.#changed();
    for (const wake of [...this.#downloading]) wake();
  }
  readonly #downloading = new Set<() => void>();
  #keep(from: string, name: string, files: string): string {
    const folder = join(files, 'downloads');
    mkdirSync(folder, { recursive: true });
    const safe = safeName(name);
    const ext = extname(safe);
    let to = join(folder, safe);
    for (let n = 2; existsSync(to); n += 1) to = join(folder, `${safe.slice(0, safe.length - ext.length)} (${String(n)})${ext}`);
    try {
      renameSync(from, to);
    } catch {
      // The home and the browser's folder on two disks, or the file still open in another program (Windows).
      copyFileSync(from, to);
      try {
        rmSync(from, { force: true });
      } catch {
        // It is kept under its name all the same; the browser's folder is emptied when it starts.
      }
    }
    return to;
  }
  /** A file an agent asked for, as it comes in: set aside in the session's own folder, then kept there under its name (or the next free one), or dropped. `write` says how much has come. */
  file(agent: Agent): { readonly write: (piece: Buffer) => number; readonly keep: (name: string) => string; readonly drop: () => void } {
    const id = `saved-${String((this.#counted += 1))}`;
    const folder = join(agent.files, 'downloads');
    mkdirSync(folder, { recursive: true });
    const partial = join(folder, `.${id}.${String(process.pid)}.partial`);
    const to = openSync(partial, 'w');
    let received = 0;
    return {
      write: (piece) => {
        writeWhole(to, piece);
        return (received += piece.length);
      },
      keep: (name) => {
        closeSync(to);
        const path = this.#keep(partial, name, agent.files);
        this.#downloads.set(id, { name: safeName(name), state: 'done', received, total: received, path, agent, told: true });
        while (this.#downloads.size > 12) this.#downloads.delete(this.#downloads.keys().next().value!);
        this.#changed();
        return path;
      },
      drop: () => {
        closeSync(to);
        rmSync(partial, { force: true });
      },
    };
  }

  /** What an agent's pages downloaded, in words, once each; a short one still under way is waited for, and so is one (`coming`) known to begin. */
  async downloads(agent: Agent, ms = 3000, coming = false, signal?: AbortSignal): Promise<string[]> {
    const mine = (): [string, FileView & { agent: Agent | undefined; told: boolean }][] => [...this.#downloads].filter(([, one]) => one.agent === agent && !one.told);
    const end = clock() + ms;
    while ((mine().some(([, one]) => one.state === 'running') || (coming && mine().length === 0)) && clock() < end && signal?.aborted !== true) {
      await new Promise<void>((done) => {
        const timer = setTimeout(look, end - clock());
        const downloading = this.#downloading;
        function look(): void {
          clearTimeout(timer);
          downloading.delete(look);
          signal?.removeEventListener('abort', look);
          done();
        }
        downloading.add(look);
        signal?.addEventListener('abort', look, { once: true });
      });
    }
    return mine().map(([id, one]) => {
      const name = JSON.stringify(one.name);
      if (one.state === 'running') return `Downloading ${name}: ${one.received.toLocaleString('en-US')}${one.total > 0 ? ` of ${one.total.toLocaleString('en-US')}` : ''} bytes so far.`;
      this.#downloads.set(id, { ...one, told: true });
      return one.state === 'done' && one.path !== undefined ? `Downloaded ${name} (${statSync(one.path, { throwIfNoEntry: false })?.size.toLocaleString('en-US') ?? '0'} bytes): ${one.path}` : `The download of ${name} did not finish.`;
    });
  }

  // ---------- what a page says (`Keeper`)

  changed(page: Page): void {
    const entry = this.#entries.get(page.number);
    if (entry === undefined) return;
    // Opened by a page and never reached: closed, and said; no blank page is left hanging.
    if (page.error !== undefined && !page.shown && page.auth === undefined && entry.from !== undefined && !entry.opening) {
      this.#news(entry.by, `Page ${String(entry.from)} opened page ${String(page.number)}, which could not be reached (${page.error}) and was closed: ${page.url}`);
      return this.close(page.number, page.error);
    }
    this.#changed();
  }
  visited(url: string, registry: string): void {
    this.#chrome?.sites.visited(url, registry);
  }
  readable(path: string): boolean {
    const agent = this.#lead ?? [...this.#agents][0];
    return agent !== undefined && readable(path, agent.lock.places);
  }
  asks(page: Page, dialog: Dialog): boolean {
    // A notice has one answer; while the person has the pages, it is theirs to read first.
    if (dialog.kind !== 'alert' || this.#held !== undefined) return true;
    const entry = this.#entries.get(page.number);
    if (entry !== undefined) this.#news(entry.by, `Page ${String(page.number)} showed a notice, which was closed: ${JSON.stringify(firstOf(dialog.message, 1000))} (the page's words)`);
    return false;
  }
  rests(page: Page): void {
    void this.#chrome?.behind(page.target);
  }
  cameBack(page: Page): void {
    for (const agent of this.#agents) if (agent.recent.includes(page.number)) this.#news(agent, `Page ${String(page.number)} was not used for a while and was let go of; it has been loaded again.`);
  }
  blockedBy(page: Page): Page | undefined {
    for (const { page: other } of this.#entries.values()) if (other !== page && other.dialog !== undefined) return other;
    return undefined;
  }
  /** What it goes on with may change its name and nothing that is drawn: asked anew, not with what was under way. */
  goesOn(): void {
    this.#nameSoon();
  }
  picture(page: Page, jpeg: string, drawn: () => void): void {
    const { number } = page;
    if (!this.#seen().has(number)) return;
    const at = clock();
    const last = this.#plain.get(number);
    // Taking a fine picture makes the browser tell of a plain one, though nothing changed.
    if (last?.jpeg === jpeg && last.of === page.document) return void setTimeout(drawn, PACE_MS.held).unref();
    this.#plain.set(number, { jpeg, at, of: page.document });
    if (this.#naming === undefined) this.#nameSoon();
    if (page.layout.scale > 1) {
      if (last === undefined || at - last.at > ALONE_MS) {
        void this.#fine(page, at, jpeg);
        return void setTimeout(drawn, PACE_MS.held).unref();
      }
      clearTimeout(this.#resting);
      this.#resting = setTimeout(() => void this.#fine(page, clock()), QUIET_MS);
      this.#resting.unref();
    }
    this.#frame += 1;
    this.#drawn.set(this.#frame, drawn);
    // While more than one is under way the browser drops what comes next, the last one too.
    if (this.#drawn.size > 1 || this.#pacing > 0) this.#dropped = true;
    clearTimeout(this.#quiet);
    this.#say({ kind: 'picture', page: page.number, frame: this.#frame, jpeg });
  }
  /** The latest plain picture of each page looked at, when it came, and of which of the page's documents it is. */
  readonly #plain = new Map<number, { readonly jpeg: string; readonly at: number; readonly of: number }>();
  #resting: NodeJS.Timeout | undefined;
  #naming: NodeJS.Timeout | undefined;
  /** What the pages looked at are called, a moment from now: the browser does not tell of every new name by itself. */
  #nameSoon(): void {
    clearTimeout(this.#naming);
    this.#naming = setTimeout(() => {
      this.#naming = undefined;
      for (const one of this.#seen()) this.page(one)?.again();
    }, NAME_MS);
    this.#naming.unref();
  }
  /**
   * A page drawn finely, as the person's own are: when it has stopped moving, or only one thing on it changed. That one
   * change is not shown before (`held`, its plain picture): should no fine one be had, the plain one is.
   */
  async #fine(page: Page, since: number, held?: string): Promise<void> {
    const of = page.document;
    const jpeg = (await page.fine()) ?? (page.document === of ? held : undefined);
    // It moves meanwhile: its own pictures are newer, and the fine one comes when it rests.
    if (jpeg === undefined || !this.#seen().has(page.number) || (this.#plain.get(page.number)?.at ?? 0) > since) return this.#again(page, since);
    this.#frame += 1;
    this.#say({ kind: 'picture', page: page.number, frame: this.#frame, jpeg });
  }
  #again(page: Page, since: number): void {
    if ((this.#plain.get(page.number)?.at ?? 0) <= since || !this.#seen().has(page.number)) return;
    clearTimeout(this.#resting);
    this.#resting = setTimeout(() => void this.#fine(page, clock()), QUIET_MS);
    this.#resting.unref();
  }
  /** The window has drawn a picture: the next one may come, no sooner than the eye needs it. */
  drawn(frame: number): void {
    for (const [number, next] of [...this.#drawn]) {
      if (number > frame) continue;
      this.#drawn.delete(number);
      // The browser has two or three under way at a time: each lets one more come, one after another.
      this.#paced = Math.max(clock(), this.#paced + (this.#held === undefined ? PACE_MS.watching : PACE_MS.held));
      this.#pacing += 1;
      setTimeout(() => {
        this.#pacing -= 1;
        next();
        if (this.#dropped && this.#pacing === 0 && this.#drawn.size === 0) this.#still();
      }, Math.max(0, this.#paced - clock())).unref();
    }
  }

  /** Every picture is drawn, and some were dropped: once no more come, the page is asked for as it is, so that what stands there is never an older one. */
  #still(): void {
    clearTimeout(this.#quiet);
    this.#quiet = setTimeout(() => {
      this.#dropped = false;
      for (const number of this.#seen()) this.page(number)?.redraw();
    }, QUIET_MS);
    this.#quiet.unref();
  }

  #news(by: Agent | 'person', told: string): void {
    // What the person does on pages of their own is not the agent's to be told.
    if (by === 'person' || by.news.includes(told)) return;
    by.news.push(told);
    // A page that shows notices without end is not told without end.
    if (by.news.length > NEWS) by.news.shift();
  }

  // ---------- pages loaded from files of this computer

  /** A turn of an agent's begins, or is over: what it changed by then is what its pages are to show. */
  atWork(agent: Agent, on: boolean): void {
    if (on) this.#atWork.add(agent);
    else {
      this.#atWork.delete(agent);
      this.filesMoved();
    }
  }
  /**
   * Files of this computer may be others than pages were loaded from: those pages are loaded again, each once, where
   * they were scrolled to. Not while the session's agent is at work, which changes one file after another; not the pages
   * of a member at work; and none while they are in the person's hands. Nothing is watched: this is asked when a turn is
   * over, when files were put back, and when someone begins to look.
   */
  filesMoved(): void {
    for (const entry of this.#entries.values()) {
      const { page } = entry;
      const { number } = page;
      const its = (): Agent[] => [...this.#agents].filter((agent) => agent.recent.includes(number));
      const may = (): boolean => this.#held === undefined && ![...this.#atWork].some((agent) => agent.name === undefined || agent.recent.includes(number)) && !this.#steps.some((step) => step.state === 'running' && step.page === number);
      if (!may()) continue;
      void page.follow(may, () => entry.handledOn === page.document).then((again) => {
        if (again) for (const agent of its()) this.#news(agent, `Page ${String(number)} was loaded again: its files had changed.`);
      });
    }
  }

  // ---------- which page is in front

  /** Whether the front follows what this one does: the session's own agent's doings; a member's stay in the background. */
  #leads = (by: Agent | 'person'): boolean => by === 'person' || by.name === undefined;

  #to(front: Front): void {
    const before = this.#front.page;
    this.#front = front;
    clearTimeout(this.#due);
    const due = dueAt(front);
    if (due !== undefined) {
      this.#due = setTimeout(() => this.#to(settled(this.#front, clock())), Math.max(0, due - clock()));
      this.#due.unref();
    }
    if (front.page !== before) {
      const entry = front.page === undefined ? undefined : this.#entries.get(front.page);
      if (entry !== undefined && this.#inWindow()) entry.unseen = false;
      if (this.#asked === front.page) this.#asked = undefined;
      this.#cast();
    }
    this.#changed();
  }

  /** The agent works on a page: its default from now on; and, for the session's own agent, the page in front follows. */
  works(agent: Agent, page: Page): void {
    const at = agent.recent.indexOf(page.number);
    if (at !== -1) agent.recent.splice(at, 1);
    agent.recent.push(page.number);
    agent.used = true;
    const entry = this.#entries.get(page.number);
    if (entry !== undefined) {
      entry.used = Date.now();
      const first = entry.worked === 0;
      entry.worked = clock();
      // One of the person's own until now: laid out as an agent's from here on.
      if (first) this.#cast();
    }
    this.#popups.delete(page.number);
    if (this.#leads(agent)) this.#to(follow(this.#front, page.number, clock()));
    this.#wakeful();
  }

  /** The agent asks for a page to be shown. When it comes: now, in so many ms, or not while the person keeps another. */
  show(agent: Agent, page: Page): { readonly now: true } | { readonly inMs: number } | { readonly kept: number } {
    const at = clock();
    const kept = this.#front.page;
    if (this.#leads(agent)) this.#to(show(this.#front, page.number, at));
    else if (freeAt(this.#front) < Number.POSITIVE_INFINITY) this.#to(follow(this.#front, page.number, at));
    // Not before their eyes now: its mark says there is something to see, though they have seen the page before.
    const entry = this.#entries.get(page.number);
    if (entry !== undefined && !(this.#inWindow() && this.#seen().has(page.number))) entry.unseen = true;
    this.#changed();
    if (this.#front.page === page.number) return { now: true };
    const due = this.#front.next === page.number ? dueAt(this.#front) : undefined;
    if (due !== undefined) return { inMs: Math.max(0, due - at) };
    this.#asked = page.number;
    return { kept: kept! };
  }

  /** The person's words, said `ago` ms before now, are what the agent works on from here; or the program begins its turn (undefined). */
  spoken(ago: number | undefined): void {
    const front = speak(this.#front, ago === undefined ? undefined : clock() - ago);
    if (front.next === undefined) this.#front = front;
    else this.#to(front);
  }

  // ---------- the person's hands

  get held(): boolean {
    return this.#held !== undefined;
  }
  /** The person takes the pages into their hands: what the agent asks for from now on waits. */
  take(): void {
    if (this.#held !== undefined || this.#entries.size === 0) return;
    this.#held = clock();
    this.#heldAt = new Date().toISOString();
    this.#to(hold(this.#front, true, this.#held));
    this.#steps = [...this.#steps, { id: (this.#counted += 1), what: 'held' as const, page: this.#front.page, state: 'running' as const, at: this.#heldAt }].slice(-STEPS);
    this.#cast();
    if (this.#looking.size === 0) this.#leftAlone();
    this.#changed();
  }
  /** The person gives them back. The agent learns that they had them, and where the pages are; never what was typed. */
  giveBack(): void {
    const since = this.#held;
    if (since === undefined) return;
    this.#held = undefined;
    this.#returned = performance.now();
    clearTimeout(this.#left);
    // A notice the person left open keeps no one waiting.
    for (const { page } of this.#entries.values()) if (page.dialog !== undefined && !this.asks(page, page.dialog)) void page.answer(true);
    const until = clock();
    this.#to(hold(this.#front, false, until));
    this.#steps = this.#steps.map((step) => (step.what === 'held' && step.state === 'running' ? { ...step, state: 'done', ms: Math.round(until - since) } : step));
    const waiters = [...this.#waiters];
    this.#waiters.clear();
    for (const wake of waiters) wake({ since, until });
    for (const agent of this.#agents) {
      if (!agent.used || agent.waiting > 0) continue;
      const wake = agent.turnedAway;
      agent.turnedAway = false;
      const told = this.hadThem({ since, until });
      // Between questions it is told by the session; one at work through code learns it with its next result.
      if (agent.tell !== undefined) agent.tell(told, wake);
      else agent.news.push(told);
    }
    this.#cast();
    this.#changed();
    this.filesMoved();
  }
  /** That the person had the pages, and where the one in front is now. */
  hadThem({ since, until }: Held): string {
    const front = this.#front.page === undefined ? undefined : this.#entries.get(this.#front.page)?.page;
    return `The person used the browser themselves for ${String(Math.max(1, Math.round((until - since) / 1000)))} s and gave it back.${front === undefined ? '' : ` Page ${String(front.number)}, in front of them, is at ${front.url}`}`;
  }
  #leftAlone(): void {
    clearTimeout(this.#left);
    this.#left = setTimeout(() => this.giveBack(), LEFT_MS);
    this.#left.unref();
  }

  /**
   * The agent's turn at the pages: at once when the person does not have them, else when they give them back (and for
   * how long they had them). Undefined when they still have them after a while, or the call was stopped.
   */
  async turn(agent: Agent, signal: AbortSignal): Promise<{ readonly after?: Held } | undefined> {
    if (this.#held === undefined) return {};
    agent.waiting += 1;
    this.#changed();
    const after = await new Promise<Held | undefined>((done) => {
      const end = (held?: Held): void => {
        clearTimeout(timer);
        signal.removeEventListener('abort', stop);
        this.#waiters.delete(end);
        done(held);
      };
      const stop = (): void => end();
      const timer = setTimeout(stop, this.#setup.patience ?? PATIENCE_MS);
      signal.addEventListener('abort', stop, { once: true });
      this.#waiters.add(end);
      if (signal.aborted) stop();
    });
    agent.waiting -= 1;
    if (after === undefined && !signal.aborted) agent.turnedAway = true;
    this.#changed();
    return after === undefined ? undefined : { after };
  }

  /**
   * A page, or a part of it, asks for proof that a person is there: they are told, and it is waited for as long as for
   * pages in their hands. A page has one such question at a time.
   */
  async proof(agent: Agent, page: Page, signal: AbortSignal, part?: string): Promise<string> {
    const entry = this.#entries.get(page.number);
    if (entry === undefined) return `Page ${String(page.number)} is closed.`;
    let its = entry.proof;
    const said = (one: Proof, how: ProofEnd | 'waits'): string => proofSaid({ page: page.number, part: one.part, how, seconds: one.seconds });
    if (its === undefined || (its.end !== undefined && (its.part !== part || !its.settledFor(page)))) {
      its = entry.proof = new Proof({ page, part, person: agent.person, held: () => this.held, returned: () => this.#returned });
      void its.ended.then(() => this.#changed());
      this.#changed();
    }
    const one = its;
    if (one.end !== undefined) return said(one, one.end);
    agent.waiting += 1;
    one.waiting += 1;
    this.#changed();
    let stop = (): void => {};
    let late: NodeJS.Timeout | undefined;
    const how = await Promise.race([
      one.ended,
      new Promise<'waits'>((done) => {
        stop = () => done('waits');
        late = setTimeout(stop, this.#setup.patience ?? PATIENCE_MS);
        signal.addEventListener('abort', stop, { once: true });
        if (signal.aborted) stop();
      }),
    ]);
    clearTimeout(late);
    signal.removeEventListener('abort', stop);
    agent.waiting -= 1;
    one.waiting -= 1;
    if (signal.aborted && one.waiting === 0) {
      one.drop();
      if (entry.proof === one) delete entry.proof;
    }
    this.#changed();
    if (!signal.aborted && how === 'waits') {
      void one.ended.then((end) => {
        if (!this.#agents.has(agent)) return;
        const told = `${said(one, end)}${end === 'gone' ? '' : ` It is at ${page.url}`}`;
        // There is something to go on with only where the page is another now, or they had it.
        if (agent.tell !== undefined) agent.tell(told, end === 'on' || end === 'back');
        else agent.news.push(told);
      });
    }
    return said(one, how);
  }

  /** Since when the person has had the pages, in seconds. */
  heldFor(): number {
    return this.#held === undefined ? 0 : Math.round((clock() - this.#held) / 1000);
  }

  /** The person chooses a page. */
  choose(number: number): void {
    if (!this.#entries.has(number)) return;
    this.#to(choose(this.#front, number, clock()));
  }
  /** The person keeps the page in front, or lets it follow the agent again. */
  pin(on: boolean): void {
    this.#to(pin(this.#front, on, clock()));
    if (!on && this.#asked !== undefined && this.#entries.has(this.#asked)) this.#to(follow(this.#front, this.#asked, clock()));
  }

  /**
   * The person opens an address: in a page of its own, or in the one named. A page that fails stays, to be tried again.
   * `search`: where words that are no address are looked for (`%s` for the words).
   */
  async visit(address: string, number?: number, search?: string): Promise<void> {
    const words = address.trim();
    const url = search === undefined ? addressOf(address) : words === '' ? undefined : FILE_LIKE.test(words) || addressOf(address) === undefined ? search.replace('%s', () => encodeURIComponent(words)) : addressOf(address);
    if (url === undefined) throw new Error('not an address');
    if (url.startsWith('file:') && !this.readable(fileURLToPath(url))) throw new Error('this file is not opened');
    if (number === undefined && this.#entries.size >= MOST) throw new Error(`${String(MOST)} pages are open`);
    const entry = number === undefined ? undefined : this.#entries.get(number);
    const page = entry?.page ?? (await this.open('person'));
    this.opened(page);
    if (entry !== undefined) this.#did(page.number, 'opened another address in');
    page.url = url;
    this.choose(page.number);
    const went = await page.go(url);
    if ('download' in went && entry === undefined) this.close(page.number);
    this.#changed();
  }

  page(number: number | undefined): Page | undefined {
    return number === undefined ? undefined : this.#entries.get(number)?.page;
  }
  /**
   * A page the person's hands reach: every one while they have the pages, and at any time one no agent is at work on.
   * `uses`: they do something on it, not only pass over it; whoever works on it later is told, and comes after them.
   */
  inHand(number: number, uses = true): Page | undefined {
    const entry = this.#entries.get(number);
    if (entry === undefined || (this.#held === undefined && this.#busy(entry))) return undefined;
    if (uses) {
      entry.handled = clock();
      entry.handledOn = entry.page.document;
      if (number === this.#front.page) this.#front = use(this.#front, entry.handled);
      this.#did(number, 'used');
    }
    return entry.page;
  }
  /** An agent is at work on it: something is being done there, or was a moment ago. */
  #busy({ page, worked }: Entry): boolean {
    return clock() - worked < PERSON_MS || this.#steps.some((step) => step.state === 'running' && step.what !== 'held' && step.page === page.number);
  }
  /** What an agent asks of a page the person's hands were on a moment ago comes after them. */
  async after(number: number, signal: AbortSignal): Promise<void> {
    const end = clock() + (this.#setup.patience ?? PATIENCE_MS);
    for (;;) {
      const left = Math.min((this.#entries.get(number)?.handled ?? 0) + PERSON_MS, end) - clock();
      if (left <= 0 || this.#held !== undefined || signal.aborted) return;
      await new Promise<void>((done) => {
        const over = (): void => {
          clearTimeout(timer);
          signal.removeEventListener('abort', over);
          done();
        };
        const timer = setTimeout(over, left);
        signal.addEventListener('abort', over, { once: true });
      });
    }
  }
  /** The person closes a page; whoever worked on it is told. */
  dismiss(number: number): void {
    this.#did(number, 'closed');
    this.close(number);
  }
  /** The person closes every page the session's agents opened. */
  dismissAgents(): void {
    for (const [number, entry] of [...this.#entries]) if (entry.by !== 'person') this.dismiss(number);
  }
  /** The person goes back or forward on a page, or loads it anew or no further, without taking the pages over. */
  async steer(number: number, how: 'back' | 'forward' | 'reload' | 'stop'): Promise<void> {
    const page = this.#entries.get(number)?.page;
    if (page === undefined) return;
    this.#did(number, { back: 'went back on', forward: 'went forward on', reload: 'reloaded', stop: 'stopped the loading of' }[how]);
    if (how === 'reload') page.reload();
    else if (how === 'stop') page.stop();
    else await page.move(how === 'back' ? -1 : 1);
  }
  /** Lays a page out at a size given, or without one at the usual one again. */
  lay(number: number, size: Layout | undefined): void {
    const entry = this.#entries.get(number);
    if (entry === undefined) return;
    entry.size = size;
    if (!this.#seen().has(number)) entry.page.fit(size ?? USUAL);
    this.#cast();
    // The key that was pressed for it shows at once which of the two it is.
    this.#tell();
  }
  /** The size a page was given; undefined: the usual one. */
  sizeOf(number: number): Layout | undefined {
    return this.#entries.get(number)?.size;
  }
  /** The person lays a page out as on a phone, or as usual again. An agent at work there is told how they left it, not of each time. */
  phone(number: number, on: boolean): void {
    const entry = this.#entries.get(number);
    if (entry === undefined || (entry.size?.phone === true) === on) return;
    this.lay(number, on ? PHONE : undefined);
    const phone = `The person had page ${String(number)} laid out as on a phone.`;
    const usual = `The person put page ${String(number)} back to its usual size.`;
    for (const { recent, news } of this.#agents) {
      if (recent.includes(number)) news.splice(0, news.length, ...news.filter((told) => told !== phone && told !== usual), on ? phone : usual);
    }
  }
  /** What the person did to a page an agent works on is that agent's to know: the page is not as it left it. */
  #did(number: number, what: string): void {
    // While they have the pages, that they had them is said when they give them back.
    if (this.#held !== undefined && what !== 'closed') return;
    for (const agent of this.#agents) if (agent.recent.includes(number)) this.#news(agent, `The person ${what} page ${String(number)}.`);
  }

  /** The choices under the person's pointer, when it is on a select: drawn by the window, chosen with `Page.choose`. */
  choices(number: number, x: number, y: number): Promise<Choices | undefined> {
    return this.inHand(number, false)?.choices(x, y) ?? Promise.resolve(undefined);
  }

  /**
   * What is at a place of a page the person points at, whoever is at work on it: it is read and not touched, so it is
   * nobody's turn. The page stays in front for them as one they use does.
   */
  pointed(number: number, x: number, y: number): Promise<Pointed | undefined> {
    if (number === this.#front.page) this.#front = use(this.#front, Date.now());
    return this.page(number)?.pointed(x, y) ?? Promise.resolve(undefined);
  }
  /** The same, ready to go with their words. */
  handOver(number: number, x: number, y: number): Promise<HandedOver | undefined> {
    return this.page(number)?.handOver(x, y) ?? Promise.resolve(undefined);
  }

  // ---------- who looks

  /** A window looks at the pages, at this size; or no longer does. The picture is made only while one looks. */
  look(who: string, size: Look | undefined): void {
    const comes = size !== undefined && !this.#looking.has(who);
    if (size === undefined) this.#looking.delete(who);
    else this.#looking.set(who, size);
    // One that begins to look has nothing yet.
    this.#plain.clear();
    if (this.#looking.size === 0) {
      this.#drawn.clear();
      if (this.#held !== undefined) this.#leftAlone();
    } else {
      clearTimeout(this.#left);
      for (const number of this.#inWindow() ? this.#seen() : []) {
        const entry = this.#entries.get(number);
        if (entry?.unseen !== true) continue;
        entry.unseen = false;
        this.#changed();
      }
    }
    this.#cast();
    if (!comes) return;
    for (const number of this.#seen()) this.page(number)?.redraw();
    this.filesMoved();
  }
  /** Nobody is there any more (the windows are gone). */
  unwatched(): void {
    for (const who of [...this.#looking.keys()]) this.look(who, undefined);
  }
  get looked(): boolean {
    return this.#looking.size > 0;
  }

  /** Someone has the browser's window open, and not only its small picture. */
  #inWindow(): boolean {
    return [...this.#looking.values()].some((look) => look.glance !== true);
  }

  /** The pages someone looks at: the one in front, and the one a window has beside it. */
  #seen(): Set<number> {
    if (this.#looking.size === 0) return new Set();
    return new Set([this.#front.page, ...[...this.#looking.values()].map((look) => look.second)].filter((number) => number !== undefined && this.#entries.has(number)) as number[]);
  }

  /**
   * The pictures of the pages looked at, and of no other. A page only the person ever used is laid out in the room its
   * window has, and drawn as finely as their screen is; one an agent works on keeps the size it knows, made smaller, and
   * so does one that was given a size.
   */
  #cast(): void {
    const looks = [...this.#looking.values()];
    const room = looks.reduce<Look | undefined>((most, look) => (most === undefined || look.width * look.height > most.width * most.height ? look : most), undefined);
    const scale = Math.min(3, Math.max(1, room?.scale ?? 1));
    const seen = this.#seen();
    for (const [number, { page, by, worked, size }] of this.#entries) {
      if (room === undefined || !seen.has(number)) continue;
      page.fit(size ?? (by === 'person' && worked === 0 ? { width: between(room.width, LEAST.width, MOST_WIDE), height: between(room.height, LEAST.height, MOST_WIDE), scale } : USUAL));
    }
    // Awake first: a page at rest in the background has no picture to give.
    this.#wakeful();
    for (const [number, { page }] of this.#entries) {
      const { layout } = page;
      const share = room === undefined ? 0 : Math.min(layout.scale, Math.max(Math.min((room.width * scale) / layout.width, (room.height * scale) / layout.height), 0.2));
      page.watch(seen.has(number) ? { width: Math.ceil(layout.width * share), height: Math.ceil(layout.height * share), quality: this.#held === undefined && this.#entries.get(number)!.worked > 0 ? 60 : 72 } : undefined);
    }
  }

  /** Pages that run at their full pace: the one looked at, and those an agent works on now; the rest rest. */
  #wakeful(): void {
    clearTimeout(this.#sleep);
    const now = Date.now();
    const seen = this.#seen();
    let next = Number.POSITIVE_INFINITY;
    for (const [number, { page, used, by }] of this.#entries) {
      const worked = by !== 'person' || [...this.#agents].some((agent) => agent.recent.includes(number));
      const until = worked ? used + AWAKE_MS : 0;
      const awake = seen.has(number) || until > now;
      page.awake(awake);
      if (until > now) next = Math.min(next, until);
    }
    if (next === Number.POSITIVE_INFINITY) return;
    this.#sleep = setTimeout(() => this.#wakeful(), next - now + 50);
    this.#sleep.unref();
  }

  // ---------- what is being done, for whoever looks

  /** Something an agent does begins; the function given ends it. */
  step(agent: Agent, what: StepKind, more: Pick<StepView, 'page' | 'ref' | 'name' | 'text'>): (how: { readonly ok: boolean; readonly to?: string; readonly why?: string; readonly page?: number }) => void {
    const id = (this.#counted += 1);
    const at = clock();
    this.#steps = [...this.#steps, { id, what, state: 'running' as const, at: new Date().toISOString(), ...(agent.name === undefined ? {} : { member: agent.name }), ...more }].slice(-STEPS);
    if (more.page !== undefined && agent.name === undefined) this.#working = { page: more.page, now: (this.#working?.now ?? 0) + 1 };
    this.#changed();
    return ({ ok, to, why, page }) => {
      this.#steps = this.#steps.map((step) => (step.id === id ? { ...step, state: ok ? 'done' : 'failed', ms: Math.round(clock() - at), ...(page === undefined ? {} : { page }), ...(to === undefined ? {} : { to }), ...(why === undefined ? {} : { why }) } : step));
      if (more.page !== undefined && agent.name === undefined && this.#working !== undefined) this.#working = { page: this.#working.page, now: Math.max(0, this.#working.now - 1) };
      if (this.#act?.step === id) this.#act = { ...this.#act, now: false, down: false };
      this.#changed();
    };
  }
  /**
   * Where an agent acts on a page in the step it is at, told at once: whoever looks draws its pointer there, and nothing
   * here waits for that. What it gives back tells the rest of the act: another place, the button down or up.
   */
  mark(agent: Agent, page: Page, spot: Spot): (next: { readonly down?: boolean; readonly at?: Spot }) => void {
    const step = this.#stepOf(agent, page);
    if (step === undefined) return () => {};
    const n = (this.#acts += 1);
    this.#act = { page: page.number, n, step: step.id, ...spot, presses: 0, down: false, now: true, document: page.document, url: page.url };
    this.#tell();
    return ({ down, at }) => {
      const act = this.#act;
      if (act?.n !== n) return;
      const pressed = down === true && !act.down;
      this.#act = { ...act, ...at, ...(down === undefined ? {} : { down }), presses: act.presses + (pressed ? 1 : 0) };
      if (pressed) this.#tell();
      else this.#changed();
    };
  }
  /**
   * The same where the place has to be asked of the page: told once it is known, if the step still runs then. What goes
   * to no thing of its own (a key, a file a page waits for) and finds none is told where the page was last acted on.
   */
  markOnce(agent: Agent, page: Page, asked: Promise<Spot | undefined>, own: boolean): void {
    const step = this.#stepOf(agent, page);
    const last = this.#standing();
    void asked.catch(() => undefined).then((spot) => {
      if (step === undefined || this.#stepOf(agent, page)?.id !== step.id) return;
      if (spot !== undefined) this.mark(agent, page, spot);
      else if (!own && last?.page === page.number) this.mark(agent, page, { x: last.x, y: last.y, ...(last.ref === undefined ? {} : { ref: last.ref }), ...(last.box === undefined ? {} : { box: last.box }) });
    });
  }
  #stepOf(agent: Agent, page: Page): StepView | undefined {
    return this.#steps.findLast((step) => step.state === 'running' && step.page === page.number && step.member === agent.name);
  }
  /** The last act, while its page is the one it was done on. */
  #standing(): ActView | undefined {
    if (this.#act === undefined) return undefined;
    const { document, url, ...act } = this.#act;
    const page = this.page(act.page);
    const place = (address: string): string => address.replace(/#.*$/s, '');
    return page === undefined || page.document !== document || place(page.url) !== place(url) ? undefined : act;
  }

  // ---------- as it stands

  /** Whose a page is, as an agent may be told; undefined when there is no such page. */
  whose(number: number): { readonly by: Agent | 'person'; readonly from: number | undefined } | undefined {
    const entry = this.#entries.get(number);
    return entry === undefined ? undefined : { by: entry.by, from: entry.from };
  }
  /** The pages an agent may work on: the session's own agent, all but its members'; a member, its own. */
  pagesOf(agent: Agent): Page[] {
    return [...this.#entries.values()].filter((entry) => (agent.name === undefined ? entry.by === 'person' || entry.by.name === undefined : entry.by === agent)).map((entry) => entry.page);
  }
  /** Pages an agent's pages opened since it was last told. */
  newFrom(agent: Agent): Page[] {
    const found = [...this.#popups].flatMap((number) => {
      const entry = this.#entries.get(number);
      return entry?.by === agent ? [entry.page] : [];
    });
    for (const page of found) this.#popups.delete(page.number);
    return found;
  }
  get size(): number {
    return this.#entries.size;
  }
  get front(): number | undefined {
    return this.#front.page;
  }

  /** How much processor time the browser has used so far, in seconds: what it costs is measured, not guessed. */
  async spent(): Promise<number> {
    if (this.#chrome === undefined) return 0;
    const { processInfo } = (await this.#chrome.cdp.send('SystemInfo.getProcessInfo')) as { processInfo: { cpuTime: number }[] };
    return processInfo.reduce((sum, one) => sum + one.cpuTime, 0);
  }

  view(): BrowserView {
    const found = this.found();
    const act = this.#standing();
    const who = (by: Agent | 'person'): PageView['by'] => (by === 'person' ? 'person' : by.name === undefined ? 'agent' : { member: by.name });
    return {
      ...(found === undefined ? {} : { browser: { name: found.name, ...(this.#chrome === undefined ? {} : { version: this.#chrome.version }) } }),
      starting: this.#starting > 0 && this.#chrome === undefined,
      ...(this.#problem === undefined ? {} : { problem: this.#problem }),
      pages: [...this.#entries.values()].map(({ page, by, from, unseen, used, worked, proof }) => ({
        page: page.number,
        title: page.title,
        url: page.url,
        ...(page.icon === undefined ? {} : { icon: page.icon }),
        by: who(by),
        ...(from === undefined ? {} : { from }),
        state: page.error !== undefined ? 'failed' : page.loading ? 'loading' : 'ready',
        ...(page.error === undefined ? {} : { error: page.error }),
        ...(unseen ? { unseen: true as const } : {}),
        back: page.back,
        forward: page.forward,
        size: page.size,
        ...(page.layout.phone === true ? { phone: true as const } : {}),
        ...(by === 'person' && worked === 0 ? { own: true as const } : {}),
        used: new Date(used).toISOString(),
        ...(page.dialog === undefined ? {} : { dialog: page.dialog }),
        ...(page.chooser === undefined ? {} : { files: { several: page.chooser.several } }),
        ...(page.behind === undefined ? {} : { behind: page.behind }),
        ...(proof === undefined || proof.end === 'on' || (proof.end !== undefined && (proof.part !== undefined || proof.document !== page.document)) ? {} : { proof: true as const }),
        ...(page.auth === undefined ? {} : { signIn: page.auth }),
      })),
      gone: this.#gone,
      ...(this.#front.page === undefined ? {} : { front: this.#front.page }),
      pinned: this.#front.pinned,
      ...(this.#held === undefined ? {} : { held: { since: this.#heldAt, waiting: [...this.#agents].some((agent) => agent.waiting > 0 || agent.turnedAway) } }),
      ...(this.#asked === undefined ? {} : { asked: this.#asked }),
      ...(this.#working === undefined ? {} : { working: { page: this.#working.page, now: this.#working.now > 0 } }),
      ...(act === undefined ? {} : { act }),
      steps: this.#steps,
      downloads: [...this.#downloads.values()].map(({ agent: _agent, told: _told, ...file }) => file),
    };
  }

  /** Every page of this session closed, whoever opened it. */
  shut(): void {
    for (const number of [...this.#entries.keys()]) this.close(number);
  }

  /** Closes every page of this session, and the browser with its last page. */
  async end(): Promise<void> {
    this.#over = true;
    for (const timer of [this.#due, this.#left, this.#telling, this.#sleep, this.#quiet, this.#resting, this.#naming]) clearTimeout(timer);
    this.#listeners.clear();
    this.shut();
    const chrome = this.#chrome;
    this.#chrome = undefined;
    // Its closed pages are the browser's own news a moment later: asked once they are.
    if (chrome !== undefined) await chrome.over(this);
  }

  /** The sites that keep something in the browser. It is started to say so, unless nothing was ever opened in it. */
  async sites(): Promise<readonly SiteView[]> {
    return everKept(this.#setup.profile) ? sitesIn(await this.#browser()) : [];
  }
  clears(site: string, why: string): void {
    for (const [number, { page, by }] of [...this.#entries]) {
      if (this.#chrome?.sites.siteOf(page.url) !== site) continue;
      this.close(number);
      for (const agent of this.#agents) if (agent === by || agent.recent.includes(number)) this.#news(agent, `Page ${String(number)} was closed: ${why}.`);
    }
  }

  /** The person clears what the browser keeps (sign-ins, what sites stored): of one site, whose pages are closed first; or all of it, and every session's pages. */
  async clear(site?: string): Promise<void> {
    if (site !== undefined) return clearSite(await this.#browser(), site);
    await endChrome(this.#setup.profile, 'the person cleared the browser’s sign-ins and data');
    rmSync(this.#setup.profile, { recursive: true, force: true, maxRetries: 3 });
    this.#folder();
    this.#changed();
  }
}

/**
 * A computer named by one word: only with a port, or a slash at the end. `node:20` and `error:404` are looked for, as no
 * port of so few digits but 80 is likely, and so is `react/jsx-runtime`, which reads the same as a folder of a site.
 */
const ONE_WORD = /^(?=[\w-]*[a-z])[a-z\d][\w-]*(?::(?:80|\d{4,5})(?:[/?#].*)?|\/(?:.*\/)?)$/i;
/** Names no public site has: mostly answered by http alone. A company's `.internal` may be by https alone, so only with a port. */
const OWN_NETWORK = /^[^/:?#]+\.(?:(?:local|lan|test)(?:[:/?#]|$)|internal:\d)/i;
const HTTPS_PORT = /^[^/:]+:\d*443(?:[/?#]|$)/;

/** An address as a person types it: whole, or without its beginning (`example.com`, `localhost:3000`); undefined when it is none. */
export function addressOf(typed: string): string | undefined {
  const text = typed.trim();
  if (text === '' || /\s/.test(text)) return undefined;
  if (/^(?:https?|file):\/\//i.test(text) || text === 'about:blank') return URL.canParse(text) ? new URL(text).href : undefined;
  // `localhost:3000` reads as a scheme too; a scheme that is not opened here is not an address here.
  if (/^[a-z][a-z\d+.-]*:/i.test(text) && !/^[^/:]+:\d+(?:[/?#]|$)/.test(text)) return undefined;
  const host = /^(\[[\da-f:]+\]|[^/:?#]+)/i.exec(text)?.[1] ?? '';
  const local = /^(?:localhost|\[[\da-f:]+\]|\d{1,3}(?:\.\d{1,3}){3}|.+\.localhost)$/i.test(host);
  const word = ONE_WORD.test(text);
  // Its last part is a name: `3.14` is a number, not a place.
  if (!local && !word && !/^[^.]+(?:\.[^.]+)*\.(?!\d+$)[^.]+$/.test(host)) return undefined;
  const whole = `${local || ((word || OWN_NETWORK.test(text)) && !HTTPS_PORT.test(text)) ? 'http' : 'https'}://${text}`;
  return URL.canParse(whole) ? new URL(whole).href : undefined;
}
