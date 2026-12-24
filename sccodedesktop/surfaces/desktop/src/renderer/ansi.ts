/**
 * What a command printed, as it would look in a terminal but laid out as text: colours and weight from its escape
 * codes, a line written over with a carriage return shown as it ended up, everything else a terminal would obey
 * (moving the cursor, clearing, titles) left out. Colours are the window's own (`styles/work.css`), so what was made
 * for a black terminal can be read on either theme.
 */

export type Hue = 'red' | 'green' | 'yellow' | 'blue' | 'magenta' | 'cyan' | 'faint';

export interface Ink {
  readonly text: string;
  readonly hue?: Hue;
  readonly bold?: true;
  readonly dim?: true;
  readonly italic?: true;
  readonly underline?: true;
}

const ESC = '\u001b';
/** Titles and links (OSC), device strings; every other sequence that is not a colour. */
const STRINGS = /\u001b[\]PX^_][^\u0007\u001b]*(?:\u0007|\u001b\\)?/g;
const CONTROLS = /\u001b\[[0-?]*[ -/]*[@-ln-~]|\u001b[ -/]*[0-Z\\^_`a-z{|}~]/g;
const COLOURS = /\u001b\[([\d;:]*)m/g;

/** The text as it ended up on the lines, its colour codes still in it. */
export function settled(printed: string): string {
  let text = printed;
  if (text.includes(ESC)) text = text.replace(STRINGS, '').replace(CONTROLS, '');
  if (text.includes('\r')) {
    text = text
      .replace(/\r+\n/g, '\n')
      .split('\n')
      // Written over from the start of the line: what stays is the last of it (progress bars).
      .map((line) => (line.includes('\r') ? (line.split('\r').findLast((part) => part.replace(COLOURS, '') !== '') ?? '') : line))
      .join('\n');
  }
  // A letter struck over to make it bold or underlined, as old manuals do.
  while (text.includes('\b')) {
    const next = text.replace(/[^\n\b]\u0008|^\u0008/g, '');
    if (next === text) break;
    text = next;
  }
  return text.replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001a\u001c-\u001f\u007f]/g, '');
}

/** The text alone: no colours either. */
export const plainText = (printed: string): string => settled(printed).replace(COLOURS, '');

const BASIC: readonly (Hue | undefined)[] = ['faint', 'red', 'green', 'yellow', 'blue', 'magenta', 'cyan', undefined];

/** The nearest of the window's hues to a colour; none for what is near grey, black or white. */
export function hueOf(r: number, g: number, b: number): Hue | undefined {
  const most = Math.max(r, g, b);
  const least = Math.min(r, g, b);
  if (most - least < 40) return most > 60 && most < 170 ? 'faint' : undefined;
  const span = most - least;
  const angle = (most === r ? ((g - b) / span + 6) % 6 : most === g ? (b - r) / span + 2 : (r - g) / span + 4) * 60;
  return angle < 20 || angle >= 330 ? 'red' : angle < 75 ? 'yellow' : angle < 165 ? 'green' : angle < 200 ? 'cyan' : angle < 260 ? 'blue' : 'magenta';
}

function indexed(n: number): Hue | undefined {
  if (n < 16) return BASIC[n % 8];
  if (n >= 232) return n > 236 && n < 248 ? 'faint' : undefined;
  const step = (level: number): number => (level === 0 ? 0 : 55 + level * 40);
  return hueOf(step(Math.floor((n - 16) / 36)), step(Math.floor((n - 16) / 6) % 6), step((n - 16) % 6));
}

type Style = { hue?: Hue | undefined; bold?: true | undefined; dim?: true | undefined; italic?: true | undefined; underline?: true | undefined };

function styled(now: Style, codes: readonly number[]): Style {
  let next: Style = { ...now };
  for (let at = 0; at < codes.length; at += 1) {
    const code = codes[at]!;
    if (code === 0) next = {};
    else if (code === 1) next.bold = true;
    else if (code === 2) next.dim = true;
    else if (code === 3) next.italic = true;
    else if (code === 4) next.underline = true;
    else if (code === 22) next = { ...next, bold: undefined, dim: undefined };
    else if (code === 23) next.italic = undefined;
    else if (code === 24) next.underline = undefined;
    else if (code >= 30 && code <= 37) next.hue = BASIC[code - 30];
    else if (code >= 90 && code <= 97) next.hue = BASIC[code - 90];
    else if (code === 39) next.hue = undefined;
    else if (code === 38 || code === 48) {
      // Backgrounds are read past: a block of colour behind text is a terminal's, not a page's.
      const kind = codes[at + 1];
      if (kind === 5 && code === 38) next.hue = indexed(codes[at + 2] ?? 7);
      if (kind === 2 && code === 38) next.hue = hueOf(codes[at + 2] ?? 0, codes[at + 3] ?? 0, codes[at + 4] ?? 0);
      at += kind === 5 ? 2 : kind === 2 ? 4 : 0;
    }
  }
  return next;
}

/** The text in pieces of one look each. Without a colour code in it, one piece. */
export function inked(printed: string): Ink[] {
  const text = settled(printed);
  if (!text.includes(ESC)) return text === '' ? [] : [{ text }];
  const pieces: Ink[] = [];
  let style: Style = {};
  let from = 0;
  const add = (part: string): void => {
    if (part === '') return;
    const { hue, bold, dim, italic, underline } = style;
    pieces.push({ text: part, ...(hue === undefined ? {} : { hue }), ...(bold === undefined ? {} : { bold }), ...(dim === undefined ? {} : { dim }), ...(italic === undefined ? {} : { italic }), ...(underline === undefined ? {} : { underline }) });
  };
  for (const found of text.matchAll(COLOURS)) {
    add(text.slice(from, found.index));
    from = found.index + found[0].length;
    style = styled(style, found[1] === '' ? [0] : found[1]!.split(/[;:]/).map(Number));
  }
  add(text.slice(from).replaceAll(ESC, ''));
  return pieces;
}

/** The last `count` lines, without the empty ones at the end; and whether there was more before them. */
export function lastLines(printed: string, count: number): { readonly text: string; readonly more: boolean } {
  const lines = settled(printed).replace(/\s+$/, '').split('\n');
  return { text: lines.slice(-count).join('\n'), more: lines.length > count };
}
