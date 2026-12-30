/**
 * One terminal drawn on the page. What is on it is the service's (`hands/terminal/`): a picture of the screen as it is
 * followed, then what the program writes, in order; a new size too comes in its place among the words, so the two
 * screens never part. The window says how much it has drawn, and is sent no more than that allows. Questions programs
 * ask their terminal are answered by the service alone, else each would be answered twice.
 */

import type { FitAddon } from '@xterm/addon-fit';
import type { SearchAddon } from '@xterm/addon-search';
import type { WebglAddon } from '@xterm/addon-webgl';
import type { ITheme, Terminal } from '@xterm/xterm';

import { bridge } from './bridge.ts';
import { isDark } from './dress.ts';
import type { TerminalEngine } from './engines/terminal.ts';
import { copiedAnew } from './picturecopy.ts';
import { cleanPaste, keyFor, typedByHand, wheelGoes, type TermKey } from './termkeys.ts';
import type { Follow, Told } from './terminals.ts';

/** While the window is being dragged to a size, how long it has to rest before the program hears of it. */
const FIT_MS = 60;
/** The person doing something in it is said at most this often. */
const TOUCH_MS = 1000;

export interface Selected {
  readonly text: string;
  /** Where the selection ends, and the top of its first row, in pixels of the box. */
  readonly x: number;
  readonly y: number;
  readonly top: number;
}

export interface ViewSetup {
  readonly box: HTMLElement;
  readonly engine: TerminalEngine;
  readonly size: number;
  /** Follows a terminal, in this window's name for it; what it is told comes to `take`. */
  readonly follow: Follow;
  readonly write: (terminal: string, data: string) => void;
  readonly resize: (terminal: string, cols: number, rows: number) => void;
  /** A key the window keeps for itself (`termkeys.ts`). */
  readonly key: (key: Exclude<TermKey, 'program' | 'system' | 'app' | { readonly send: string }>) => void;
  readonly selected: (selected: Selected | undefined) => void;
  /** A link was followed. */
  readonly open: (address: string) => void;
  /** The pointer is over a link, or left it. */
  readonly link: (over: boolean) => void;
  readonly touched: (terminal: string) => void;
  readonly found: (at: number, of: number) => void;
  /** The second of two shown at once. */
  readonly beside?: boolean;
}

/** The colours of the page, as the drawing engine takes them: read where the terminal stands, so both themes and the accent hold. */
const COLOURS = ['black', 'red', 'green', 'yellow', 'blue', 'magenta', 'cyan', 'white', 'brightBlack', 'brightRed', 'brightGreen', 'brightYellow', 'brightBlue', 'brightMagenta', 'brightCyan', 'brightWhite', 'foreground', 'background', 'cursor', 'cursorAccent', 'selectionBackground', 'selectionInactiveBackground', 'scrollbarSliderBackground', 'scrollbarSliderHoverBackground', 'scrollbarSliderActiveBackground'] as const;
const cssName = (name: string): string => `--term-${name.replace(/[A-Z]/g, (letter) => `-${letter.toLowerCase()}`)}`;

let ink: CanvasRenderingContext2D | null | undefined;
/** Any colour the page can compute as #rrggbb, or #rrggbbaa when something shows through it. */
function hex(colour: string): string {
  ink ??= Object.assign(document.createElement('canvas'), { width: 1, height: 1 }).getContext('2d', { willReadFrequently: true });
  if (ink === null) return '#808080';
  ink.clearRect(0, 0, 1, 1);
  ink.fillStyle = colour;
  ink.fillRect(0, 0, 1, 1);
  const [red = 0, green = 0, blue = 0, alpha = 255] = ink.getImageData(0, 0, 1, 1).data;
  return `#${[red, green, blue, ...(alpha === 255 ? [] : [alpha])].map((part) => part.toString(16).padStart(2, '0')).join('')}`;
}
/** Its ground is the page's (`.tscreen`), which may let what is behind the window through: the engine draws none over it, and no line by the scrollbar. */
const onGlass = (theme: ITheme): ITheme => ({ ...theme, background: `${(theme.background ?? '#000000').slice(0, 7)}00`, overviewRulerBorder: '#00000000' });
/**
 * The engine never wipes the surface it draws on: its own ground is meant to cover what was drawn last. With no ground
 * two drawings in one frame would lie over each other, and the edges of letters come out too heavy on a dark window and
 * too thin on a light one. So the surface is wiped before each drawing, and takes the edges as one that is seen through.
 * False when the engine is not made as this knows it: then it is not to draw this way.
 */
