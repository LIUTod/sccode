/**
 * What nearly lines up. Texts of one column begin at one place, what stands at the ends of rows ends at one place, the
 * words of a row share a baseline, and a glyph stands at the middle of the words beside it, as does a number on a round
 * ground of its own. One that is off by a few dots is not seen as another column but as a mistake; the measures here find those, and say where.
 */

import { bridge } from '../bridge.ts';
import { closeSmallWindow } from '../panels.tsx';
import { setPrefs } from '../prefs.ts';
import { openSettings } from '../settings/nav.ts';
import { actions, BENCH, getState } from '../store.ts';
import { approveAll, pause, present, running, sizeTo, toolButtons, until, type AreaWalk } from './kit.ts';

/** Nearer than this is the same place: where the dots of the screen and parts of a dot meet. */
const SAME = 0.6;
/** Farther than this is meant to be another place. */
const OTHER = 3.6;
/** What is higher is not a row. */
const ROW = 72;

interface Piece {
  readonly words: string;
  readonly one: Element;
  readonly left: number;
  readonly right: number;
  /** It ends where it was given to, or is cut there. */
  readonly ends: boolean;
  readonly middle: number;
  readonly base: number;
  /** The middle of a capital letter; a font may leave more room above its letters than under them, or less. */
  readonly letter: number;
}

const round = (value: number): string => String(Math.round(value * 10) / 10);
const near = (a: number, b: number): boolean => Math.abs(a - b) > SAME && Math.abs(a - b) < OTHER;

let pen: CanvasRenderingContext2D | null | undefined;
/** From the top of a line of text to its baseline, in whole dots of the screen as the page has it, and how high a capital letter is: what the font says of itself. */
function heights(style: CSSStyleDeclaration, zoom: number): readonly [ascent: number, capital: number] {
  pen ??= document.createElement('canvas').getContext('2d');
  if (pen === null || pen === undefined) return [0, 0];
  const dots = window.devicePixelRatio;
  pen.font = `${style.fontStyle} ${style.fontWeight} ${parseFloat(style.fontSize) * zoom * dots}px ${style.fontFamily}`;
  const { fontBoundingBoxAscent, actualBoundingBoxAscent } = pen.measureText('H');
  return [fontBoundingBoxAscent / dots, actualBoundingBoxAscent / dots];
}

/** Where an element's right side is cut by what holds it. */
function cut(one: Element, right: number): number {
  let least = right;
  for (let at: Element | null = one; at !== null; at = at.parentElement) if (getComputedStyle(at).overflowX !== 'visible') least = Math.min(least, at.getBoundingClientRect().right);
  return least;
}

/** Where the lines in an element end. */
function innerEnd(one: Element): number {
  const { paddingRight, borderRightWidth } = getComputedStyle(one);
  return one.getBoundingClientRect().right - Number.parseFloat(paddingRight) - Number.parseFloat(borderRightWidth);
}
/** Whether words end where they were given to end: with their box, and that with what holds it, or where something before it in its row takes up the room. Else they end where they happen to: running text, and what follows one another in a row from the left. */
function endGiven(one: Element, right: number): boolean {
  let at = one;
  while (at.parentElement !== null && getComputedStyle(at).display === 'inline') at = at.parentElement;
  if (Math.abs(innerEnd(at) - right) > SAME) return false;
  for (let holder = at.parentElement; holder !== null; [at, holder] = [holder, holder.parentElement]) {
    if (Math.abs(innerEnd(holder) - at.getBoundingClientRect().right) <= SAME) continue;
    const { display, flexDirection, justifyContent, textAlign } = getComputedStyle(holder);
    if (getComputedStyle(at).display.startsWith('inline')) return /right|end/.test(textAlign);
    if (!display.includes('flex') || flexDirection.startsWith('column') || !/normal|start|left/.test(justifyContent)) return true;
    return [...holder.children].some((child) => Number.parseFloat(getComputedStyle(child).flexGrow) > 0 || Number.parseFloat(getComputedStyle(child).marginLeft) > 24);
  }
  return true;
}

