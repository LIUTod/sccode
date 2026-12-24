/**
 * One face following one terminal: a picture of the screen, then what the program writes, in order, with nothing
 * missing and nothing twice. The first words after a pause go out at once (the echo of a key is not held back); what
 * comes within a frame goes out together.
 *
 * The program is never slowed by a window (one that is hidden draws once a second, and a build must not wait for it),
 * and never floods it: the window says how much it has drawn, and no more than a window's worth is on its way. When
 * more piles up than is worth sending — a command printing gigabytes — it is dropped, the screen is shown as it stands
 * a few times a second, and once the flood is over the window gets the whole of it, scrollback included.
 */

/** What comes within this is told together (one frame). */
export const GATHER_MS = 16;
/** The most told at once. */
export const FRAME_CHARACTERS = 64 * 1024;
/** The most on its way: told, and not yet drawn by the window. */
export const WINDOW_CHARACTERS = 192 * 1024;
/** The most kept waiting for it; past this the words are dropped and a picture stands for them. */
export const HOLD_CHARACTERS = 1024 * 1024;
/** While a flood lasts, the screen is shown again after this; over after as long without a word. */
const PICTURE_MS = 120;

export type Told =
  | { readonly data: string }
  /** The screen as bytes that draw it, on a terminal begun afresh; `whole`: with what scrolled away. */
  | { readonly screen: string; readonly cols: number; readonly rows: number; readonly whole: boolean }
  | { readonly cols: number; readonly rows: number }
  | { readonly cleared: true };

export interface FollowingSetup {
  readonly tell: (event: Told) => void;
  readonly picture: (whole: boolean) => Extract<Told, { screen: string }>;
  /** How long the program has written nothing, in ms. */
  readonly quietFor: () => number;
}

export class Following {
  readonly #setup: FollowingSetup;
  /** Characters told so far, and drawn so far as the window says. */
  #sent = 0;
  #drawn = 0;
  #held = '';
  /** When words, and a picture, were last told: by a clock that is never set. */
  #lastAt = -Infinity;
  #pictureAt = -Infinity;
  #timer: ReturnType<typeof setTimeout> | undefined;
  /** Words were dropped: a picture is owed. */
  #behind = false;
  #closed = false;

  constructor(setup: FollowingSetup) {
    this.#setup = setup;
  }

  /** The first picture. Called where the screen is exactly what was written before what is pushed next. */
  begin(): void {
    this.#picture(true);
  }

  push(data: string): void {
    if (this.#closed || this.#behind) return;
    this.#held += data;
    if (this.#held.length > HOLD_CHARACTERS) {
      this.#held = '';
      this.#behind = true;
      clearTimeout(this.#timer);
      this.#timer = undefined;
      this.#catchUp();
      return;
    }
    this.#soon();
  }

  /** A new size, a clearing: told after the words before it. */
  control(event: Exclude<Told, { data: string } | { screen: string }>): void {
    // Behind, the picture to come has it.
    if (this.#closed || this.#behind) return;
    if (this.#held !== '') {
      const held = this.#held;
      this.#held = '';
      this.#data(held);
    }
    this.#setup.tell(event);
  }

  /** The window has drawn this many characters of what it was told, since the beginning. */
  seen(characters: number): void {
    if (this.#closed) return;
    this.#drawn = Math.min(this.#sent, Math.max(this.#drawn, characters));
    if (this.#behind) this.#catchUp();
    else if (this.#held !== '') this.#soon();
  }

  close(): void {
    this.#closed = true;
    this.#held = '';
    clearTimeout(this.#timer);
    this.#timer = undefined;
  }

  #data(data: string): void {
    this.#sent += data.length;
    this.#lastAt = performance.now();
    this.#setup.tell({ data });
  }

  #picture(whole: boolean): void {
    const picture = this.#setup.picture(whole);
    this.#sent += picture.screen.length;
    this.#pictureAt = performance.now();
    this.#setup.tell(picture);
  }

  /** Tells what is held now, or at the end of the frame when something was told within it. */
  #soon(): void {
    // Its window is full: it says when it has drawn some.
    if (this.#timer !== undefined || this.#sent - this.#drawn >= WINDOW_CHARACTERS) return;
    const since = performance.now() - this.#lastAt;
    if (since >= GATHER_MS) this.#flush();
    else this.#timer = setTimeout(() => ((this.#timer = undefined), this.#flush()), GATHER_MS - since);
  }

  #flush(): void {
    if (this.#held === '' || this.#sent - this.#drawn >= WINDOW_CHARACTERS) return;
    let end = Math.min(this.#held.length, FRAME_CHARACTERS);
    // Not between the two halves of a character outside the basic plane.
    if (end < this.#held.length && (this.#held.charCodeAt(end) & 0xfc00) === 0xdc00) end -= 1;
    const data = this.#held.slice(0, end);
    this.#held = this.#held.slice(end);
    this.#data(data);
    if (this.#held !== '') this.#soon();
  }

  /** Behind: once the window has drawn everything it was told, the screen as it stands; the whole of it when calm. */
  #catchUp(): void {
    if (!this.#behind || this.#timer !== undefined || this.#drawn < this.#sent) return;
    const quiet = this.#setup.quietFor();
    if (quiet >= PICTURE_MS) {
      this.#behind = false;
      this.#picture(true);
      return;
    }
    const again = (): void => {
      this.#timer = undefined;
      this.#catchUp();
    };
    if (performance.now() - this.#pictureAt >= PICTURE_MS) this.#picture(false);
    this.#timer = setTimeout(again, PICTURE_MS);
  }
}
