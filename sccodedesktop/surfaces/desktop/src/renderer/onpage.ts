/**
 * Words on the page, read in what is drawn of an entry of the conversation: for finding in it (`findbar.tsx`), and for
 * opening it at words (`place.ts`). Colours, bold, code and links do not part them; blocks do.
 */

import { RUNS_ON } from './drawnwords.ts';
import { drawnOf, heldIn } from './find.ts';
import { occurrences } from './occurrences.ts';

const TEXT = 3;
/** Not words of the entry, or on its way out. */
const GONE = '.acts, .line-acts, .selbar, .code-head, .unfold, .note-back, .step-fold.closes';
/** What the window says of them: how many steps they were, how long they took and how they went, what a button does. */
const OF_THEM = '.stretch-did, .course-facts, .course-tip, .step-word, .step-time, .step-counts, .step-yes, .prints, .crew-head, .branch-meta, .own-meta, .thought-head, .turn-light, .turn-clock, .link, .said-words .tag, .chip small, .notes-sent .sub, .notes-sent .at, .brought-tool[data-more] span, [data-told]';
const ASIDE = `${GONE}, ${OF_THEM}`;

/** Where words run on from one element into the next: what was said, and code, whose colours are elements too. Anywhere else each text stands by itself. */
const SAID = '.md, .said-words';
const CODE = 'pre, .w';
type Runs = 'said' | 'code' | undefined;
const runsOn = (node: Element, runs: Runs): boolean => runs !== undefined && !drawnOf.has(node) && (RUNS_ON.has(node.tagName.toLowerCase()) || node.matches(runs === 'code' ? 'span' : '.flink'));

/** The texts of an element in the stretches they make: those of one are read as one; and what in it is closed, or a drawing. */
export function stretchesIn(row: Element, each: (texts: readonly Node[], brief: boolean) => void, other: (one: Element, brief: boolean) => void): void {
  let texts: Node[] = [];
  const end = (brief: boolean): void => {
    if (texts.length > 0) each(texts, brief);
    texts = [];
  };
  /** `brief`: the beginning of words that stand whole somewhere else, cut where the line ends. */
  const look = (within: Element, runs: Runs, brief: boolean): void => {
    for (const node of within.childNodes) {
      if (node instanceof Element) {
        // A file named in words has its sign among them.
        if (node.matches('.glyph')) continue;
        const on = runsOn(node, runs);
        if (!on) end(brief);
        if (drawnOf.has(node)) other(node, brief);
        else if (!node.matches(ASIDE)) look(node, node.matches(CODE) ? 'code' : node.matches(SAID) ? 'said' : runs, brief || node.hasAttribute('data-brief'));
        if (!on) end(brief || node.hasAttribute('data-brief'));
        if (heldIn.has(node)) other(node, brief);
      } else if (node.nodeType === TEXT) {
        texts.push(node);
        // One that stands in an answer itself is a whole block of it.
        if (runs === undefined || within.matches('.md')) end(brief);
      }
    }
  };
  look(row, undefined, false);
  end(false);
}

/** Where the words are in texts read as one. */
function rangesIn(texts: readonly Node[], words: readonly string[]): Range[] {
  const said = texts.length === 1 ? (texts[0]!.nodeValue ?? '') : texts.map((one) => one.nodeValue ?? '').join('');
  /** The text it is at, and where that begins. */
  let [at, begins] = [0, 0];
  const go = (to: number, last: boolean): [Node, number] => {
    for (let size = texts[at]!.nodeValue!.length; to > begins + size || (!last && to === begins + size); size = texts[at]!.nodeValue!.length) {
      begins += size;
      at += 1;
    }
    return [texts[at]!, to - begins];
  };
  return occurrences(said, words).map(([from, to]) => {
    const range = document.createRange();
    range.setStart(...go(from, false));
    range.setEnd(...go(to, true));
    return range;
  });
}

/** Where words are on the page. */
export interface OnPage {
  /** Wherever they stand: each is marked. */
  readonly ranges: readonly Range[];
  /** The hits, in order: the words where they are read, or the closed part that holds them (`heldIn`). */
  readonly places: readonly (Range | Element)[];
}

export function wordsOn(row: Element, words: readonly string[]): OnPage {
  const ranges: Range[] = [];
  const places: (Range | Element)[] = [];
  const found = (its: readonly Range[], brief: boolean): void => {
    ranges.push(...its);
    // Those of a beginning are marked, and no hits of their own.
    if (!brief) places.push(...its);
  };
  stretchesIn(
    row,
    (texts, brief) => found(rangesIn(texts, words), brief),
    (one, brief) => {
      const drawing = drawnOf.get(one);
      if (drawing === undefined) return void places.push(...occurrences(heldIn.get(one)!(), words).map(() => one));
      const its = occurrences(drawing(), words);
      if (its.length === 0) return;
      // Its own letters, where they say the words as often; else the whole of it, for each.
      const letters: Range[] = [];
      stretchesIn(one, (texts) => letters.push(...rangesIn(texts, words)), () => {});
      const whole = (): Range => {
        const range = document.createRange();
        range.selectNode(one);
        return range;
      };
      found(letters.length === its.length ? letters : its.map(whole), brief);
    },
  );
  return { ranges, places };
}