/** Scrolled out of what it scrolls in, by its middle: it is there and nobody sees it. A tab that is half out at the side stands beside nothing. */
function away(one: Element, { top, bottom, left, right }: DOMRect): boolean {
  for (let at = one.parentElement; at !== null; at = at.parentElement) {
    const { overflowY, textOverflow } = getComputedStyle(at);
    if (overflowY === 'visible') continue;
    const box = at.getBoundingClientRect();
    if ((top + bottom) / 2 < box.top || (top + bottom) / 2 > box.bottom) return true;
    // Cut short with an ellipsis, what is left of them is seen, however little of the whole it is.
    if (textOverflow === 'ellipsis' ? Math.min(right, box.right) - Math.max(left, box.left) < 2 : (left + right) / 2 < box.left || (left + right) / 2 > box.right) return true;
  }
  return false;
}

/** Whether their beginning is scrolled out of sight: what is seen of them stands beside nothing out there. */
function begunOutside(one: Element, left: number): boolean {
  for (let at = one.parentElement; at !== null; at = at.parentElement) if (getComputedStyle(at).overflowX !== 'visible' && left < at.getBoundingClientRect().left - 1) return true;
  return false;
}

/** Every line of words that is seen, but for running text (it wraps where it wraps) and code. */
function pieces(root: Element): Piece[] {
  const found: Piece[] = [];
  const texts = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
  const shown = root.getBoundingClientRect();
  for (let node = texts.nextNode(); node !== null; node = texts.nextNode()) {
    const one = node.parentElement;
    if (one === null || node.textContent?.trim() === '' || one.closest('pre, code.told, .md, .bubble, .sentence-says, [aria-hidden="true"], [inert], textarea, .cm-editor, .xterm') !== null) continue;
    if (!one.checkVisibility({ opacityProperty: true, visibilityProperty: true })) continue;
    // Rolling into its place: it stands in none yet.
    if (one.closest('.rolls-now')?.getAnimations().some(({ playState }) => playState === 'running') === true) continue;
    const range = document.createRange();
    range.selectNodeContents(node);
    const box = range.getClientRects()[0];
    if (box === undefined || box.width < 2 || box.bottom < shown.top || box.top > shown.bottom || away(one, box)) continue;
    // Drawn larger or smaller than it is laid out; `offsetHeight` is in whole pixels.
    const [seen, laid] = [one.getBoundingClientRect().height, (one as HTMLElement).offsetHeight || 0];
    const zoom = laid === 0 || Math.abs(seen - laid) <= 0.5 ? 1 : seen / laid;
    const [ascent, capital] = heights(getComputedStyle(one), zoom);
    const base = box.top + ascent;
    const right = cut(one, box.right);
    // Cut at its beginning, words begin where what holds them does.
    const left = Math.max(box.left, one.closest('[dir="rtl"]')?.getBoundingClientRect().left ?? box.left);
    // Cut to nothing: there to be read aloud.
    if (right - left < 2) continue;
    found.push({ words: node.textContent!.trim().slice(0, 22), one, left, right, ends: right < box.right || endGiven(one, right), middle: (box.top + box.bottom) / 2, base, letter: base - capital / 2 });
  }
  return found;
}

/** Begins at its left because of what stands there, not because its middle or its end was placed, nor, in a row that is turned sideways, where those before it end. */
function placedByStart(one: Element): boolean {
  for (let [at, n] = [one as Element | null, 0]; at !== null && n < 4; [at, n] = [at.parentElement, n + 1]) {
    const { textAlign, justifyContent, justifyItems, justifySelf, marginLeft, display, alignItems, flexDirection } = getComputedStyle(at);
    if (textAlign === 'center' || textAlign === 'right' || textAlign === 'end' || /center|end/.test(justifySelf)) return false;
    if (display.includes('grid') && /center|end/.test(justifyItems)) return false;
    if (display.includes('flex') && (flexDirection.startsWith('column') ? alignItems === 'center' : /center|end/.test(justifyContent))) return false;
    if (at.previousElementSibling !== null && at.parentElement !== null) {
      const row = getComputedStyle(at.parentElement);
      if (row.display.includes('flex') && row.flexDirection === 'row' && /auto|scroll/.test(row.overflowX)) return false;
    }
    if (marginLeft !== '0px' && at.previousElementSibling !== null && at.getBoundingClientRect().left - at.previousElementSibling.getBoundingClientRect().right > 24) return false;
  }
  return true;
}

