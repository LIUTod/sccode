/**
 * The input's height (`--composer-h`), said only to what makes room for it. It changes with every line written, and what
 * is handed down from the window has everything in it styled again each time (the walk `lines` measures it).
 */

/** What reads it in the style sheets; `styles.test.ts` holds the two together. */
export const MAKES_ROOM: readonly string[] = ['stage', 'chat', 'overview', 'to-latest', 'panel', 'glance', 'capsule', 'composer'];

let rule: CSSStyleRule | undefined;
let last: number | undefined;

export function setInputHeight(height: number): void {
  if (height === last) return;
  last = height;
  if (rule === undefined) {
    const sheet = new CSSStyleSheet();
    sheet.insertRule(`:where(${MAKES_ROOM.map((name) => `.${name}`).join(', ')}) {}`);
    rule = sheet.cssRules[0] as CSSStyleRule;
    document.adoptedStyleSheets.push(sheet);
  }
  rule.style.setProperty('--composer-h', `${String(height)}px`);
}

/** What is written in the input, and how tall that is. */
export interface Written {
  readonly words: string;
  readonly tall: number;
}
export function written(): Written {
  const input = document.querySelector<HTMLTextAreaElement>('.composer textarea');
  return { words: input?.value ?? '', tall: input?.offsetHeight ?? 0 };
}
/** The person wrote, and that made the input another height. Something else did where either of the two is as it was. */
export const wrote = (was: Written | undefined, now: Written | undefined): boolean => was?.words !== now?.words && was?.tall !== now?.tall;

/** The input at the foot of the workbench, open with one line in it: the page has room for that as it is (`styles/bench.css`), and stays where it is. */
const ONE_LINE = 64;
/** What makes room for that one. A window over all of the page hides it, and keeps its size. */
const MAKES_ROOM_THERE = '.page-main.home :is(.overview, .stage:not(.full) > .panel:not(.wide), .bench-bar > .capsule)';
let there: CSSStyleRule | undefined;

/** How high the workbench's own input stands (`benchbar.tsx`), with the room under it; 0 when there is none. */
export function setBarHeight(height: number): void {
  if (there === undefined) {
    if (height <= ONE_LINE) return;
    const sheet = new CSSStyleSheet();
    sheet.insertRule(`${MAKES_ROOM_THERE} {}`);
    there = sheet.cssRules[0] as CSSStyleRule;
    document.adoptedStyleSheets.push(sheet);
  }
  if (height <= ONE_LINE) there.style.removeProperty('--composer-h');
  else there.style.setProperty('--composer-h', `${String(height)}px`);
}