function seeThrough(gl: WebglAddon): boolean {
  const renderer = (gl as unknown as { readonly _renderer?: { readonly _gl?: WebGL2RenderingContext; renderRows?: (start: number, end: number) => void } })._renderer;
  const [surface, draw] = [renderer?._gl, renderer?.renderRows];
  if (renderer === undefined || surface === undefined || draw === undefined) return false;
  surface.blendFunc = (from, to) => surface.blendFuncSeparate(from, to, surface.ONE, to);
  surface.blendFunc(surface.SRC_ALPHA, surface.ONE_MINUS_SRC_ALPHA);
  renderer.renderRows = (start, end) => {
    surface.clear(surface.COLOR_BUFFER_BIT);
    draw.call(renderer, start, end);
  };
  return true;
}
export function themeOf(box: HTMLElement): ITheme {
  const probe = document.createElement('i');
  probe.hidden = true;
  box.append(probe);
  const theme: Record<string, string> = {};
  for (const name of COLOURS) {
    probe.style.color = `var(${cssName(name)})`;
    theme[name] = hex(getComputedStyle(probe).color);
  }
  probe.remove();
  return theme;
}

export class TermView {
  /** The one on the page now, for the self-test: what it shows is drawn, not written in the page. */
  static current: TermView | undefined;
  readonly term: Terminal;
  readonly #setup: ViewSetup;
  readonly #fit: FitAddon;
  readonly #search: SearchAddon;
  readonly #watch: ResizeObserver;
  #theme: ITheme;
  /** The one followed: typed words go to it. */
  #id: string | undefined;
  /** The agent's, and not taken over: only the person's own typing goes in, not what the window reports by itself. */
  #lent = false;
  #stop: (() => void) | undefined;
  /** Characters given to the screen, and those said to be drawn. */
  #given = 0;
  #drawn = 0;
  #said = 0;
  #asked = '';
  #fitTimer: number | undefined;
  #touchedAt = 0;
  /** Words sent, to tell whether what an input method put in has gone (`#catchCommits`). */
  #sends = 0;
  readonly #onDispose: (() => void)[] = [];

