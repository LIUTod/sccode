/**
 * What the agent sent to a terminal since it last entered a line there. The screen shows the line a shell will run,
 * but not always whole: it folds, it can be longer than the screen, something else may print over it, a program may
 * show none of it. So what was sent is kept beside it, and both are looked at when the line is entered.
 */

/** A key that goes together with the one after it. */
const PREFIX = /^[\x1b\x18]$/;
/**
 * What enters a line, by itself or after such a key: Enter, the control characters that stand for it, Ctrl+O (enters it
 * and brings the next of the history), Alt+a (enters it and keeps it), Ctrl+X Ctrl+E (enters it from an editor).
 */
const ENTERS = /[\r\n\x0f]|^\x1b[aA]|^\x18\x05/;
/** A line that goes on in the next one. */
const GOES_ON = /(?:^|[^\\])(?:\\\\)*\\\n$/;

const bare = (text: string): string => text.replace(/\s+/g, '');

export class Sent {
  /** Typed since the last Enter; parted where a key changed the line in a way not followed here (completion, history, a move). */
  #pieces: string[] = [''];
  /** Lines entered at this prompt that the shell has not run yet. */
  #before = '';
  #prompts: number | undefined;
  #held = '';
  /** The cursor's line as it was while nothing had been sent: a shell's prompt, where it does not mark it. */
  #blank: string | undefined;
  #fresh: boolean;

  /** `fresh`: no one has typed at the prompt that stands there. */
  constructor(fresh: boolean) {
    this.#fresh = fresh;
  }

  /** Whether these bytes enter the line, after what was pressed before them. */
  enters(bytes: string): boolean {
    return ENTERS.test(this.#held + bytes);
  }

  /** Before a line is looked at. `prompts`: how many prompts there were, where the shell marks them; `line`: the cursor's, where it does not. */
  at(prompts: number | undefined, line: string): void {
    if (prompts === undefined ? !GOES_ON.test(this.#before) : prompts !== this.#prompts) this.#before = '';
    this.#prompts = prompts;
    if (this.#fresh) this.#blank = line;
  }

  /** Text that went in; `whole`: as a paste, which enters none of its lines. */
  typed(text: string, whole: boolean): void {
    this.#held = '';
    this.#fresh = false;
    const lines = whole ? [text] : text.split(/\r\n|\r|\n/);
    for (const line of lines.slice(0, -1)) this.#enter(line);
    // A tab typed is the key: it completes.
    const [first = '', ...more] = whole ? lines : lines.at(-1)!.split('\t');
    this.#pieces[this.#pieces.length - 1] += first;
    this.#pieces.push(...more);
  }

  pressed(bytes: string): void {
    const together = this.#held + bytes;
    this.#held = PREFIX.test(bytes) ? bytes : '';
    this.#fresh = false;
    const last = this.#pieces.at(-1)!;
    if (ENTERS.test(together)) this.#enter('');
    else if ([...together].length === 1 && together >= ' ' && together !== '\x7f') this.typed(together, true);
    else if (/^[\x7f\b]$/.test(together) && last !== '') this.#pieces[this.#pieces.length - 1] = [...last].slice(0, -1).join('');
    else if (last !== '') this.#pieces.push('');
  }

  /** The line is empty: a key emptied it. */
  forget(): void {
    this.#pieces = [''];
    this.#before = '';
    this.#fresh = true;
  }

  #enter(line: string): void {
    this.#before += `${this.#pieces.join('')}${line}\n`;
    this.#pieces = [''];
    this.#fresh = true;
  }

  /** The line goes on from ones entered before, which the shell has not run. */
  get goesOn(): boolean {
    return this.#before !== '';
  }

  /** What was sent for the line, as far as known, with what goes in now. */
  with(text: string): string {
    return this.#before + this.#pieces.join('') + text;
  }

  /** The cursor's line without the prompt that stood there. */
  after(line: string): string {
    const prompt = this.#blank?.trimEnd() ?? '';
    return prompt !== '' && line.startsWith(prompt) ? line.slice(prompt.length).trimStart() : line;
  }

  /** Whether the line is what was sent and nothing else. */
  is(line: string): boolean {
    return this.#before === '' && bare(line) === bare(this.#pieces.join(''));
  }

  /** Whether the line shows what was sent: after a key that changed it, what was typed since. */
  shownIn(line: string): boolean {
    const there = bare(line);
    let from = 0;
    // Each line by itself: a shell may draw a mark of its own before the next.
    for (const part of this.#pieces.at(-1)!.split('\n').map(bare)) {
      const at = there.indexOf(part, from);
      if (at < 0) return false;
      from = at + part.length;
    }
    return true;
  }
}
