/**
 * The screen beside each terminal: a headless emulator given every byte the program writes, so what is on the screen
 * now can be read as text — a progress bar has one last state, a full-screen program is what it drew, not the pieces
 * it drew it with — and a face that connects later can begin from a picture of it. It is the one that answers a
 * program's questions about its terminal (where the cursor is, which colours); the window's copy never does, or each
 * would be answered twice.
 *
 * Shells that mark their prompt (OSC 133: A it begins, B it ends, C a command runs, D how it ended; OSC 7: the
 * folder) tell exactly what stands at the prompt, what runs and how it ended.
 */

import { createRequire } from 'node:module';

import type { IBuffer, IMarker, Terminal } from '@xterm/headless';

import { asWindows } from '../gitbash.ts';

const require = createRequire(import.meta.url);

/** Loaded with the first terminal: a service whose person opens none does not carry them. */
let loaded: { Terminal: typeof Terminal; SerializeAddon: new () => Serializer; Unicode11Addon: new () => { activate(terminal: Terminal): void; dispose(): void } } | undefined;
interface Serializer {
  activate(terminal: Terminal): void;
  dispose(): void;
  serialize(options?: { scrollback?: number }): string;
}
const engines = (): NonNullable<typeof loaded> =>
  (loaded ??= {
    ...(require('@xterm/headless') as { Terminal: typeof Terminal }),
    ...(require('@xterm/addon-serialize') as { SerializeAddon: new () => Serializer }),
    ...(require('@xterm/addon-unicode11') as { Unicode11Addon: new () => { activate(terminal: Terminal): void; dispose(): void } }),
  });

/** Lines kept above the screen. */
export const SCROLLBACK = 5000;

/**
 * How Windows' console takes a new size, said to the emulator there: the console keeps no lines above its screen, so a
 * taller one has empty rows below the cursor, where the emulator alone would bring lines back from above. The two would
 * then disagree on the row of the cursor, and what a program draws next would stand over older lines. The console is the one
 * that comes with the app, whatever the build of Windows; from this build on it wraps lines anew by itself.
 */
export const WINDOWS_CONSOLE = { backend: 'conpty', buildNumber: 21376 } as const;

export interface Colors {
  readonly foreground: string;
  readonly background: string;
  readonly dark: boolean;
}
const DARK: Colors = { foreground: '#f1f3f8', background: '#14151a', dark: true };

/** A place in what was printed, to ask later what came after it. */
export interface Mark {
  readonly marker: IMarker | undefined;
  /** The rows of the screen above it, as they were, and how they were drawn. */
  readonly above?: string;
}

export interface Command {
  readonly line: string;
  /** How it ended; not there while it runs. */
  readonly code?: number;
}

/** `#1a2b3c` as a terminal says a colour. */
const said = (color: string): string => {
  const parts = /^#([0-9a-f]{2})([0-9a-f]{2})([0-9a-f]{2})/i.exec(color)?.slice(1) ?? ['00', '00', '00'];
  return `rgb:${parts.map((part) => part + part).join('/')}`.toLowerCase();
};

/** Private modes the serializer leaves out, which what is drawn next depends on: the cursor hidden, how the mouse is told. */
const KEPT_MODES: ReadonlySet<number> = new Set([25, 1005, 1006, 1015, 1016]);

export class Screen {
  readonly #term: Terminal;
  readonly #serializer: Serializer;
  /** What the window looks like now, for programs that choose their colours by it. */
  colors: Colors = DARK;
  title = '';
  /** The folder the shell last said it is in. */
  cwd: string | undefined;
  /** Whether the shell stands at its prompt, runs something, or does not say (no marks). */
  at: 'prompt' | 'running' | 'unknown' = 'unknown';
  /** The command running, or the last one that ran, as it stood at the prompt. */
  command: Command | undefined;
  /** Commands that ended so far, so a wait can tell the next one's end. */
  ended = 0;
  /** Prompts the shell marked so far; of one that marks none, how often it told its folder, which it does with each. */
  prompts = 0;
  /** Called when the title, the folder, the prompt or the kind of screen changed. */
  onChange: () => void = () => undefined;
  #prompt: { readonly marker: IMarker | undefined; readonly col: number } | undefined;
  /** Modes of `KEPT_MODES` that are not as a terminal starts. */
  readonly #modes = new Map<number, boolean>();
  #cursor: string | undefined;

