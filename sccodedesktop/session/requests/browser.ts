/**
 * The host's part of one area: the browser. A window sees a session's pages as they stand (`BrowserView`) and the one
 * in front as a live picture, and does with them what the person does: chooses, opens, closes, takes them over and
 * gives them back, and, while they have them, the mouse and the keys themselves. Whatever is decided (which page is in
 * front, who has them) is decided in `hands/browser/browsing.ts`; a window only shows it.
 */

import type { Browsing, BrowserView, Choices, HandedOver, Look, Pointed, SiteView } from '@sccode/hands';

import type { Session } from '../session.ts';
import type { HostArea, HostParts } from './kit.ts';

export type { ActView, BrowserView, Choices, FileView, HandedOver, PageView, Pointed, StepView } from '@sccode/hands';

/** Something the person does with the pages. */
export type BrowserDeed =
  /** An address, whole or as people type it, in a page of its own or in the one named; other words are looked for with `search`. */
  | { readonly what: 'open'; readonly address: string; readonly page?: number; readonly search?: string }
  | { readonly what: 'choose' | 'close' | 'back' | 'forward' | 'reload' | 'stop'; readonly page: number }
  /** Lays a page out as on a phone, or at its usual size again. */
  | { readonly what: 'phone'; readonly page: number; readonly on: boolean }
  /** Keeps the page in front there, or lets it follow the agent again. */
  | { readonly what: 'pin'; readonly on: boolean }
  /** Closes every page the agent and its members opened. */
  | { readonly what: 'close-agents' }
  | { readonly what: 'take' | 'give-back' }
  /** Answers what a page asks (a notice, a confirm, a prompt, whether it may be left). */
  | { readonly what: 'answer'; readonly page: number; readonly accept: boolean; readonly text?: string }
  /** The user name and password a site asks for by HTTP; neither is kept, written down or told to the model. */
  | { readonly what: 'sign-in'; readonly page: number; readonly user: string; readonly password: string }
  /** The files a page asks for, by their paths; none: it is given nothing. */
  | { readonly what: 'files'; readonly page: number; readonly paths: readonly string[] }
  /** Clears what the browser keeps for every session: sign-ins, what sites stored. Every page is closed; with `site`, that site's alone. */
  | { readonly what: 'clear'; readonly site?: string };

/** The person's own mouse and keys on a page. Places are in the page's own measure (`PageView.size`). */
export type BrowserInput =
  | { readonly what: 'mouse'; readonly type: 'move' | 'down' | 'up' | 'wheel'; readonly x: number; readonly y: number; readonly button?: 'left' | 'middle' | 'right'; readonly buttons?: number; readonly count?: number; readonly modifiers?: number; readonly dx?: number; readonly dy?: number }
  /** `commands`: what a shortcut means to an editor, which the browser does not work out by itself without a window (`selectAll`). */
  | { readonly what: 'key'; readonly type: 'down' | 'up'; readonly key: string; readonly code: string; readonly keyCode: number; readonly text?: string; readonly modifiers?: number; readonly repeat?: boolean; readonly commands?: readonly string[] }
  /** Text put in as one (what an input method made), or being composed. */
  | { readonly what: 'text' | 'compose' | 'paste'; readonly text: string }
  /** What is selected, for the clipboard; empty in a password's field. Cut, it is gone from the page. */
  | { readonly what: 'copy' | 'cut' }
  /** One of the choices of the select under the last press. */
  | { readonly what: 'option'; readonly option: number };