/** The small round ground of a number: how many there are, beside a name or on a glyph's corner. */
function ground(one: Element): DOMRect | undefined {
  const { backgroundColor, borderTopLeftRadius } = getComputedStyle(one);
  const box = one.getBoundingClientRect();
  return box.height <= 20 && backgroundColor !== 'rgba(0, 0, 0, 0)' && parseFloat(borderTopLeftRadius) * 2 >= box.height ? box : undefined;
}
/** How far a middle is from that of words: of their line, or of their letters. */
const fromWords = (middle: number, words: Piece): number => Math.min(Math.abs(words.middle - middle), Math.abs(words.letter - middle));

/** The middle of an element that three lines of words or more fill from its top to its bottom. */
function middleOfLines(block: Element): number | undefined {
  const walker = document.createTreeWalker(block, NodeFilter.SHOW_TEXT);
  const range = document.createRange();
  const lines: DOMRect[] = [];
  for (let node = walker.nextNode(); node !== null; node = walker.nextNode()) {
    range.selectNodeContents(node);
    for (const box of range.getClientRects()) if (box.width > 0 && !lines.some((line) => Math.abs(line.bottom - box.bottom) < 6)) lines.push(box);
  }
  const { top, bottom } = block.getBoundingClientRect();
  const over = Math.min(...lines.map((line) => line.top)) - top;
  const under = bottom - Math.max(...lines.map((line) => line.bottom));
  return lines.length > 2 && Math.abs(over - under) < 4 ? (top + bottom) / 2 : undefined;
}
/** Whether words stand at the middle of all the lines beside them: they are not on one of those then, however near it is. */
function atMiddleOf(words: Piece, line: Piece): boolean {
  const holder = holds(words.one, line.one);
  const block = [...holder.children].find((child) => child.contains(line.one));
  const middle = block === undefined || block.contains(words.one) ? undefined : middleOfLines(block);
  return middle !== undefined && fromWords(middle, words) <= 1;
}

/** The least element that holds both. */
function holds(a: Element, b: Element): Element {
  let at = a;
  while (!at.contains(b) && at.parentElement !== null) at = at.parentElement;
  return at;
}

/** Places that at least two share, each with one of those that stand there. */
function columns(all: readonly { readonly at: number; readonly name: string }[]): Map<number, string> {
  const found = new Map<number, string>();
  for (const { at, name } of all) if (![...found.keys()].some((have) => Math.abs(have - at) <= SAME) && all.filter((other) => Math.abs(other.at - at) <= SAME).length > 1) found.set(at, name);
  return found;
}