  constructor(setup: { readonly cols: number; readonly rows: number; readonly scrollback?: number; readonly reply: (data: string) => void; readonly platform?: NodeJS.Platform; /** Its shell runs on a server: the folders it tells of are there. */ readonly there?: boolean }) {
    const { Terminal, SerializeAddon, Unicode11Addon } = engines();
    const term = new Terminal({ cols: setup.cols, rows: setup.rows, scrollback: setup.scrollback ?? SCROLLBACK, allowProposedApi: true, ...((setup.platform ?? process.platform) === 'win32' ? { windowsPty: WINDOWS_CONSOLE } : {}) });
    this.#term = term;
    this.#serializer = new SerializeAddon();
    term.loadAddon(this.#serializer);
    // The widths of the window's own copy (`termview`): else its columns and these would drift apart.
    term.loadAddon(new Unicode11Addon());
    term.unicode.activeVersion = '11';
    term.onData(setup.reply);
    term.onTitleChange((title) => {
      this.title = title;
      this.onChange();
    });
    term.buffer.onBufferChange(() => this.onChange());
    const { parser } = term;
    parser.registerOscHandler(133, (data) => this.#shellSays(data));
    parser.registerOscHandler(7, (data) => {
      const path = /^file:\/\/[^/]*(\/.*)$/.exec(data)?.[1];
      if (path === undefined) return false;
      let folder = path;
      try {
        folder = decodeURIComponent(path);
      } catch {
        // A folder with a % in its name, written as it is.
      }
      // On Windows a drive comes as `/C:/a`, or as `/c/a` from Git's bash.
      this.cwd = setup.there === true ? folder : /^\/[A-Za-z]:\//.test(folder) ? folder.slice(1) : asWindows(folder);
      if (this.at === 'unknown') this.prompts += 1;
      this.onChange();
      return true;
    });
    for (const [code, which] of [[10, 'foreground'], [11, 'background'], [12, 'foreground']] as const) {
      parser.registerOscHandler(code, (data) => {
        if (data !== '?') return false;
        setup.reply(`\x1b]${String(code)};${said(this.colors[which])}\x1b\\`);
        return true;
      });
    }
    parser.registerCsiHandler({ prefix: '?', final: 'n' }, (params) => {
      if (params[0] !== 996) return false;
      setup.reply(`\x1b[?997;${this.colors.dark ? '1' : '2'}n`);
      return true;
    });
    const mode = (on: boolean) => (params: readonly (number | number[])[]): boolean => {
      for (const one of params) if (typeof one === 'number' && KEPT_MODES.has(one)) this.#modes.set(one, on);
      return false;
    };
    parser.registerCsiHandler({ prefix: '?', final: 'h' }, mode(true));
    parser.registerCsiHandler({ prefix: '?', final: 'l' }, mode(false));
    parser.registerCsiHandler({ intermediates: ' ', final: 'q' }, (params) => {
      this.#cursor = `\x1b[${String(params[0] ?? 0)} q`;
      return false;
    });
    parser.registerEscHandler({ final: 'c' }, () => {
      this.#modes.clear();
      this.#cursor = undefined;
      return false;
    });
  }

  get cols(): number {
    return this.#term.cols;
  }
  get rows(): number {
    return this.#term.rows;
  }
  /** A full-screen program has the screen (an editor, a pager, another agent). */
  get full(): boolean {
    return this.#term.buffer.active.type === 'alternate';
  }
  get applicationCursor(): boolean {
    return this.#term.modes.applicationCursorKeysMode;
  }
  get bracketedPaste(): boolean {
    return this.#term.modes.bracketedPasteMode;
  }
  /** Where the cursor stands on the screen, from 1. */
  get cursor(): { readonly row: number; readonly col: number } {
    const { cursorX, cursorY } = this.#term.buffer.active;
    return { row: cursorY + 1, col: cursorX + 1 };
  }

  /** Gives the program's bytes; `done` once they are on the screen, in the order given. */
  write(data: string, done?: () => void): void {
    this.#term.write(data, done);
  }

  resize(cols: number, rows: number): void {
    this.#term.resize(cols, rows);
  }

  /** Takes away everything but the line the cursor is on. */
  clear(): void {
    this.#term.clear();
  }

  dispose(): void {
    this.#term.dispose();
  }

  #shellSays(data: string): boolean {
    const [what, code] = data.split(';');
    if (what === 'B') {
      this.#prompt = { marker: this.#term.registerMarker(0), col: this.#term.buffer.active.cursorX };
      this.prompts += 1;
      this.at = 'prompt';
    } else if (what === 'C') {
      // Only the first since the prompt: a shell that marks each part of a line says it several times.
      if (this.at === 'prompt') {
        const line = this.typed().trimEnd();
        if (line !== '') this.command = { line };
      }
      this.at = 'running';
    } else if (what === 'D') {
      if (this.at === 'running') {
        this.ended += 1;
        const ended = Number(code);
        if (this.command !== undefined && this.command.code === undefined) this.command = { ...this.command, ...(code === undefined || code === '' || !Number.isInteger(ended) ? {} : { code: ended }) };
      }
    } else if (what !== 'A') return false;
    this.onChange();
    return true;
  }

  /** Whether nothing was written in a cell; the second half of a wide character is not empty. */
  #empty(buffer: IBuffer, y: number, x: number): boolean {
    const cell = buffer.getLine(y)?.getCell(x);
    return cell === undefined || (cell.getChars() === '' && cell.getWidth() === 1);
  }

