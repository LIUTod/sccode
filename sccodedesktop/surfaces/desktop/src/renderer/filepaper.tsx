/**
 * A file's words, to read and to change (`editing.ts` has the rules): its lines coloured, each block laid out only when
 * it is near the view; and, while the person changes it, a plain field under them, its letters unseen and its caret and
 * choice shown. The field is the system's own, so typing in any language, undoing, choosing and moving the caret are
 * what they are everywhere; the sheet over it follows each letter, and its colours a moment later.
 */

import { memo, useEffect, useImperativeHandle, useLayoutEffect, useMemo, useReducer, useRef, type CSSProperties, type KeyboardEvent, type Ref, type RefObject } from 'react';

import { colouredLines, languageOf } from './colour.ts';
import { edited, indentOf, lineAt, newLine, recoloured, sheetOf, shifted, type Block, type Sheet, type Typed } from './editing.ts';
import { t } from './i18n.ts';
import { offPage } from './offpage.ts';
import type { Lines } from './projectfiles.ts';

/** A line's height, and the space above the first, as the style has them. */
const LINE = 20;
const TOP = 10;
/** The sheet widens by this many letters at a time. */
const STEP = 16;
/** Texts shorter than this are coloured at once; longer ones a moment later, off the page's thread. */
const COLOUR_AT_ONCE = 20_000;
/** A pause in typing this long, and the colours are worked out again. */
const COLOUR_MS = 160;
/** The hits of a search and the one it is at, of the text as it is. */
export interface Hits {
  readonly all: readonly (readonly [number, number])[];
  readonly at: number;
}
/** What the window does to the field: words put in as if typed, so they can be undone; a stretch gone to. */
export interface PaperHandle {
  put(text: string): void;
  focus(): void;
  goTo(from: number, to: number): void;
  /** Where the person is in the text: the caret, or the first line on screen. */
  place(): number;
}

interface PaperProps {
  readonly text: string;
  /** What is saved of it: undoing goes back as far as this, also when the changes were made before the field was. */
  readonly base: string;
  readonly path: string;
  /** Lines asked for, gone to and marked. */
  readonly asked: Lines | undefined;
  /** The characters chosen when the changing began; undefined: only read. */
  readonly editing: readonly [number, number] | undefined;
  /** Whether it can begin; then a double click, or Enter, does. */
  readonly onBegin: ((from: number, to: number) => void) | undefined;
  readonly onText: (text: string) => void;
  readonly onLeave: () => void;
  readonly hits: Hits | undefined;
  readonly handle: Ref<PaperHandle>;
}

/** The sheet of the text as it is, coloured; it follows the text, and its colours follow after a pause. */
function useSheet(text: string, path: string): Sheet {
  const language = languageOf(path);
  const [, draw] = useReducer((n: number) => n + 1, 0);
  const held = useRef<Sheet | undefined>(undefined);
  const first = held.current === undefined;
  held.current = held.current === undefined ? sheetOf(text, text.length < COLOUR_AT_ONCE ? colouredLines(text, language) : undefined) : edited(held.current, text);
  const done = useRef(first && text.length < COLOUR_AT_ONCE ? text : undefined);
  useEffect(() => {
    if (language === undefined || done.current === text) return;
    let live = true;
    const wait = window.setTimeout(
      () =>
        void offPage('colour', { text, language }).then((html) => {
          if (!live || html === undefined || held.current === undefined) return;
          done.current = text;
          held.current = recoloured(held.current, html.split('\n'));
          draw();
        }),
      done.current === undefined ? 0 : COLOUR_MS,
    );
    return () => {
      live = false;
      window.clearTimeout(wait);
    };
  }, [text, language]);
  return held.current;
}

const Rows = memo(({ block, first }: { readonly block: Block; readonly first: number }) => (
  <div className="fs-block" data-first={first} style={{ containIntrinsicBlockSize: `${String(block.lines.length * LINE)}px` }}>
    <div className="ln" aria-hidden="true">
      {Array.from({ length: block.lines.length }, (_, at) => first + at + 1).join('\n')}
    </div>
    <Words lines={block.lines} />
  </div>
));
/** Apart from the numbers: a line more above changes those only. */
const Words = memo(({ lines }: { readonly lines: readonly string[] }) => <code className="txt" dangerouslySetInnerHTML={{ __html: lines.join('\n') }} />);

