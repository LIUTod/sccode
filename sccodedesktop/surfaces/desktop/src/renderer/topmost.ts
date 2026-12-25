/**
 * What is read in a view, so that it can be put back where it was when the lines break elsewhere: the first part of a
 * row that begins within it. The browser keeps something in its place by itself, but not when the edges of the box it
 * scrolls change too; and what it keeps may lie under the row of tools, with a line more or less of its own.
 */

/** Runs of words: where one begins changes with every line that breaks elsewhere. */
const WORDS = 'span, code, a, strong, em, b, i, kbd, small, mark, del, br';

export interface Topmost {
  readonly part: Element;
  /** How far under the edge of the view it began. */
  readonly under: number;
  /** Where the view stood then. */
  readonly at: number;
}

/** Where the rows begin in the view when it is at its very top. */
const edgeOf = (box: HTMLElement, rows: HTMLElement): number => rows.getBoundingClientRect().top + box.scrollTop;

/** The part at the top of the view now. One that fills all of it is taken as it is. */
export function topmostIn(box: HTMLElement, rows: HTMLElement): Topmost | undefined {
  const edge = edgeOf(box, rows);
  const end = box.getBoundingClientRect().bottom;
  let within: Element = rows;
  let next: Element | undefined;
  let last: Element | undefined;
  for (;;) {
    const parts = [...within.children].filter((one) => !one.matches(WORDS));
    const at = parts.findIndex((one) => one.getBoundingClientRect().bottom > edge + 1);
    const part = parts[at];
    if (part === undefined) break;
    if (part.getBoundingClientRect().top >= edge - 1) {
      next = part;
      break;
    }
    // It began above the edge: a part of it may begin within the view, or what comes after it does.
    next = parts[at + 1] ?? next;
    last = part;
    within = part;
  }
  const part = next !== undefined && next.getBoundingClientRect().top < end ? next : last;
  return part === undefined ? undefined : { part, under: part.getBoundingClientRect().top - edge, at: box.scrollTop };
}

/** Puts it back where it was, and says where it stands then. */
export function putBack(box: HTMLElement, rows: HTMLElement, read: Topmost): Topmost {
  if (!read.part.isConnected) return read;
  const by = read.part.getBoundingClientRect().top - edgeOf(box, rows) - read.under;
  if (Math.abs(by) < 1) return read;
  box.scrollTop += by;
  return { ...read, at: box.scrollTop };
}
