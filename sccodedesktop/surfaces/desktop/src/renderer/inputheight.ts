/**
 * The input's height (`--composer-h`), said only to what makes room for it. It changes with every line written, and what
 * is handed down from the window has everything in it styled again each time (the walk `lines` measures it).
 */

/** What reads it in the style sheets; `styles.test.ts` holds the two together. */
export const MAKES_ROOM: readonly string[] = ['stage', 'chat', 'overview', 'to-latest', 'panel', 'talk-ground', 'capsule'];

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
