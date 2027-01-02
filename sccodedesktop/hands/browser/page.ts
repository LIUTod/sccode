/**
 * One page of the browser: where it is and how it is doing, read as text with what can be acted on numbered, clicked,
 * typed in, waited for; its picture as it changes; the person's own mouse and keys handed on. Frames are read and
 * acted on as part of it, whichever site they come from.
 *
 * Nothing here waits for ever: whatever may keep a page from answering (a dialog, a file asked for, a name and
 * password, a script that never ends, a server that never replies) is a state of the page, told as it is.
 */

import { readFileSync, statSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

import type { Cdp, Params } from './cdp.ts';
import type { Attached } from './chrome.ts';
import { asksForPerson, fromHere, type Signs } from './human.ts';
import type { Identity } from './identity.ts';
import { HOLDERS, strokeOf, type Stroke } from './keys.ts';
import { factsOf, local, seen, SOURCE, sourceOf, type Found, type HandedOver, type Pointed, type Source } from './pointing.ts';
import { plain, Problems } from './problems.ts';
import { resting } from './resting.ts';

const READER = readFileSync(new URL('./reader.js', import.meta.url), 'utf8');
const WORLD = 'sccode';

/** How large a page is laid out, whatever size it is shown at: the agent's page does not change with the person's window. */
export const VIEW = { width: 1280, height: 720 } as const;
/** The screen a page is told of, and the browser's window on it: never smaller than the page. */
export const SCREEN = { width: 1920, height: 1080 } as const;
/** The size a page is laid out in, and how many of the screen's points one of its own is drawn with. */
export interface Layout {
  readonly width: number;
  readonly height: number;
  readonly scale: number;
  /** As a phone or a tablet has it: a touch screen of this size, and the page's word on how wide it is laid out there (`viewport`) is heeded. */
  readonly phone?: true;
}

/** The longest wait for a page to load, and for a script in it to answer. */
export const LOAD_MS = 20_000;
const ANSWER_MS = 15_000;
/** What a page's `error` says when its process ended; why is known to the browser alone (`Chrome.complaint`). */
export const CRASHED = 'it crashed';
/** A page whose document is there but whose last pieces never come is read all the same, this long after. */
const PIECES_MS = 4000;
/**
 * What the scripts of a page ask for is most of what stands on many: a list, its prices. Each is waited for so long,
 * from its own site and from another (counting, advertising); all of them together `REST_MS` from when the document is
 * there or something was done on it. One that stays open for news is past its time at the next thing done.
 */
const OWN_MS = 5000;
const OTHERS_MS = 1500;
const REST_MS = 7000;
/** A page with next to nothing on it is about to go on to another, or to be written by its scripts: so long at most. */
const BARE_MS = 2500;
/** After a picture was taken, how long one at the page's own size is waited for before the moving ones are begun anew; and how often. */
const PUT_BACK_MS = 100;
const PUT_BACK_TRIES = 5;

export interface Dialog {
  readonly kind: 'alert' | 'confirm' | 'prompt' | 'beforeunload';
  readonly message: string;
  /** What a prompt begins with. */
  readonly value?: string;
}

/** What a number stands for on the page. */
export interface About {
  readonly role: string;
  readonly name: string;
  /** A password's field. */
  readonly secret: boolean;
  readonly editable: boolean;
  /** It is a part of a check that a person is there (`human.ts`). */
  readonly check: boolean;
}
interface Size {
  readonly width: number;
  readonly height: number;
}
export interface Box {
  readonly x: number;
  readonly y: number;
  readonly width: number;
  readonly height: number;
}
/** The middle of a thing's part in view, and all of it. */
export interface Standing {
  readonly x: number;
  readonly y: number;
  readonly box: Box;
}
export type Located = About & { readonly box?: Box; readonly x?: number; readonly y?: number; readonly hidden?: true; readonly covered?: string };

export interface Choices {
  readonly box: Box;
  readonly options: readonly { readonly text: string; readonly chosen: boolean; readonly off: boolean }[];
}

/** Where something that scrolls stands: what of it is in view, and how large the whole is. */
export interface Scrolled {
  readonly top: number;
  readonly left: number;
  readonly high: number;
  readonly wide: number;
  readonly height: number;
  readonly width: number;
}

/** A file fetched as a page would fetch it: what the server said of it. */
export interface Fetched {
  readonly status: number;
  readonly type: string;
  /** The name it is to be kept under, as the server or the address gives it. */
  readonly name: string;
  readonly bytes: number;
}

/** What a page tells whoever keeps it. */
export interface Keeper {
  /** Something shown of it changed: its address, title, state, a dialog. */
  changed(page: Page): void;
  /** An address was opened in it or in a frame of it; `registry`: the domain it is registered under, as the browser says, when it has one. */
  visited(url: string, registry: string): void;
  /** Whether a file of this computer may be read as a page (the lock's own rule). */
  readable(path: string): boolean;
  /** A dialog opened on it: whether it stays for someone to answer; if not, it is closed at once. */
  asks(page: Page, dialog: Dialog): boolean;
  /** Its dialog is closed, and the page goes on with what waited behind it. */
  goesOn(page: Page): void;
  /** A frame of its picture; `drawn` lets the next one come. */
  picture(page: Page, jpeg: string, drawn: () => void): void;
  /** It is at rest: it need not be in front of the browser, where it would run all the same. */
  rests(page: Page): void;
  /** It had been let go of, and is there again. */
  cameBack(page: Page): void;
  /** What the browser says of a request that came to nothing, as it is to be told: its pages may go by a way of their own. */
  meant(url: string, error: string): string;
  /** The same of an address that was opened, looked into. */
  whyNot(url: string, error: string): Promise<string>;
  /** Another page's dialog is open, which may keep this one from answering too (pages of one site share a process). */
  blockedBy(page: Page): Page | undefined;
}

/** The longest side of a picture of a part of a page, and up to how many points it is kept without loss, in the picture's own. */
const PART_POINTS = 1600;
/** The most points a side of a picture may have: the strictest of the model services says 6000 × 6000, the next 8000 × 8000, and refuses larger ones. */
const MOST_POINTS = 6000;
const PNG_POINTS = 500_000;

/** In how many moves the pointer goes from one place to another while it drags. */
const DRAG_STEPS = 14;

/** How a file of this computer stands, without reading it: another state of it says another thing. Empty: it is not there. */
function stateOf(path: string): string {
  try {
    const { mtimeMs, size, ino } = statSync(path);
    return [mtimeMs, size, ino].join(' ');
  } catch {
    return '';
  }
}

/** Asked, and nothing came for so long (ms). */
class Unanswered extends Error {
  constructor(ms: number) {
    super(`the page did not answer within ${String(Math.round(ms / 1000))} s`);
  }
}
/** A page that cannot answer now: a dialog is open. */
export class Blocked extends Error {}
/** What was asked of a page was lost when it went on to another. */
class Onward extends Error {}

type Way = 'opened' | 'loading' | 'dialog' | 'gone';
/** A request of the page, as far as it is looked at. */
interface Asked {
  readonly requestId: string;
  readonly request: { readonly url: string };
  readonly type?: string;
}

export class Page {
  readonly number: number;
  readonly target: string;
  readonly #session: string;
  readonly #identity: Identity;
  readonly #cdp: Cdp;
  readonly #keeper: Keeper;

  url = 'about:blank';
  title = '';
  /** Its favicon, as a data address; none until there is one. */
  icon: string | undefined;
  back = false;
  forward = false;
  /** Why it could not be shown, when it could not. */
  error: string | undefined;
  /** It asks for a user name and password (HTTP authentication): the address that does. */
  auth: string | undefined;
  dialog: Dialog | undefined;
  /** It asks for a file, or several: the field that does. */
  chooser: { readonly several: boolean; readonly node: number; readonly session: string } | undefined;
  /** It has shown something at least once. */
  shown = false;
  gone = false;
  /** Which of its documents, one after another, stands here now. */
  document = 0;
  /** What went wrong on it since that document was loaded. */
  readonly problems = new Problems((url, why) => this.#keeper.meant(url, why));
  layout: Layout = { ...VIEW, scale: 1 };
  /** How much smaller it is shown than it is laid out, on a phone's screen: 1 unless it is wider than that. */
  #zoom = 1;
  /**
   * Files of this computer it was loaded from are others now, and it stays as it is: something was put in on it, or its
   * own file is not there any more (`follow`).
   */
  behind: 'entered' | 'gone' | undefined;

  #loading = false;
  #ready = 0;
  /** What its scripts asked for that has not come yet: since when, whether of its own site, and whether a wait ended without it. */
  readonly #coming = new Map<string, { readonly at: number; readonly own: boolean; late?: boolean }>();
  /** The domain it is registered under, as the browser says; none for a file or an address in numbers. */
  #registry = '';
  /** When it said it goes on to another address. */
  #onward: number | undefined;
  /** The document that was waited for though next to nothing stood on it. */
  #bare = -1;
  /** The reader's world in each frame, by the frame's id: which session to speak to, and the world's number there. */
  readonly #worlds = new Map<string, { readonly session: string; readonly context: number }>();
  /** The page's own world in its main frame, for the agent's scripts. */
  #own: number | undefined;
  /** Sessions of the frames other sites made, by frame. */
  readonly #sessions = new Map<string, string>();
  readonly #frames = new Set<string>();
  /** Which frame the numbers given out belong to, in the order they were given; and in which frame each frame stands. */
  #numbers = 0;
  #given: { readonly to: number; readonly frame: string }[] = [];
  readonly #within = new Map<string, { readonly frame: string; readonly at: number }>();
  /** The last reading's numbers, by what they stand for: a page that is loaded again gives them to the same things (`reader.js`). */
  #had: { readonly url: string; readonly names: Readonly<Record<string, string>>; readonly context: number | undefined } | undefined;
  /** The worlds that left a question unanswered, and since when: they may answer again. */
  readonly #silent = new WeakMap<object, number>();
  readonly #wakes = new Set<() => void>();
  #cast: string | undefined;
  #size: { readonly width: number; readonly height: number; readonly quality: number } | undefined;
  /** Not said yet: a page that comes is in front of the browser until it is. */
  #awake: boolean | undefined;
  /** Its process has taken what was asked of it as it was made. */
  #took = false;
  /** Its first load is over. */
  #came = false;
  /** Let go of (`letGo`): its place in the history, and whether the blank page that stands for it has come. */
  #away: { readonly entryId: number; blank: boolean } | undefined;
  /** Until the next document comes, a blank page is what is drawn. */
  #blankUntil: number | undefined;
  /** It is about to be: what it says of leaving is heeded. */
  #leaving = false;
  /** On its way back. */
  #returning: Promise<void> | undefined;
  /** Local files are guarded one by one: from the first one opened on. */
  #guarded = false;
  /** The last local file it asked for and did not get. */
  #refused: string | undefined;
  /** The local files its document asked for, its own first, each as it stood when it first did; `#filesNext`: of one on its way. */
  #files = new Map<string, string>();
  #filesNext: Map<string, string> | undefined;
  /** A user name and password the person gave, for one asking. */
  #credentials: { readonly user: string; readonly password: string } | undefined;

  constructor(number: number, at: Attached, cdp: Cdp, keeper: Keeper, guarded = false) {
    this.number = number;
    this.target = at.target;
    this.#session = at.session;
    this.#identity = at.identity;
    this.#cdp = cdp;
    this.#keeper = keeper;
    this.#guarded = guarded;
    this.#frames.add(at.target);
    cdp.hear(at.session, (method, params) => this.#heard(at.session, method, params));
    // All sent at once and none waited for: a page held still answers some of it only after it is let go.
    this.#prepare(at.session);
    // Of what is asked for only the site, the kind and the end are looked at (`#asks`).
    this.#tell('Network.enable', { maxTotalBufferSize: 0, maxResourceBufferSize: 0, maxPostDataSize: 0 });
    this.#lay();
    const took = (): void => {
      this.#took = true;
      this.#wake();
    };
    cdp.send('Runtime.runIfWaitingForDebugger', {}, at.session).then(took, took);
  }

  get guarded(): boolean {
    return this.#guarded;
  }
  get loading(): boolean {
    return this.#loading;
  }
  /** Something its scripts asked its own site for was waited for in vain just now, and is still on its way. */
  get late(): boolean {
    return [...this.#coming.values()].some((one) => one.late === true);
  }
  /** Whether a frame is this page's. */
  has(frame: string): boolean {
    return this.#frames.has(frame);
  }

  #prepare(session: string): void {
    this.#tell('Emulation.setUserAgentOverride', { ...this.#identity }, session);
    this.#tell('Page.enable', {}, session);
    this.#tell('Runtime.enable', {}, session);
    this.#tell('Log.enable', {}, session);
    this.#tell('Page.addScriptToEvaluateOnNewDocument', { source: READER, worldName: WORLD, runImmediately: true }, session);
    this.#tell('Page.setInterceptFileChooserDialog', { enabled: true }, session);
    this.#tell('Target.setAutoAttach', { autoAttach: true, waitForDebuggerOnStart: true, flatten: true, filter: [{ type: 'iframe' }, { type: 'worker' }, { exclude: true }] }, session);
    if (this.#guarded) this.#guard(session);
    if (this.layout.phone === true) this.#touch(session);
  }

  #tell(method: string, params: Params = {}, session: string = this.#session): void {
    this.#cdp.tell(method, params, session);
  }

  // ---------- what the browser says of it

  #heard(session: string, method: string, params: Params): void {
    const main = params['frameId'] === this.target;
    // What the blank page in its place says is not the page's.
    if (this.#away !== undefined && !/^(?:Target\.|Runtime\.executionContexts?(?:Cleared|Destroyed)$|Page\.(?:frameDetached|javascriptDialog))/.test(method)) {
      if (!main || method !== 'Page.frameStoppedLoading') return;
      this.#away.blank = true;
      return this.#wake();
    }
    switch (method) {
      case 'Page.frameStartedLoading':
        if (main) {
          this.problems.starts();
          this.#loading = true;
          this.#ready = 0;
          this.#wake(true);
        }
        return;
      case 'Page.frameStoppedLoading':
        if (main) {
          this.#loading = false;
          if (!this.#came) {
            this.#came = true;
            if (this.#awake === true) this.#tell('Emulation.setFocusEmulationEnabled', { enabled: true });
          }
          // What stands there now, once: the browser does not always tell of a page that comes and then keeps still.
          this.redraw();
          this.#wake(true);
          void this.#look();
        }
        return;
      case 'Page.domContentEventFired':
        if (session === this.#session) {
          this.#ready = performance.now();
          this.#castAgain();
          this.#wake();
        }
        return;
      case 'Page.frameNavigated': {
        const { frame, type } = params as { frame: { id: string; loaderId: string; url: string; urlFragment?: string; unreachableUrl?: string; domainAndRegistry?: string }; type?: string };
        this.#frames.add(frame.id);
        this.#visited(frame);
        if (frame.id !== this.target) {
          if (frame.unreachableUrl !== undefined) this.problems.lost(frame.unreachableUrl, 'the frame could not be reached');
          return;
        }
        this.document += 1;
        this.#coming.clear();
        this.#registry = frame.domainAndRegistry ?? '';
        this.#onward = undefined;
        this.problems.came(type === 'BackForwardCacheRestore', frame.loaderId);
        this.#given = [];
        this.#within.clear();
        this.chooser = undefined;
        this.icon = undefined;
        this.behind = undefined;
        this.#files = this.#filesNext ?? new Map();
        this.#filesNext = undefined;
        // A picture of the page before it was being taken: it never comes, and what stands here now is left as large as that was drawn.
        if (this.#taking !== undefined) {
          this.#lay();
          this.#taking();
        }
        this.#castAgain();
        if (frame.unreachableUrl !== undefined) this.url = frame.unreachableUrl;
        else {
          this.url = `${frame.url}${frame.urlFragment ?? ''}`;
          this.error = undefined;
          this.auth = undefined;
          if (frame.url !== 'about:blank') this.shown = true;
        }
        if (frame.unreachableUrl !== undefined) this.error ??= this.#refused === frame.unreachableUrl ? 'sccode does not open this file' : 'it could not be reached';
        this.title = '';
        this.#wake(true);
        // Kept whole by the browser, it is there at once: no load ends, after which it would be asked its title.
        if (type === 'BackForwardCacheRestore') void this.#look();
        return;
      }
      case 'Page.frameScheduledNavigation':
        if (main) this.#onward = performance.now() + (params as { delay: number }).delay * 1000;
        return;
      case 'Page.frameClearedScheduledNavigation':
        if (main) this.#onward = undefined;
        return;
      case 'Network.requestWillBeSent':
        return this.#asks(params as unknown as Asked);
      case 'Network.responseReceived':
        // Open for news from here on: nothing more is waited for.
        if ((params as { response: { mimeType: string } }).response.mimeType === 'text/event-stream') this.#got(params);
        return;
      case 'Network.loadingFinished':
      case 'Network.loadingFailed':
        return this.#got(params);
      case 'Page.navigatedWithinDocument':
        if (main) {
          this.url = (params as { url: string }).url;
          this.#wake(true);
          void this.#look();
        }
        return;
      case 'Page.frameAttached':
        this.#frames.add((params as { frameId: string }).frameId);
        return;
      case 'Page.frameDetached': {
        const { frameId, reason } = params as { frameId: string; reason: string };
        if (reason === 'swap') return;
        this.#frames.delete(frameId);
        this.#worlds.delete(frameId);
        return;
      }
      case 'Runtime.consoleAPICalled':
      case 'Runtime.exceptionThrown':
      case 'Runtime.exceptionRevoked':
      case 'Log.entryAdded':
        return this.problems.heard(session, method, params);
      case 'Runtime.executionContextCreated': {
        const { context } = params as { context: { id: number; name: string; auxData?: { frameId?: string; isDefault?: boolean } } };
        const frame = context.auxData?.frameId;
        if (frame === undefined) return;
        if (context.name === WORLD) this.#worlds.set(frame, { session, context: context.id });
        else if (context.auxData?.isDefault === true && frame === this.target) this.#own = context.id;
        this.#wake();
        return;
      }
      case 'Runtime.executionContextsCleared':
        for (const [frame, world] of this.#worlds) if (world.session === session) this.#worlds.delete(frame);
        if (session === this.#session) this.#own = undefined;
        return;
      case 'Runtime.executionContextDestroyed': {
        const { executionContextId } = params as { executionContextId: number };
        for (const [frame, world] of this.#worlds) if (world.session === session && world.context === executionContextId) this.#worlds.delete(frame);
        if (session === this.#session && this.#own === executionContextId) this.#own = undefined;
        return;
      }
      case 'Page.javascriptDialogOpening': {
        const { type, message, defaultPrompt } = params as { type: Dialog['kind']; message: string; defaultPrompt?: string };
        // It asks not to be left: it stays.
        if (this.#leaving && type === 'beforeunload') {
          this.#leaving = false;
          this.#away = undefined;
          return this.#tell('Page.handleJavaScriptDialog', { accept: false });
        }
        const dialog: Dialog = { kind: type, message, ...(type === 'prompt' ? { value: defaultPrompt ?? '' } : {}) };
        if (!this.#keeper.asks(this, dialog)) return this.#tell('Page.handleJavaScriptDialog', { accept: true });
        this.dialog = dialog;
        this.#wake(true);
        return;
      }
      case 'Page.javascriptDialogClosed':
        this.dialog = undefined;
        this.#wake(true);
        this.#keeper.goesOn(this);
        return;
      case 'Page.fileChooserOpened': {
        const { mode, backendNodeId } = params as { mode: string; backendNodeId?: number };
        if (backendNodeId !== undefined) this.chooser = { several: mode === 'selectMultiple', node: backendNodeId, session };
        this.#wake(true);
        return;
      }
      case 'Page.screencastFrame': {
        const { data, sessionId, metadata } = params as { data: string; sessionId: number; metadata: { deviceWidth: number; pageScaleFactor: number } };
        const cast = this.#cast;
        // Not the blank page it comes back from.
        if (this.#blankUntil === this.document) return this.#tell('Page.screencastFrameAck', { sessionId });
        // Drawn larger for a picture being taken (`#take`): not a change of the page's. One at its own size comes once it is put back.
        if (this.#taking !== undefined && metadata.deviceWidth !== this.layout.width) return this.#tell('Page.screencastFrameAck', { sessionId });
        if (this.#taking === undefined && metadata.deviceWidth === this.layout.width) clearTimeout(this.#putBack);
        if (this.#taking === undefined && this.layout.phone === true && metadata.pageScaleFactor !== this.#zoom) {
          // Nearer by two quick presses, as phones go to what is pressed: put back, as places on it are measured from its edge in view.
          if (metadata.pageScaleFactor > this.#zoom) this.#tell('Emulation.setPageScaleFactor', { pageScaleFactor: 0.1 });
          this.#zoom = metadata.pageScaleFactor;
          this.#keeper.changed(this);
        }
        this.#keeper.picture(this, data, () => cast === this.#cast && this.#tell('Page.screencastFrameAck', { sessionId }));
        return;
      }
      case 'Input.dragIntercepted':
        this.#dragged = params['data'];
        return;
      case 'Inspector.targetCrashed':
        this.error = CRASHED;
        this.#loading = false;
        this.#worlds.clear();
        this.#wake(true);
        return;
      case 'Target.attachedToTarget': {
        const { sessionId, targetInfo } = params as { sessionId: string; targetInfo: { targetId: string; type: string } };
        // A worker: once it is spoken to, what goes wrong in it is told with the page's own.
        if (targetInfo.type === 'worker') {
          this.#tell('Runtime.enable', {}, sessionId);
          return this.#tell('Runtime.runIfWaitingForDebugger', {}, sessionId);
        }
        // A frame of another site: it runs apart, and is spoken to in a session of its own.
        this.#sessions.set(sessionId, targetInfo.targetId);
        this.#frames.add(targetInfo.targetId);
        this.#cdp.hear(sessionId, (said, given) => this.#heard(sessionId, said, given));
        this.#prepare(sessionId);
        this.#tell('Runtime.runIfWaitingForDebugger', {}, sessionId);
        return;
      }
      case 'Target.detachedFromTarget': {
        const { sessionId } = params as { sessionId: string };
        this.#cdp.drop(sessionId);
        this.#sessions.delete(sessionId);
        for (const [frame, world] of this.#worlds) if (world.session === sessionId) this.#worlds.delete(frame);
        return;
      }
      case 'Fetch.requestPaused': {
        const { requestId, request, frameId, resourceType } = params as { requestId: string; request: { url: string; method: string }; frameId: string; resourceType: string };
        if (this.#asking === 'reload' && frameId === this.target) {
          this.#asking = request.method === 'POST' ? 'form' : 'address';
          this.#wake();
          if (this.#asking === 'form') return this.#tell('Fetch.failRequest', { requestId, errorReason: 'Aborted' }, session);
        }
        if (request.url.startsWith('file:')) {
          if (!this.#mayRead(request.url)) {
            this.#refused = request.url;
            return this.#tell('Fetch.failRequest', { requestId, errorReason: 'AccessDenied' }, session);
          }
          const path = fileURLToPath(new URL(request.url));
          const state = stateOf(path);
          if (resourceType === 'Document' && frameId === this.target) this.#filesNext = new Map([[path, state]]);
          // That the next document has come may be told after the first files it asks for.
          else for (const files of [this.#files, this.#filesNext]) if (files !== undefined && !files.has(path)) files.set(path, state);
        }
        this.#tell('Fetch.continueRequest', { requestId }, session);
        return;
      }
      case 'Fetch.authRequired': {
        // Given once: a wrong one is asked for again as any page that asks.
        const given = this.#credentials;
        this.#credentials = undefined;
        this.#tell('Fetch.continueWithAuth', { requestId: params['requestId'], authChallengeResponse: given === undefined ? { response: 'CancelAuth' } : { response: 'ProvideCredentials', username: given.user, password: given.password } }, session);
        return;
      }
      default:
    }
  }

  #asks({ requestId, request, type }: Asked): void {
    if (type !== 'XHR' && type !== 'Fetch' && type !== 'Script') return;
    const host = (address: string): string => (URL.canParse(address) ? new URL(address).hostname : '');
    const its = host(request.url);
    this.#coming.set(requestId, { at: performance.now(), own: its === host(this.url) || (this.#registry !== '' && `.${its}`.endsWith(`.${this.#registry}`)) });
  }
  #got(params: Params): void {
    if (this.#coming.delete(String(params['requestId']))) this.#wake();
  }
  /** How long what is on its way is still waited for, in ms; 0 when nothing is. */
  #due(): number {
    const now = performance.now();
    return [...this.#coming.values()].reduce((most, { at, own }) => Math.max(most, at + (own ? OWN_MS : OTHERS_MS) - now), 0);
  }

  #mayRead(url: string): boolean {
    try {
      return this.#keeper.readable(fileURLToPath(new URL(url)));
    } catch {
      return false;
    }
  }

  /** Whoever waits on this page looks again; `seen`: the person's window shows it too. */
  #wake(seen = false): void {
    for (const wake of [...this.#wakes]) wake();
    if (seen) this.#keeper.changed(this);
  }

  /** Where it is, as the page itself or its history says: a page that comes while the browser is busy is now and then not told of. */
  #at(url: string, title: string): void {
    if (url === this.url && title === this.title) return;
    this.url = url;
    this.title = title;
    if (url !== 'about:blank') this.shown = true;
    this.#keeper.changed(this);
  }

  /** The beginning of the address (`https://a.example`) last written down as visited, of the page itself. */
  #origin = '';
  #visited(frame: { readonly id: string; readonly url: string; readonly domainAndRegistry?: string }): void {
    if (!/^https?:/.test(frame.url)) return;
    if (frame.id === this.target) this.#origin = new URL(frame.url).origin;
    this.#keeper.visited(frame.url, frame.domainAndRegistry ?? '');
  }
  /** A page the browser did not tell of is written down all the same: what it keeps could not be found or cleared otherwise. */
  async #visitedHere(url: string): Promise<void> {
    if (!/^https?:/.test(url) || new URL(url).origin === this.#origin) return;
    try {
      const { frameTree } = (await this.#reply(this.#cdp.send('Page.getFrameTree', {}, this.#session), ANSWER_MS)) as { frameTree: { frame: { id: string; url: string; domainAndRegistry?: string } } };
      this.#visited(frameTree.frame);
    } catch {
      // Closed or stopped meanwhile: it is asked again when the page is next read.
    }
  }

  /** Its title changed (told by the browser). */
  named(title: string): void {
    if (title === this.title || this.error !== undefined || this.#away !== undefined || this.#returning !== undefined) return;
    this.title = title;
    this.#keeper.changed(this);
  }

  /** The page is closed: everything waiting on it ends. */
  ended(): void {
    this.gone = true;
    this.#loading = false;
    resting.over(this);
    for (const session of this.#sessions.keys()) this.#cdp.drop(session);
    this.#wake();
  }

  /** Something on it changed: its name may have, which the browser does not tell of by itself. */
  again(): void {
    if (!this.#loading && !this.gone && this.#away === undefined) void this.#look();
  }
  /** After a load: whether there is a page before or after this one, and its icon. */
  async #look(): Promise<void> {
    try {
      const { currentIndex, entries } = (await this.#cdp.send('Page.getNavigationHistory', {}, this.#session)) as { currentIndex: number; entries: { url: string; title: string }[] };
      const here = entries[currentIndex];
      if (this.error === undefined && here !== undefined) {
        this.#at(here.url, here.title === '' ? this.title : here.title);
        await this.#visitedHere(here.url);
      }
      // Every page begins blank: that is nothing to go back to.
      this.back = currentIndex > (entries[0]?.url === 'about:blank' ? 1 : 0);
      // The blank one it once came back from is nothing to go forward to.
      this.forward = entries.slice(currentIndex + 1).some((one) => one.url !== 'about:blank');
      this.#keeper.changed(this);
      if (this.icon !== undefined || this.error !== undefined || this.#loading) return;
      const at = String(await this.#ask(this.target, 'sccode.icon()', 2000));
      if (at === '') return;
      this.icon = at.startsWith('data:') ? (at.length < 100_000 ? at : undefined) : await this.#picture(at);
      if (this.icon !== undefined) this.#keeper.changed(this);
    } catch {
      // A page that went on meanwhile is looked at again when it has loaded.
    }
  }

  /** A small picture from the web as a data address, fetched by the browser as the page would. */
  async #picture(url: string): Promise<string | undefined> {
    const { resource } = (await this.#cdp.send('Network.loadNetworkResource', { frameId: this.target, url, options: { disableCache: false, includeCredentials: false } }, this.#session)) as { resource: { success: boolean; httpStatusCode?: number; stream?: string; headers?: Record<string, string> } };
    if (resource.stream === undefined) return undefined;
    const pieces: Buffer[] = [];
    let size = 0;
    for (let eof = false; !eof && size < 100_000; ) {
      const read = (await this.#cdp.send('IO.read', { handle: resource.stream }, this.#session)) as { data: string; eof: boolean; base64Encoded?: boolean };
      const piece = Buffer.from(read.data, read.base64Encoded === true ? 'base64' : 'utf8');
      pieces.push(piece);
      size += piece.length;
      eof = read.eof;
    }
    this.#tell('IO.close', { handle: resource.stream });
    const type = Object.entries(resource.headers ?? {}).find(([name]) => name.toLowerCase() === 'content-type')?.[1]?.split(';')[0]?.trim() ?? '';
    if (!resource.success || (resource.httpStatusCode ?? 200) >= 400 || !type.startsWith('image/') || size === 0 || size >= 100_000) return undefined;
    return `data:${type};base64,${Buffer.concat(pieces).toString('base64')}`;
  }

  // ---------- waiting

  /** Waits until `holds`, looked at each time something happens on the page; false when `ms` pass first. */
  until(holds: () => boolean, ms: number): Promise<boolean> {
    if (holds()) return Promise.resolve(true);
    if (ms <= 0) return Promise.resolve(false);
    return new Promise((done) => {
      const end = (came: boolean): void => {
        clearTimeout(timer);
        this.#wakes.delete(look);
        done(came);
      };
      const look = (): void => void (holds() && end(true));
      const timer = setTimeout(() => end(holds()), ms);
      this.#wakes.add(look);
    });
  }

  /** What was sent to the page, with an end in any case: its answer, a dialog in the way, the page gone, or `ms`. */
  async #reply<T>(sent: Promise<T>, ms: number): Promise<T> {
    let answer: { readonly value: T } | { readonly error: Error } | undefined;
    sent.then(
      (value) => {
        answer = { value };
        this.#wake();
      },
      (error: unknown) => {
        answer = { error: error instanceof Error ? error : new Error(String(error)) };
        this.#wake();
      },
    );
    // A page that crashes meanwhile never answers.
    const stood = this.error !== CRASHED;
    const crashed = (): boolean => stood && this.error === CRASHED;
    const over = (): boolean => answer !== undefined || this.dialog !== undefined || this.gone || crashed();
    if (!(await this.until(over, Math.min(1500, ms))) && this.#keeper.blockedBy(this) === undefined) await this.until(over, ms - 1500);
    if (answer !== undefined) {
      if ('error' in answer) throw answer.error;
      return answer.value;
    }
    if (this.gone) throw new Error('the page is gone');
    if (crashed()) throw new Error(CRASHED);
    const other = this.#keeper.blockedBy(this);
    if (this.dialog !== undefined || other !== undefined) throw new Blocked(other === undefined ? 'a dialog is open on it' : `a dialog is open on page ${String(other.number)}, and this page waits for it too`);
    throw new Unanswered(ms);
  }

  /**
   * Runs something in the reader's world of a frame. One that left a question unanswered is not asked for the small
   * things (those with less time than `ANSWER_MS`) until it answers again, and for the others the time counts from that
   * first question on: a page whose script never ends is waited for once, not by each question anew.
   */
  async #ask(frame: string, expression: string, ms = ANSWER_MS, byValue = true): Promise<unknown> {
    for (let attempt = 0; ; attempt += 1) {
      if (!(await this.until(() => this.#worlds.has(frame) || this.dialog !== undefined || this.gone, 3000)) || !this.#worlds.has(frame)) {
        if (this.dialog !== undefined) throw new Blocked('a dialog is open on it');
        throw new Error(this.gone ? 'the page is gone' : 'the page has nothing to read yet');
      }
      const world = this.#worlds.get(frame)!;
      const { session, context } = world;
      const from = performance.now();
      const since = this.#silent.get(world);
      if (since !== undefined && ms < ANSWER_MS) throw new Unanswered(from - since);
      const sent = this.#cdp.send('Runtime.evaluate', { expression, contextId: context, returnByValue: byValue, awaitPromise: true, silent: true }, session);
      try {
        const answer = (await this.#reply(sent, since === undefined ? ms : Math.max(1000, since + ANSWER_MS - from))) as { result?: { value?: unknown; objectId?: string }; exceptionDetails?: { text?: string; exception?: { description?: string } } };
        this.#silent.delete(world);
        if (answer.exceptionDetails !== undefined) throw new Error(answer.exceptionDetails.exception?.description ?? answer.exceptionDetails.text ?? 'the script threw');
        return byValue ? answer.result?.value : answer.result?.objectId;
      } catch (error) {
        if (error instanceof Unanswered) {
          if (since !== undefined) throw new Unanswered(performance.now() - since);
          this.#silent.set(world, from);
          const answers = (): void => void this.#silent.delete(world);
          sent.then(answers, answers);
        }
        // The page went on to another while it was asked: asked again there, once or twice.
        if (attempt < 2 && error instanceof Error && /context|navigated|Inspected target/i.test(error.message) && !(error instanceof Blocked)) {
          if (this.#worlds.get(frame)?.context === context) this.#worlds.delete(frame);
          continue;
        }
        throw error;
      }
    }
  }

  /**
   * Waits for the page to come to rest after something was done on it: a load it began ends, what its scripts asked for
   * is there, a page it goes on to is there in its place, and its content has not changed for a moment. A page whose
   * document is there but which goes on loading, or asking, is taken as it is after a while.
   */
  async settle(ms: number = LOAD_MS): Promise<Way> {
    const end = performance.now() + ms;
    const stopped = (): boolean => this.dialog !== undefined || this.gone;
    const loaded = (): boolean => !this.#loading || (this.#ready > 0 && performance.now() - this.#ready >= PIECES_MS);
    const moved = (): boolean => stopped() || !loaded();
    // What was done may begin a load a moment later.
    await this.until(() => this.#loading || stopped(), 120);
    let of: number | undefined;
    let rest = end;
    for (;;) {
      if (!loaded()) {
        await this.until(() => !this.#loading || this.#ready > 0 || stopped(), end - performance.now());
        // The document is there: its last pieces are waited for a while.
        if (this.#loading && !stopped() && this.#ready > 0) await this.until(() => !this.#loading || stopped(), Math.min(PIECES_MS, end - performance.now()));
      }
      if (this.gone) return 'gone';
      if (this.dialog !== undefined) return 'dialog';
      if (!loaded() || performance.now() >= end) return this.#rests();
      if (of !== this.document) {
        of = this.document;
        rest = Math.min(end, performance.now() + REST_MS);
      }
      const left = (): number => rest - performance.now();
      await this.until(() => moved() || this.#due() <= 0, Math.min(this.#due(), left()));
      if (moved()) continue;
      await this.#ask(this.target, `sccode.quiet(150, ${String(Math.max(150, Math.min(1500, end - performance.now())))})`, 3000).catch(() => undefined);
      if (moved() || (this.#due() > 0 && left() > 0)) continue;
      // It said it goes on to another page, soon: that one is the page meant.
      const on = this.#onward === undefined ? 0 : this.#onward + 500 - performance.now();
      if (on > 0 && on < left() && (await this.until(moved, on))) continue;
      if (this.#bare !== this.document && left() > 0 && this.error === undefined) {
        this.#bare = this.document;
        if (await this.#filled(moved, Math.min(BARE_MS, left()))) continue;
      }
      return this.#rests();
    }
  }
  /** Where a wait ends: what is still on its way is marked, once: what never ends is not told of each time. */
  #rests(): Way {
    for (const one of this.#coming.values()) one.late = one.own && one.late === undefined;
    return this.#loading || this.late ? 'loading' : 'opened';
  }
  /** Next to nothing stands on it: whether something came, or it went on to another page, within `ms`. */
  async #filled(moved: () => boolean, ms: number): Promise<boolean> {
    const end = performance.now() + ms;
    const bare = async (): Promise<boolean> => (await this.#ask(this.target, 'sccode.bare()', 3000).catch(() => false)) === true;
    if (!(await bare())) return false;
    for (let left = ms; left > 0; left = end - performance.now()) {
      await Promise.race([this.changes(left).catch(() => this.until(moved, left)), this.until(moved, left)]);
      if (moved() || !(await bare())) return true;
    }
    return false;
  }

  // ---------- going somewhere

  /**
   * Goes to an address. How it began: on its way (`settle` waits for it), a download instead of a page, or why the
   * page could not be reached.
   */
  async go(url: string, ms: number = LOAD_MS): Promise<{ readonly began: true } | { readonly download: true } | { readonly why: string }> {
    await this.here();
    // The browser goes on by itself, whether or not the page's process has answered: on a busy computer the scripts of
    // the next document would run before it is listened to, and one that asks something at once would keep all that is
    // told of it back until it is answered.
    await this.until(() => this.#took || this.gone || this.error === CRASHED, ANSWER_MS);
    if (url.startsWith('file:') && !this.#guarded) {
      this.#guarded = true;
      this.#guard(this.#session);
    }
    this.error = undefined;
    this.auth = undefined;
    let went: { readonly errorText?: string; readonly isDownload?: boolean };
    try {
      went = (await this.#reply(this.#cdp.send('Page.navigate', { url }, this.#session), ms)) as typeof went;
    } catch (error) {
      // A dialog of the page before it (it asks not to be left) is a state of the page, not a failure.
      if (error instanceof Blocked) return { began: true };
      if (this.gone) return { why: 'the page is gone' };
      if (this.error !== undefined) return { why: this.error };
      this.#tell('Page.stopLoading');
      this.error = `it did not answer within ${String(Math.round(ms / 1000))} s`;
      this.#wake(true);
      return { why: this.error };
    }
    if (went.isDownload === true) return { download: true };
    if (went.errorText === undefined || went.errorText === 'net::ERR_ABORTED') return { began: true };
    if (/INVALID_AUTH_CREDENTIALS/.test(went.errorText)) {
      this.auth = url;
      this.error = 'it asks for a user name and password (HTTP authentication)';
    } else this.error = await this.#keeper.whyNot(url, went.errorText);
    this.url = url;
    await this.until(() => !this.#loading, 1000);
    this.#loading = false;
    this.#wake(true);
    return { why: this.error };
  }

  /** Every local file the page asks for is looked at first: the page itself, its frames and pictures, where a link leads. */
  #guard(session: string): void {
    this.#tell('Fetch.enable', { patterns: [{ urlPattern: 'file://*' }] }, session);
  }

  /** Opens the address that asked for a user name and password, with the person's. The browser keeps them until it ends. */
  async signIn(user: string, password: string): Promise<void> {
    const url = this.auth;
    if (url === undefined) return;
    this.#credentials = { user, password };
    await this.#cdp.send('Fetch.enable', { handleAuthRequests: true, patterns: [{ urlPattern: `${new URL(url).origin}/*` }] }, this.#session).catch(() => {});
    await this.go(url);
    await this.settle();
    this.#credentials = undefined;
    if (this.#guarded) this.#guard(this.#session);
    else this.#tell('Fetch.disable');
  }

  /** One page back (-1) or forward (1); false when there is none. */
  async move(by: -1 | 1): Promise<boolean> {
    await this.here();
    const { currentIndex, entries } = (await this.#reply(this.#cdp.send('Page.getNavigationHistory', {}, this.#session), ANSWER_MS)) as { currentIndex: number; entries: { id: number; url: string }[] };
    const to = entries[currentIndex + by];
    if (to === undefined || ((currentIndex + by === 0 || by === 1) && to.url === 'about:blank')) return false;
    this.#tell('Page.navigateToHistoryEntry', { entryId: to.id });
    return true;
  }

  reload(): void {
    // Let go of, it is loaded again to come back.
    if (this.#away !== undefined) void this.here();
    else if (this.error !== undefined && this.url !== 'about:blank') void this.go(this.url);
    else this.#tell('Page.reload');
  }
  /**
   * Loads it again; false when that would send a form again (it is the answer to one that was sent) and `resend` does
   * not say so: then nothing is sent, and it stays as it is. Only the browser knows how it asked for a page, and says
   * it when it is about to ask again.
   */
  async renew(resend: boolean): Promise<boolean> {
    if (resend || (this.error !== undefined && this.url !== 'about:blank')) {
      this.reload();
      return true;
    }
    this.#asking = 'reload';
    try {
      await this.#reply(this.#cdp.send('Fetch.enable', { patterns: [{ urlPattern: '*', resourceType: 'Document' }, ...(this.#guarded ? [{ urlPattern: 'file://*' }] : [])] }, this.#session), ANSWER_MS);
      this.#tell('Page.reload');
      await this.until(() => this.#asking !== 'reload' || this.dialog !== undefined || this.gone, 5000);
      return String(this.#asking) !== 'form';
    } finally {
      this.#asking = undefined;
      if (this.#guarded) this.#guard(this.#session);
      else this.#tell('Fetch.disable');
    }
  }

  #following: Promise<boolean> | undefined;
  /**
   * Loads it again, scrolled where it was, when files of this computer it was loaded from have changed since; true when
   * it did. `may`: whether nothing else is at it just then; `theirs`: what was put in on it is the person's, and not to
   * be lost. One look comes after another: what changes while it loads is seen by the next. With none before it, it begins
   * at once: whoever wants the page from now on waits for it.
   */
  follow(may: () => boolean, theirs: () => boolean): Promise<boolean> {
    const look = (): Promise<boolean> => this.#follow(may, theirs).catch(() => false);
    const now: Promise<boolean> = (this.#following === undefined ? look() : this.#following.then(look)).finally(() => {
      if (this.#following === now) this.#following = undefined;
    });
    this.#following = now;
    return now;
  }
  async #follow(may: () => boolean, theirs: () => boolean): Promise<boolean> {
    // Let go of, it is loaded as its files are then when it is next wanted.
    if (this.#away !== undefined) return false;
    if (this.#returning !== undefined) await this.#returning;
    const free = (): boolean => may() && !this.gone && this.#away === undefined && this.dialog === undefined && this.chooser === undefined && this.url.startsWith('file:');
    if (!free()) return false;
    let behind: Page['behind'];
    if ([...this.#files].some(([path, state]) => stateOf(path) !== state)) {
      const [own = ''] = this.#files.keys();
      if (stateOf(own) === '') behind = this.error === undefined ? 'gone' : undefined;
      else if (theirs() && (await this.#entered())) behind = 'entered';
      else if (!free()) return false;
      else {
        const again = await this.#loadAgain();
        if (again === 'loaded') return true;
        if (again === 'stays') behind = 'entered';
      }
    }
    if (behind !== this.behind) {
      this.behind = behind;
      this.#keeper.changed(this);
    }
    return false;
  }
  /** Whether something was put in on it, or in a frame of it, since it was loaded. */
  async #entered(): Promise<boolean> {
    const said = await Promise.all([...this.#worlds.keys()].map((frame) => this.#ask(frame, 'sccode.holds()', 3000).catch(() => false)));
    return said.includes('entered');
  }
  /** Whoever wants it meanwhile waits for it (`here`). One that asks not to be left stays, and no one is asked about it. */
  #loadAgain(): Promise<'loaded' | 'stays' | 'unanswered'> {
    const load = async (): Promise<'loaded' | 'stays' | 'unanswered'> => {
      const { document } = this;
      const loaded = (): boolean => this.document !== document;
      this.#leaving = true;
      this.#tell('Page.reload');
      await this.until(() => loaded() || !this.#leaving || this.gone, LOAD_MS);
      const stays = !this.#leaving;
      this.#leaving = false;
      if (!loaded()) return stays ? 'stays' : 'unanswered';
      await this.settle();
      return 'loaded';
    };
    const now = load();
    this.#returning = now.then(() => undefined, () => undefined).finally(() => (this.#returning = undefined));
    return now;
  }
  /** It is being loaded again, and how the browser asks for it is looked at first: not known yet, by an address, or by sending a form. */
  #asking: 'reload' | 'address' | 'form' | undefined;
  stop(): void {
    this.#tell('Page.stopLoading');
  }

  async answer(accept: boolean, text?: string): Promise<void> {
    await this.#cdp.send('Page.handleJavaScriptDialog', { accept, ...(text === undefined ? {} : { promptText: text }) }, this.#session).catch(() => {});
    this.dialog = undefined;
    this.#wake(true);
  }

  /** Gives the field that asked for files these; or none, and it asks no more. */
  async give(paths: readonly string[]): Promise<void> {
    const chooser = this.chooser;
    this.chooser = undefined;
    if (chooser !== undefined && paths.length > 0) await this.#reply(this.#cdp.send('DOM.setFileInputFiles', { files: paths, backendNodeId: chooser.node }, chooser.session), ANSWER_MS);
    this.#wake(true);
  }

  /** Gives a file field, by its number, these files. */
  async put(ref: string, paths: readonly string[]): Promise<void> {
    const frame = this.#frameOf(ref);
    const objectId = await this.#ask(frame, `sccode.element(${JSON.stringify(ref)})`, ANSWER_MS, false);
    await this.#reply(this.#cdp.send('DOM.setFileInputFiles', { files: paths, objectId }, this.#worlds.get(frame)?.session ?? this.#session), ANSWER_MS);
    this.chooser = undefined;
  }

  // ---------- reading it

  /** The page as text, its frames in place; what can be acted on carries a number that is that thing's alone. */
  async read(): Promise<{ readonly title: string; readonly url: string; readonly text: string }> {
    await this.#after();
    this.#within.clear();
    let frames = 0;
    const one = async (frame: string, deep: number): Promise<{ title: string; url: string; text: string }> => {
      const main = frame === this.target;
      const had = main && this.#had?.context !== this.#worlds.get(frame)?.context ? this.#had : undefined;
      const said = (await this.#ask(frame, `sccode.read(${String(this.#numbers)}${had === undefined ? '' : `, ${JSON.stringify(had)}`})`)) as { title: string; url: string; text: string; next: number; frames: number; names: Record<string, string> };
      if (main) this.#had = { url: said.url, names: said.names, context: this.#worlds.get(frame)?.context };
      // Every number from before a load is the page's own now, also when it gave out no new one: a frame read after it has only later ones.
      if (said.next > this.#numbers || (main && this.#given.length === 0)) this.#given.push({ to: said.next, frame });
      this.#numbers = said.next;
      let { text } = said;
      for (let at = 0; at < said.frames; at += 1) {
        const mark = `\u0000${String(at)}\u0000`;
        let inside = '';
        if (deep < 3 && frames < 12) {
          frames += 1;
          try {
            const its = await this.#frameAt(frame, at);
            if (its !== undefined) {
              this.#within.set(its, { frame, at });
              const page = await one(its, deep + 1);
              if (page.text !== '') inside = `[frame${page.title === '' ? '' : ` "${page.title.replaceAll('"', "'")}"`} ${page.url}]\n${page.text}\n[end of the frame]`;
            }
          } catch (error) {
            if (error instanceof Blocked) throw error;
            inside = '[a frame that could not be read]';
          }
        }
        text = text.replace(mark, () => inside);
      }
      return { title: said.title, url: said.url, text };
    };
    const page = await one(this.target, 0);
    this.#at(page.url, page.title);
    await this.#visitedHere(page.url);
    return { ...page, text: page.text.replace(/\n{3,}/g, '\n\n').trim() };
  }

  /** The frame an iframe holds, by its id. */
  async #frameAt(frame: string, at: number): Promise<string | undefined> {
    const objectId = await this.#ask(frame, `sccode.frame(${String(at)})`, ANSWER_MS, false);
    const session = this.#worlds.get(frame)?.session;
    if (typeof objectId !== 'string' || session === undefined) return undefined;
    const { node } = (await this.#reply(this.#cdp.send('DOM.describeNode', { objectId }, session), ANSWER_MS)) as { node: { frameId?: string } };
    this.#tell('Runtime.releaseObject', { objectId }, session);
    return node.frameId;
  }

  /** The frame a number was given in. */
  #frameOf(ref: string): string {
    const number = Number(/^e(\d+)$/.exec(ref)?.[1] ?? '0');
    return this.#given.find((range) => number <= range.to)?.frame ?? this.target;
  }

  /** The thing with this number; what has the focus, without one. */
  async about(ref?: string): Promise<About | undefined> {
    return (await this.#ask(ref === undefined ? this.target : this.#frameOf(ref), `sccode.about(${ref === undefined ? '' : JSON.stringify(ref)})`)) as About | undefined;
  }

  /** Whether it asks for proof that a person is there. */
  async asks(): Promise<boolean> {
    if (this.gone || this.dialog !== undefined || this.error !== undefined) return false;
    const signs = (await this.#ask(this.target, 'sccode.checks()', 3000).catch(() => undefined)) as Omit<Signs, 'title' | 'address'> | undefined;
    return signs !== undefined && asksForPerson({ ...signs, title: this.title, address: this.url.split(/[?#]/)[0]!, here: fromHere(this.url) });
  }

  /** Where a frame's own page begins, in the page it stands in. */
  async #begins(frame: string): Promise<{ readonly left: number; readonly top: number }> {
    let left = 0;
    let top = 0;
    for (let its = this.#within.get(frame); its !== undefined; its = this.#within.get(its.frame)) {
      const at = (await this.#ask(its.frame, `sccode.frameAt(${String(its.at)})`)) as { x: number; y: number } | undefined;
      left += at?.x ?? 0;
      top += at?.y ?? 0;
    }
    return { left, top };
  }

  /** Scrolls it into view (`near`: no further than it has to), and says where it is and where a click reaches it. */
  async locate(ref: string, near = false): Promise<Located | undefined> {
    const frame = this.#frameOf(ref);
    const found = (await this.#ask(frame, `sccode.locate(${JSON.stringify(ref)}, ${String(near)})`)) as Located | undefined;
    if (found === undefined) return undefined;
    const { left, top } = await this.#begins(frame);
    return { ...found, ...(found.box === undefined ? {} : { box: { ...found.box, x: found.box.x + left, y: found.box.y + top } }), ...(found.x === undefined || found.y === undefined ? {} : { x: found.x + left, y: found.y + top }) };
  }

  /** Where a thing stands in view, or what has the keys; nothing on the page is moved for it. Undefined when that is not in view. */
  async standing(ref?: string): Promise<Standing | undefined> {
    const frame = ref === undefined ? this.target : this.#frameOf(ref);
    const found = (await this.#ask(frame, `sccode.standing(${ref === undefined ? '' : JSON.stringify(ref)})`)) as Standing | undefined;
    if (found === undefined) return undefined;
    const { left, top } = await this.#begins(frame);
    return { x: found.x + left, y: found.y + top, box: { ...found.box, x: found.box.x + left, y: found.box.y + top } };
  }

  /** Whether a thing can be used now: it is there, seen, and not switched off. */
  async usable(ref: string): Promise<boolean> {
    return (await this.#ask(this.#frameOf(ref), `sccode.usable(${JSON.stringify(ref)})`)) === true;
  }
  /** Whether something a selector names can be seen, in the page or a frame of it; undefined when it is no selector. */
  async sees(selector: string): Promise<boolean | undefined> {
    for (const frame of [this.target, ...[...this.#worlds.keys()].filter((one) => one !== this.target)]) {
      const seen = await this.#ask(frame, `sccode.sees(${JSON.stringify(selector)})`).catch((error: unknown) => {
        if (frame === this.target) throw error;
        return false;
      });
      if (seen !== false) return seen === true ? true : undefined;
    }
    return false;
  }
  /** Waits for something on it to change, `ms` at most. */
  async changes(ms: number): Promise<void> {
    await this.#ask(this.target, `sccode.changes(${String(ms)})`, ms + 1000);
  }
  /** Whether nothing on it changed for `still` ms, with nothing on its way; it is told so as soon as it is, or that it did, after `most`. */
  async quiet(still: number, most: number): Promise<boolean> {
    const comes = (): boolean => this.#loading || this.#due() > 0;
    if (comes()) await this.until(() => !comes() || this.dialog !== undefined || this.gone, most);
    return !comes() && (await this.#ask(this.target, `sccode.quiet(${String(still)}, ${String(most)})`, most + 1000)) === true && !comes();
  }

  /** Runs the agent's script in the page's own world. */
  async run(js: string, ms: number = LOAD_MS): Promise<unknown> {
    await this.until(() => this.#own !== undefined || this.gone, 3000);
    const sent = this.#cdp.send('Runtime.evaluate', { expression: js, returnByValue: true, awaitPromise: true, userGesture: true, ...(this.#own === undefined ? {} : { contextId: this.#own }) }, this.#session);
    const answer = (await this.#reply(sent, ms).catch((error: unknown) => {
      // One that never ends would keep the page from everything after it.
      this.#tell('Runtime.terminateExecution');
      throw error;
    })) as { result?: { value?: unknown }; exceptionDetails?: { text?: string; exception?: { description?: string } } };
    if (answer.exceptionDetails !== undefined) throw new Error(answer.exceptionDetails.exception?.description ?? answer.exceptionDetails.text ?? 'the script threw');
    return answer.result?.value;
  }

  /** A picture of it, what is in view or the whole page; `cut`: only so much of the page, from its top left, is in it. */
  async shoot(format: 'png' | 'jpeg', whole: boolean): Promise<{ readonly bytes: Buffer; readonly cut?: { readonly to: Size; readonly of: Size } }> {
    for (let attempt = 0; ; attempt += 1) {
      try {
        const { clip, cut } = await this.#bounds(whole);
        const data = await this.#take({ format, ...(format === 'jpeg' ? { quality: 80 } : {}), captureBeyondViewport: whole, ...(clip === undefined ? {} : { clip }) }, LOAD_MS);
        return { bytes: Buffer.from(data, 'base64'), ...(cut === undefined ? {} : { cut }) };
      } catch (error) {
        // Of the page it went on to, then.
        if (attempt === 2 || !(error instanceof Onward)) throw error;
      }
    }
  }
  /**
   * Keeps a picture within what one may have (`MOST_POINTS`): drawn with fewer points, but no fewer than one for each of
   * the page's own, and past that only as much of the page as goes in. Empty where it is within that as it is.
   */
  async #bounds(whole: boolean): Promise<{ readonly clip?: Params; readonly cut?: { readonly to: Size; readonly of: Size } }> {
    const { scale } = this.layout;
    const { width, height } = this.size;
    if (!whole && Math.max(width, height) * scale <= MOST_POINTS) return {};
    const { cssContentSize: all, cssVisualViewport: view } = (await this.#reply(this.#cdp.send('Page.getLayoutMetrics', {}, this.#session), LOAD_MS)) as { cssContentSize: Size; cssVisualViewport: { pageX: number; pageY: number } };
    const of = whole ? { width: all.width, height: all.height } : { width, height };
    const longest = Math.max(of.width, of.height);
    if (longest * scale <= MOST_POINTS) return {};
    const points = Math.max(1, MOST_POINTS / longest);
    const to = { width: Math.min(of.width, MOST_POINTS), height: Math.min(of.height, MOST_POINTS) };
    return { clip: { x: whole ? 0 : view.pageX, y: whole ? 0 : view.pageY, ...to, scale: points / scale }, ...(longest > MOST_POINTS ? { cut: { to, of } } : {}) };
  }
  /** The picture being taken now: ends its wait when the page goes on to another. */
  #taking: (() => void) | undefined;
  #shots: Promise<unknown> = Promise.resolve();
  /**
   * A picture by the browser's own hand: it draws the page anew for it, in the size that is asked for, and puts it back
   * afterwards. One at a time: a second one asked for meanwhile takes the size it is drawn in just then for its own, and
   * leaves it there. The moving pictures are made in that size, and end without a word once the page goes on to another.
   */
  #take(params: Params, ms: number): Promise<string> {
    const taken = this.#shots.then(async () => {
      const { layout } = this;
      const onward = new Promise<never>((_done, fail) => (this.#taking = () => fail(new Onward('the page went on to another'))));
      try {
        const { data } = (await this.#reply(Promise.race([this.#cdp.send('Page.captureScreenshot', params, this.#session), onward]), ms)) as { data: string };
        return data;
      } finally {
        this.#taking = undefined;
        // Laid out in another size meanwhile: it was put back to the one before.
        if (this.layout !== layout) this.#lay();
        this.#ownSize();
      }
    });
    this.#shots = taken.catch(() => {});
    return taken;
  }

  status(): Promise<number> {
    return this.#ask(this.target, 'sccode.status()', 2000).then(Number, () => 0);
  }

  // ---------- acting on it

  /** Something done with the mouse or the keys: over when the page has taken it, or a dialog it opened stands in the way. */
  async #do(...sent: Promise<unknown>[]): Promise<void> {
    try {
      await this.#reply(Promise.all(sent), 5000);
    } catch (error) {
      if (!(error instanceof Blocked) && !(error instanceof Error && /did not answer|page is gone/.test(error.message))) throw error;
    }
  }

  async click(x: number, y: number): Promise<void> {
    const mouse = (type: string, more: Params = {}): Promise<unknown> => this.#cdp.send('Input.dispatchMouseEvent', { type, x, y, ...more }, this.#session);
    await this.#do(mouse('mouseMoved'), mouse('mousePressed', { button: 'left', buttons: 1, clickCount: 1 }), mouse('mouseReleased', { button: 'left', clickCount: 1 }));
  }

  /** The pointer goes there and stays. */
  async point(x: number, y: number): Promise<void> {
    await this.#do(this.#cdp.send('Input.dispatchMouseEvent', { type: 'mouseMoved', x, y }, this.#session));
  }

  /**
   * Presses at one place, goes to another with the button held, rests there and lets go. Where to is asked once it is
   * held: bringing the other place into view may move the page under the pointer. `way` is told the press, each place
   * on the way, and that it was let go of. `may` is asked before each of these and throws when no more is to be done:
   * it is let go of there.
   */
  async drag(from: { readonly x: number; readonly y: number }, to: () => Promise<{ readonly x: number; readonly y: number } | undefined>, way: (at: { readonly x: number; readonly y: number }, down: boolean) => void = () => {}, may: (pressed: boolean) => void = () => {}): Promise<boolean> {
    const mouse = (type: string, at: { readonly x: number; readonly y: number }, more: Params = {}): Promise<void> => this.#do(this.#cdp.send('Input.dispatchMouseEvent', { type, x: at.x, y: at.y, button: 'left', ...more }, this.#session));
    // Without a window the browser begins a drag of its own (`draggable`) and never goes on with it: what is dragged is
    // handed here instead, and carried over the page by the same steps.
    this.#dragged = undefined;
    await this.point(from.x, from.y);
    may(false);
    this.#tell('Input.setInterceptDrags', { enabled: true });
    way(from, true);
    await mouse('mousePressed', from, { buttons: 1, clickCount: 1 });
    let at = from;
    let over = false;
    const move = async (x: number, y: number): Promise<void> => {
      may(true);
      at = { x, y };
      way(at, true);
      const data = this.#dragged;
      if (data === undefined) return mouse('mouseMoved', at, { buttons: 1 });
      if (!over) await this.#do(this.#cdp.send('Input.dispatchDragEvent', { type: 'dragEnter', x, y, data }, this.#session));
      over = true;
      await this.#do(this.#cdp.send('Input.dispatchDragEvent', { type: 'dragOver', x, y, data }, this.#session));
    };
    try {
      // A few points first: a page takes it for a drag once the pointer has left where it was pressed.
      await move(from.x + 3, from.y + 3);
      await move(from.x + 6, from.y + 6);
      const there = await to();
      if (there === undefined) return false;
      const begins = at;
      for (let step = 1; step <= DRAG_STEPS; step += 1) {
        const share = 1 - (1 - step / DRAG_STEPS) ** 2;
        await move(begins.x + (there.x - begins.x) * share, begins.y + (there.y - begins.y) * share);
        await new Promise((done) => setTimeout(done, 16));
      }
      await new Promise((done) => setTimeout(done, 100));
      may(true);
      if (this.#dragged !== undefined) await this.#do(this.#cdp.send('Input.dispatchDragEvent', { type: 'drop', x: at.x, y: at.y, data: this.#dragged }, this.#session));
      return true;
    } finally {
      // Let go whatever happened: a button held for ever would drag through everything after it.
      way(at, false);
      await mouse('mouseReleased', at, { clickCount: 1 });
      this.#dragged = undefined;
      this.#tell('Input.setInterceptDrags', { enabled: false });
    }
  }
  /** What the page gave to be dragged, while one of its own drags is under way. */
  #dragged: unknown;

  /**
   * Turns the wheel over a thing (`ref`), or over the page; or takes it to its beginning or end. Where what moved stood
   * before and stands now; `frame` when the pointer is over a frame, whose own place is not known. `turns` is told the
   * place of the wheel first, with all of what it moves unless that is the page.
   */
  async scroll(ref: string | undefined, by: { readonly right: number; readonly down: number } | { readonly end: boolean }, turns: (at: Omit<Standing, 'box'> & Partial<Standing>) => void = () => {}): Promise<{ readonly before: Scrolled; readonly now: Scrolled } | { readonly frame: true } | { readonly hidden: true; readonly covered?: string } | undefined> {
    const frame = ref === undefined ? this.target : this.#frameOf(ref);
    const { right, down } = 'end' in by ? { right: 0, down: by.end ? 1 : -1 } : by;
    const at = (await this.#ask(frame, `sccode.scroller(${ref === undefined ? 'undefined' : JSON.stringify(ref)}, ${String(right)}, ${String(down)})`)) as (Scrolled & { x: number; y: number; box?: Box; frame?: true; hidden?: true; covered?: string }) | undefined;
    if (at === undefined) return undefined;
    if (at.hidden === true) return { hidden: true, ...(at.covered === undefined ? {} : { covered: at.covered }) };
    const { x, y, box, ...before } = at;
    const { left, top } = await this.#begins(frame);
    turns({ x: x + left, y: y + top, ...(box === undefined ? {} : { box: { ...box, x: box.x + left, y: box.y + top } }) });
    if ('end' in by && at.frame !== true) await this.#ask(frame, `sccode.scrollTo(${String(by.end)})`);
    else {
      const turn = 'end' in by ? { right: 0, down: by.end ? 100_000 : -100_000 } : by;
      await this.#do(this.#cdp.send('Input.dispatchMouseEvent', { type: 'mouseWheel', x: x + left, y: y + top, deltaX: turn.right, deltaY: turn.down }, this.#session));
    }
    if (at.frame === true) return { frame: true };
    return { before, now: (await this.#ask(frame, `sccode.scrolled(${JSON.stringify(before)})`)) as Scrolled };
  }

  /** Chooses in a drop-down. What came of it, in the reader's words (`reader.js`, `pick`). */
  async pick(ref: string, choices: readonly string[]): Promise<{ readonly gone?: true; readonly other?: string; readonly off?: true; readonly one?: true; readonly none?: string; readonly choices?: readonly string[]; readonly chose?: readonly string[] }> {
    return (await this.#ask(this.#frameOf(ref), `sccode.pick(${JSON.stringify(ref)}, ${JSON.stringify(choices)})`)) as Awaited<ReturnType<Page['pick']>>;
  }

  /** The address of what a thing leads to or shows; empty when it has none, undefined when it is gone. */
  async source(ref: string): Promise<string | undefined> {
    return (await this.#ask(this.#frameOf(ref), `sccode.source(${JSON.stringify(ref)})`)) as string | undefined;
  }

  /**
   * Fetches an address as the page would, with the browser's sign-ins, and hands its bytes on piece by piece (`take`
   * says no to have no more). An address that lives in the page (`blob:`) is read there.
   */
  async fetch(url: string, take: (piece: Buffer) => boolean, signal: AbortSignal): Promise<Fetched | { readonly why: string }> {
    const stopped = new Promise<never>((_done, fail) => {
      if (signal.aborted) fail(new Error('stopped'));
      signal.addEventListener('abort', () => fail(new Error('stopped')), { once: true });
    });
    stopped.catch(() => {});
    let bytes = 0;
    if (/^(?:data|blob):/.test(url)) {
      let type: string;
      let piece: Buffer;
      if (url.startsWith('data:')) {
        const its = await fetch(url);
        type = its.headers.get('content-type') ?? '';
        piece = Buffer.from(await its.arrayBuffer());
      } else {
        const its = (await Promise.race([this.run(`fetch(${JSON.stringify(url)}).then((r) => r.blob()).then((b) => new Promise((done, fail) => { const f = new FileReader(); f.onload = () => done({ type: b.type, data: f.result.slice(f.result.indexOf(',') + 1) }); f.onerror = () => fail(f.error); f.readAsDataURL(b); }))`), stopped])) as { type: string; data: string };
        type = its.type;
        piece = Buffer.from(its.data, 'base64');
      }
      type = type.split(';')[0]!.trim();
      return take(piece) ? { status: 200, type, name: `download${ENDINGS[type] ?? ''}`, bytes: piece.length } : { why: 'too large' };
    }
    const { resource } = (await Promise.race([this.#cdp.send('Network.loadNetworkResource', { frameId: this.target, url, options: { disableCache: false, includeCredentials: true } }, this.#session), stopped])) as { resource: { success: boolean; netErrorName?: string; httpStatusCode?: number; stream?: string; headers?: Record<string, string> } };
    const status = resource.httpStatusCode ?? 0;
    if (resource.stream === undefined || !resource.success) return { why: status >= 400 ? `HTTP ${String(status)}` : (resource.netErrorName ?? 'it could not be reached') };
    try {
      for (let eof = false; !eof; ) {
        const read = (await Promise.race([this.#cdp.send('IO.read', { handle: resource.stream }, this.#session), stopped])) as { data: string; eof: boolean; base64Encoded?: boolean };
        const piece = Buffer.from(read.data, read.base64Encoded === true ? 'base64' : 'utf8');
        if (!take(piece)) return { why: 'too large' };
        bytes += piece.length;
        eof = read.eof;
      }
    } finally {
      this.#tell('IO.close', { handle: resource.stream });
    }
    const said = (header: string): string => Object.entries(resource.headers ?? {}).find(([name]) => name.toLowerCase() === header)?.[1] ?? '';
    return { status, type: said('content-type').split(';')[0]!.trim(), name: nameOf(said('content-disposition'), url), bytes };
  }

  /** Puts text in a field in place of what was there. What came of it, in the reader's words (`reader.js`, `fill`). `may` throws when nothing is to be typed any more. */
  async fill(ref: string, text: string, may: () => void = () => {}): Promise<{ readonly gone?: true; readonly type?: true; readonly set?: string; readonly form?: string; readonly choices?: readonly string[] }> {
    const frame = this.#frameOf(ref);
    const how = (await this.#ask(frame, `sccode.fill(${JSON.stringify(ref)}, ${JSON.stringify(text)})`)) as { gone?: true; type?: true; set?: string; form?: string; choices?: string[] };
    if (how.type !== true) return how;
    await this.#ask(frame, 'sccode.typing(true)');
    try {
      may();
      if (text === '') await this.press('Backspace');
      else await this.#do(this.#cdp.send('Input.insertText', { text }, this.#session));
    } finally {
      await this.#ask(frame, 'sccode.typing(false)').catch(() => undefined);
    }
    return how;
  }

  /** Presses a key, with what is held with it: held first, let go of last. `may` throws when it is not to be pressed any more. */
  async press(stroke: Stroke | 'Enter' | 'Backspace', may: () => void = () => {}): Promise<void> {
    const its = typeof stroke === 'string' ? strokeOf(stroke, false)! : stroke;
    const said = { key: its.key, code: its.code, windowsVirtualKeyCode: its.keyCode, modifiers: its.modifiers };
    const holders = its.held.map((name, n) => {
      const { bit, keyCode } = HOLDERS[name];
      const before = its.held.slice(0, n).reduce((sum, one) => sum + HOLDERS[one].bit, 0);
      return { key: name, code: `${name}Left`, windowsVirtualKeyCode: keyCode, before, with: before + bit };
    });
    const events: Params[] = [
      ...holders.map(({ before: _before, with: held, ...key }) => ({ type: 'rawKeyDown', ...key, modifiers: held })),
      { type: its.text === undefined ? 'rawKeyDown' : 'keyDown', ...said, ...(its.text === undefined ? {} : { text: its.text }), ...(its.commands === undefined ? {} : { commands: its.commands }) },
      { type: 'keyUp', ...said },
      ...holders.reverse().map(({ before, with: _with, ...key }) => ({ type: 'keyUp', ...key, modifiers: before })),
    ];
    // What a key types in a field is the agent's, not the person's: said to the reader first, in every frame, as any may have the field.
    const frames = [...this.#worlds.keys()];
    const typing = (on: boolean): Promise<unknown> => Promise.all(frames.map((frame) => this.#ask(frame, `sccode.typing(${String(on)})`, 1000).catch(() => undefined)));
    await typing(true);
    try {
      may();
      await this.#do(...events.map((event) => this.#cdp.send('Input.dispatchKeyEvent', event, this.#session)));
    } finally {
      // A page it went on to has a reader of its own, which was never told.
      if (this.dialog === undefined && !this.gone && !this.#loading) await typing(false);
    }
  }

  // ---------- its picture

  /** Lays it out in this size from now on. */
  fit(layout: Layout): void {
    const { width, height, scale, phone } = this.layout;
    if (width === layout.width && height === layout.height && scale === layout.scale && phone === layout.phone) return;
    this.layout = layout;
    this.#zoom = 1;
    this.#lay();
    if (phone !== layout.phone) for (const session of [this.#session, ...this.#sessions.keys()]) this.#touch(session);
    this.#keeper.changed(this);
  }
  #lay(): void {
    const { width, height, scale, phone = false } = this.layout;
    this.#tell('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor: scale, mobile: phone, ...(phone ? { screenWidth: width, screenHeight: height } : { screenWidth: Math.max(width, SCREEN.width), screenHeight: Math.max(height, SCREEN.height) }) });
  }
  /** A screen that is touched, and the mouse is the finger; or one with a mouse. Each frame that runs apart is told for itself. */
  #touch(session: string): void {
    const enabled = this.layout.phone === true;
    this.#tell('Emulation.setTouchEmulationEnabled', { enabled, ...(enabled ? { maxTouchPoints: 5 } : {}) }, session);
    this.#tell('Emulation.setEmitTouchEventsForMouse', { enabled, configuration: enabled ? 'mobile' : 'desktop' }, session);
  }
  /** What of it is in view, in its own measure: places on it are in this one. */
  get size(): Size {
    const { width, height } = this.layout;
    return { width: Math.round(width / this.#zoom), height: Math.round(height / this.#zoom) };
  }

  /** Kept awake: drawn and running at its full pace though another page is in front of the browser. */
  awake(on: boolean): void {
    if (on === this.#awake) return;
    this.#awake = on;
    // Not before its first page is there: told of a page that is on its way from the blank one it began as, the
    // browser (seen in 159) now and then crashes that page.
    if (this.#came) this.#tell('Emulation.setFocusEmulationEnabled', { enabled: on });
    if (on) {
      resting.over(this);
      void this.here();
    } else {
      this.#keeper.rests(this);
      resting.rests(this);
    }
  }

  // ---------- let go of while nobody needs it

  /**
   * Gives its document's memory back, as browsers do with tabs long unused. Its address, its name, its picture and its
   * history stay, and it is loaded again from there when it is next wanted, scrolled where it was. False when something
   * would be lost by that, and it stays: words in its fields, something that plays, the answer to a form, a page to go
   * forward to, or a page that asks not to be left.
   */
  async letGo(): Promise<boolean> {
    const wanted = (): boolean => this.#awake !== false || this.#returning !== undefined || this.gone || this.#loading || this.dialog !== undefined || this.chooser !== undefined;
    if (wanted() || !this.#came || this.#away !== undefined || this.error !== undefined || !/^(?:https?|file):/.test(this.url)) return false;
    const { currentIndex, entries } = (await this.#reply(this.#cdp.send('Page.getNavigationHistory', {}, this.#session), ANSWER_MS)) as { currentIndex: number; entries: { id: number; url: string; transitionType?: string }[] };
    const here = entries[currentIndex];
    if (here === undefined || here.transitionType === 'form_submit' || currentIndex < entries.length - 1) return false;
    const holding = await Promise.all([...this.#worlds.keys()].map((frame) => this.#ask(frame, 'sccode.holds()')));
    if (holding.length === 0 || holding.some((one) => one !== false) || wanted()) return false;
    this.#leaving = true;
    // From here on what is told of is the blank page's.
    this.#away = { entryId: here.id, blank: false };
    const { errorText } = (await this.#cdp.send('Page.navigate', { url: 'about:blank' }, this.#session).catch(() => ({ errorText: 'the page is gone' }))) as { errorText?: string };
    this.#leaving = false;
    if (errorText !== undefined) this.#away = undefined;
    if (this.#away === undefined) return false;
    // Wanted while it went.
    if (this.#awake === true) void this.here();
    return true;
  }

  /** Its document again, when it was let go of: once it is there. */
  here(): Promise<void> {
    const away = this.#away;
    if (away !== undefined) this.#returning ??= this.#back(away).finally(() => (this.#returning = undefined));
    return this.#returning ?? Promise.resolve();
  }
  async #back(away: { readonly entryId: number; readonly blank: boolean }): Promise<void> {
    // Not while it still goes: what is told of then would be the blank page's.
    await this.until(() => away.blank || this.#away !== away || this.gone, ANSWER_MS);
    if (this.#away !== away || this.gone) return;
    this.#away = undefined;
    this.#blankUntil = this.document;
    this.#loading = true;
    this.#ready = 0;
    this.#keeper.changed(this);
    try {
      await this.#reply(this.#cdp.send('Page.navigateToHistoryEntry', { entryId: away.entryId }, this.#session), ANSWER_MS);
      await this.settle();
      this.#keeper.cameBack(this);
    } catch {
      // Closed meanwhile, or it does not answer: it stands as any page that could not be loaded.
    }
  }

  /** Its picture as it changes, at most this large; the same size asked for again changes nothing. */
  watch(size: { readonly width: number; readonly height: number; readonly quality: number } | undefined): void {
    const cast = size === undefined ? undefined : `${String(size.width)}x${String(size.height)}q${String(size.quality)}`;
    if (cast === this.#cast) return;
    if (this.#cast !== undefined) this.#tell('Page.stopScreencast');
    this.#cast = cast;
    this.#size = size;
    this.#start();
  }
  #start(): void {
    this.#refusedCast = false;
    if (this.#size === undefined) return;
    const { width, height, quality } = this.#size;
    this.#cdp.send('Page.startScreencast', { format: 'jpeg', quality, maxWidth: width, maxHeight: height }, this.#session).catch(() => {
      this.#refusedCast = true;
    });
  }
  /**
   * The browser refuses to begin while one document gives way to the next ("Not attached to an active page"), and says
   * nothing once it would: it is asked again as the next one comes, and in any case when its load is over (`redraw`).
   */
  #refusedCast = false;
  #castAgain(): void {
    if (this.#refusedCast) this.#start();
  }
  /** One picture of it, as finely as it is laid out: the moving ones are drawn with a single point for each of its own. */
  async fine(): Promise<string | undefined> {
    try {
      // Asked for by its place in the document: without one the browser scales the whole page while it draws, and a
      // press in that moment lands elsewhere (at half its place, on a screen of two points for each of the page's).
      const { width, height } = this.size;
      const { cssVisualViewport: at } = (await this.#reply(this.#cdp.send('Page.getLayoutMetrics', {}, this.#session), 2000)) as { cssVisualViewport: { pageX: number; pageY: number } };
      return await this.#take({ format: 'jpeg', quality: 82, optimizeForSpeed: true, clip: { x: at.pageX, y: at.pageY, width, height, scale: this.#zoom } }, 2000);
    } catch {
      return undefined;
    }
  }
  #putBack: NodeJS.Timeout | undefined;
  /**
   * The browser keeps back the first moving picture after a page changed its size, as it does when it is put back from
   * the size it was drawn in for a picture (`#take`). What changes on it just then is in that one, and nothing more
   * comes until the next change. One at its own size says that this is over; while none comes, they are begun anew.
   */
  #ownSize(tries = PUT_BACK_TRIES): void {
    clearTimeout(this.#putBack);
    if (this.#cast === undefined || tries === 0) return;
    this.#putBack = setTimeout(() => {
      // Another is being taken: the same is seen to after that one.
      if (this.#taking !== undefined || this.gone) return;
      this.redraw();
      this.#ownSize(tries - 1);
    }, PUT_BACK_MS);
    this.#putBack.unref();
  }
  /** Its picture once more, as it is now. */
  redraw(): void {
    if (this.#cast === undefined) return;
    this.#tell('Page.stopScreencast');
    this.#start();
  }

  // ---------- the person's own hands on it

  /** What they do reaches the page in the order they did it; what is read of it after that waits until the page has taken it. */
  #order: Promise<unknown> = Promise.resolve();
  #taken: Promise<unknown> = Promise.resolve();
  #put(method: string, params: Params): void {
    this.#order = this.#order.then(() => {
      this.#taken = this.#cdp.send(method, params, this.#session).catch(() => {});
    });
  }
  async #after(): Promise<void> {
    await this.#order;
    let over: NodeJS.Timeout | undefined;
    await Promise.race([this.#taken, new Promise((done) => (over = setTimeout(done, 1000)))]);
    clearTimeout(over);
  }

  mouse(event: { readonly type: 'move' | 'down' | 'up' | 'wheel'; readonly x: number; readonly y: number; readonly button?: 'left' | 'middle' | 'right'; readonly buttons?: number; readonly count?: number; readonly modifiers?: number; readonly dx?: number; readonly dy?: number }): void {
    const type = { move: 'mouseMoved', down: 'mousePressed', up: 'mouseReleased', wheel: 'mouseWheel' }[event.type];
    this.#put('Input.dispatchMouseEvent', {
      type,
      x: event.x,
      y: event.y,
      modifiers: event.modifiers ?? 0,
      buttons: event.buttons ?? 0,
      ...(event.button === undefined ? {} : { button: event.button }),
      ...(event.type === 'down' || event.type === 'up' ? { clickCount: event.count ?? 1 } : {}),
      ...(event.type === 'wheel' ? { deltaX: event.dx ?? 0, deltaY: event.dy ?? 0 } : {}),
    });
  }

  key(event: { readonly type: 'down' | 'up'; readonly key: string; readonly code: string; readonly keyCode: number; readonly text?: string; readonly modifiers?: number; readonly repeat?: boolean; readonly commands?: readonly string[] }): void {
    const types = event.text !== undefined && event.text !== '';
    this.#put('Input.dispatchKeyEvent', {
      type: event.type === 'up' ? 'keyUp' : types ? 'keyDown' : 'rawKeyDown',
      key: event.key,
      code: event.code,
      windowsVirtualKeyCode: event.keyCode,
      modifiers: event.modifiers ?? 0,
      autoRepeat: event.repeat === true,
      ...(types && event.type === 'down' ? { text: event.text } : {}),
      ...(event.commands === undefined ? {} : { commands: event.commands }),
    });
  }

  /** Text put in as one: what an input method made, or a paste. */
  insert(text: string): void {
    this.#put('Input.insertText', { text });
  }
  /** What an input method is composing, shown in the field until it is settled. */
  compose(text: string): void {
    this.#put('Input.imeSetComposition', { text, selectionStart: text.length, selectionEnd: text.length });
  }
  /** The page is asked first, as it is by any paste: one that takes it itself puts it where it wants. */
  async paste(text: string): Promise<void> {
    const before = this.#after();
    this.#order = before.then(async () => {
      if ((await this.#ask(this.target, `sccode.pasted(${JSON.stringify(text)})`, 3000).catch(() => true)) !== false) this.#taken = this.#cdp.send('Input.insertText', { text }, this.#session).catch(() => {});
    });
    await this.#after();
  }
  async selected(): Promise<string> {
    await this.#after();
    return (await this.#picked(false)).text;
  }
  /** What is cut is taken away before anything they do next, and only once it is known. */
  async cut(): Promise<string> {
    const before = this.#after();
    let text = '';
    this.#order = before.then(async () => {
      const its = await this.#picked(true);
      text = its.text;
      if (its.left === true) this.#taken = this.#cdp.send('Input.dispatchKeyEvent', { type: 'rawKeyDown', key: 'Delete', code: 'Delete', windowsVirtualKeyCode: 46 }, this.#session).catch(() => {});
    });
    await this.#after();
    return text;
  }
  /** From the frame that has the keys: the page's own, or one of another site, which only it can tell of. */
  async #picked(cuts: boolean): Promise<{ readonly text: string; readonly left?: true }> {
    for (const frame of [this.target, ...[...this.#worlds.keys()].filter((one) => one !== this.target)]) {
      const its = (await this.#ask(frame, `sccode.selected(${String(cuts)})`, 3000).catch(() => undefined)) as { text: string; left?: true } | undefined;
      if (its !== undefined) return its;
    }
    return { text: '' };
  }
  async cursor(x: number, y: number): Promise<string> {
    const at = (await this.#ask(this.target, `sccode.at(${String(x)}, ${String(y)})`, 2000).catch(() => undefined)) as { cursor: string } | undefined;
    return at?.cursor ?? 'default';
  }
  choices(x: number, y: number): Promise<Choices | undefined> {
    return this.#ask(this.target, `sccode.choicesAt(${String(x)}, ${String(y)})`, 2000).catch(() => undefined) as Promise<Choices | undefined>;
  }
  /** What is at a place, for a person who points there. The page is read, and not told. */
  async pointed(x: number, y: number): Promise<Pointed | undefined> {
    if (this.dialog !== undefined || this.error !== undefined) return undefined;
    return (await this.#ask(this.target, `sccode.pointed(${String(x)}, ${String(y)})`, 2000).catch(() => undefined)) as Pointed | undefined;
  }
  /** The same, ready to go into the conversation (`pointing.ts`); undefined when the page went on meanwhile. */
  async handOver(x: number, y: number): Promise<HandedOver | undefined> {
    const { document, url, size } = this;
    if (this.dialog !== undefined || this.error !== undefined) return undefined;
    try {
      const found = (await this.#ask(this.target, `sccode.pointed(${String(x)}, ${String(y)}, true)`, 5000)) as Found | undefined;
      if (found === undefined) return undefined;
      const source = local(url) ? await this.#source().catch(() => undefined) : undefined;
      const part = seen(found.box, size);
      const picture = part === undefined ? undefined : await this.#pictureOf(part).catch(() => undefined);
      if (this.document !== document || this.gone) return undefined;
      const { tag, box, role } = found;
      return { tag, box, role, words: plain(found.words), text: factsOf({ number: this.number, url, ...size }, found, source, picture === undefined ? undefined : part!.whole ? 'whole' : 'part'), ...(picture === undefined ? {} : { picture }) };
    } catch {
      return undefined;
    }
  }
  /** A picture of a part of what is in view, as finely as the page is laid out; a large one not larger than it is of use. */
  async #pictureOf(part: Box): Promise<{ readonly name: string; readonly base64: string }> {
    const { cssVisualViewport: at } = (await this.#reply(this.#cdp.send('Page.getLayoutMetrics', {}, this.#session), 2000)) as { cssVisualViewport: { pageX: number; pageY: number } };
    const scale = Math.min(1, PART_POINTS / (Math.max(part.width, part.height) * this.layout.scale));
    const small = part.width * part.height * (this.layout.scale * scale) ** 2 <= PNG_POINTS;
    const base64 = await this.#take({ ...(small ? { format: 'png' } : { format: 'jpeg', quality: 85 }), clip: { x: at.pageX + part.x, y: at.pageY + part.y, width: part.width, height: part.height, scale } }, 5000);
    return { name: small ? 'element.png' : 'element.jpg', base64 };
  }
  /** Where the element pointed at was written, asked of it in the page's own world. */
  async #source(): Promise<Source | undefined> {
    const objectId = await this.#ask(this.target, 'sccode.pointedAt()', 2000, false);
    if (typeof objectId !== 'string' || this.#own === undefined) return undefined;
    const { node } = (await this.#reply(this.#cdp.send('DOM.describeNode', { objectId }, this.#session), 2000)) as { node: { backendNodeId: number } };
    this.#tell('Runtime.releaseObject', { objectId });
    const { object } = (await this.#reply(this.#cdp.send('DOM.resolveNode', { backendNodeId: node.backendNodeId, executionContextId: this.#own }, this.#session), 2000)) as { object: { objectId: string } };
    const { result } = (await this.#reply(this.#cdp.send('Runtime.callFunctionOn', { objectId: object.objectId, functionDeclaration: SOURCE, returnByValue: true, silent: true }, this.#session), 2000)) as { result: { value?: unknown } };
    this.#tell('Runtime.releaseObject', { objectId: object.objectId });
    return sourceOf(result.value);
  }
  async choose(option: number): Promise<void> {
    await this.#ask(this.target, `sccode.choose(${String(option)})`, 2000).catch(() => undefined);
  }
}

/** How the names of common files end: for one that has no name of its own. */
const ENDINGS: Readonly<Record<string, string>> = { 'text/plain': '.txt', 'text/csv': '.csv', 'text/html': '.html', 'application/pdf': '.pdf', 'application/json': '.json', 'application/zip': '.zip', 'image/png': '.png', 'image/jpeg': '.jpg', 'image/gif': '.gif', 'image/webp': '.webp', 'image/svg+xml': '.svg' };

/** The name a file is kept under: the server's, else the end of its address. */
function nameOf(disposition: string, url: string): string {
  const whole = (text: string): string => {
    try {
      return decodeURIComponent(text);
    } catch {
      return text;
    }
  };
  const encoded = /filename\*\s*=\s*(?:UTF-8|ISO-8859-1)?'[^']*'([^;]+)/i.exec(disposition)?.[1];
  if (encoded !== undefined) return whole(encoded.trim());
  const plain = /filename\s*=\s*(?:"((?:[^"\\]|\\.)*)"|([^;]+))/i.exec(disposition);
  if (plain !== null) {
    const name = (plain[1] ?? plain[2] ?? '').trim();
    // Many servers write a name there in UTF-8 as it is; a header's bytes come as one character each.
    const bytes = /^[\u0000-\u00ff]*$/.test(name) ? Buffer.from(name, 'latin1').toString('utf8') : name;
    return whole(bytes.includes('\ufffd') ? name : bytes);
  }
  return whole(new URL(url).pathname.split('/').at(-1) ?? '');
}
