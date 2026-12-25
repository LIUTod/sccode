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
}

class PageNode extends Place {
  parentNode: PageNode | null = null;
  readonly childNodes: PageNode[] = [];
  readonly nodeType: number;
  readonly nodeName: string;
  nodeValue: string | null;
  constructor(type: number, name: string, text: string | null = null) {
    super();
    this.nodeType = type;
    this.nodeName = name;
    this.nodeValue = text;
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
    return child;
  }
  appendChild(child: PageNode): PageNode {
    return this.insertBefore(child, null);
  }
  removeChild(child: PageNode): PageNode {
    this.childNodes.splice(this.childNodes.indexOf(child), 1);
    child.parentNode = null;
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
    for (const size of ['offsetHeight', 'offsetWidth', 'clientHeight', 'clientWidth', 'scrollHeight', 'scrollWidth', 'scrollTop', 'scrollLeft']) this[size] = 0;
  }
  setAttribute(name: string, value: unknown): void {
    this.attributes.set(name, String(value));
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
  get children(): PageElement[] {
    return this.childNodes.filter((one) => one instanceof PageElement);
  }
  get lastElementChild(): PageElement | null {
    return this.children.at(-1) ?? null;
  }
  get classList(): { readonly contains: (name: string) => boolean } {
    return { contains: (name) => (this.getAttribute('class') ?? '').split(' ').includes(name) };
  }
  get dataset(): Record<string, string> {
    return Object.fromEntries([...this.attributes].flatMap(([name, value]) => (name.startsWith('data-') ? [[name.slice(5).replace(/-(\w)/g, (_, one: string) => one.toUpperCase()), value]] : [])));
  }
  /** By one name: a tag, a class, or an attribute that is there. */
  matches(selector: string): boolean {
    const [, dot, name] = /^(\.|\[)?([\w-]+)\]?$/.exec(selector) ?? [];
    return name !== undefined && (dot === '.' ? this.classList.contains(name) : dot === '[' ? this.hasAttribute(name) : this.tagName.toLowerCase() === name);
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
  getBoundingClientRect(): object {
    return { top: 0, bottom: 0, left: 0, right: 0, width: 0, height: 0 };
  }
  getAnimations(): readonly unknown[] {
    return [];
  }
  scrollTo(): void {}
  focus(): void {}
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
}

/** Before React is loaded: the page, and an ear for what React draws. */
export function openPage(): Page {
  const make = (tag: string): PageElement => new PageElement(tag.toUpperCase());
  let frames = new Map<number, (now: number) => void>();
  let asked = 0;
  const page = Object.assign(new PageElement('#document'), {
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
    // Walked from its end backwards.
    createTreeWalker: (of: PageNode) => {
      const texts = of.texts();
      return { lastChild: () => texts.at(-1) ?? null, previousNode: () => (texts.pop(), texts.at(-1) ?? null) };
    },
    getSelection: () => null,
    hasFocus: () => true,
    getAnimations: () => [],
  });
  const window = Object.assign(new Place(), {
    document: page,
    HTMLIFrameElement: class {},
    innerWidth: 1000,
    innerHeight: 760,
    // Those there are when they are asked for: a test's own clock takes their place.
    ...Object.fromEntries((['setTimeout', 'clearTimeout', 'setInterval', 'clearInterval'] as const).map((name) => [name, (...given: readonly unknown[]): unknown => Reflect.apply(globalThis[name], globalThis, given)])),
  });
  Object.assign(page, { defaultView: window });
  class Watcher {
    observe(): void {}
    unobserve(): void {}
    disconnect(): void {}
    takeRecords(): readonly unknown[] {
      return [];
    }
  }
  const kept = new Map<string, string>();
  const marks = new Map<string, unknown>();
  const globals = {
    window,
    document: page,
    Element: PageElement,
    HTMLElement: PageElement,
    Node: PageNode,
    ResizeObserver: Watcher,
    MutationObserver: Watcher,
    IntersectionObserver: Watcher,
    localStorage: { getItem: (key: string) => kept.get(key) ?? null, setItem: (key: string, value: string) => void kept.set(key, value), removeItem: (key: string) => void kept.delete(key) },
    matchMedia: () => ({ matches: false, addEventListener: () => {}, removeEventListener: () => {} }),
    CSS: { highlights: marks },
    Highlight: class {},
    StaticRange: class {},
    NodeFilter: { SHOW_TEXT: 4 },
    getComputedStyle: () => ({ getPropertyValue: () => '' }),
    requestAnimationFrame: (run: (now: number) => void) => (frames.set((asked += 1), run), asked),
    cancelAnimationFrame: (at: number) => void frames.delete(at),
    IS_REACT_ACT_ENVIRONMENT: true,
    __REACT_DEVTOOLS_GLOBAL_HOOK__: { isDisabled: false, supportsFiber: true, renderers: new Map(), inject: () => 1, checkDCE: () => {}, onCommitFiberUnmount: () => {}, onPostCommitFiberRoot: () => {}, onScheduleFiberRoot: () => {}, onCommitFiberRoot: (_: number, { current }: { readonly current: Fiber }) => read(current.child, []) },
  };
  for (const [name, value] of Object.entries(globals)) vi.stubGlobal(name, value);
  const root = make('div');
  page.body.appendChild(root);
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
  };
}