export type Requests =
  /** A session's pages as they stand. */
  | { readonly kind: 'browser'; readonly session: string }
  /** The sites that keep something in the browser, for every session. */
  | { readonly kind: 'browser-sites'; readonly session: string }
  /** A window (`view`, a name it gives itself) looks at the pages, with this much room; without `size`, no longer. */
  | { readonly kind: 'browser-watch'; readonly session: string; readonly view: string; readonly size?: Look }
  /** It has drawn a picture: the next one may come. */
  | { readonly kind: 'browser-drawn'; readonly session: string; readonly frame: number }
  | { readonly kind: 'browser-do'; readonly session: string; readonly deed: BrowserDeed }
  | { readonly kind: 'browser-input'; readonly session: string; readonly page: number; readonly input: BrowserInput }
  /** What is at a place of a page, for a person who points there; `take`: ready to go with their words. The page is not told, whoever is at work on it. */
  | { readonly kind: 'browser-point'; readonly session: string; readonly page: number; readonly x: number; readonly y: number; readonly take?: boolean };
export type Answers =
  | { readonly browser: BrowserView }
  | { readonly sites: readonly SiteView[] }
  /** `cursor`: how the pointer looks there; `choices`: a press on a select opens these, drawn by the window; `text`: what was copied. */
  | { readonly cursor?: string; readonly choices?: Choices; readonly text?: string }
  /** Neither: nothing is there, or the page went on meanwhile. */
  | { readonly pointed?: Pointed; readonly element?: HandedOver };
export type Notices =
  /** Something about the pages changed. A page's `icon` is `true` when it is the one told last. */
  | { readonly notice: 'browser'; readonly session: string; readonly browser: BrowserChange }
  /** The page in front as it looks now (JPEG in base64). Answered with `browser-drawn`. */
  | { readonly notice: 'browser-picture'; readonly session: string; readonly page: number; readonly frame: number; readonly jpeg: string };

export type BrowserChange = Omit<BrowserView, 'pages'> & { readonly pages: readonly (Omit<BrowserView['pages'][number], 'icon'> & { readonly icon?: string | true })[] };

