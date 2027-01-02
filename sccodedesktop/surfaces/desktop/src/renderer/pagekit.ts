/**
 * A page under Node, for what React draws in it: elements that hold what they are given, measure nothing and run no
 * styles. React itself says what was drawn again: it tells its developer tools of every commit.
 */

import { vi } from 'vitest';

type Listener = (event: unknown) => void;

class Place {
  readonly listeners = new Map<string, Set<Listener>>();
  addEventListener(type: string, listener: Listener): void {
    this.listeners.set(type, (this.listeners.get(type) ?? new Set()).add(listener));
  }
  removeEventListener(type: string, listener: Listener): void {
    this.listeners.get(type)?.delete(listener);
  }
  /** Tells those who listen here; nothing goes on to what is around it. */
  dispatchEvent(event: { readonly type: string }): boolean {
    for (const listener of [...(this.listeners.get(event.type) ?? [])]) listener(event);
    return true;
  }
}

/** Tells those who watch a part of the page (`MutationObserver`) of what changed in it. */
interface Watched {
  readonly of: PageNode;
  /** The attributes that are watched too. */
  readonly names: readonly string[];
  readonly heard: (record: Changed) => void;
}
const watchers = new Set<Watched>();
interface Changed {
  readonly target: PageNode;
  readonly addedNodes: readonly PageNode[];
  readonly removedNodes: readonly PageNode[];
}
const changed = (target: PageNode, addedNodes: readonly PageNode[] = [], removedNodes: readonly PageNode[] = [], name?: string): void => {
  for (const { of, names, heard } of watchers) if ((name === undefined || names.includes(name)) && of.contains(target)) heard({ target, addedNodes, removedNodes });
};

class PageNode extends Place {
  parentNode: PageNode | null = null;
  readonly childNodes: PageNode[] = [];
  readonly nodeType: number;
  readonly nodeName: string;
  #text: string | null;
  constructor(type: number, name: string, text: string | null = null) {
    super();
    this.nodeType = type;
    this.nodeName = name;
    this.#text = text;
  }
  get nodeValue(): string | null {
    return this.#text;
  }
  set nodeValue(text: string | null) {
    this.#text = text;
    changed(this);
  }
  get ownerDocument(): unknown {
    return document;
  }
  get parentElement(): PageNode | null {
    return this.parentNode;
  }
  get firstChild(): PageNode | null {
    return this.childNodes[0] ?? null;
  }
  get lastChild(): PageNode | null {
    return this.childNodes.at(-1) ?? null;
  }
  get nextSibling(): PageNode | null {
    return this.parentNode?.childNodes[this.parentNode.childNodes.indexOf(this) + 1] ?? null;
  }
  insertBefore(child: PageNode, before: PageNode | null): PageNode {
    child.parentNode?.removeChild(child);
    child.parentNode = this;
    this.childNodes.splice(before === null ? this.childNodes.length : this.childNodes.indexOf(before), 0, child);
    changed(this, [child]);
    return child;
  }
  appendChild(child: PageNode): PageNode {
    return this.insertBefore(child, null);
  }
  removeChild(child: PageNode): PageNode {
    this.childNodes.splice(this.childNodes.indexOf(child), 1);
    child.parentNode = null;
    changed(this, [], [child]);
    return child;
  }
  get isConnected(): boolean {
    return this.nodeType === 9 || (this.parentNode?.isConnected ?? false);
  }
  get length(): number {
    return this.nodeValue?.length ?? 0;
  }
  /** The texts in it, in their order. */
  texts(): PageNode[] {
    return this.nodeType === 3 ? [this] : this.childNodes.flatMap((one) => one.texts());
  }
  contains(other: PageNode | null): boolean {
    return other === this || (other?.parentNode != null && this.contains(other.parentNode));
  }
  get textContent(): string {
    return this.nodeValue ?? this.childNodes.map((one) => one.textContent).join('');
  }
  set textContent(text: string) {
    for (const child of [...this.childNodes]) this.removeChild(child);
    if (text !== '') this.appendChild(new PageNode(3, '#text', text));
  }
}