/** What nearly lines up within an element, and by how much it does not. */
export function nearMisses(within = 'body'): string[] {
  const root = document.querySelector(within);
  if (root === null) return ['there is nothing to measure'];
  const all = pieces(root);
  const said: string[] = [];
  const row = (a: Piece, b: Piece): boolean => Math.abs(a.middle - b.middle) < 6;

  // Left: the first words of a row, or those with nothing close before them.
  const starts = all.filter((one) => placedByStart(one.one) && !all.some((other) => other !== one && row(one, other) && other.right <= one.left + 1 && one.left - other.right < 40)).map((one) => ({ at: one.left, end: one.right, name: one.words }));
  const lefts = columns(starts);
  // Those that end at one place with all of a column were placed by their ends: times, numbers.
  const byEnd = (end: number, column: number): boolean => starts.every((one) => Math.abs(one.at - column) > SAME || Math.abs(one.end - end) <= SAME);
  for (const { at, end, name } of starts) for (const [column, its] of lefts) if (near(at, column) && !byEnd(end, column) && ![...lefts.keys()].some((have) => Math.abs(have - at) <= SAME && have > column)) said.push(`left: “${name}” ${round(at - column)} from “${its}” (${round(column)})`);

  // Right: what ends a row close to the end of what holds the rows.
  const side = root.getBoundingClientRect().right;
  // Keys on one ground end where the ground does: it is what is seen, and each stands within it.
  const controls = [...root.querySelectorAll('button:not(.segmented > button), .segmented, input, [role="switch"]')].flatMap((one) => {
    const box = one.getBoundingClientRect();
    return box.width < 2 || box.width > 260 || !one.checkVisibility({ opacityProperty: true, visibilityProperty: true }) ? [] : [{ at: box.right, middle: (box.top + box.bottom) / 2, name: one.getAttribute('aria-label') ?? one.textContent!.trim().slice(0, 22) }];
  });
  const ends = [...all.filter(({ one }) => one.closest('button') === null).map(({ right, ends: placed, middle, words }) => ({ at: right, placed, middle, name: words })), ...controls.map((one) => ({ ...one, placed: true }))];
  const last = ends.filter((one) => one.placed && side - one.at < 90 && !ends.some((other) => Math.abs(other.middle - one.middle) < 6 && other.at > one.at + OTHER));
  const rights = columns(last);
  for (const { at, name } of last) for (const [column, its] of rights) if (near(at, column) && ![...rights.keys()].some((have) => Math.abs(have - at) <= SAME && have > column)) said.push(`right: “${name}” ${round(at - column)} from “${its}” (${round(column)})`);

  // Baselines: words side by side in one row, not in two columns that stand beside one another.
  for (const [n, one] of all.entries()) {
    const beside = all.slice(n + 1).find((other) => row(one, other) && other.left >= one.right - 1 && other.left - one.right < 60 && holds(one.one, other.one).getBoundingClientRect().height < ROW);
    if (beside === undefined) continue;
    const [disc, words] = [ground(one.one) ?? ground(beside.one), ground(one.one) === undefined ? one : beside];
    if (disc !== undefined) {
      const middle = (disc.top + disc.bottom) / 2;
      if (fromWords(middle, words) > 1.1) said.push(`number: ${round(middle - words.middle)} from the middle of “${words.words}”`);
    } else if (near(one.base, beside.base) && !atMiddleOf(beside, one) && !atMiddleOf(one, beside)) said.push(`baseline: “${beside.words}” ${round(beside.base - one.base)} from “${one.words}”`);
  }

  // A number on a ground of its own: at the middle of it.
  for (const one of all) {
    const disc = ground(one.one);
    if (disc !== undefined && fromWords((disc.top + disc.bottom) / 2, one) > 1.1) said.push(`number: “${one.words}” ${round(one.letter - (disc.top + disc.bottom) / 2)} from the middle of its ground`);
  }

  // A glyph and the words after it: at the middle of their line, or of their letters.
  for (const glyph of root.querySelectorAll('svg')) {
    const box = glyph.getBoundingClientRect();
    if (box.width < 8 || box.width > 24 || !glyph.checkVisibility({ opacityProperty: true, visibilityProperty: true }) || away(glyph, box)) continue;
    const middle = (box.top + box.bottom) / 2;
    // Not a number on its corner.
    const beside = all.find((one) => one.left >= box.right - 1 && one.left - box.right < 16 && Math.abs(one.middle - middle) < 8 && !((ground(one.one)?.left ?? box.right) < box.right - 1) && !begunOutside(one.one, one.left));
    if (beside !== undefined && fromWords(middle, beside) > 1.1) said.push(`glyph: ${round(middle - beside.middle)} from the middle of “${beside.words}”`);
  }
  return [...new Set(said)];
}

/** The measures themselves: words that are only read aloud, in a box of one dot, stand in no column. */
export function onlySeen(): boolean {
  const rows = document.createElement('div');
  rows.id = 'only-seen';
  rows.style.cssText = 'position: fixed; left: -900px; top: 0; width: 400px; height: 120px;';
  for (const [n, left] of [40, 40, 41.5].entries()) rows.append(Object.assign(document.createElement('span'), { className: 'sr', textContent: 'read aloud', style: `left: ${String(left)}px; top: ${String(n * 40)}px` }));
  document.body.append(rows);
  const found = nearMisses('#only-seen');
  rows.remove();
  return found.length === 0;
}

/** Nothing in it nearly lines up; what does is said in the report. `but`: what is meant so, by a part of what is said of it. */
export const aligned = (within?: string, but: readonly string[] = []): boolean => {
  const found = nearMisses(within).filter((one) => !but.some((part) => one.includes(part)));
  if (found.length > 0) console.warn(`not in line, ${within ?? 'body'}: ${found.join('; ')}`);
  return found.length === 0;
};