export function Paper({ text, base, path, asked, editing, onBegin, onText, onLeave, hits, handle }: PaperProps) {
  const sheet = useSheet(text, path);
  const box = useRef<HTMLDivElement>(null);
  const field = useRef<HTMLTextAreaElement>(null);
  const lines = sheet.words.length;
  const on = editing !== undefined;
  // Said on the two elements that need it: a value every line inherits would have all of them styled again with a letter typed. In steps, so that few letters change it.
  const widest = Math.ceil((sheet.blocks.reduce((most, block) => Math.max(most, block.widest), 0) + 4) / STEP) * STEP;

  // The lines asked for, in the upper third of the view.
  const from = asked === undefined ? undefined : Math.min(asked.from, lines);
  const to = asked === undefined || from === undefined ? undefined : Math.max(from, Math.min(asked.to, lines));
  useLayoutEffect(() => {
    if (box.current !== null && from !== undefined) box.current.scrollTo({ top: Math.max(0, (from - 1) * LINE - box.current.clientHeight / 3), left: 0 });
  }, [asked]);

  // The field says what the text is; typing made it so already.
  useLayoutEffect(() => {
    const own = field.current;
    if (own === null || own.value === text) return;
    const { selectionStart, selectionEnd } = own;
    own.value = text;
    own.setSelectionRange(Math.min(selectionStart, text.length), Math.min(selectionEnd, text.length));
  }, [text, on]);
  useLayoutEffect(() => {
    if (editing === undefined) return;
    const own = field.current;
    if (own === null) return;
    window.getSelection()?.removeAllRanges();
    own.focus({ preventScroll: true });
    if (base !== text) {
      own.value = base;
      type(own, difference(base, text));
    }
    own.setSelectionRange(editing[0], editing[1]);
  }, [editing]);

  const goTo = (at: number, end: number): void => {
    const view = box.current;
    if (view === null) return;
    const { line } = lineAt(text, at);
    const top = TOP + line * LINE;
    if (top < view.scrollTop + LINE || top > view.scrollTop + view.clientHeight - 3 * LINE) view.scrollTo({ top: Math.max(0, top - view.clientHeight / 3) });
    if (field.current !== null) field.current.setSelectionRange(at, end);
    // Far to the right, once its line is laid out.
    const range = rangeOf(view, sheet, at, end);
    const [mark, frame] = [range?.getBoundingClientRect(), view.getBoundingClientRect()];
    if (mark !== undefined && (mark.right > frame.right - 24 || mark.left < frame.left + 24)) view.scrollTo({ left: Math.max(0, view.scrollLeft + mark.left - frame.left - frame.width / 2) });
  };
  useImperativeHandle(handle, () => ({
    put(next) {
      const own = field.current;
      if (own === null) return onText(next);
      own.focus({ preventScroll: true });
      type(own, difference(own.value, next));
    },
    place: () => field.current?.selectionStart ?? startOf(sheet, firstSeen(box.current, lines)),
    focus: () => (field.current ?? box.current)?.focus({ preventScroll: true }),
    goTo,
  }));
  useMarks(box, sheet, hits);

  const unit = useMemo(() => (on ? indentOf(text, path) : ''), [on, path]);
  const keys = (event: KeyboardEvent<HTMLTextAreaElement>): void => {
    // The keys of an input method are its own.
    if (event.nativeEvent.isComposing || event.keyCode === 229) return;
    const own = event.currentTarget;
    const { value, selectionStart: at, selectionEnd: end } = own;
    const plain = !event.metaKey && !event.ctrlKey && !event.altKey;
    if (event.key === 'Escape') {
      event.preventDefault();
      event.stopPropagation();
      onLeave();
    } else if (event.key === 'Tab' && plain) {
      event.preventDefault();
      const done = shifted(value, at, end, unit, event.shiftKey);
      if (done !== undefined) type(own, done);
    } else if (event.key === 'Enter' && plain && !event.shiftKey) {
      event.preventDefault();
      const put = newLine(value, at);
      type(own, { from: at, to: end, put, select: [at + put.length, at + put.length] });
    }
  };

  return (
    <div
      ref={box}
      className={`fs-text${on ? ' typing' : ''}`}
      style={{ '--digits': String(lines).length } as CSSProperties}
      {...(on ? {} : { role: 'region', tabIndex: 0, 'aria-label': onBegin === undefined ? t('{path} 的内容，只读', { path }) : t('{path} 的内容，按 Enter 编辑', { path }) })}
      onDoubleClick={(event) => {
        if (on || onBegin === undefined || event.button !== 0) return;
        const chosen = window.getSelection();
        const range = chosen === null || chosen.rangeCount === 0 ? undefined : chosen.getRangeAt(0);
        const begins = range === undefined ? undefined : placeOf(sheet, range.startContainer, range.startOffset);
        const ends = range === undefined ? undefined : placeOf(sheet, range.endContainer, range.endOffset);
        // Past the end of a line the system chooses the line's end with the next line: a caret is what was meant.
        const at = begins ?? text.length;
        onBegin(at, ends === undefined || ends < at || text.slice(at, ends).includes('\n') ? at : ends);
      }}
      onKeyDown={(event) => {
        if (on || onBegin === undefined || event.key !== 'Enter' || event.target !== event.currentTarget || event.metaKey || event.ctrlKey || event.altKey) return;
        event.preventDefault();
        const at = startOf(sheet, firstSeen(event.currentTarget, lines));
        onBegin(at, at);
      }}
    >
      {on || from === undefined || to === undefined ? null : <span className="fs-asked" aria-hidden="true" style={{ top: TOP + (from - 1) * LINE, height: (to - from + 1) * LINE }} />}
      <div className="fs-sheet" aria-hidden={on} style={{ minWidth: `calc(var(--no) + ${String(widest)}ch + 32px)` }}>
        {firsts(sheet).map(([block, first]) => (
          <Rows key={block.id} block={block} first={first} />
        ))}
      </div>
      {on ? (
        <textarea
          ref={field}
          className="fs-field"
          style={{ width: `max(100% - var(--no), ${String(widest)}ch + 32px)`, height: `max(100% - ${String(2 * TOP)}px, ${String(lines * LINE)}px)` }}
          defaultValue={text}
          aria-label={t('编辑 {path}', { path })}
          wrap="off"
          spellCheck={false}
          autoCapitalize="off"
          autoCorrect="off"
          autoComplete="off"
          onInput={(event) => onText(event.currentTarget.value)}
          onKeyDown={keys}
          // The view around it is what scrolls: the field is as large as its words.
          onScroll={(event) => event.currentTarget.scrollTo(0, 0)}
        />
      ) : null}
    </div>
  );
}