  /** Whether the row after `y` begins with a wide character that had no room at the end of it: its last cell stayed empty. */
  #short(buffer: IBuffer, y: number): boolean {
    const { cols } = this.#term;
    return this.#empty(buffer, y, cols - 1) && !this.#empty(buffer, y, cols - 2) && buffer.getLine(y + 1)?.getCell(0)?.getWidth() === 2;
  }

  /**
   * Whether the line in row `y` goes on in the next. The terminal keeps a mark for that, which some shells undo as they
   * draw; `filled`: a row written up to its edge counts too.
   */
  #folds(buffer: IBuffer, y: number, filled: boolean): boolean {
    const next = buffer.getLine(y + 1);
    if (next === undefined || next.isWrapped) return next !== undefined;
    return filled && (!this.#empty(buffer, y, this.#term.cols - 1) || this.#short(buffer, y));
  }

  /** The rows `from` to `to` of a buffer, folded lines put back together; `startCol`: where the first begins, in cells. */
  #joined(buffer: IBuffer, from: number, to: number, startCol = 0, filled = false): string[] {
    const lines: string[] = [];
    let on = false;
    for (let y = Math.max(0, from); y <= to; y += 1) {
      const line = buffer.getLine(y);
      if (line === undefined) break;
      const goesOn = y < to && this.#folds(buffer, y, filled);
      // Cells to the edge are part of a line that goes on in the next row; otherwise what is blank at its end is not text.
      const text = line.translateToString(!goesOn, y === from ? startCol : 0, goesOn && this.#short(buffer, y) ? this.#term.cols - 1 : undefined);
      if (on && lines.length > 0) lines[lines.length - 1] += text;
      else lines.push(text);
      on = goesOn;
    }
    return lines.map((line) => line.replace(/\s+$/, ''));
  }

  /** The last row with something on it, or the cursor's. */
  #end(buffer: IBuffer): number {
    const cursor = buffer.baseY + buffer.cursorY;
    let end = buffer.baseY + this.#term.rows - 1;
    while (end > cursor && buffer.getLine(end)?.translateToString(true).trim() === '') end -= 1;
    return end;
  }

  /** What stands on the screen now, blank lines at its end left out. */
  text(): string[] {
    const buffer = this.#term.buffer.active;
    let lines: string[];
    if (this.full) lines = Array.from({ length: this.#term.rows }, (_, y) => (buffer.getLine(buffer.baseY + y)?.translateToString(true) ?? '').replace(/\s+$/, ''));
    else {
      // A line folded over the top edge is read from its beginning.
      let top = buffer.baseY;
      while (top > 0 && buffer.getLine(top)?.isWrapped === true) top -= 1;
      lines = this.#joined(buffer, top, this.#end(buffer));
    }
    while (lines.at(-1) === '') lines.pop();
    return lines;
  }

  /**
   * What is drawn reversed, or on a colour of its own, by its row: how a menu shows the line it is on when no sign
   * stands before it. Left out when it is most of the screen, which says nothing.
   */
  marked(): { readonly row: number; readonly text: string }[] {
    const buffer = this.#term.buffer.active;
    const found: { row: number; text: string; reversed: boolean }[] = [];
    const cell = buffer.getNullCell();
    for (let y = 0; y < this.#term.rows; y += 1) {
      const line = buffer.getLine(buffer.baseY + y);
      if (line === undefined) continue;
      let run: { text: string; reversed: boolean } | undefined;
      const close = (): void => {
        if (run !== undefined && run.text.trim() !== '') found.push({ row: y + 1, text: run.text.replace(/\s+$/, ''), reversed: run.reversed });
        run = undefined;
      };
      for (let x = 0; x < this.#term.cols; x += 1) {
        const at = line.getCell(x, cell);
        if (at === undefined || at.getWidth() === 0) continue;
        const reversed = at.isInverse() !== 0;
        if (!reversed && at.isBgDefault()) {
          close();
          continue;
        }
        if (run !== undefined && run.reversed !== reversed) close();
        run = { text: (run?.text ?? '') + (at.getChars() === '' ? ' ' : at.getChars()), reversed };
      }
      close();
    }
    const some = (list: typeof found): { row: number; text: string }[] | undefined => (list.length > 0 && list.length <= 6 ? list.map(({ row, text }) => ({ row, text })) : undefined);
    return some(found.filter((one) => one.reversed)) ?? some(found.filter((one) => !one.reversed)) ?? [];
  }

  /**
   * The rows of a screenful that stand above a line, with how they are drawn: many menus write the same words again and
   * move only the colour of the one chosen.
   */
  #above(line: number): string {
    const buffer = this.#term.buffer.normal;
    const from = line - this.#term.rows + 1;
    const cell = buffer.getNullCell();
    let drawn = '';
    let last = '';
    for (let y = Math.max(0, from); y < line; y += 1) {
      const row = buffer.getLine(y);
      for (let x = 0; row !== undefined && x < this.#term.cols; x += 1) {
        const at = row.getCell(x, cell);
        if (at === undefined) continue;
        const how = at.isAttributeDefault() ? '' : `${String(at.isInverse())},${String(at.isBold())},${String(at.isDim())},${String(at.isUnderline())},${String(at.getFgColorMode())}:${String(at.getFgColor())},${String(at.getBgColorMode())}:${String(at.getBgColor())}`;
        if (how !== last) drawn += `${String(y - from)}.${String(x)} ${how};`;
        last = how;
      }
    }
    return `${this.#joined(buffer, from, line - 1).join('\n')}\n${drawn}`;
  }

  /** Where the cursor is now, to ask later what came after it. */
  mark(): Mark {
    const marker = this.full ? undefined : this.#term.registerMarker(0);
    return marker === undefined ? { marker } : { marker, above: this.#above(marker.line) };
  }

  /**
   * What was printed since a mark, its line included; `lost`: some of it has scrolled away, or the mark was not kept;
   * `redrawn`: the program went back and wrote over what stood above the mark (a menu that moves its choice).
   */
  since(mark: Mark): { readonly lines: string[]; readonly lost: boolean; readonly redrawn: boolean } {
    const buffer = this.#term.buffer.normal;
    const lost = mark.marker === undefined || mark.marker.line < 0;
    const lines = this.#joined(buffer, lost ? 0 : mark.marker.line, this.#end(buffer));
    while (lines.at(-1) === '') lines.pop();
    return { lines, lost, redrawn: !lost && mark.above !== undefined && mark.above !== this.#above(mark.marker.line) };
  }

  /** The last `count` lines kept, `skip` of the last left out; with which they are of how many. */
  lines(count: number, skip: number): { readonly lines: string[]; readonly from: number; readonly to: number; readonly of: number } {
    const buffer = this.#term.buffer.normal;
    const all = this.#joined(buffer, 0, this.#end(buffer));
    while (all.at(-1) === '') all.pop();
    const to = Math.max(0, all.length - skip);
    const from = Math.max(0, to - count);
    return { lines: all.slice(from, to), from: from + 1, to, of: all.length };
  }

  /**
   * What is typed at the prompt; in a program, and for a shell without marks, the line the cursor is on, whole.
   * `shell`: a shell without marks is there. Spaces before the cursor are part of it.
   */
  typed(shell = false): string {
    const buffer = this.#term.buffer.active;
    const cursor = buffer.baseY + buffer.cursorY;
    const start = this.#prompt?.marker;
    const marked = this.at === 'prompt' && !this.full && start !== undefined && start.line >= 0 && start.line <= cursor;
    const filled = marked || shell;
    let bottom = cursor;
    while (this.#folds(buffer, bottom, filled)) bottom += 1;
    let top = marked ? start.line : cursor;
    while (!marked && top > 0 && this.#folds(buffer, top - 1, filled)) top -= 1;
    const read = (col: number): string => this.#joined(buffer, top, bottom, col, filled).join('\n');
    // The search through the history (Ctrl+R) stands in place of the prompt, before the line it found.
    const searched = /^\([a-z -]*i-search\)`[^]*?': /.exec(read(0));
    if (searched !== null) return read(0).slice(searched[0].length);
    const col = marked ? this.#prompt!.col : 0;
    const line = read(col).trimEnd();
    const before = buffer.getLine(cursor)!.translateToString(false, top === cursor ? col : 0, buffer.cursorX);
    const ends = bottom === cursor && buffer.getLine(cursor)!.translateToString(true, buffer.cursorX).trim() === '';
    return ends ? line + ' '.repeat(before.length - before.trimEnd().length) : line;
  }

  /**
   * The screen as bytes that draw it: written to a terminal of the same size, everything stands there as it does
   * here, and what the program writes next lands the same. `scrollback`: how many lines above it, all by default.
   */
  snapshot(scrollback?: number): string {
    // Colours are put back before the other screen is entered: it is filled with the colour in force.
    let drawn = this.#serializer.serialize(scrollback === undefined ? undefined : { scrollback }).replace('\x1b[?1049h', '\x1b[0m\x1b[?1049h');
    // What the serializer leaves out. The region the program scrolls in, when it is not the whole screen.
    const active = (this.#term as unknown as { _core?: { buffers?: { active?: { scrollTop?: number; scrollBottom?: number } } } })._core?.buffers?.active;
    const top = active?.scrollTop ?? 0;
    const bottom = active?.scrollBottom ?? this.#term.rows - 1;
    if (top !== 0 || bottom !== this.#term.rows - 1) {
      const { row, col } = this.cursor;
      drawn += `\x1b[${String(top + 1)};${String(bottom + 1)}r\x1b[${String(row)};${String(col)}H`;
    }
    for (const [mode, on] of [...this.#modes].sort(([a], [b]) => a - b)) if (on !== (mode === 25)) drawn += `\x1b[?${String(mode)}${on ? 'h' : 'l'}`;
    return this.#cursor === undefined ? drawn : drawn + this.#cursor;
  }
}