/** Takes every stroke, and says nothing was drawn. */
const PEN: object = new Proxy(
  { measureText: (text: string) => ({ width: text.length }), getImageData: (_x: number, _y: number, width: number, height: number) => ({ data: new Uint8ClampedArray(width * height * 4) }) },
  { get: (known: Record<string | symbol, unknown>, name) => known[name] ?? (() => PEN), set: () => true },
);

export class PageElement extends PageNode {
  readonly attributes = new Map<string, string>();
  readonly style: Record<string, unknown> = { setProperty: (name: string, value: string): void => void (this.style[name] = value) };
  readonly tagName: string;
  readonly namespaceURI: string;
  [other: string]: unknown;
  constructor(tag: string, space = 'http://www.w3.org/1999/xhtml') {
    super(1, tag);
    this.tagName = tag;
    this.namespaceURI = space;
    for (const size of ['offsetHeight', 'offsetWidth', 'clientHeight', 'clientWidth', 'scrollWidth', 'scrollTop', 'scrollLeft']) this[size] = 0;
  }
  /** Nothing moves here: it is there at once. */
  animate(_frames: unknown, _how: { readonly delay?: number; readonly pseudoElement?: string }): void {}
  setAttribute(name: string, value: unknown): void {
    this.attributes.set(name, String(value));
    changed(this, [], [], name);
  }
  removeAttribute(name: string): void {
    this.attributes.delete(name);
  }
  getAttribute(name: string): string | null {
    return this.attributes.get(name) ?? null;
  }
  hasAttribute(name: string): boolean {
    return this.attributes.has(name);
  }
  toggleAttribute(name: string, on: boolean): void {
    if (on) this.setAttribute(name, '');
    else this.removeAttribute(name);
  }
  /** Elements and their words given whole, as colours of code are. */
  set innerHTML(html: string) {
    this.textContent = '';
    const within: PageElement[] = [this];
    for (const [said, ends, tag, its = '', alone] of html.matchAll(/<(\/?)([a-zA-Z][\w-]*)((?:\s+[\w:-]+="[^"]*")*)\s*(\/?)>|[^<]+/g)) {
      if (tag === undefined) within.at(-1)!.appendChild(new PageNode(3, '#text', said.replace(/&(?:amp|lt|gt|quot|#x27);/g, (one) => ({ '&amp;': '&', '&lt;': '<', '&gt;': '>', '&quot;': '"' })[one] ?? "'")));
      else if (ends !== '') within.pop();
      else {
        const made = new PageElement(tag.toUpperCase(), within.at(-1)!.namespaceURI);
        for (const [, name, value] of its.matchAll(/([\w:-]+)="([^"]*)"/g)) made.setAttribute(name!, value);
        within.at(-1)!.appendChild(made);
        if (alone === '') within.push(made);
      }
    }
  }
  get children(): PageElement[] {
    return this.childNodes.filter((one) => one instanceof PageElement);
  }
  get lastElementChild(): PageElement | null {
    return this.children.at(-1) ?? null;
  }
  get classList(): Record<'add' | 'remove', (name: string) => void> & { readonly contains: (name: string) => boolean; readonly toggle: (name: string, on: boolean) => void } {
    const names = (this.getAttribute('class') ?? '').split(' ').filter((name) => name !== '');
    const set = (all: readonly string[]): void => this.setAttribute('class', all.join(' '));
    const without = (name: string): string[] => names.filter((one) => one !== name);
    return { contains: (name) => names.includes(name), add: (name) => set([...new Set([...names, name])]), remove: (name) => set(without(name)), toggle: (name, on) => set([...without(name), ...(on ? [name] : [])]) };
  }
  get dataset(): Record<string, string> {
    return Object.fromEntries([...this.attributes].flatMap(([name, value]) => (name.startsWith('data-') ? [[name.slice(5).replace(/-(\w)/g, (_, one: string) => one.toUpperCase()), value]] : [])));
  }
  /** By its names (a tag, classes, attributes that are there or say so much), under others (`.a .b`); any of several (`.a, .b`). Any other rule holds for none. */
  matches(selector: string): boolean {
    return selector.split(/,\s*/).some((one) => {
      const [, over, its] = /^(?:(.+)\s+)?(\S+)$/.exec(one.trim()) ?? [];
      const names = its?.match(/^[\w-]+|\.[\w-]+|\[[\w-]+(?:="[^"]*")?\]/g) ?? [];
      if (its === undefined || names.join('') !== its) return false;
      const holds = names.every((name) => {
        if (name.startsWith('.')) return this.classList.contains(name.slice(1));
        const [, attribute, value] = /^\[([\w-]+)(?:="([^"]*)")?\]$/.exec(name) ?? [];
        return attribute === undefined ? this.tagName.toLowerCase() === name : value === undefined ? this.hasAttribute(attribute) : this.getAttribute(attribute) === value;
      });
      return holds && (over === undefined || (this.parentNode instanceof PageElement && this.parentNode.closest(over) !== null));
    });
  }
  querySelectorAll(selector: string): PageElement[] {
    return this.childNodes.flatMap((one) => (one instanceof PageElement ? [...(one.matches(selector) ? [one] : []), ...one.querySelectorAll(selector)] : []));
  }
  querySelector(selector: string): PageElement | null {
    return this.querySelectorAll(selector)[0] ?? null;
  }
  closest(selector: string): PageElement | null {
    return this.matches(selector) ? this : this.parentNode instanceof PageElement ? this.parentNode.closest(selector) : null;
  }
  get scrollHeight(): number {
    return laid.by?.(this)?.scrollHeight ?? 0;
  }
  getBoundingClientRect(): object {
    const { top = 0, height = 0 } = laid.by?.(this) ?? {};
    return { top, bottom: top + height, left: 0, right: 0, width: 0, height };
  }
  getAnimations(): readonly unknown[] {
    return [];
  }
  scrollTo(to?: { readonly top?: number }): void {
    if (to?.top !== undefined) this['scrollTop'] = to.top;
  }
  scrollIntoView(): void {}
  /** What is drawn on it goes nowhere. */
  getContext(): object {
    return PEN;
  }
  focus(): void {}
  select(): void {}
  /** Heard by every element it is in, from its own on. */
  click(): void {
    const event = { type: 'click', target: this, button: 0, bubbles: true, timeStamp: performance.now(), preventDefault: () => {}, stopPropagation: () => {} };
    for (let one: PageNode | null = this; one !== null; one = one.parentNode) for (const heard of one.listeners.get('click') ?? []) heard(event);
  }
}

/** Where an element stands and how much there is to scroll in it, where a test says so; all of it is nothing else. */
export const laid: { by?: (element: PageElement) => { readonly top?: number; readonly height?: number; readonly scrollHeight?: number } | undefined } = {};

let page: PageElement | undefined;
/** From one place in the words of the page to another. */
class PageRange {
  startContainer: PageNode | undefined;
  endContainer: PageNode | undefined;
  startOffset = 0;
  endOffset = 0;
  setStart(node: PageNode, at: number): void {
    [this.startContainer, this.startOffset] = [node, at];
  }
  setEnd(node: PageNode, at: number): void {
    [this.endContainer, this.endOffset] = [node, at];
  }
  selectNode(node: PageNode): void {
    const at = node.parentNode!.childNodes.indexOf(node);
    this.setStart(node.parentNode!, at);
    this.setEnd(node.parentNode!, at + 1);
  }
  /** The words from its beginning to its end. */
  toString(): string {
    const texts = page?.texts() ?? [];
    const [from, to] = [texts.indexOf(this.startContainer!), texts.indexOf(this.endContainer!)];
    return from < 0 || to < 0 ? '' : texts.slice(from, to + 1).map((one, n, all) => one.nodeValue!.slice(n === 0 ? this.startOffset : 0, n === all.length - 1 ? this.endOffset : undefined)).join('');
  }
  /** Where the element its words are in stands. */
  getBoundingClientRect(): object {
    return (this.startContainer?.parentNode as PageElement | null | undefined)?.getBoundingClientRect() ?? { top: 0, bottom: 0, left: 0, right: 0, width: 0, height: 0 };
  }
}
/** A mark on words of the page: where it is. */
export class PageMark {
  readonly ranges: readonly PageRange[];
  constructor(...ranges: readonly PageRange[]) {
    this.ranges = ranges;
  }
}

/** What React says of a component it drew, as its developer tools read it. */
interface Fiber {
  readonly type: unknown;
  readonly key: string | null;
  readonly flags: number;
  readonly child: Fiber | null;
  readonly sibling: Fiber | null;
  readonly alternate: Fiber | null;
}

/** The components drawn since last asked, by name, in the order they stand in the page; each with the `key`s it is under. */
export interface Drawn {
  readonly name: string;
  readonly under: readonly string[];
}
let drawn: Drawn[] = [];
export const drawnSince = (): readonly Drawn[] => {
  const all = drawn;
  drawn = [];
  return all;
};

/** The flag of a component whose function was called. */
const PERFORMED_WORK = 1;
function read(now: Fiber | null, under: readonly string[]): void {
  for (let one = now; one !== null; one = one.sibling) {
    const here = one.key === null ? under : [...under, one.key];
    if (typeof one.type === 'function' && (one.flags & PERFORMED_WORK) !== 0) drawn.push({ name: one.type.name, under: here });
    // The same child as before: nothing under it was gone through.
    if (one.child !== one.alternate?.child) read(one.child, here);
  }
}

export interface Page {
  readonly root: PageElement;
  /** Runs the frames asked for till now; how many there were. */
  frame(): number;
  /** How many are asked for. */
  waiting(): number;
  /** The marks on the words of the page, by name. */
  readonly marks: ReadonlyMap<string, unknown>;
  /** Its timers go with it: none is left to run where there is no page. */
  end(): void;
}

/** Before React is loaded: the page, and an ear for what React draws. */
export function openPage(): Page {
  const make = (tag: string): PageElement => new PageElement(tag.toUpperCase());
  let frames = new Map<number, (now: number) => void>();
  let asked = 0;
  const timers = new Set<NodeJS.Timeout>();
  const made = Object.assign(new PageElement('#document'), {
    nodeType: 9,
    compatMode: 'CSS1Compat',
    documentElement: make('html'),
    body: make('body'),
    head: make('head'),
    activeElement: null,
    visibilityState: 'visible',
    createElement: make,
    createElementNS: (space: string, tag: string) => new PageElement(tag, space),
    createTextNode: (text: string) => new PageNode(3, '#text', text),
    // Its texts, walked from either end.
    createTreeWalker: (of: PageNode, _show: number, takes?: (text: PageNode) => number) => {
      const texts = of.texts().filter((text) => takes === undefined || takes(text) === 1);
      let at = -1;
      const go = (to: number): PageNode | null => (texts[to] === undefined ? null : texts[(at = to)]!);
      return { nextNode: () => go(at + 1), lastChild: () => go(texts.length - 1), previousNode: () => go(at - 1) };
    },
    createRange: () => new PageRange(),
    getSelection: () => null,
    hasFocus: () => true,
    getAnimations: () => [],
  });
  const window = Object.assign(new Place(), {
    document: made,
    HTMLIFrameElement: class {},
    innerWidth: 1000,
    innerHeight: 760,
    // Those there are when they are asked for: a test's own clock takes their place. Once this window is gone, nothing it was to do later is done.
    ...Object.fromEntries((['setTimeout', 'clearTimeout', 'setInterval', 'clearInterval'] as const).map((name) => [name, (first: unknown, ...given: readonly unknown[]): unknown => {
      const does = typeof first === 'function' ? (...its: readonly unknown[]): unknown => ((globalThis as { readonly window?: unknown }).window === window ? Reflect.apply(first, undefined, its) : undefined) : first;
      const timer: unknown = Reflect.apply(globalThis[name], globalThis, [does, ...given]);
      if (name.startsWith('set')) timers.add(timer as NodeJS.Timeout);
      return timer;
    }])),
  });
  Object.assign(made, { defaultView: window });
  page = made;
  class Watcher {
    observe(): void {}
    unobserve(): void {}
    disconnect(): void {}
    takeRecords(): readonly unknown[] {
      return [];
    }
  }
  /** Says what changed once those who changed it are done. */
  class ChangeWatcher extends Watcher {
    readonly #tell: (records: readonly Changed[]) => void;
    #watched: Watched | undefined;
    #records: Changed[] = [];
    constructor(tell: (records: readonly Changed[]) => void) {
      super();
      this.#tell = tell;
    }
    override observe(of?: PageNode, how?: { readonly attributeFilter?: readonly string[] }): void {
      this.#watched = {
        of: of!,
        names: how?.attributeFilter ?? [],
        heard: (record) => {
          if (this.#records.push(record) > 1) return;
          queueMicrotask(() => {
            const records = this.#records;
            this.#records = [];
            if (this.#watched !== undefined) this.#tell(records);
          });
        },
      };
      watchers.add(this.#watched);
    }
    override disconnect(): void {
      if (this.#watched !== undefined) watchers.delete(this.#watched);
      this.#watched = undefined;
    }
  }
  const kept = new Map<string, string>();
  const marks = new Map<string, unknown>();
  const globals = {
    window,
    document: made,
    Element: PageElement,
    HTMLElement: PageElement,
    Node: PageNode,
    ResizeObserver: Watcher,
    MutationObserver: ChangeWatcher,
    IntersectionObserver: Watcher,
    localStorage: { getItem: (key: string) => kept.get(key) ?? null, setItem: (key: string, value: string) => void kept.set(key, value), removeItem: (key: string) => void kept.delete(key) },
    matchMedia: () => ({ matches: false, addEventListener: () => {}, removeEventListener: () => {} }),
    CSS: { highlights: marks, escape: (name: string) => name },
    Highlight: PageMark,
    StaticRange: class {},
    NodeFilter: { SHOW_TEXT: 4, FILTER_ACCEPT: 1, FILTER_REJECT: 2 },
    getComputedStyle: () => ({ getPropertyValue: () => '' }),
    requestAnimationFrame: (run: (now: number) => void) => (frames.set((asked += 1), run), asked),
    cancelAnimationFrame: (at: number) => void frames.delete(at),
    requestIdleCallback: (run: (time: object) => void) => setTimeout(run, 0, { timeRemaining: () => 50 }),
    cancelIdleCallback: (at: number) => clearTimeout(at),
    IS_REACT_ACT_ENVIRONMENT: true,
    __REACT_DEVTOOLS_GLOBAL_HOOK__: { isDisabled: false, supportsFiber: true, renderers: new Map(), inject: () => 1, checkDCE: () => {}, onCommitFiberUnmount: () => {}, onPostCommitFiberRoot: () => {}, onScheduleFiberRoot: () => {}, onCommitFiberRoot: (_: number, { current }: { readonly current: Fiber }) => read(current.child, []) },
  };
  for (const [name, value] of Object.entries(globals)) vi.stubGlobal(name, value);
  const root = make('div');
  made.appendChild(made.documentElement);
  made.documentElement.appendChild(made.body);
  made.body.appendChild(root);
  return {
    root,
    frame: () => {
      const now = frames;
      frames = new Map();
      for (const run of now.values()) run(performance.now());
      return now.size;
    },
    waiting: () => frames.size,
    marks,
    end: () => timers.forEach((timer) => clearTimeout(timer)),
  };
}