export function browser(parts: HostParts): HostArea<Requests, Answers> {
  const heard = new WeakSet<Session>();
  /** The person's hands on a session's pages, one after another: a press on a select is looked at before what follows it. */
  const lines = new WeakMap<Browsing, Promise<unknown>>();
  /** A press that opened a select's choices is not the page's; neither is the letting go of it. */
  const swallowed = new WeakSet<Browsing>();

  const follow = (session: Session): Session => {
    if (heard.has(session)) return session;
    heard.add(session);
    /** The icons told already: a page's icon weighs more than all the rest, and it hardly ever changes. */
    let icons = new Map<number, string>();
    session.browser.on((event) => {
      const { id } = session;
      if (event.kind === 'picture') return parts.tell({ notice: 'browser-picture', session: id, page: event.page, frame: event.frame, jpeg: event.jpeg });
      const told = icons;
      icons = new Map(event.view.pages.flatMap((page) => (page.icon === undefined ? [] : [[page.page, page.icon]])));
      parts.tell({ notice: 'browser', session: id, browser: { ...event.view, pages: event.view.pages.map((page) => (page.icon !== undefined && told.get(page.page) === page.icon ? { ...page, icon: true } : page)) } });
    });
    return session;
  };
  /** Whose pages a request is about: a member's are its lead's. */
  const leadOf = (id: string): string => parts.leadOf(id)?.lead ?? id;
  const of = (id: string): Session => follow(parts.opened(leadOf(id)));

  const act = async (browsing: Browsing, deed: BrowserDeed): Promise<void> => {
    switch (deed.what) {
      case 'open':
        return browsing.visit(deed.address, deed.page, deed.search);
      case 'choose':
        return browsing.choose(deed.page);
      case 'close':
        return browsing.dismiss(deed.page);
      case 'back':
      case 'forward':
      case 'reload':
      case 'stop':
        return browsing.steer(deed.page, deed.what);
      case 'phone':
        return browsing.phone(deed.page, deed.on);
      case 'pin':
        return browsing.pin(deed.on);
      case 'close-agents':
        return browsing.dismissAgents();
      case 'take':
        return browsing.take();
      case 'give-back':
        // After what their hands did last.
        await lines.get(browsing);
        return browsing.giveBack();
      case 'answer':
        return browsing.page(deed.page)?.answer(deed.accept, deed.text);
      case 'sign-in':
        return browsing.page(deed.page)?.signIn(deed.user, deed.password);
      case 'files':
        return browsing.page(deed.page)?.give(deed.paths);
      case 'clear':
        return browsing.clear(deed.site);
    }
  };

  const input = async (browsing: Browsing, number: number, given: BrowserInput): Promise<Extract<Answers, { cursor?: string }>> => {
    // What is selected may be copied whoever is at work.
    if (given.what === 'copy') return { text: (await browsing.page(number)?.selected()) ?? '' };
    const page = browsing.inHand(number, !(given.what === 'mouse' && (given.type === 'move' || given.type === 'up')) && !(given.what === 'key' && given.type === 'up'));
    if (page === undefined) {
      // One an agent is at work on: a press or a key takes the pages over, and is itself not the page's.
      if ((given.what === 'mouse' && given.type === 'down') || (given.what === 'key' && given.type === 'down' && given.key !== 'Shift' && given.key !== 'Meta' && given.key !== 'Control' && given.key !== 'Alt') || given.what === 'text' || given.what === 'paste' || given.what === 'cut') {
        browsing.take();
        if (given.what === 'mouse') swallowed.add(browsing);
      }
      return {};
    }
    switch (given.what) {
      case 'mouse': {
        const { what: _what, ...event } = given;
        if (event.type === 'down') {
          swallowed.delete(browsing);
          const choices = event.button === 'left' ? await browsing.choices(number, event.x, event.y) : undefined;
          if (choices !== undefined) {
            swallowed.add(browsing);
            return { choices };
          }
        }
        if (event.type === 'up' && swallowed.delete(browsing)) return {};
        page.mouse(event);
        return {};
      }
      case 'key': {
        const { what: _what, ...event } = given;
        page.key(event);
        return {};
      }
      case 'text':
        page.insert(given.text);
        return {};
      case 'compose':
        page.compose(given.text);
        return {};
      case 'paste':
        await page.paste(given.text);
        return {};
      case 'cut':
        return { text: await page.cut() };
      case 'option':
        await page.choose(given.option);
        return {};
    }
  };

  return {
    kinds: ['browser', 'browser-sites', 'browser-watch', 'browser-drawn', 'browser-do', 'browser-input', 'browser-point'],
    async handle(request) {
      // What a window says of pages it no longer shows, its tab closed: a session is not opened again for that.
      if ((request.kind === 'browser-watch' && request.size === undefined) || request.kind === 'browser-drawn') {
        const lead = leadOf(request.session);
        const browsing = parts.sessions().find((session) => session.id === lead)?.browser;
        if (request.kind === 'browser-drawn') browsing?.drawn(request.frame);
        else browsing?.look(request.view, undefined);
        return {};
      }
      const { browser: browsing } = of(request.session);
      switch (request.kind) {
        case 'browser':
          return { browser: browsing.view() };
        case 'browser-sites':
          return { sites: await browsing.sites() };
        case 'browser-watch':
          browsing.look(request.view, request.size);
          return {};
        case 'browser-do':
          await act(browsing, request.deed);
          return {};
        case 'browser-point': {
          const { page, x, y, take } = request;
          if (take === true) {
            const element = await browsing.handOver(page, x, y);
            return element === undefined ? {} : { element };
          }
          const pointed = await browsing.pointed(page, x, y);
          return pointed === undefined ? {} : { pointed };
        }
        case 'browser-input': {
          const now = (lines.get(browsing) ?? Promise.resolve()).then(() => input(browsing, request.page, request.input));
          lines.set(browsing, now.catch(() => {}));
          const answer = await now;
          // How the pointer looks there, without keeping what follows waiting.
          if (request.input.what !== 'mouse' || request.input.type !== 'move') return answer;
          return { cursor: (await browsing.inHand(request.page, false)?.cursor(request.input.x, request.input.y)) ?? 'default' };
        }
      }
    },
    heard: (session) => void follow(session),
  };
}