const click = (selector: string): void => document.querySelector<HTMLElement>(selector)?.click();
const SECTIONS = ['general', 'look', 'models', 'permissions', 'memory', 'data', 'about', 'keys', 'computer', 'connect'] as const;

/** The title bar's name begins no column: how near the page's words come to it goes with the window's width. */
const OF_ITS_OWN = ['left: “sccode”'];

/** Every page and window as it is, measured: walked when it is asked for by name. */
export const walk: AreaWalk = {
  titles: { 'aligned-all': '沒有差一點點沒對上的' },
  async run({ step }) {
    const was = [window.innerWidth, window.innerHeight] as const;
    for (const language of ['zh', 'en'] as const) {
      setPrefs({ language });
      const seen = (name: string, within: string): Promise<void> => step(`aligned-${name}-${language}`, [['aligned-all', () => aligned(within, OF_ITS_OWN)]]);
      await sizeTo(1200, 860);
      actions.activate(BENCH);
      await until(() => present('.bench'), 5000);
      await seen('bench', '.bench');
      await seen('frame', 'body');
      for (const [name, tool] of [['sessions', 'sessions'], ['tasks', 'tasks'], ['memory', 'memory'], ['skills', 'skills'], ['usage', 'usage']] as const) {
        click(`.rail [data-tool="${tool}"]`);
        if (!(await until(() => present('.panel, .sheet'), 3000))) continue;
        await pause(500);
        await seen(name, present('.sheet') ? '.sheet' : '.panel');
        closeSmallWindow();
        await until(() => !present('.panel:not([inert])'), 3000);
      }
      for (const section of SECTIONS) {
        openSettings(section);
        await until(() => present('.is-settings .set-body'), 3000);
        await pause(400);
        await seen(`settings-${section}`, '.is-settings');
      }
      closeSmallWindow();
      await actions.newSession(bridge.selftestProject);
      await until(() => getState().active !== BENCH && getState().sessions[getState().active] !== undefined);
      await pause(400);
      await seen('new', 'body');
      await actions.choose('mode', 'ask');
      await actions.send('side: check');
      await until(() => present('.capsule .ask .cmd'), 10_000);
      await seen('ask', '.capsule');
      await until(() => (approveAll(), !running()), 30_000);
      await seen('talk', 'body');
      for (const tool of toolButtons()) {
        click(`.tools [data-tool="${tool}"]`);
        if (!(await until(() => present('.panel'), 3000))) continue;
        await pause(700);
        await seen(`tool-${tool}`, '.panel');
        closeSmallWindow();
        await until(() => !present('.panel:not([inert])'), 3000);
      }
    }
    setPrefs({ language: 'zh' });
    await sizeTo(...was);
  },
};

/** How far the fonts of other systems go above and under the line, in hundredths of their size: those for words, and for code. */
const HEIGHTS = { windows: [[107.9, 25.1], [90.5, 26.5]], linux: [[116, 28.8], [92.8, 23.6]] } as const;

/** Looks at the page as other systems lay it out: letters of this one with the heights of theirs. */
export async function inOtherFonts(look: () => boolean): Promise<boolean> {
  const { style } = document.documentElement;
  let every = true;
  for (const [system, [words, code]] of Object.entries(HEIGHTS)) {
    for (const [what, [above, below], from] of [['font', words, ['Arial', 'Liberation Sans', 'DejaVu Sans']], ['mono', code, ['Menlo-Regular', 'Consolas', 'Liberation Mono', 'DejaVu Sans Mono']]] as const) {
      const face = new FontFace(`${system}-${what}`, from.map((name) => `local("${name}")`).join(', '), { ascentOverride: `${String(above)}%`, descentOverride: `${String(below)}%`, lineGapOverride: '0%', weight: '100 900' });
      document.fonts.add(face);
      // None of these letters here: the page falls back to its own, and is looked at all the same.
      await face.load().catch(() => undefined);
      style.setProperty(`--${what}`, `"${system}-${what}", ${what === 'font' ? 'sans-serif' : 'monospace'}`);
    }
    await pause(250);
    every = look() && every;
  }
  style.removeProperty('--font');
  style.removeProperty('--mono');
  return every;
}