function firsts(sheet: Sheet): (readonly [Block, number])[] {
  let first = 0;
  return sheet.blocks.map((block) => {
    const one = [block, first] as const;
    first += block.lines.length;
    return one;
  });
}

/** Words put into the field as if typed: heard as typing is, and undone as typing is. */
function type(own: HTMLTextAreaElement, { from, to, put, select }: Typed): void {
  own.setSelectionRange(from, to);
  // The one way to change a field that its own undoing knows of.
  if (put !== '' || from !== to) document.execCommand(put === '' ? 'delete' : 'insertText', false, put);
  own.setSelectionRange(select[0], select[1]);
}
/** The stretch in which two texts differ, for the one to become the other. */
function difference(was: string, now: string): Typed {
  const most = Math.min(was.length, now.length);
  let from = 0;
  while (from < most && was.charCodeAt(from) === now.charCodeAt(from)) from += 1;
  let end = 0;
  while (end < most - from && was.charCodeAt(was.length - 1 - end) === now.charCodeAt(now.length - 1 - end)) end += 1;
  return { from, to: was.length - end, put: now.slice(from, now.length - end), select: [from, from] };
}

// ---------- places of the text, on the sheet

const firstSeen = (view: HTMLElement | null, lines: number): number => Math.max(0, Math.min(lines - 1, Math.ceil(((view?.scrollTop ?? 0) - TOP) / LINE)));
/** The character a line begins at. */
const startOf = (sheet: Sheet, line: number): number => {
  let at = 0;
  for (let n = 0; n < line; n += 1) at += sheet.words[n]!.length + 1;
  return at;
};