  constructor(setup: ViewSetup) {
    this.#setup = setup;
    const { engine, box } = setup;
    this.#theme = themeOf(box);
    const mac = bridge.platform === 'darwin';
    const term = new engine.Terminal({
      allowProposedApi: true,
      cols: 80,
      rows: 24,
      allowTransparency: true,
      theme: onGlass(this.#theme),
      fontFamily: getComputedStyle(document.documentElement).getPropertyValue('--mono').trim(),
      fontSize: setup.size,
      lineHeight: 1.25,
      fontWeightBold: '600',
      cursorBlink: false,
      cursorInactiveStyle: 'outline',
      // As many as the service keeps.
      scrollback: 5000,
      // A new size as Windows' console takes it, as the service's screen does (`WINDOWS_CONSOLE` in `hands/terminal/screen.ts`).
      ...(bridge.platform === 'win32' ? { windowsPty: { backend: 'conpty', buildNumber: 21376 } } : {}),
      // How wide the scrollbar is, with the places of the words found on it.
      overviewRuler: { width: 8 },
      // Colours programs choose for a dark screen stay readable on a light one.
      minimumContrastRatio: 4.5,
      macOptionClickForcesSelection: true,
      rightClickSelectsWord: false,
      linkHandler: { activate: (event, uri) => this.#open(event, uri), hover: () => setup.link(true), leave: () => setup.link(false) },
    });
    this.term = term;
    this.#fit = new engine.FitAddon();
    this.#search = new engine.SearchAddon();
    term.loadAddon(this.#fit);
    term.loadAddon(this.#search);
    term.loadAddon(new engine.WebLinksAddon((event, uri) => this.#open(event, uri), { hover: () => setup.link(true), leave: () => setup.link(false) }));
    // The widths of characters as the service counts them.
    term.loadAddon(new engine.Unicode11Addon());
    term.unicode.activeVersion = '11';
    this.#leaveAnswers();
    term.open(box);
    try {
      const gl = new engine.WebglAddon();
      // The computer took the drawing surface back: the page's own elements draw it from here on.
      gl.onContextLoss(() => gl.dispose());
      term.loadAddon(gl);
      if (!seeThrough(gl)) gl.dispose();
    } catch {
      // No such surface on this computer: drawn with the page's own elements.
    }
    term.attachCustomKeyEventHandler((event) => {
      const key = keyFor(event, bridge.platform, term.hasSelection());
      if (key === 'program') return true;
      if (key === 'system' || key === 'app') return false;
      event.preventDefault();
      if (typeof key === 'object' && 'send' in key) this.#send(key.send);
      else if (key === 'copy') void this.copy().then(() => event.ctrlKey && !event.shiftKey && term.clearSelection());
      else if (key === 'paste') void this.paste();
      else if (key === 'all') term.selectAll();
      else setup.key(key);
      return false;
    });
    term.onData((data) => {
      if (this.#lent && !typedByHand(data)) return;
      this.#send(data);
    });
    // Reports of the mouse in the old form, whose bytes are no characters.
    term.onBinary((data) => !this.#lent && this.#send(data));
    term.attachCustomWheelEventHandler(() => wheelGoes({ lent: this.#lent, full: term.buffer.active.type === 'alternate', mouse: term.modes.mouseTrackingMode !== 'none' }));
    let selecting = false;
    const select = (): void => {
      if (!selecting) this.#select();
    };
    term.onSelectionChange(select);
    // Shown once the person has let go, not while the mouse still draws it.
    box.addEventListener('mousedown', () => (selecting = true));
    const up = (): void => {
      if (!selecting) return;
      selecting = false;
      this.#select();
    };
    window.addEventListener('mouseup', up);
    term.onScroll(select);
    const touch = (): void => {
      if (this.#id === undefined || performance.now() - this.#touchedAt < TOUCH_MS) return;
      this.#touchedAt = performance.now();
      setup.touched(this.#id);
    };
    box.addEventListener('wheel', touch, { passive: true });
    box.addEventListener('mousedown', touch);
    this.#search.onDidChangeResults(({ resultIndex, resultCount }) => setup.found(resultIndex, resultCount));
    this.#catchCommits();
    // What is pasted goes in as words, never as keys. Before the engine's own hearing of it.
    box.addEventListener(
      'paste',
      (event) => {
        event.preventDefault();
        event.stopPropagation();
        this.put(event.clipboardData?.getData('text/plain') ?? '');
      },
      true,
    );
    // Its keys are its own: what the terminal or the program takes never reaches the app's shortcuts.
    const keys = (event: KeyboardEvent): void => {
      if (keyFor(event, bridge.platform, term.hasSelection()) !== 'app') event.stopPropagation();
    };
    box.addEventListener('keydown', keys);
    this.#watch = new ResizeObserver(() => this.#fitSoon());
    this.#watch.observe(box);
    if (setup.beside !== true) TermView.current = this;
    this.#onDispose.push(() => window.removeEventListener('mouseup', up));
  }
  /** Shows this one: followed from now on, from a picture of its screen. `lent`: the agent's, not taken over. */
  show(terminal: { readonly id: string; readonly lent: boolean } | undefined): void {
    this.#lent = terminal?.lent === true;
    if (terminal?.id === this.#id) return;
    this.#id = terminal?.id;
    this.#follow();
  }
  /** Followed afresh: the way to the service broke and is there again, and with it went the old following. */
  again(): void {
    this.#follow();
  }
  #follow(): void {
    this.#stop?.();
    this.#stop = undefined;
    this.#given = this.#drawn = this.#said = 0;
    this.#asked = '';
    if (this.#id === undefined) return void this.term.reset();
    const { foreground = '#ffffff', background = '#000000' } = this.#theme;
    const dark = isDark();
    const following = this.#setup.follow(this.#id, { foreground, background, dark }, (told) => this.#take(told, (characters) => following.seen(characters)));
    this.#stop = following.stop;
    this.#fitNow();
  }

  #take(told: Told, seen: (characters: number) => void): void {
    const { term } = this;
    const draw = (text: string, length: number): void => {
      this.#given += length;
      const until = this.#given;
      term.write(text, () => {
        this.#drawn = Math.max(this.#drawn, until);
        // Said when all of it is drawn, or a good part of a long run.
        if (this.#drawn < this.#given && this.#drawn - this.#said < 32 * 1024) return;
        this.#said = this.#drawn;
        seen(this.#drawn);
      });
    };
    if ('screen' in told) {
      term.write('', () => term.resize(told.cols, told.rows));
      // Begun afresh in the same write as the picture, so no empty screen is ever drawn between them.
      draw(`\x1bc${told.screen}`, told.screen.length);
    } else if ('data' in told) draw(told.data, told.data.length);
    else if ('cleared' in told) term.write('', () => term.clear());
    else term.write('', () => term.resize(told.cols, told.rows));
  }

  #send(data: string): void {
    if (this.#id === undefined) return;
    this.#sends += 1;
    this.#setup.write(this.#id, data);
  }
  /** Words put in as if pasted. */
  put(text: string): void {
    const clean = cleanPaste(text);
    if (clean !== '') this.term.paste(clean);
  }
  async paste(): Promise<void> {
    const text = await bridge.call('terminal.paste');
    if (typeof text === 'string') this.put(text);
  }
  async copy(): Promise<void> {
    if (!this.term.hasSelection()) return;
    copiedAnew();
    await bridge.call('terminal.copy', this.term.getSelection());
  }
  focus(): void {
    this.term.focus();
  }

  /** What is on the screen, as text; `whole`: with what scrolled away. */
  text(whole = false): string {
    const { active } = this.term.buffer;
    const from = whole ? 0 : active.baseY;
    return Array.from({ length: (whole ? active.length : active.baseY + this.term.rows) - from }, (_, at) => active.getLine(from + at)?.translateToString(true) ?? '')
      .join('\n')
      .trimEnd();
  }

  /** How many letters this box has room for. */
  room(): { readonly cols: number; readonly rows: number } | undefined {
    const size = this.#fit.proposeDimensions();
    return size !== undefined && Number.isFinite(size.cols) && Number.isFinite(size.rows) ? { cols: size.cols, rows: size.rows } : undefined;
  }

  /** The theme or the accent changed. */
  look(): void {
    const theme = themeOf(this.#setup.box);
    if (JSON.stringify(theme) === JSON.stringify(this.#theme)) return;
    this.#theme = theme;
    this.term.options.theme = onGlass(theme);
    // Programs that ask for the colours are told the new ones from now on.
    this.#follow();
  }
  font(size: number): void {
    if (this.term.options.fontSize === size) return;
    this.term.options.fontSize = size;
    this.#fitNow();
  }

  find(words: string, back = false, grow = false): void {
    if (words === '') {
      this.#search.clearDecorations();
      this.term.clearSelection();
      this.#setup.found(-1, 0);
      return;
    }
    const { yellow = '#b58900', cursor = '#ffffff', background = '#000000' } = this.#theme;
    const decorations = { matchBackground: mix(yellow, background, 0.35), matchOverviewRuler: yellow, activeMatchBackground: mix(yellow, background, 0.75), activeMatchBorder: cursor, activeMatchColorOverviewRuler: cursor };
    if (back) this.#search.findPrevious(words, { decorations });
    else this.#search.findNext(words, { decorations, incremental: grow });
  }

  dispose(): void {
    if (TermView.current === this) TermView.current = undefined;
    this.#stop?.();
    this.#watch.disconnect();
    window.clearTimeout(this.#fitTimer);
    for (const over of this.#onDispose) over();
    this.term.dispose();
  }

  #fitSoon(): void {
    window.clearTimeout(this.#fitTimer);
    this.#fitTimer = window.setTimeout(() => this.#fitNow(), FIT_MS);
  }
  /** The size this box has room for, asked of the service; it comes back among the words, and is drawn then. */
  #fitNow(): void {
    const { box } = this.#setup;
    if (this.#id === undefined || box.clientWidth < 40 || box.clientHeight < 20) return;
    const size = this.room();
    if (size === undefined) return;
    const asked = `${this.#id} ${String(size.cols)} ${String(size.rows)}`;
    if (asked === this.#asked) return;
    this.#asked = asked;
    this.#setup.resize(this.#id, size.cols, size.rows);
  }

  #select(): void {
    const text = this.term.getSelection();
    const at = this.term.getSelectionPosition();
    if (at === undefined || text.trim() === '') return this.#setup.selected(undefined);
    const screen = this.term.element?.querySelector<HTMLElement>('.xterm-screen');
    if (screen === null || screen === undefined) return;
    const down = (row: number): number => ((row - this.term.buffer.active.viewportY) / this.term.rows) * screen.clientHeight;
    this.#setup.selected({ text, x: (at.end.x / this.term.cols) * screen.clientWidth, y: down(at.end.y + 1), top: down(at.start.y) });
  }

  #open(event: MouseEvent, uri: string): void {
    // With ⌘ (Ctrl elsewhere): a plain click is the program's, or the start of a selection.
    if ((bridge.platform === 'darwin' ? event.metaKey : event.ctrlKey) && /^https?:\/\//i.test(uri)) this.#setup.open(uri);
  }

  /** What programs ask their terminal is answered beside the shell (`hands/terminal/screen.ts`); here it is let go. */
  #leaveAnswers(): void {
    const { parser } = this.term;
    const quiet = (): boolean => true;
    for (const id of [{ final: 'c' }, { prefix: '>', final: 'c' }, { prefix: '=', final: 'c' }, { final: 'n' }, { prefix: '?', final: 'n' }, { prefix: '>', final: 'q' }, { intermediates: '$', final: 'p' }, { prefix: '?', intermediates: '$', final: 'p' }]) parser.registerCsiHandler(id, quiet);
    for (const id of [{ intermediates: '$', final: 'q' }, { intermediates: '+', final: 'q' }]) parser.registerDcsHandler(id, quiet);
    for (const code of [4, 10, 11, 12]) parser.registerOscHandler(code, (data) => data.includes('?'));
  }

  /**
   * Characters an input method puts in without composing them (a full-width comma, a word picked from its list) can
   * arrive after the engine has looked for them (xterm.js 5835): sent here when it did not.
   */
  #catchCommits(): void {
    const area = this.term.textarea;
    if (area === undefined) return;
    let method = false;
    let composing = false;
    area.addEventListener('compositionstart', () => (composing = true));
    area.addEventListener('compositionend', () => (composing = false));
    area.addEventListener('keydown', (event) => (method = event.keyCode === 229), true);
    area.addEventListener(
      'input',
      (event) => {
        const { data, inputType } = event as InputEvent;
        if (!method || composing || inputType !== 'insertText' || data === null || data === '') return;
        const sends = this.#sends;
        window.setTimeout(() => {
          if (this.#sends === sends) this.#send(data);
        }, 10);
      },
      true,
    );
  }
}

/** A colour over another, `share` of it (both #rrggbb; anything after is left out). */
export function mix(over: string, under: string, share: number): string {
  const parts = (colour: string): number[] => [1, 3, 5].map((at) => Number.parseInt(colour.slice(at, at + 2), 16));
  const below = parts(under);
  return `#${parts(over).map((part, at) => Math.round(part * share + below[at]! * (1 - share)).toString(16).padStart(2, '0')).join('')}`;
}
