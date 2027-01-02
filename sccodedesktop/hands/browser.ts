/**
 * The browser: this computer's Chrome-family browser, offered to code as `browser.*` in
 * the library. A session has numbered pages (`browser/browsing.ts`); each entry works on the page it is given, or on
 * the one this agent worked on last. A page is given to the model as text in page order, with what can be acted on
 * numbered; actions name those numbers, and come back with the page as it settled and whatever else happened: a page
 * opened, a notice shown, a file downloaded, the person's own hands on it.
 *
 * What a page says is framed as the page's words. What happened is said as facts; what to do about them is the model's.
 */

import { existsSync, statSync } from 'node:fs';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

import type { Hand, HandContext, HandResult } from '@sccode/kernel';

import { Browsing, layoutOf, MOST, type Agent, type AgentSetup, type Held, type Spot, type StepKind } from './browser/browsing.ts';
import type { Env } from './browser/find.ts';
import { clipboards, KEY_NAMES, strokeOf } from './browser/keys.ts';
import { CRASHED, LOAD_MS, type About, type Box, type Located, type Page, type Scrolled } from './browser/page.ts';
import { countsSaid, type Seen } from './browser/problems.ts';
import { again } from './browser/telling.ts';
import { asThere } from './disk.ts';
import type { Passage } from './far/passage.ts';
import { fenced } from './fence.ts';
import { PICTURE_BYTES } from './files.ts';
import { toGate } from './gate.ts';
import { addressAsWindows } from './gitbash.ts';
import { keep } from './keep.ts';
import type { Lock } from './lock/lock.ts';
import { fromHome, real } from './lock/places.ts';
import { firstOf } from './output.ts';

/** What a picture of a page may weigh as a PNG. */
const LIGHT_BYTES = 500_000;

export { type SiteView } from './browser/sites.ts';
export { Browsing, addressOf, type ActView, type BrowserView, type BrowsingEvent, type BrowsingSetup, type FileView, type Look, type PageView, type StepView } from './browser/browsing.ts';
export { VIEW, type Choices } from './browser/page.ts';
export { type HandedOver, type Pointed } from './browser/pointing.ts';
export { browserOn, findBrowser, versionOf, type Found } from './browser/find.ts';

/**
 * How much of a page one snapshot gives; `from` reads on. With what else a result says it stays below what is kept whole
 * of a command's output (`output.ts`): longer, its middle would be left out there, and read from a file afterwards.
 */
export const SNAPSHOT_CHARACTERS = 15_000;
/** A page read before is told without what stands as it did when that leaves out so many characters at least. */
const LEAST_LEFT = 600;
/** How much of a script's value comes back. */
const EVAL_CHARACTERS = SNAPSHOT_CHARACTERS;
/** How long `browser.wait` waits, in seconds: by default, and at most (as `terminal.wait`). */
const WAIT_S = 30;
const MOST_WAIT_S = 600;
/** The largest file `browser.save` keeps. */
export const SAVE_BYTES = 512 * 1024 * 1024;

export interface BrowserSetup extends AgentSetup {
  /** The session's pages, when this agent shares them (a member's lead's); its own by default. */
  readonly browsing?: Browsing;
  /** The person reads the session in a window that has the browser in it; anywhere else its pages are seen by no one. */
  readonly window?: boolean;
  /** The browser's own folder (sign-ins kept between sessions): the home's `browser/`. */
  readonly profile: string;
  readonly env?: Env;
  /** The way its pages go, where that is not this computer's own (`far/passage.ts`). */
  readonly through?: () => Promise<Passage>;
  /** The browser to run; looked for on this computer by default. */
  readonly executable?: string;
  /** How long an action waits while the person has the pages; 90 s by default. */
  readonly patience?: number;
  /** How long a page may take to load, and a script in it to answer; 20 s by default. */
  readonly wait?: number;
  /** Told of each wait for something a page asks of the person: the clock of the command that asks may stand still for it. */
  readonly still?: <T>(answer: Promise<T>) => Promise<T>;
}

export interface BrowserHands {
  readonly hands: readonly Hand[];
  /** The session's pages. */
  readonly browsing: Browsing;
  /** A turn of this agent's begins (true), or is over: pages loaded from files that changed meanwhile are loaded again then. */
  turn(running: boolean): void;
  /** Closes this agent's pages; with its own session's, the browser ends with the last page. */
  close(): Promise<void>;
}

/** One thing at a time on a page, whoever asks: two scripts' clicks and readings never mix. */
const lines = new WeakMap<Page, Promise<unknown>>();
function inLine<T>(page: Page, work: () => Promise<T>): Promise<T> {
  const before = lines.get(page) ?? Promise.resolve();
  // One let go of at rest is there again first.
  const now = before.then(() => page.here()).then(work);
  lines.set(page, now.catch(() => undefined));
  return now;
}

/** What was asked for is not done, or not all of it: the call was stopped, or the person has the pages. */
class Kept extends Error {}
/** Asked immediately before each act: throws `Kept`, with what was done so far, when it is not to be done any more. */
type May = (otherwise?: string) => () => void;

/** What may be done on a page that asks for proof that a person is there: it answers nothing. */
const UNASKED: ReadonlySet<StepKind> = new Set(['dialog', 'reload', 'hover']);

const said = (words: string, most = 1000): string => `${JSON.stringify(words.length > most ? `${firstOf(words, most)}…` : words)} (the page's words)`;
const numbers = (pages: readonly Page[]): string => pages.map((page) => String(page.number)).join(', ');
const finite = (value: unknown): number | undefined => (typeof value === 'number' && Number.isFinite(value) ? value : undefined);

/** The beginning of an address that all pages of its site have; a file's is its folder. */
const siteOf = (url: string): string => (!URL.canParse(url) ? url : new URL(url).protocol === 'file:' ? new URL('.', url).href : new URL(url).origin);
/** Looks for a text as a page is read (a line may break where the text has a space), or for an expression between slashes; undefined when that is none. */
function finder(text: string): ((page: string) => boolean) | undefined {
  const pattern = /^\/(.+)\/([imsu]*)$/s.exec(text);
  if (pattern === null) {
    const close = (words: string): string => words.replace(/\s+/g, ' ');
    return (page) => page.includes(text) || close(page).includes(close(text));
  }
  try {
    const found = new RegExp(pattern[1]!, pattern[2]!.includes('m') ? pattern[2] : `${pattern[2]!}m`);
    return (page) => found.test(page);
  } catch {
    return undefined;
  }
}

/** A way across the page in words: `700 down and 100 left`. */
/** A thing on a page as the person is told of it: what it is, and its own words, quoted: a page cannot write past them. */
const called = (about: About | undefined): string => `(${(about?.role ?? '').replace(/[^\w-]/g, '')} ${JSON.stringify(about?.name ?? '')})`;
/** What the person is asked: the act, where, and under it whole what it brings there (what is typed, the script, the files). */
const SHOWN = 6000;
const asking = (act: string, page: { readonly number: number; readonly url: string }, shown = ''): string =>
  `${act} on page ${String(page.number)}, ${page.url.slice(0, 200).replace(/\s/g, '%20')}${shown === '' ? '' : `\n${shown.length > SHOWN ? `${firstOf(shown, SHOWN)}\n… ${String(shown.length - SHOWN)} more characters` : shown}`}`;

const sizeOf = ({ width, height }: { readonly width: number; readonly height: number }): string => `${String(width)} × ${String(height)}`;
const wayOf = (right: number, down: number): string =>
  [down === 0 ? undefined : `${String(Math.abs(down))} ${down > 0 ? 'down' : 'up'}`, right === 0 ? undefined : `${String(Math.abs(right))} ${right > 0 ? 'right' : 'left'}`].filter((part) => part !== undefined).join(' and ');