/** Which character of the text a place of the page is; undefined when it is not in the words. */
function placeOf(sheet: Sheet, node: Node, offset: number): number | undefined {
  const words = (node instanceof Element ? node : node.parentElement)?.closest<HTMLElement>('.txt');
  const first = words?.closest<HTMLElement>('.fs-block')?.dataset['first'];
  if (words === null || words === undefined || first === undefined) return undefined;
  const before = document.createRange();
  before.selectNodeContents(words);
  before.setEnd(node, offset);
  return startOf(sheet, Number(first)) + before.toString().length;
}

/** Places in the words of one block, in order, as ranges of the page. */
function rangesOf(words: Element, places: readonly (readonly [number, number])[]): Range[] {
  const walker = document.createTreeWalker(words, NodeFilter.SHOW_TEXT);
  let node = walker.nextNode();
  let at = 0;
  const find = (place: number): readonly [Node, number] | undefined => {
    while (node !== null && at + node.nodeValue!.length < place) {
      at += node.nodeValue!.length;
      node = walker.nextNode();
    }
    return node === null ? undefined : [node, place - at];
  };
  return places.flatMap(([from, to]) => {
    const [begins, ends] = [find(from), find(to)];
    if (begins === undefined || ends === undefined) return [];
    const range = document.createRange();
    range.setStart(...begins);
    range.setEnd(...ends);
    return [range];
  });
}
function rangeOf(view: Element, sheet: Sheet, from: number, to: number): Range | undefined {
  const { line } = lineAt(sheet.text, from);
  const [, first] = firsts(sheet).findLast(([, begins]) => begins <= line)!;
  const words = view.querySelector(`.fs-block[data-first="${String(first)}"] .txt`);
  const start = startOf(sheet, first);
  return words === null ? undefined : rangesOf(words, [[from - start, to - start]])[0];
}

const ALL = 'file-find';
const NOW = 'file-find-now';
/** Marks the hits on screen, and those that come on it. */
function useMarks(box: RefObject<HTMLDivElement | null>, sheet: Sheet, hits: Hits | undefined): void {
  useLayoutEffect(() => {
    const view = box.current;
    if (hits === undefined || view === null || !('highlights' in CSS)) return;
    const mark = (): void => {
      const [top, bottom] = [(view.scrollTop - TOP) / LINE, (view.scrollTop + view.clientHeight - TOP) / LINE];
      const [all, now]: [Range[], Range[]] = [[], []];
      let begins = 0;
      let next = 0;
      for (const [block, first] of firsts(sheet)) {
        const words = sheet.words.slice(first, first + block.lines.length);
        const ends = begins + words.reduce((sum, line) => sum + line.length + 1, 0);
        while (next < hits.all.length && hits.all[next]![0] < begins) next += 1;
        const start = next;
        while (next < hits.all.length && hits.all[next]![0] < ends) next += 1;
        const element = first + block.lines.length >= top && first <= bottom && next > start ? view.querySelector(`.fs-block[data-first="${String(first)}"] .txt`) : null;
        if (element !== null) rangesOf(element, hits.all.slice(start, next).map(([from, to]) => [from - begins, to - begins])).forEach((range, n) => (start + n === hits.at ? now : all).push(range));
        begins = ends;
      }
      CSS.highlights.set(ALL, new Highlight(...all));
      CSS.highlights.set(NOW, new Highlight(...now));
    };
    mark();
    let asked = 0;
    const scrolled = (): void => {
      asked ||= requestAnimationFrame(() => {
        asked = 0;
        mark();
      });
    };
    view.addEventListener('scroll', scrolled, { passive: true });
    return () => {
      cancelAnimationFrame(asked);
      view.removeEventListener('scroll', scrolled);
      CSS.highlights.delete(ALL);
      CSS.highlights.delete(NOW);
    };
  }, [sheet, hits]);
}