export function browserHands(setup: BrowserSetup): BrowserHands {
  const { lock } = setup;
  const loadMs = setup.wait ?? LOAD_MS;
  const browsing = setup.browsing ?? new Browsing({ profile: setup.profile, ...(setup.env === undefined ? {} : { env: setup.env }), ...(setup.through === undefined ? {} : { through: setup.through }), ...(setup.executable === undefined ? {} : { found: { name: 'browser', path: setup.executable } }), ...(setup.patience === undefined ? {} : { patience: setup.patience }) });
  const agent: Agent = browsing.agent({ lock, files: setup.files, ...(setup.name === undefined ? {} : { name: setup.name }), ...(setup.tell === undefined ? {} : { tell: setup.tell }), ...(setup.person === undefined ? {} : { person: setup.person }) });

  const proofOf = (page: Page, signal: AbortSignal, part?: string): Promise<string> => {
    const answer = browsing.proof(agent, page, signal, part);
    return setup.still?.(answer) ?? answer;
  };

  /** The page a call is about: the one it names, or the one this agent worked on last. A refusal in words otherwise. */
  const pageFor = (given: unknown): Page | string => {
    const mine = browsing.pagesOf(agent);
    if (given === undefined || given === null) {
      const last = browsing.page(agent.recent.at(-1));
      if (last !== undefined) return last;
      if (mine.length === 1) return mine[0]!;
      return mine.length === 0 ? 'No page is open; browser.open opens one.' : `Say which page: ${numbers(mine)} are open (browser.pages says what they are).`;
    }
    const number = Number(given);
    const page = Number.isInteger(number) ? browsing.page(number) : undefined;
    if (page !== undefined && mine.includes(page)) return page;
    const open = mine.length === 0 ? 'none is open' : `open: ${numbers(mine)}`;
    if (page === undefined) return `There is no page ${String(given)} (${open}). A closed page's number is not used again.`;
    const by = browsing.whose(number)?.by;
    return `Page ${String(given)} is ${by === undefined || by === 'person' || by.name === undefined ? 'the session\'s' : `the member ${by.name}'s`}, not yours (${open}).`;
  };

  /** What each page said when this agent last read it, and the page it read last. */
  const lastRead = new WeakMap<Page, { readonly document: number; readonly text: string }>();
  let before: { readonly page: Page; readonly url: string; readonly text: string } | undefined;
  const remember = (page: Page, url: string, text: string): void => {
    lastRead.set(page, { document: page.document, text });
    before = { page, url, text };
  };
  /**
   * A page as this agent is told of it after it has read it, or another of its site: what is new on it, or what is not
   * on the one before too. Undefined where little would be left out, and it is told whole.
   */
  const toldAgain = (page: Page, url: string, text: string): { readonly how: string; readonly text: string; readonly to: number } | undefined => {
    const last = lastRead.get(page);
    const same = last !== undefined && last.document === page.document;
    const other = !same && before !== undefined && siteOf(before.url) === siteOf(url) && (before.url !== url || before.page === page) ? before.text : undefined;
    const from = same ? last.text : other;
    if (from === undefined) return undefined;
    const now = again(from, text, { anew: !same, most: SNAPSHOT_CHARACTERS });
    const size = `browser.snapshot has all of it, ${text.length.toLocaleString('en-US')} characters`;
    if (same && !now.changed) {
      const nothing = 'Nothing on it has changed since it was last read';
      return text.length < LEAST_LEFT ? { how: `${nothing}.`, text, to: text.length } : { how: `${nothing} (${size}).`, text: '', to: text.length };
    }
    if (now.left < Math.max(LEAST_LEFT, text.length * 0.4)) return undefined;
    return { how: same ? `What is new on it since it was last read (${size}):` : `Without what it has in common with the page read before it (${size}):`, text: now.text, to: now.to };
  };

  /** How a page is laid out, where it was given a size: said whenever it is told of, as it stays so. */
  const laidOut = (page: Page): string | undefined => {
    const size = browsing.sizeOf(page.number);
    return size === undefined ? undefined : `at ${sizeOf(size)}${size.phone === true ? ', with a touch screen, as on a phone' : ''}`;
  };

  /** What a page is doing and what it says, for the end of a result; `whole`: also what this agent has read before. */
  const pageNow = async (page: Page, from = 0, whole = false): Promise<string> => {
    const where = `Page ${String(page.number)}: ${page.url}`;
    if (page.gone) return `Page ${String(page.number)} is closed.`;
    if (page.dialog !== undefined) {
      const { kind, message, value } = page.dialog;
      return kind === 'beforeunload'
        ? `${where}\nIt asks whether it may be left (something on it may not be saved), and waits: browser.dialog answers, accept true to leave.`
        : `${where}\nIt asks (${kind}), and waits: browser.dialog answers it. ${said(message)}${value === undefined || value === '' ? '' : `; its field begins with ${said(value)}`}`;
    }
    const size = laidOut(page);
    const facts: string[] = size === undefined ? [] : [`It is laid out ${size}.`];
    if (page.auth !== undefined) facts.push('It asks for a user name and password (HTTP authentication). The person can give them in the browser window; you are not told them.');
    else if (page.error !== undefined) {
      const why = page.error === CRASHED ? browsing.complaint : undefined;
      facts.push(`It is not shown: ${page.error}${why === undefined ? '' : ` (the browser says: ${why})`}.`);
    }
    if (page.loading) facts.push('It is still loading; this is what is there so far.');
    else if (page.late) facts.push('Some of what it asked its site for has not come yet; this is what is there so far.');
    if (page.chooser !== undefined) facts.push(`It asks for ${page.chooser.several ? 'files' : 'a file'}, and waits: browser.upload gives ${page.chooser.several ? 'them' : 'it'}.`);
    if (page.error !== undefined) return [where, ...facts].join('\n');
    const status = await page.status();
    const read = await page.read();
    const text = `Title: ${read.title === '' ? '(none)' : read.title}\n\n${read.text === '' ? '(nothing to read on it)' : read.text}`;
    const told = whole ? undefined : toldAgain(page, read.url, text);
    remember(page, read.url, text);
    const head = [`Page ${String(page.number)}: ${read.url}${status >= 400 ? ` (HTTP ${String(status)})` : ''}`, ...facts];
    if (told?.text === '') return [...head, told.how].join('\n');
    let end = told?.to ?? from + firstOf(text.slice(from), SNAPSHOT_CHARACTERS).length;
    // Cut where a line ends, when one ends near there.
    const line = told === undefined && end < text.length ? text.lastIndexOf('\n', end) : -1;
    if (line > from + SNAPSHOT_CHARACTERS / 2) end = line;
    const more = text.length - end;
    return [
      ...head,
      ...(told === undefined ? [] : [told.how]),
      '',
      fenced(`page ${String(page.number)}`, told?.text ?? text.slice(from, end)),
      ...(more > 0 ? [`[… ${more.toLocaleString('en-US')} more characters; browser.snapshot with from: ${String(end)} reads on]`] : []),
    ].join('\n');
  };

  /** What was wrong on each page when this agent was last told of it. */
  const told = new WeakMap<Page, Seen>();
  /** What went wrong on a page since this agent was last told, in numbers: warnings alone are not told of. */
  const wrongOn = (page: Page): string[] => {
    const counts = countsSaid({ ...page.problems.since(told.get(page)), warning: 0 });
    told.set(page, page.problems.seen);
    return counts === '' ? [] : [`New on page ${String(page.number)}: ${counts}; browser.errors has the details.`];
  };

  /** What else happened since this agent was last told: pages opened, notices, downloads. */
  const meanwhile = async (): Promise<string[]> => {
    const opened: string[] = [];
    for (const page of browsing.newFrom(agent)) {
      await page.settle(5000);
      if (page.gone) continue;
      opened.push(`Page ${String(browsing.whose(page.number)?.from ?? '')} opened page ${String(page.number)}: ${page.url}${page.dialog === undefined ? '' : ` (it asks something and waits)`}`);
    }
    const downloads = await browsing.downloads(agent);
    return [...agent.news.splice(0), ...opened, ...downloads];
  };

  /**
   * A result: what was done, what else happened, what went wrong on the page, and the page as it is now. One that asks
   * for proof that a person is there is waited for first; read (`from`), it is as it stands.
   */
  const result = async (ok: boolean, done: string | undefined, page: Page | undefined, ctx: HandContext, from?: number): Promise<HandResult> => {
    let proof: string | undefined;
    if (page !== undefined && (await page.asks())) {
      if (from !== undefined) proof = `Page ${String(page.number)} asks for proof that a person is there. Nothing is done on the page while it asks.`;
      else proof = await proofOf(page, ctx.signal);
      if (browsing.held) return { ok, text: [done, proof].filter((part) => part !== undefined && part !== '').join('\n') };
      await page.settle(loadMs);
    }
    const facts = await meanwhile();
    let now: string | undefined;
    let wrong: string[] = [];
    if (page !== undefined) {
      try {
        now = await pageNow(page, from, from !== undefined);
      } catch (error) {
        now = page.dialog !== undefined || page.error !== undefined ? await pageNow(page).catch(() => undefined) : `Page ${String(page.number)}: ${page.url}\nIt could not be read: ${error instanceof Error ? error.message : String(error)}.`;
      }
      wrong = wrongOn(page);
    }
    return { ok, text: [done, proof, ...facts, ...wrong, now].filter((part) => part !== undefined && part !== '').join('\n') };
  };

  const refused = (text: string): HandResult => ({ ok: false, text });
  const failed = (error: unknown): HandResult => refused(`The browser failed: ${error instanceof Error ? error.message : String(error)}`);

  /** Acting on a page goes through the lock (read-only refuses it, careful asks); reading needs nothing. */
  const allowAct = async (what: string, ctx: HandContext, on?: string): Promise<HandResult | undefined> => {
    const decision = await lock.check({ kind: 'browse', what }, ctx.signal);
    await ctx.gate({ ...toGate(decision), ...(on === undefined || on === '' ? {} : { about: on }) });
    return decision.allow ? undefined : refused(`Not done. ${decision.note ?? 'The lock said no.'}`);
  };
  const allowAddress = async (address: string, ctx: HandContext): Promise<HandResult | undefined> => {
    let url: URL;
    try {
      url = new URL(address);
    } catch {
      return refused(`Not opened: ${address} is not an address (give it whole, with https://).`);
    }
    if (url.protocol === 'file:') {
      const decision = await lock.check({ kind: 'read', path: fileURLToPath(url) }, ctx.signal);
      await ctx.gate(toGate(decision));
      return decision.allow ? undefined : refused(`Not opened. ${decision.note ?? 'The lock said no.'}`);
    }
    if (url.protocol === 'http:' || url.protocol === 'https:' || url.protocol === 'data:') {
      // Reaching the network, as a page an address holds can too: careful asks; the other modes read.
      const decision = await lock.check({ kind: 'fetch', url: url.href }, ctx.signal);
      await ctx.gate(toGate(decision));
      return decision.allow ? undefined : refused(`Not opened. ${decision.note ?? 'The lock said no.'}`);
    }
    if (url.href === 'about:blank') {
      await ctx.gate({ allow: true, by: 'rule', rule: 'reads' });
      return undefined;
    }
    await ctx.gate({ allow: false, by: 'rule', rule: 'address', note: `${url.protocol} addresses are not opened` });
    return refused(`Not opened: only http, https, file, data and about:blank addresses are opened, not ${url.protocol}.`);
  };
  /** A new page; undefined when the call is stopped before the browser has given one, which is closed again when it comes. */
  const newPage = async (signal: AbortSignal): Promise<Page | undefined> => {
    const opening = browsing.open(agent);
    let stop = (): void => {};
    const stopped = new Promise<undefined>((done) => (stop = () => done(undefined)));
    signal.addEventListener('abort', stop, { once: true });
    const its = await Promise.race([opening, stopped]).finally(() => signal.removeEventListener('abort', stop));
    if (its === undefined) opening.then((late) => browsing.close(late.number)).catch(() => undefined);
    return its;
  };
  const reads = async (ctx: HandContext): Promise<void> => ctx.gate({ allow: true, by: 'rule', rule: 'reads' });

  /** The pages are the person's while they have them: a call waits for its turn, and is turned away after a while. */
  const turn = async (ctx: HandContext): Promise<{ readonly after?: Held } | HandResult> => {
    const mine = await browsing.turn(agent, ctx.signal);
    if (mine !== undefined) return mine;
    if (ctx.signal.aborted) return refused('Not done: stopped.');
    return refused(`Not done: the person has the browser in their own hands (for ${String(browsing.heldFor())} s so far), and nothing else is done or read in it meanwhile. ${setup.tell === undefined ? '' : 'You are told when they give it back.'}`.trim());
  };

  const kept = (ctx: HandContext): string | undefined => (ctx.signal.aborted ? 'stopped' : browsing.held ? 'the person took the browser into their own hands' : undefined);
  const may =
    (ctx: HandContext): May =>
    (otherwise = 'Not done') =>
    () => {
      const why = kept(ctx);
      if (why !== undefined) throw new Kept(`${otherwise}: ${why}.`);
    };

  /**
   * Something done on a page: its turn, the thing it is about (`ref`, told apart by its number), the lock, then the
   * doing (what kept it from being done, or what was done when only the page could tell); the page is waited for and
   * read. What was asked for while the person had the pages is not done when they
   * give them back: the page is not the one it was meant for any more, so it is shown as it is instead.
   */
  const act = async (raw: unknown, ctx: HandContext, what: StepKind, words: (about: About | undefined, args: Record<string, unknown>) => { readonly ask: string; /** What the person reads whole before it is done: the text, the files. */ readonly shown?: string; readonly done: string; readonly text?: string }, doing: (page: Page, args: Record<string, unknown>, may: May) => Promise<string | { readonly done: string } | undefined>): Promise<HandResult> => {
    const args = (raw ?? {}) as Record<string, unknown>;
    const still = may(ctx);
    const mine = await turn(ctx);
    if ('ok' in mine) return mine;
    const page = pageFor(args['page']);
    if (typeof page === 'string') return refused(page);
    if (mine.after !== undefined) {
      browsing.works(agent, page);
      return result(false, `Not done: the page may have changed since it was asked. ${browsing.hadThem(mine.after)}`, page, ctx);
    }
    return inLine(page, async () => {
      await browsing.after(page.number, ctx.signal);
      if (page.gone) return refused(`Page ${String(page.number)} is closed.`);
      const { ref } = args;
      try {
        still()();
        if (page.dialog !== undefined && what !== 'dialog') return await result(false, 'Not done.', page, ctx);
        const about = typeof ref === 'string' ? await page.about(ref) : undefined;
        if (typeof ref === 'string' && about === undefined) return refused(`There is no ${ref} on page ${String(page.number)} now; browser.snapshot gives the numbers as they are.`);
        // A check that a person is there is never done here, whole page or part of one.
        if (!UNASKED.has(what)) {
          if (await page.asks()) return await result(false, 'Not done.', page, ctx);
          if ((what === 'press' ? await page.about() : about)?.check === true) return await result(false, await proofOf(page, ctx.signal, typeof ref === 'string' ? ref : 'What has the focus'), page, ctx);
        }
        const { ask, shown, text, ...said } = words(about, args);
        let { done } = said;
        const no = await allowAct(asking(ask, page, shown), ctx, about?.name);
        // Asked of the person, it may have been stopped by then: the lock's no would not say so.
        if (ctx.signal.aborted) still()();
        if (no !== undefined) return no;
        still()();
        browsing.works(agent, page);
        const before = page.url;
        const end = browsing.step(agent, what, { page: page.number, ...(typeof ref === 'string' ? { ref } : {}), ...(about === undefined ? {} : { name: about.name }), ...(text === undefined ? {} : { text }) });
        try {
          const came = await doing(page, args, still);
          if (typeof came === 'object') done = came.done;
          const why = typeof came === 'string' ? came : undefined;
          if (why !== undefined) {
            end({ ok: false, why });
            return browsing.held ? refused(why) : await result(false, why, page, ctx);
          }
          const way = await page.settle(loadMs);
          end({ ok: true, ...(page.url === before ? {} : { to: page.url }), ...(way === 'loading' ? { why: 'loading' } : {}) });
        } catch (error) {
          end({ ok: false, why: error instanceof Error ? error.message : String(error) });
          throw error;
        }
        // Taken by the person meanwhile: what the page says now is read when it is given back.
        const again = await turn(ctx);
        if ('ok' in again) return { ok: true, text: `${done} The person took the browser into their own hands before the page was read.` };
        return await result(true, again.after === undefined ? done : `${done} ${browsing.hadThem(again.after)}`, page.gone ? undefined : page, ctx);
      } catch (error) {
        return error instanceof Kept ? refused(error.message) : failed(error);
      }
    });
  };

  /** Reading a page: its turn, then what is read. Nothing on it changes. */
  const look = async (raw: unknown, ctx: HandContext, what: StepKind, reading: (page: Page, args: Record<string, unknown>, first: string | undefined) => Promise<HandResult>): Promise<HandResult> => {
    await reads(ctx);
    const args = (raw ?? {}) as Record<string, unknown>;
    const mine = await turn(ctx);
    if ('ok' in mine) return mine;
    const page = pageFor(args['page']);
    if (typeof page === 'string') return refused(page);
    return inLine(page, async () => {
      if (page.gone) return refused(`Page ${String(page.number)} is closed.`);
      browsing.works(agent, page);
      const end = browsing.step(agent, what, { page: page.number });
      try {
        const read = await reading(page, args, mine.after === undefined ? undefined : browsing.hadThem(mine.after));
        end({ ok: read.ok });
        return read;
      } catch (error) {
        end({ ok: false, why: error instanceof Error ? error.message : String(error) });
        return error instanceof Kept ? refused(error.message) : failed(error);
      }
    });
  };

  /** Where the pointer reaches a thing, by its number; or why it does not. */
  const placeOf = async (page: Page, ref: string, near = false): Promise<(Located & { readonly x: number; readonly y: number }) | string> => {
    const at = await page.locate(ref, near);
    if (at === undefined) return `There is no ${ref} on page ${String(page.number)} now; browser.snapshot gives the numbers as they are.`;
    if (at.hidden === true || at.box === undefined) return `Not done: ${ref} is not visible on the page now.`;
    if (at.x === undefined || at.y === undefined) return `Not done: ${ref} is covered by ${at.covered ?? 'something else'}, which would get the click.`;
    return { ...at, x: at.x, y: at.y };
  };
  const spotOf = (ref: string, { x, y, box }: { readonly x: number; readonly y: number; readonly box?: Box }): Spot => ({ ref, x, y, ...(box === undefined ? {} : { box }) });
  /** Finds a thing by its number and brings the pointer to it, told to whoever looks; what was in the way, when something was. */
  const pointOn = async (page: Page, ref: string, may: May, does: (at: { readonly x: number; readonly y: number }, tell: ReturnType<Browsing['mark']>) => Promise<string | void>, near = false): Promise<string | undefined> => {
    let at = await placeOf(page, ref, near);
    if (typeof at === 'string') return at;
    const tell = browsing.mark(agent, page, spotOf(ref, at));
    // A menu that was open under the pointer closes as it leaves, and what was below moves up: followed to where it is then.
    for (let moves = 0; moves < 3; moves += 1) {
      may()();
      await page.point(at.x, at.y);
      const now = await placeOf(page, ref, true);
      if (typeof now === 'string') return now;
      const stays: boolean = Math.abs(now.x - at.x) < 1 && Math.abs(now.y - at.y) < 1;
      at = now;
      if (stays) break;
      tell({ at: spotOf(ref, at) });
    }
    return (await does(at, tell)) ?? undefined;
  };
  const clickOn = (page: Page, ref: string, may: May): Promise<string | undefined> =>
    pointOn(page, ref, may, async ({ x, y }, tell) => {
      may()();
      tell({ down: true });
      await page.click(x, y).finally(() => tell({ down: false }));
    });

  /**
   * Waits for something on a page, looked at each time the page changes. The page is not kept from anyone meanwhile:
   * another script may do what is waited for. While the person has the pages nothing is looked at, and no time passes.
   */
  const waitOn = async (its: Page, first: Held | undefined, most: number, holds: () => Promise<boolean | string>, came: (took: string) => string, what: string, ctx: HandContext, /** Looking is itself a wait. */ patient = false): Promise<HandResult> => {
    browsing.works(agent, its);
    const end = browsing.step(agent, 'wait', { page: its.number, name: what });
    const began = performance.now();
    let kept = 0;
    let after = first;
    let stop = (): void => {};
    const stopped = new Promise<void>((done) => (stop = done));
    ctx.signal.addEventListener('abort', stop, { once: true });
    const took = (): string => `${String(Math.round((performance.now() - began - kept) / 100) / 10)} s`;
    const over = async (ok: boolean, why: string): Promise<HandResult> => {
      end({ ok, ...(ok ? {} : { why }) });
      const again = await turn(ctx);
      if ('ok' in again) return { ok, text: `${why} The person took the browser into their own hands before the page was read.` };
      const had = again.after ?? after;
      return inLine(its, () => result(ok, [had === undefined ? undefined : browsing.hadThem(had), why].filter((part) => part !== undefined).reverse().join('\n'), its, ctx));
    };
    try {
      for (;;) {
        if (ctx.signal.aborted) {
          end({ ok: false, why: 'stopped' });
          return refused('Stopped waiting.');
        }
        if (browsing.held) {
          const since = performance.now();
          const back = await turn(ctx);
          if ('ok' in back) {
            end({ ok: false, why: 'the person has the browser' });
            return ctx.signal.aborted ? refused('Stopped waiting.') : back;
          }
          kept += performance.now() - since;
          after = back.after;
        }
        if (its.gone || its.dialog !== undefined || (its.error !== undefined && !its.loading)) return await over(false, `Not waited further, after ${took()}.`);
        const looked = performance.now();
        // Between two pages there is nothing to look at: not there yet.
        const holding = await Promise.race([holds().catch(() => false), stopped.then(() => false)]);
        if (typeof holding === 'string') {
          end({ ok: false, why: holding });
          return refused(holding);
        }
        if (browsing.held || ctx.signal.aborted) continue;
        if (holding) return await over(true, came(took()));
        const left = began + kept + most - performance.now();
        if (left <= 0) return await over(true, `Not yet after ${took()}.`);
        // A long page takes a while to read: it is read again after at least three times as long.
        const cost = Math.max(100, 3 * (performance.now() - looked));
        if (patient) await Promise.race([new Promise((done) => setTimeout(done, 100)), stopped]);
        else await Promise.race([Promise.all([its.changes(Math.min(1000, left)).catch(() => undefined), new Promise((done) => setTimeout(done, Math.min(cost, left)))]), stopped, its.until(() => its.gone || its.dialog !== undefined || browsing.held, left)]);
      }
    } finally {
      ctx.signal.removeEventListener('abort', stop);
    }
  };

  /** One page back or forward in a page's history. */
  const step = (raw: unknown, ctx: HandContext, way: 'back' | 'forward'): Promise<HandResult> =>
    look(raw, ctx, way, async (its, _args, first) => {
      may(ctx)()();
      if (!(await its.move(way === 'back' ? -1 : 1))) return refused(`Page ${String(its.number)} has nothing to go ${way} to.`);
      await its.settle(loadMs);
      return result(true, first, its, ctx);
    });

  const object = (properties: Record<string, unknown>, required: string[] = []) => ({ type: 'object', properties, required, additionalProperties: false });
  const ref = { type: 'string', description: 'Its number on the page, as e3.' };
  const page = { type: 'number', description: 'The page, by its number; the one you worked on last by default.' };

  const hands: Hand[] = [
    {
      name: 'browser.open',
      description:
        'Open an address in a new page of the browser, or with page in that one in place of what is there, and read it. Pages are numbered. A page comes back as its text in order, with what can be clicked or filled numbered (a number stays with its element); once it was read, without what stands on it as before. ' +
        'The browser is this computer\'s Chrome, without a window, with sign-ins of its own that stay; requests for location, camera and notifications are answered no.',
      parameters: object({ url: { type: 'string', description: 'The whole address, with https://.' }, page: { type: 'number', description: 'Open it in this page, in place of what is there.' } }, ['url']),
      concurrent: false,
      async run(raw, ctx) {
        const { url, page: into } = (raw ?? {}) as { url?: unknown; page?: unknown };
        if (typeof url !== 'string' || url === '') return refused('Give the address to open.');
        const address = addressAsWindows(url);
        const mine = await turn(ctx);
        if ('ok' in mine) return mine;
        const given = into === undefined || into === null ? undefined : pageFor(into);
        if (typeof given === 'string') return refused(given);
        if (given !== undefined && mine.after !== undefined) {
          browsing.works(agent, given);
          return result(false, `Not opened: the page may have changed since it was asked. ${browsing.hadThem(mine.after)}`, given, ctx);
        }
        const no = await allowAddress(address, ctx);
        if (ctx.signal.aborted) return refused('Not opened: stopped.');
        if (no !== undefined) return no;
        if (given === undefined && browsing.size >= MOST) return refused(`Not opened: ${String(MOST)} pages are open, the most there can be; browser.close closes one.`);
        try {
          const its = given ?? (await newPage(ctx.signal));
          if (its === undefined) return refused('Not opened: stopped.');
          return await inLine(its, async () => {
            await browsing.after(its.number, ctx.signal);
            const why = kept(ctx);
            if (why !== undefined) {
              if (given === undefined) browsing.close(its.number);
              return refused(`Not opened: ${why}.`);
            }
            const end = browsing.step(agent, 'open', { page: its.number, name: address });
            browsing.works(agent, its);
            const went = await its.go(address, loadMs);
            const first = mine.after === undefined ? undefined : browsing.hadThem(mine.after);
            const say = (words: string): string => (first === undefined ? words : `${first}\n${words}`);
            if ('download' in went) {
              end({ ok: true });
              const files = await browsing.downloads(agent, loadMs, true);
              if (given === undefined) browsing.close(its.number);
              return { ok: true, text: say([`The address is a file to download, not a page${given === undefined ? '; no page is open for it' : ''}.`, ...files].join('\n')) };
            }
            if ('why' in went && its.auth === undefined && given === undefined) {
              // A new page that shows nothing is not left hanging.
              browsing.close(its.number, went.why);
              end({ ok: false, why: went.why });
              return await result(false, say(`Page ${String(its.number)} could not be reached (${went.why}) and was closed: ${address}`), undefined, ctx);
            }
            if (!('why' in went)) await its.settle(loadMs);
            browsing.opened(its);
            end({ ok: its.error === undefined, ...(its.error === undefined ? {} : { why: its.error }) });
            const again = await turn(ctx);
            if ('ok' in again) return { ok: true, text: say(`Page ${String(its.number)} is open. The person took the browser into their own hands before it was read.`) };
            return await result(its.error === undefined, say(again.after === undefined ? '' : browsing.hadThem(again.after)), its, ctx);
          });
        } catch (error) {
          return failed(error);
        }
      },
    },
    {
      name: 'browser.pages',
      description: 'The pages open now: each with its number, address, title, who opened it and from which page.',
      parameters: object({}),
      concurrent: false,
      async run(_raw, ctx) {
        await reads(ctx);
        const mine = await turn(ctx);
        if ('ok' in mine) return mine;
        const all = browsing.pagesOf(agent);
        const facts = await meanwhile();
        if (all.length === 0) return { ok: true, text: [...facts, 'No page is open.'].join('\n') };
        const list = all.map((one) => {
          const whose = browsing.whose(one.number);
          const marks = [
            whose?.by === 'person' ? 'opened by the person' : whose?.from === undefined ? undefined : `opened from page ${String(whose.from)}`,
            one.number === agent.recent.at(-1) ? 'you worked on it last' : undefined,
            one.number === browsing.front ? 'in front of the person' : undefined,
            one.error !== undefined ? `not shown: ${one.error}` : one.dialog !== undefined ? 'it asks something and waits' : one.loading ? 'loading' : undefined,
          ].filter((mark) => mark !== undefined);
          return `${String(one.number)}. ${one.url}${marks.length === 0 ? '' : ` (${marks.join('; ')})`}${one.title === '' ? '' : `\n   ${one.title}`}`;
        });
        return { ok: true, text: [...facts, all.length === 1 ? '1 page is open:' : `${String(all.length)} pages are open:`, fenced('the pages open in the browser', list.join('\n'))].join('\n') };
      },
    },
    {
      name: 'browser.show',
      description: 'Put a page in front of the person, in the browser window beside the conversation. Says when it is there: a page they are using or keep in front is not taken from them.',
      parameters: object({ page }),
      concurrent: false,
      async run(raw, ctx) {
        await reads(ctx);
        const its = pageFor((raw as { page?: unknown }).page);
        if (typeof its === 'string') return refused(its);
        const end = browsing.step(agent, 'show', { page: its.number });
        const how = browsing.show(agent, its);
        end({ ok: true });
        const n = String(its.number);
        const looked = browsing.looked;
        const where =
          'now' in how ? `Page ${n} is in front.` : 'inMs' in how ? `Page ${n} comes to the front in about ${String(Math.ceil(how.inMs / 1000))} s: page ${String(browsing.front ?? '')} was just used.` : `The person keeps page ${String(how.kept)} in front${looked ? `; they see that you ask for page ${n}` : ''}.`;
        // A member's own conversation is not the one they read.
        const opens = setup.name === undefined ? `a row for the page under your answer, and mark ${n} at the right edge of their window, open it` : `mark ${n} at the right edge of their window opens it`;
        const seen = looked ? '' : setup.window === true ? ` The browser window is closed on their side and does not open by itself: ${opens} with one press.` : ' No window shows it here.';
        return { ok: true, text: `${where}${seen}`, shown: { page: its.number, url: its.url, title: its.title } };
      },
    },
    {
      name: 'browser.close',
      description: 'Close a page of yours.',
      parameters: object({ page: { type: 'number', description: 'The page, by its number.' } }, ['page']),
      concurrent: false,
      async run(raw, ctx) {
        await reads(ctx);
        const mine = await turn(ctx);
        if ('ok' in mine) return mine;
        const its = pageFor((raw as { page?: unknown }).page ?? 'none');
        if (typeof its === 'string') return refused(its);
        if (browsing.whose(its.number)?.by === 'person') return refused(`Page ${String(its.number)} was opened by the person; it is theirs to close.`);
        const end = browsing.step(agent, 'close', { page: its.number });
        browsing.close(its.number);
        end({ ok: true });
        const left = browsing.pagesOf(agent);
        return { ok: true, text: `Page ${String(its.number)} is closed.${left.length === 0 ? ' No page is open.' : ` Open: ${numbers(left)}.`}` };
      },
    },
    {
      name: 'browser.snapshot',
      description: 'Read a page as it is now: its text in order, with what can be clicked or filled numbered; a long page comes in parts (from).',
      parameters: object({ page, from: { type: 'number', description: 'Read on from this character.' } }),
      concurrent: false,
      run: (raw, ctx) => look(raw, ctx, 'read', async (its, { from }, first) => result(true, first, its, ctx, typeof from === 'number' && from > 0 ? Math.floor(from) : 0)),
    },
    {
      name: 'browser.errors',
      description: 'What went wrong on a page since it was loaded: uncaught exceptions, errors and warnings in its console, requests that failed or were answered with 400 or more. Shows why a page stays blank or does nothing. The same one again is counted; values of queries, headers and cookies are left out.',
      parameters: object({ page }),
      concurrent: false,
      run: (raw, ctx) =>
        look(raw, ctx, 'errors', async (its, _args, first) => {
          told.set(its, its.problems.seen);
          const list = its.problems.read();
          const counts = countsSaid(its.problems.since(undefined));
          const facts = [
            first,
            `Page ${String(its.number)}: ${its.url}`,
            its.error === undefined ? undefined : `It is not shown: ${its.error}.`,
            its.loading ? 'It is still loading.' : undefined,
            list === '' ? 'No errors, warnings or failed requests since it was loaded.' : counts === '' ? undefined : `Since it was loaded: ${counts}.`,
            list === '' ? undefined : fenced(`page ${String(its.number)}`, list),
          ];
          return { ok: true, text: facts.filter((fact) => fact !== undefined).join('\n') };
        }),
    },
    {
      name: 'browser.wait',
      description: 'Wait for something on a page: a text, an element, an address, no more changes, a download to finish; then read the page. The time running out is no failure: the page comes back as it is.',
      parameters: object(
        {
          until: { type: 'string', enum: ['text', 'gone', 'element', 'address', 'quiet', 'download'], description: 'text: the page, as it is read, has the text (a button as button "Pay"); gone: it has it no more, or the element with this number is gone; element: the element with this number can be used, or one the selector names is visible; address: the page\'s address has the text in it; quiet: loaded, and nothing changed for `quiet` seconds; download: what your pages download has ended.' },
          text: { type: 'string', description: 'What to wait for; between slashes, a regular expression (/passed|failed/).' },
          ref,
          selector: { type: 'string', description: 'A CSS selector, for what has no number yet.' },
          quiet: { type: 'number', description: 'Seconds without a change. 1 by default.' },
          timeout: { type: 'number', description: `Seconds at most, up to ${String(MOST_WAIT_S)}. ${String(WAIT_S)} by default.` },
          page,
        },
        ['until'],
      ),
      concurrent: true,
      async run(raw, ctx) {
        const { until, text, ref: which, selector, quiet, timeout, page: given } = (raw ?? {}) as Record<string, unknown>;
        if (typeof until !== 'string' || !['text', 'gone', 'element', 'address', 'quiet', 'download'].includes(until)) return refused('Say until what: text, gone, element, address, quiet or download.');
        const most = Math.max(0.1, Math.min(MOST_WAIT_S, finite(timeout) ?? WAIT_S)) * 1000;
        const still = Math.max(0.1, Math.min(60, finite(quiet) ?? 1));
        const words = typeof text === 'string' && text !== '' ? text : undefined;
        const its = typeof which === 'string' ? which : undefined;
        const finds = words === undefined ? undefined : finder(words);
        if (words !== undefined && finds === undefined) return refused(`${words} is not a regular expression.`);
        if ((until === 'text' || until === 'address') && finds === undefined) return refused(until === 'text' ? 'Give the text to wait for.' : 'Give what the address has in it (text).');
        if (until === 'gone' && finds === undefined && its === undefined) return refused('Give what is to go: a text, or an element\'s number (ref).');
        if (until === 'element' && its === undefined && (typeof selector !== 'string' || selector === '')) return refused('Give the element to wait for: its number (ref), or a selector.');
        await reads(ctx);
        const mine = await turn(ctx);
        if ('ok' in mine) return mine;
        if (until === 'download') {
          const began = performance.now();
          const files = await browsing.downloads(agent, most, true, ctx.signal);
          if (ctx.signal.aborted) return refused('Stopped waiting.');
          const took = `${String(Math.round((performance.now() - began) / 100) / 10)} s`;
          return { ok: true, text: [...(files.length === 0 ? [`Not yet after ${took}: no download has begun.`] : files.some((one) => one.startsWith('Downloading')) ? [`Not yet after ${took}.`] : []), ...files, ...agent.news.splice(0)].join('\n') };
        }
        const on = pageFor(given);
        if (typeof on === 'string') return refused(on);
        const has = async (): Promise<boolean> => inLine(on, () => on.read()).then((read) => finds!(`${read.title}\n${read.text}`));
        const wanted = typeof selector === 'string' ? selector : '';
        const [holds, came, what]: readonly [() => Promise<boolean | string>, (took: string) => string, string] =
          until === 'text'
            ? [has, (took) => `The text is there, after ${took}.`, words!]
            : until === 'gone'
              ? [finds === undefined ? async () => !(await on.usable(its!)) && (await on.about(its!)) === undefined : async () => !(await has()), (took) => `It is gone, after ${took}.`, words ?? its!]
              : until === 'address'
                ? [async () => !on.loading && finds!(on.url), (took) => `It is at ${on.url}, after ${took}.`, words!]
                : until === 'quiet'
                  ? [() => on.quiet(still * 1000, Math.max(1500, still * 1000 + 500)), () => `Nothing changed on it for ${String(still)} s.`, '']
                  : its !== undefined
                    ? [() => on.usable(its), (took) => `${its} can be used, after ${took}.`, its]
                    : [async () => (await on.sees(wanted)) ?? `${wanted} is not a selector.`, (took) => `${wanted} is there, after ${took}.`, wanted];
        return waitOn(on, mine.after, most, holds, came, what, ctx, until === 'quiet');
      },
    },
    {
      name: 'browser.scroll',
      description: 'Scroll a page, or the container an element is in, with the mouse wheel, and read the page once it has settled: a list that loads as it is scrolled has more in it then. The whole page is read wherever it is scrolled to; a picture shows what is in view.',
      parameters: object({
        down: { type: 'number', description: 'How far, in CSS pixels (the view is about 720 high); less than 0: up.' },
        right: { type: 'number', description: 'How far across; less than 0: left.' },
        to: { type: 'string', enum: ['top', 'bottom'], description: 'To its beginning or its end, instead.' },
        ref: { type: 'string', description: 'Scroll the container of this element instead of the page; without a distance, the element is brought into view.' },
        page,
      }),
      concurrent: false,
      async run(raw, ctx) {
        const { ref: given, to } = (raw ?? {}) as Record<string, unknown>;
        const { down: downward, right: across } = (raw ?? {}) as Record<string, unknown>;
        const down = Math.round(finite(downward) ?? 0);
        const right = Math.round(finite(across) ?? 0);
        const which = typeof given === 'string' ? given : undefined;
        const end = to === 'top' || to === 'bottom' ? to : undefined;
        if (end === undefined && down === 0 && right === 0 && which === undefined) return refused('Say how far (down, right), to its top or bottom (to), or what to bring into view (ref).');
        return look(raw, ctx, 'scroll', async (its, _args, first) => {
          const say = (words: string, ok = true): Promise<HandResult> => result(ok, first === undefined ? words : `${first}\n${words}`, its, ctx);
          if (its.dialog !== undefined || its.error !== undefined) return say('Not done.', false);
          may(ctx)()();
          if (end === undefined && down === 0 && right === 0) {
            const at = await its.locate(which!);
            if (at === undefined) return refused(`There is no ${which!} on page ${String(its.number)} now; browser.snapshot gives the numbers as they are.`);
            if (at.box !== undefined) browsing.mark(agent, its, spotOf(which!, { x: at.x ?? at.box.x + at.box.width / 2, y: at.y ?? at.box.y + at.box.height / 2, box: at.box }));
            await its.settle(loadMs);
            return at.hidden === true ? say(`Not done: ${which!} is not visible on the page now.`, false) : say(`${which!} is in view.`);
          }
          const moved = await its.scroll(which, end === undefined ? { right, down } : { end: end === 'bottom' }, (at) => void browsing.mark(agent, its, at));
          if (moved === undefined) return refused(`There is no ${which!} on page ${String(its.number)} now; browser.snapshot gives the numbers as they are.`);
          if ('hidden' in moved) return say(`Not done: ${which!} is ${moved.covered === undefined ? 'not visible on the page now' : `covered by ${moved.covered}`}.`, false);
          await its.settle(loadMs);
          if ('frame' in moved) return say(`Turned the wheel over the frame in the middle of the page (${end === undefined ? wayOf(right, down) : `to the ${end}`}).`);
          const { before, now } = moved;
          const sideways = end === undefined && down === 0;
          const inView = (one: Scrolled): string => (sideways ? `from ${String(one.left)} to ${String(one.left + one.wide)} of ${String(one.width)} across are in view` : `from ${String(one.top)} to ${String(one.top + one.high)} of ${String(one.height)} are in view`);
          const where = which === undefined ? '' : ` in what ${which} is in`;
          if (end !== undefined) return say(`Scrolled to the ${end}${where}: ${inView(now)}.`);
          if (now.top !== before.top || now.left !== before.left) return say(`Scrolled ${wayOf(right, down)}${where}: ${inView(now)}.`);
          const atEnd = sideways ? (right > 0 ? now.left + now.wide >= now.width - 1 : now.left <= 0) : down > 0 ? now.top + now.high >= now.height - 1 : now.top <= 0;
          return say(`It did not move${atEnd ? `: it is at its ${(sideways ? right : down) > 0 ? 'end' : 'beginning'}` : ''} (${inView(now)}).`);
        });
      },
    },
    {
      name: 'browser.click',
      description: 'Click an element on a page by its number (a real mouse click), and read the page once it has settled.',
      parameters: object({ ref, page }, ['ref']),
      concurrent: false,
      async run(raw, ctx) {
        if (typeof (raw as { ref?: unknown }).ref !== 'string') return refused('Give its number on the page.');
        return act(raw, ctx, 'click', (about, args) => ({ ask: `click ${String(args['ref'])} ${called(about)}`, done: `Clicked ${String(args['ref'])}.` }), (its, args, may) => clickOn(its, args['ref'] as string, may));
      },
    },
    {
      name: 'browser.hover',
      description: 'Hover over an element on a page by its number, for what opens on hover, and read the page once it has settled. The pointer stays there until something else is done.',
      parameters: object({ ref, page }, ['ref']),
      concurrent: false,
      async run(raw, ctx) {
        if (typeof (raw as { ref?: unknown }).ref !== 'string') return refused('Give its number on the page.');
        return act(raw, ctx, 'hover', (about, args) => ({ ask: `rest the pointer on ${String(args['ref'])} ${called(about)}`, done: `The pointer is on ${String(args['ref'])}.` }), (its, args, may) => pointOn(its, args['ref'] as string, may, async () => {}));
      },
    },
    {
      name: 'browser.drag',
      description: 'Drag an element on a page by its number: onto another element (to), or by a distance (right, down), with the mouse button held; and read the page once it has settled.',
      parameters: object({ ref, to: { type: 'string', description: 'The number of the element it is dragged onto.' }, right: { type: 'number', description: 'How far across, in CSS pixels; less than 0: left.' }, down: { type: 'number', description: 'How far down; less than 0: up.' }, page }, ['ref']),
      concurrent: false,
      async run(raw, ctx) {
        const { ref: which, to, right: across, down: downward } = raw as Record<string, unknown>;
        if (typeof which !== 'string') return refused('Give its number on the page.');
        const right = finite(across) ?? 0;
        const down = finite(downward) ?? 0;
        const onto = typeof to === 'string' ? to : undefined;
        if (onto === undefined && right === 0 && down === 0) return refused('Say where to: another element\'s number (to), or how far (right, down).');
        const where = onto === undefined ? wayOf(right, down) : `onto ${onto}`;
        return act(raw, ctx, 'drag', (about) => ({ ask: `drag ${which} ${called(about)} ${where}`, done: `Dragged ${which} ${where}.` }), async (its, _args, may) => {
          // Where it goes to first: both are in view then, when the page has room for both.
          const there = onto === undefined ? undefined : await placeOf(its, onto);
          if (typeof there === 'string') return there;
          return pointOn(
            its,
            which,
            may,
            async (at, tell) => {
              const held = await its.drag(
                at,
                async () => {
                  if (onto === undefined) return { x: at.x + right, y: at.y + down };
                  const now = await its.locate(onto, true);
                  return now?.x === undefined || now.y === undefined ? undefined : { x: now.x, y: now.y };
                },
                (now, pressed) => tell({ at: now, down: pressed }),
                (pressed) => may(pressed ? `${which} was let go of on the way` : undefined)(),
              );
              return held ? undefined : `Not done: ${onto!} could not be reached while ${which} was held; it was let go where it was.`;
            },
            onto !== undefined,
          );
        });
      },
    },
    {
      name: 'browser.type',
      description: 'Fill a field on a page by its number with text (what was in it is replaced; for a select, the choice with these words), press Enter after if asked, and read the page once it has settled.',
      parameters: object({ ref, text: { type: 'string' }, enter: { type: 'boolean', description: 'Press Enter after.' }, page }, ['ref', 'text']),
      concurrent: false,
      async run(raw, ctx) {
        const { ref: which, text, enter } = raw as { ref?: unknown; text?: unknown; enter?: unknown };
        if (typeof which !== 'string' || typeof text !== 'string') return refused('Give the field\'s number and the text.');
        return act(
          raw,
          ctx,
          'type',
          (about) => ({ ask: `type ${about?.secret === true ? 'a password ' : ''}into ${which} ${called(about)}`, ...(about?.secret === true ? {} : { shown: text }), done: `Typed into ${which}.`, text: about?.secret === true ? '' : firstOf(text, 200) }),
          async (its, _args, may) => {
            const about = await its.about(which);
            if (about?.editable !== true) return `Not done: ${which} is ${about === undefined ? 'gone' : `a ${about.role}`}; nothing can be typed in it now.`;
            // A field is clicked first, as a person would; a choice or a date is set without its system menu.
            const clicked = ['textbox', 'spinbutton', 'combobox'].includes(about.role);
            if (clicked) {
              const why = await clickOn(its, which, may);
              if (why !== undefined) return why;
            }
            const before = may(clicked ? `${which} was clicked; nothing was typed in it` : undefined);
            before();
            const filled = its.fill(which, text, before);
            // Not clicked: it is brought into view as it is set, and its place is asked for right after.
            if (!clicked) browsing.markOnce(agent, its, its.standing(which), true);
            const how = await filled;
            if (how.gone === true) return `There is no ${which} on page ${String(its.number)} now.`;
            if (how.choices !== undefined) return `Not done: ${which} has no such choice. It has: ${how.choices.slice(0, 60).map((choice) => JSON.stringify(choice)).join(', ')}${how.choices.length > 60 ? `, … (${String(how.choices.length)} in all)` : ''} (the page's words).`;
            if (how.form !== undefined) return `Not done: ${which} takes a ${how.form} (${{ date: '2026-12-31', time: '18:30', 'datetime-local': '2026-12-31T18:30', month: '2026-12', week: '2026-W52', color: '#1a2b3c', range: '40' }[how.form] ?? 'its own form'}).`;
            if (enter === true) await its.press('Enter', may(`Typed into ${which}; Enter was not pressed`));
            return undefined;
          },
        );
      },
    },
    {
      name: 'browser.choose',
      description: 'Choose in a drop-down on a page by its number: one choice, or in one that takes several, exactly these; and read the page once it has settled.',
      parameters: object({ ref, choices: { type: 'array', items: { type: 'string' }, description: 'The choices, by their words (or values).' }, page }, ['ref', 'choices']),
      concurrent: false,
      async run(raw, ctx) {
        const { ref: which, choices } = raw as { ref?: unknown; choices?: unknown };
        if (typeof which !== 'string' || !Array.isArray(choices) || choices.some((one) => typeof one !== 'string')) return refused('Give the drop-down\'s number and the choices.');
        const quoted = (words: readonly string[]): string => words.map((one) => JSON.stringify(one)).join(', ');
        return act(raw, ctx, 'choose', (about) => ({ ask: `choose ${quoted(choices as string[])} in ${which} ${called(about)}`, done: `Chose in ${which}.`, text: (choices as string[]).join(', ') }), async (its, _args, may) => {
          may()();
          const picked = its.pick(which, choices as string[]);
          browsing.markOnce(agent, its, its.standing(which), true);
          const how = await picked;
          if (how.gone === true) return `There is no ${which} on page ${String(its.number)} now.`;
          if (how.other !== undefined) return `Not done: ${which} is a ${how.other}, not a drop-down of the browser's own; what it opens is on the page once it is clicked.`;
          if (how.off === true) return `Not done: ${which} is disabled now.`;
          if (how.one === true) return `Not done: ${which} takes one choice.`;
          if (how.none !== undefined) return `Not done: ${which} has no choice ${JSON.stringify(how.none)}. It has: ${quoted((how.choices ?? []).slice(0, 60))}${(how.choices?.length ?? 0) > 60 ? `, … (${String(how.choices!.length)} in all)` : ''} (the page's words).`;
          const chose = how.chose ?? [];
          return { done: chose.length === 0 ? `Nothing is chosen in ${which} now.` : `Chose ${quoted(chose)} in ${which}.` };
        });
      },
    },
    {
      name: 'browser.press',
      description: `Press a key on a page: ${KEY_NAMES}. Then read the page once it has settled.`,
      parameters: object({ key: { type: 'string' }, times: { type: 'number', description: 'How often, up to 50.' }, page }, ['key']),
      concurrent: false,
      async run(raw, ctx) {
        const { key, times } = raw as { key?: unknown; times?: unknown };
        const stroke = typeof key === 'string' ? strokeOf(key, process.platform === 'darwin') : undefined;
        if (typeof key !== 'string' || stroke === undefined) return refused(`${typeof key === 'string' ? `There is no key ${key}. Keys` : 'Give a key'}: ${KEY_NAMES}.`);
        if (clipboards(stroke)) return refused('Not pressed: copying, cutting and pasting use the person\'s clipboard. browser.type puts text in.');
        const often = Math.max(1, Math.min(50, Math.floor(finite(times) ?? 1)));
        const said = `${key}${often === 1 ? '' : ` ×${String(often)}`}`;
        return act(raw, ctx, 'press', () => ({ ask: `press ${said}`, done: `Pressed ${said}.`, text: said }), async (its, _args, may) => {
          browsing.markOnce(agent, its, its.standing(), false);
          for (let n = 0; n < often && its.dialog === undefined && !its.gone; n += 1) await its.press(stroke, may(n === 0 ? undefined : `Pressed ${String(n)} of ${String(often)} times, then not`));
          return undefined;
        });
      },
    },
    {
      name: 'browser.back',
      description: 'Go back one page in a page\'s history, and read it.',
      parameters: object({ page }),
      concurrent: false,
      run: (raw, ctx) => step(raw, ctx, 'back'),
    },
    {
      name: 'browser.forward',
      description: 'Go forward one page in a page\'s history, and read it.',
      parameters: object({ page }),
      concurrent: false,
      run: (raw, ctx) => step(raw, ctx, 'forward'),
    },
    {
      name: 'browser.reload',
      description: 'Load a page again, and read it. One that is the answer to a form that was sent is not, unless resend is true: the form is sent again with it.',
      parameters: object({ resend: { type: 'boolean', description: 'Send the form again.' }, page }),
      concurrent: false,
      run: (raw, ctx) =>
        (raw as { resend?: unknown } | null)?.resend === true
          ? act(raw, ctx, 'reload', () => ({ ask: 'load it again, sending again the form it is the answer to', done: 'Loaded again.' }), async (its, _args, may) => {
              may()();
              await its.renew(true);
              return undefined;
            })
          : look(raw, ctx, 'reload', async (its, _args, first) => {
              may(ctx)()();
              const loaded = await its.renew(false);
              await its.settle(loadMs);
              return loaded ? result(its.error === undefined, first, its, ctx) : result(false, 'Not reloaded: this page is the answer to a form that was sent (POST), and loading it again sends the form again; with resend: true it is.', its, ctx);
            }),
    },
    {
      name: 'browser.save',
      description: 'Save a file as the browser gets it, with its sign-ins: what a thing on the page leads to or shows (a link, a picture, a film), or an address. It is kept in the session\'s folder with what pages download, and the path comes back.',
      parameters: object({ ref, url: { type: 'string', description: 'The whole address, instead.' }, page }),
      concurrent: false,
      async run(raw, ctx) {
        const { ref: which, url: address, page: given } = (raw ?? {}) as Record<string, unknown>;
        if (typeof which !== 'string' && (typeof address !== 'string' || address === '')) return refused('Say what: an element\'s number on the page (ref), or an address (url).');
        const mine = await turn(ctx);
        if ('ok' in mine) return mine;
        const its = pageFor(given);
        if (typeof its === 'string') return refused(its);
        try {
          const url = typeof which === 'string' ? await its.source(which) : String(address);
          if (url === undefined) return refused(`There is no ${String(which)} on page ${String(its.number)} now; browser.snapshot gives the numbers as they are.`);
          if (url === '') return refused(`Not saved: ${String(which)} leads to no address and shows no picture.`);
          if (!URL.canParse(url)) return refused(`Not saved: ${url} is not an address (give it whole, with https://).`);
          const { protocol, href } = new URL(url);
          if (!['http:', 'https:', 'data:', 'blob:'].includes(protocol)) return refused(`Not saved: only http, https, data and blob addresses are, not ${protocol}.`);
          if (protocol === 'http:' || protocol === 'https:') {
            const decision = await lock.check({ kind: 'fetch', url: href }, ctx.signal);
            await ctx.gate(toGate(decision));
            if (!decision.allow) return refused(`Not saved. ${decision.note ?? 'The lock said no.'}`);
          } else await reads(ctx);
          browsing.works(agent, its);
          const shown = href.length > 200 ? `${href.slice(0, 200)}…` : href;
          const end = browsing.step(agent, 'save', { page: its.number, name: shown, ...(typeof which === 'string' ? { ref: which } : {}) });
          const pieces = browsing.file(agent);
          let got: Awaited<ReturnType<Page['fetch']>> | undefined;
          try {
            got = await its.fetch(href, (piece) => pieces.write(piece) <= SAVE_BYTES, ctx.signal);
          } finally {
            if (got === undefined || 'why' in got) pieces.drop();
          }
          if ('why' in got) {
            end({ ok: false, why: got.why });
            return refused(`Not saved: ${got.why === 'too large' ? `it is larger than ${String(SAVE_BYTES / 1024 / 1024)} MB` : got.why.startsWith('HTTP') ? `${shown} answered ${got.why}` : got.why}.`);
          }
          const path = pieces.keep(got.name);
          end({ ok: true });
          return { ok: true, text: [...agent.news.splice(0), `Saved ${shown} (${got.type === '' ? 'no type said' : got.type}, ${got.bytes.toLocaleString('en-US')} bytes): ${path}`].join('\n') };
        } catch (error) {
          return ctx.signal.aborted ? refused('Not saved: stopped.') : failed(error);
        }
      },
    },
    {
      name: 'browser.dialog',
      description: 'Answer what a page asks and waits for (a confirm, a prompt, whether it may be left).',
      parameters: object({ accept: { type: 'boolean', description: 'true: OK; false: Cancel.' }, text: { type: 'string', description: 'For a prompt: the text to give.' }, page }, ['accept']),
      concurrent: false,
      async run(raw, ctx) {
        const { accept, text } = raw as { accept?: unknown; text?: unknown };
        if (typeof accept !== 'boolean') return refused('Say accept: true or false.');
        return act(raw, ctx, 'dialog', () => ({ ask: `answer its dialog with ${accept ? 'OK' : 'Cancel'}`, ...(accept && typeof text === 'string' ? { shown: text } : {}), done: `Answered ${accept ? 'OK' : 'Cancel'}.`, text: accept ? 'OK' : 'Cancel' }), async (its, _args, may) => {
          if (its.dialog === undefined) return `Page ${String(its.number)} asks nothing now.`;
          may()();
          await its.answer(accept, typeof text === 'string' ? text : undefined);
          return undefined;
        });
      },
    },
    {
      name: 'browser.upload',
      description: 'Give a page the file it asks for, or put files in a file field by its number.',
      parameters: object({ files: { type: 'array', items: { type: 'string' }, description: 'Whole paths on this computer.' }, ref, page }, ['files']),
      concurrent: false,
      async run(raw, ctx) {
        const { files } = raw as { files?: unknown };
        if (!Array.isArray(files) || files.length === 0 || files.some((one) => typeof one !== 'string')) return refused('Give the files, by their whole paths.');
        const paths = (files as string[]).map((one) => real(asThere(resolve(fromHome(one)))));
        for (const path of paths) {
          const decision = await lock.check({ kind: 'read', path }, ctx.signal);
          if (!decision.allow) {
            await ctx.gate(toGate(decision));
            return refused(`Not given. ${decision.note ?? 'The lock said no.'}`);
          }
          if (!existsSync(path) || !statSync(path).isFile()) return refused(`Not given: there is no file ${path}.`);
        }
        return act(raw, ctx, 'files', (_about, args) => ({ ask: `give ${args['ref'] === undefined ? 'it' : String(args['ref'])} ${String(paths.length)} file${paths.length === 1 ? '' : 's'}`, shown: paths.join('\n'), done: `Gave it ${String(paths.length)} file${paths.length === 1 ? '' : 's'}.`, text: (files as string[]).map((one) => one.split(/[\\/]/).at(-1)).join(', ') }), async (its, args, may) => {
          const which = args['ref'];
          if (typeof which === 'string') {
            if ((await its.about(which))?.role === 'file') {
              browsing.markOnce(agent, its, its.standing(which), true);
              may()();
              await its.put(which, paths);
              return undefined;
            }
            // A button that asks for the file itself.
            const why = await clickOn(its, which, may);
            if (why !== undefined) return why;
            await its.until(() => its.chooser !== undefined, 3000);
          }
          if (its.chooser === undefined) return `Page ${String(its.number)} asks for no file now.`;
          if (!its.chooser.several && paths.length > 1) return 'Not given: it takes one file.';
          if (typeof which !== 'string') browsing.markOnce(agent, its, its.standing(), false);
          may(typeof which === 'string' ? `${which} was clicked; no file was given` : undefined)();
          await its.give(paths);
          return undefined;
        });
      },
    },
    {
      name: 'browser.size',
      description:
        'Lay a page out at another size, as on a phone (width 390), and read it; without a size, at the usual one again. Up to 900 wide it is a touch screen and the page\'s viewport meta is heeded, as on phones and tablets. ' +
        'The page keeps the size whatever is opened in it, and the person sees it so; other pages keep theirs. What its scripts chose as they loaded stays until browser.reload.',
      parameters: object({ width: { type: 'number', description: 'In CSS pixels.' }, height: { type: 'number', description: 'By default 844 up to 900 wide, else 720.' }, page }),
      concurrent: false,
      run: async (raw, ctx) => {
        const { width, height } = (raw ?? {}) as { readonly width?: unknown; readonly height?: unknown };
        const given = [width, height].map((one) => one ?? undefined);
        if (given.some((one) => one !== undefined && !((finite(one) ?? 0) > 0))) {
          await reads(ctx);
          return refused('Give the width and the height in pixels, or neither for the usual size.');
        }
        return look(raw, ctx, 'size', async (its, _args, first) => {
          may(ctx)()();
          const [wide, high] = given.map(finite);
          browsing.lay(its.number, wide === undefined && high === undefined ? undefined : layoutOf(wide, high));
          // It is drawn in that size first, and what it does about it done.
          await its.quiet(100, 1000).catch(() => false);
          await its.settle(loadMs);
          return result(true, first, its, ctx);
        });
      },
    },
    {
      name: 'browser.screenshot',
      description: 'A picture of a page as it looks now (what is in view, or the whole page with full).',
      parameters: object({ full: { type: 'boolean', description: 'The whole page, not only what is in view.' }, page }),
      concurrent: false,
      run: (raw, ctx) =>
        look(raw, ctx, 'picture', async (its, args, first) => {
          const full = args['full'] === true;
          let { bytes, cut } = await its.shoot('png', full);
          let ext = '.png';
          let mime = 'image/png';
          // It goes with every question from here on, and each of its megabytes is a second or more before the answer begins: a heavy one is taken as a JPEG.
          if (bytes.length > LIGHT_BYTES) {
            ({ bytes, cut } = await its.shoot('jpeg', full));
            ext = '.jpg';
            mime = 'image/jpeg';
          }
          if (bytes.length > PICTURE_BYTES) return refused(`The picture is ${String(bytes.length)} bytes, more than the model services take (${String(PICTURE_BYTES)}); take what is in view instead.`);
          const kept = keep(setup.files, bytes, ext);
          const size = laidOut(its);
          return { ok: true, parts: [{ type: 'text', text: `${first === undefined ? '' : `${first}\n`}Page ${String(its.number)} as it looks now (${cut !== undefined ? `its top left ${sizeOf(cut.to)} px; the whole page is ${sizeOf(cut.of)} px` : full ? 'whole' : 'in view'}${size === undefined ? '' : `; laid out ${size}`}).` }, { type: 'image', path: kept.path, mime }] };
        }),
    },
    {
      name: 'browser.eval',
      description: 'Run a script in a page and get its value back (as JSON; a promise is waited for); in code, `data` is the value itself.',
      parameters: object({ js: { type: 'string', description: 'An expression, or (() => { … })().' }, page }, ['js']),
      concurrent: false,
      async run(raw, ctx) {
        const args = (raw ?? {}) as Record<string, unknown>;
        const { js } = args;
        if (typeof js !== 'string' || js.trim() === '') return refused('Give the script.');
        const mine = await turn(ctx);
        if ('ok' in mine) return mine;
        const its = pageFor(args['page']);
        if (typeof its === 'string') return refused(its);
        if (mine.after !== undefined) return result(false, `Not run: the page may have changed since it was asked. ${browsing.hadThem(mine.after)}`, its, ctx);
        if (await its.asks()) return result(false, 'Not run.', its, ctx);
        const no = await allowAct(asking('run a script', its, js), ctx);
        if (no !== undefined && !ctx.signal.aborted) return no;
        return inLine(its, async () => {
          const why = kept(ctx);
          if (why !== undefined) return refused(`Not done: ${why}.`);
          browsing.works(agent, its);
          const end = browsing.step(agent, 'script', { page: its.number });
          try {
            const value = await its.run(js, loadMs);
            end({ ok: true });
            const text = value === undefined ? 'undefined' : JSON.stringify(value, null, 1);
            const facts = await meanwhile();
            const shown = text.length > EVAL_CHARACTERS ? `${firstOf(text, EVAL_CHARACTERS)}\n[… ${String(text.length - EVAL_CHARACTERS)} more characters]` : text;
            const given: HandResult & { readonly data?: unknown } = { ok: true, text: [...facts, fenced(`page ${String(its.number)}`, shown)].join('\n'), ...(value === undefined ? {} : { data: value }) };
            return given;
          } catch (error) {
            end({ ok: false, why: error instanceof Error ? error.message : String(error) });
            if (its.dialog !== undefined) return result(false, 'The script opened a dialog and waits for its answer.', its, ctx);
            return refused(`The script failed: ${error instanceof Error ? error.message : String(error)}`);
          }
        });
      },
    },
  ];

  return {
    hands,
    browsing,
    turn: (running) => browsing.atWork(agent, running),
    async close() {
      if (setup.browsing === undefined) await browsing.end();
      else browsing.leave(agent);
    },
  };
}
