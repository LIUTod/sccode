/**
 * What changed in a file, drawn: one component wherever a difference is shown. In one
 * column or on two sides, with line numbers, the language's colours, the words that changed in a line, the unchanged
 * parts folded and opened. Long files are compared and coloured off the page's thread (`offpage.ts`), and only the
 * rows on screen are drawn.
 *
 * <Difference before={text} after={text} path="src/a.ts" compact />
 *
 * `before` absent: a new file; `after` absent: a deleted one. `compact`: a box of its own height that scrolls inside
 * (a card, a preview), 160 px at most unless its style says otherwise. The rest of the options are the changes window's.
 */

import { useVirtualizer } from '@tanstack/react-virtual';
import { memo, useCallback, useEffect, useImperativeHandle, useLayoutEffect, useMemo, useRef, useState, type CSSProperties, type MouseEvent, type ReactNode, type Ref } from 'react';

import type { Stretch } from '@sccode/session/stretch';

import { colouredLines, languageOf, markHtml, plainHtml } from './colour.ts';
import { blockStretches, chunked, compared, conflictAt, conflictsIn, onPage, pairsIn, rowsOf, shown, sidesOf, stretchOf, wordMarks, type Chunk, type Compared, type Conflict, type Mark, type Row, type SideRow, type Unfolded } from './diff.ts';
import { t } from './i18n.ts';
import { Icon } from './icons.tsx';
import { reducedMotion } from './motion.ts';
import { offPage } from './offpage.ts';

export type Side = 'old' | 'new';
/** Lines of one side, from 1, both ends counted. */
export interface Range {
  readonly side: Side;
  readonly from: number;
  readonly to: number;
}

export interface DifferenceHandle {
  /** Goes to the next change (or the one before); false when there is none in that direction. */
  step(by: 1 | -1): boolean;
  /** Goes to the first change, or the last. */
  edge(which: 'first' | 'last'): void;
  /** The lines of the change gone to last, for a comment by the keyboard. */
  current(): Range | undefined;
  /** The line of the file after the change where the one gone to last is, or the first: for opening it elsewhere. */
  here(): number | undefined;
  /** Brings a line into view, opening what is folded over it. */
  line(side: Side, line: number): void;
}

/** Which change was gone to last (from 0; -1: none yet), of how many. */
export interface ChangePlace {
  readonly at: number;
  readonly of: number;
}

/** A stretch of changes taken apart: the smallest parts it holds, and those of the whole file. */
export interface Parts {
  readonly its: readonly Stretch[];
  readonly all: readonly Stretch[];
}

export interface DifferenceProps {
  readonly before?: string | undefined;
  readonly after?: string | undefined;
  readonly path: string;
  /** The number of the first line given, when the texts are a stretch of the file (1). */
  readonly first?: number;
  readonly compact?: boolean;
  /** `sides`: old on the left, new on the right. */
  readonly layout?: 'column' | 'sides';
  /** Long lines go on in the next row (they do unless told not to); two sides always do. */
  readonly wrap?: boolean;
  /** Lines being written about, marked at their numbers. */
  readonly picked?: Range | undefined;
  /** The person chose lines, by their numbers: a click for one, a drag for several. */
  readonly onPick?: ((range: Range) => void) | undefined;
  /** What stands under a line (a comment, the box one is written in), by `<side>:<line>`. */
  readonly under?: ReadonlyMap<string, ReactNode> | undefined;
  /** What can be done with a stretch of changes, at the end of its head. */
  readonly actions?: ((stretch: () => Stretch, range: Range, parts: Parts) => ReactNode) | undefined;
  /** What can be done with a conflict of a merge that stopped, after its first mark. */
  readonly settle?: ((conflict: () => Conflict | undefined) => ReactNode) | undefined;
  readonly handle?: Ref<DifferenceHandle> | undefined;
  /** Where in the box it scrolls in the file begins: going to a change never shows what stands above that. */
  readonly begins?: (() => number) | undefined;
  readonly onPlace?: ((place: ChangePlace) => void) | undefined;
  readonly style?: CSSProperties | undefined;
}

/** Texts shorter than this are coloured at once; longer ones a moment later, off the page's thread. */
const COLOUR_AT_ONCE = 3000;
/** Up to this many rows are simply drawn: they can be selected and copied whole. */
const ALL_DRAWN = 240;
const ROW = 20;

const NOTHING: Unfolded = new Map();
/** The files coloured last: going back and forth between two does not colour them again. */
const kept = new Map<string, readonly string[]>();
const keep = (key: string, lines: readonly string[]): readonly string[] => {
  kept.delete(key);
  if (kept.size >= 12) kept.delete(kept.keys().next().value ?? '');
  kept.set(key, lines);
  return lines;
};

/** The file's lines as coloured HTML, once they are; undefined until then, or when they are not coloured. */
export function useColours(text: string, language: string | undefined): readonly string[] | undefined {
  // Made once for a text: made anew, it is the whole file compared with itself at every drawing, one for each frame scrolled.
  const key = useMemo(() => `${language ?? ''}\n${text}`, [language, text]);
  const now = useMemo(() => {
    if (language === undefined || text === '') return undefined;
    const had = kept.get(key);
    if (had !== undefined) return had;
    const lines = text.length <= COLOUR_AT_ONCE ? colouredLines(text, language) : undefined;
    return lines === undefined ? undefined : keep(key, lines);
  }, [key]);
  const [later, setLater] = useState<{ readonly key: string; readonly lines: readonly string[] } | undefined>();
  useEffect(() => {
    if (now !== undefined || language === undefined || text.length <= COLOUR_AT_ONCE) return;
    let live = true;
    void offPage('colour', { text, language }).then((given) => live && given !== undefined && setLater({ key, lines: keep(key, given.split('\n')) }));
    return () => {
      live = false;
    };
  }, [key, now]);
  return now ?? (later?.key === key ? later.lines : undefined);
}

/** The two texts compared, now or a moment later; undefined meanwhile. */
function useCompared(before: string, after: string): Compared | undefined {
  const now = useMemo(() => (onPage(before, after) ? compared(before, after) : undefined), [before, after]);
  const [later, setLater] = useState<{ readonly before: string; readonly after: string; readonly change: Compared } | undefined>();
  useEffect(() => {
    if (now !== undefined) return;
    let live = true;
    void offPage('diff', { before, after }).then((blocks) => live && setLater({ before, after, change: compared(before, after, blocks) }));
    return () => {
      live = false;
    };
  }, [now, before, after]);
  return now ?? (later !== undefined && later.before === before && later.after === after ? later.change : undefined);
}

/** The nearest box around an element that scrolls up and down. */
function scrollerOf(element: HTMLElement | null): HTMLElement | null {
  for (let at = element?.parentElement ?? null; at !== null; at = at.parentElement) if (/auto|scroll/.test(getComputedStyle(at).overflowY)) return at;
  return null;
}

/** One line's words: coloured, the changed words marked, cut when very long. */
const Words = memo(function Words({ line, html, marks }: { readonly line: string; readonly html: string | undefined; readonly marks: readonly Mark[] | undefined }) {
  const { text, left } = shown(line);
  const coloured = html === undefined || left > 0 ? plainHtml(text) : html;
  return (
    <>
      <span className="w" dangerouslySetInnerHTML={{ __html: marks === undefined ? coloured : markHtml(coloured, marks) }} />
      {left > 0 ? <i className="cut">{t('… 还有 {n} 个字符', { n: left.toLocaleString('en-US') })}</i> : null}
    </>
  );
});

type Item = Row | SideRow | Chunk | { readonly kind: 'under'; readonly key: string };

const keyOf = (item: Item): string => (item.kind === 'under' ? `u${item.key}` : item.kind === 'chunk' ? `c${String(item.blocks[0])}` : item.kind === 'fold' ? `f${String(item.at)}` : `${'a' in item && item.a !== undefined ? String(item.a) : ''}|${'b' in item && item.b !== undefined ? String(item.b) : ''}`);

export function Difference(props: DifferenceProps) {
  const { path, first = 1, compact = false, layout = 'column', wrap = true, picked, onPick, under, actions, settle, handle, begins, onPlace, style } = props;
  // Line ends are not lines of change: a file that went from one kind to the other is said so, once, in words.
  const before = useMemo(() => (props.before ?? '').replaceAll('\r\n', '\n'), [props.before]);
  const after = useMemo(() => (props.after ?? '').replaceAll('\r\n', '\n'), [props.after]);
  const ends = useMemo(() => (props.before === undefined || props.after === undefined || props.before === '' || props.after === '' ? undefined : endsOf(props.before, props.after)), [props.before, props.after]);
  const change = useCompared(before, after);
  const conflicts = useMemo(() => (change === undefined || !after.includes('<<<<<<< ') ? undefined : conflictsIn(change.now.lines)), [change, after]);
  const language = languageOf(path);
  const oldColours = useColours(before, language);
  const nowColours = useColours(after, language);
  const [unfolded, setUnfolded] = useState<{ readonly of: Compared | undefined; readonly map: Unfolded }>({ of: undefined, map: NOTHING });
  const opened = unfolded.of === change ? unfolded.map : NOTHING;
  const root = useRef<HTMLDivElement>(null);
  const list = useRef<HTMLDivElement>(null);

  const items = useMemo((): readonly Item[] => {
    if (change === undefined) return [];
    const rows = rowsOf(change, opened);
    const laid: readonly (Row | SideRow | Chunk)[] = compact ? rows : chunked(layout === 'sides' ? sidesOf(rows, change) : rows);
    if (under === undefined || under.size === 0) return laid;
    return laid.flatMap((row): Item[] => {
      const keys = [...('a' in row && row.a !== undefined && row.kind !== 'fold' ? [`old:${String(row.a + 1)}`] : []), ...('b' in row && row.b !== undefined && row.kind !== 'fold' ? [`new:${String(row.b + 1)}`] : [])];
      return [row, ...keys.filter((key) => under.has(key)).map((key): Item => ({ kind: 'under', key }))];
    });
  }, [change, opened, compact, layout, under]);

  // ---- only the rows on screen
  const virtual = items.length > ALL_DRAWN;
  const [scroller, setScroller] = useState<HTMLElement | null>(null);
  const [margin, setMargin] = useState(0);
  const [width, setWidth] = useState(0);
  useLayoutEffect(() => {
    if (!virtual) return;
    const box = compact ? root.current : scrollerOf(root.current);
    const inner = list.current;
    if (box === null || inner === null) return;
    setScroller(box);
    const place = (): void => {
      setMargin(Math.round(inner.getBoundingClientRect().top - box.getBoundingClientRect().top + box.scrollTop));
      setWidth(inner.clientWidth);
    };
    place();
    const watcher = new ResizeObserver(place);
    watcher.observe(box);
    // What stands above the list in the same box (a list of files, a head) pushes it down as it grows.
    for (const child of box.children) watcher.observe(child);
    return () => watcher.disconnect();
  }, [virtual, compact, change]);
  const wide = layout === 'sides' || wrap;
  /** The numbers and signs of a row, in pixels: near enough for how tall it may be until it is measured. */
  const gutters = 120;
  const estimate = (at: number): number => {
    const item = items[at]!;
    if (item.kind === 'under') return 120;
    if (item.kind === 'chunk') return 28;
    if (item.kind === 'fold') return 28;
    if (!wide || width === 0 || change === undefined) return ROW;
    const room = (layout === 'sides' ? (width - gutters) / 2 : width - gutters) / 7.25;
    const size = (line: string | undefined): number => (line === undefined ? 1 : Math.max(1, Math.ceil(Math.min(line.length, 2100) / Math.max(10, room))));
    const a = 'a' in item && item.a !== undefined ? change.old.lines[item.a] : undefined;
    const b = 'b' in item && item.b !== undefined ? change.now.lines[item.b] : undefined;
    return ROW * Math.max(size(a), size(b));
  };
  // The same function while the rows and what their heights are guessed from are the same: with another, the place of
  // every line is worked out again, and it is asked for with each turn of the wheel.
  const nameOf = useCallback((at: number) => keyOf(items[at]!), [items, wide, width]);
  // Before the box it scrolls in is known (from its first layout on, before anything is painted) no place is of use.
  const drawn = useVirtualizer({ count: virtual && scroller !== null ? items.length : 0, getScrollElement: () => scroller, estimateSize: estimate, overscan: 16, scrollMargin: margin, getItemKey: nameOf });

  const unfold = (fold: Extract<Row, { kind: 'fold' }>, how: 'top' | 'bottom' | 'all'): void => {
    const was = opened.get(fold.at) ?? { top: 0, bottom: 0 };
    setUnfolded({ of: change, map: new Map(opened).set(fold.at, how === 'all' ? { top: was.top + fold.n, bottom: was.bottom } : { ...was, [how]: was[how] + 20 }) });
  };

  // ---- going from change to change
  const at = useRef(-1);
  const [here, setHere] = useState(-1);
  useEffect(() => {
    at.current = -1;
    setHere(-1);
  }, [change]);
  const blocks = change?.blocks.length;
  useEffect(() => {
    if (blocks !== undefined) onPlace?.({ at: here, of: blocks });
  }, [here, blocks]);
  const bring = (index: number): void => {
    if (index < 0) return;
    const least = begins?.() ?? 0;
    if (virtual) {
      const to = least === 0 ? undefined : drawn.getOffsetForIndex(index, 'center')?.[0];
      return to !== undefined && to < least ? drawn.scrollToOffset(least) : drawn.scrollToIndex(index, { align: 'center' });
    }
    const row = list.current?.querySelector(`[data-at="${String(index)}"]`);
    const behavior = reducedMotion() ? 'instant' : 'smooth';
    const box = least === 0 ? null : scrollerOf(root.current);
    if (row === null || row === undefined || box === null) return row?.scrollIntoView({ block: 'center', behavior });
    const [its, holds] = [row.getBoundingClientRect(), box.getBoundingClientRect()];
    box.scrollTo({ top: Math.max(least, box.scrollTop + its.top - holds.top - (holds.height - its.height) / 2), behavior });
  };
  const go = (block: number): void => {
    at.current = block;
    setHere(block);
    bring(items.findIndex((item) => 'block' in item && item.block === block));
  };
  // A line asked for by its number: once the text is compared, what is folded over it is opened, and then it is there.
  const wanted = useRef<{ readonly side: Side; readonly line: number } | undefined>(undefined);
  const seek = (): void => {
    const to = wanted.current;
    if (to === undefined || change === undefined) return;
    const holds = (item: Item): boolean => item.kind !== 'chunk' && item.kind !== 'under' && item.kind !== 'fold' && (to.side === 'old' ? 'a' in item && item.a === to.line : 'b' in item && item.b === to.line);
    const found = items.findIndex(holds);
    if (found >= 0) {
      wanted.current = undefined;
      return bring(found);
    }
    const folds = items.flatMap((item) => (item.kind === 'fold' ? [item] : item.kind === 'chunk' && item.fold !== undefined ? [item.fold] : []));
    const over = folds.find((fold) => (to.side === 'old' ? to.line >= fold.a && to.line < fold.a + fold.n : to.line >= fold.b && to.line < fold.b + fold.n));
    if (over === undefined) wanted.current = undefined;
    else unfold(over, 'all');
  };
  useEffect(seek, [items, virtual, scroller]);
  useImperativeHandle(handle, () => ({
    step(by) {
      const next = at.current + by;
      if (change === undefined || next < 0 || next >= change.blocks.length) return false;
      go(next);
      return true;
    },
    edge(which) {
      if (change !== undefined && change.blocks.length > 0) go(which === 'first' ? 0 : change.blocks.length - 1);
    },
    current() {
      const block = change?.blocks[at.current];
      if (block === undefined) return undefined;
      return block.add > 0 ? { side: 'new', from: block.b + 1, to: block.b + block.add } : { side: 'old', from: block.a + 1, to: block.a + block.del };
    },
    here: () => ((block) => (block === undefined ? undefined : block.b + 1))(change?.blocks[Math.max(0, at.current)]),
    line(side, line) {
      wanted.current = { side, line: line - 1 };
      seek();
    },
  }));

  // ---- the stretch pointed at: what can be done with it stands in its head (`styles/changes.css`)
  const pointed = useRef<Element | undefined>(undefined);
  const point = (target: Element | undefined): void => {
    let at = target?.closest('[data-at], [data-index]') ?? null;
    while (at !== null && at.firstElementChild?.classList.contains('dr-head') !== true) at = at.previousElementSibling;
    const head = at?.firstElementChild ?? undefined;
    if (head === pointed.current) return;
    pointed.current?.removeAttribute('data-pointed');
    head?.setAttribute('data-pointed', '');
    pointed.current = head;
  };

  // ---- choosing lines by their numbers
  const [choosing, setChoosing] = useState<{ readonly side: Side; readonly start: number; readonly end: number } | undefined>();
  const numberAt = (event: MouseEvent): { side: Side; line: number } | undefined => {
    const cell = (event.target as HTMLElement).closest<HTMLElement>('[data-line]');
    return cell === null ? undefined : { side: cell.dataset['side'] as Side, line: Number(cell.dataset['line']) };
  };
  const chosen: Range | undefined = choosing === undefined ? picked : { side: choosing.side, from: Math.min(choosing.start, choosing.end), to: Math.max(choosing.start, choosing.end) };
  useEffect(() => {
    if (choosing === undefined) return;
    const done = (): void => {
      setChoosing(undefined);
      onPick?.({ side: choosing.side, from: Math.min(choosing.start, choosing.end), to: Math.max(choosing.start, choosing.end) });
    };
    window.addEventListener('mouseup', done, { once: true });
    return () => window.removeEventListener('mouseup', done);
  }, [choosing, onPick]);

  const cols = useMemo(() => (wide || change === undefined ? undefined : columnsOf(items, change)), [wide, items, change]);

  if (change === undefined) return <div className={`difference${compact ? ' compact' : ''} waiting`} style={style}><p className="muted small">{t('正在比较…')}</p></div>;

  const digits = String(Math.max(change.old.lines.length, change.now.lines.length) + first - 1).length;
  const isPicked = (side: Side, line: number): boolean => chosen !== undefined && chosen.side === side && line >= chosen.from && line <= chosen.to;
  const chooses = t('点击行号添加意见，拖动可选多行。意见随下一条消息发送。');
  const number = (side: Side, line: number | undefined, extra: string): ReactNode => {
    const className = `no${extra}${line !== undefined && isPicked(side, line + 1) ? ' picked' : ''}`;
    return line === undefined ? (
      <span className={className} />
    ) : (
      <span className={className} data-line={line + 1} data-side={side} title={onPick === undefined ? undefined : chooses}>
        {line + first}
      </span>
    );
  };
  const marksFor = (blockAt: number, side: Side, line: number): readonly Mark[] | undefined => {
    const block = change.blocks[blockAt]!;
    const pairs = pairsIn(change, block);
    const oldAt = side === 'old' ? line - block.a : [...pairs].find(([, to]) => to === line - block.b)?.[0];
    const newAt = oldAt === undefined ? undefined : pairs.get(oldAt);
    if (oldAt === undefined || newAt === undefined) return undefined;
    const marks = wordMarks(change.old.lines[block.a + oldAt]!, change.now.lines[block.b + newAt]!);
    return side === 'old' ? marks?.before : marks?.after;
  };
  /** Whose line it is in a merge that stopped, as a class; of the file as it is now. */
  const sideOf = (line: number | undefined): string => ((its) => (its === undefined ? '' : ` cf-${its.part}`))(line === undefined ? undefined : conflicts?.get(line));
  const markSaid = (line: number): string | undefined => {
    const its = conflicts?.get(line);
    if (its?.part !== 'mark') return undefined;
    if (its.begins === 'after') return t('冲突结束');
    return its.begins === 'base' ? t('以下是双方修改前的内容') : its.from === '' ? undefined : t('以下来自 {name}', { name: its.from });
  };
  const beginsOne = (line: number): boolean => ((its) => its?.part === 'mark' && its.begins === 'ours')(conflicts?.get(line));
  const words = (side: Side, line: number, block?: number): ReactNode => {
    const said = side === 'new' ? markSaid(line) : undefined;
    const from = side === 'old' ? change.old : change.now;
    return (
      <>
        <Words line={from.lines[line]!} html={(side === 'old' ? oldColours : nowColours)?.[line]} marks={block === undefined ? undefined : marksFor(block, side, line)} />
        {said === undefined ? null : <i className="cut from">{said}</i>}
        {settle === undefined || side === 'old' || !beginsOne(line) ? null : settle(() => conflictAt(change.now.lines, line, conflicts))}
        {block !== undefined && from.noEnd && line === from.lines.length - 1 ? <i className="cut">{t('（末尾没有换行）')}</i> : null}
      </>
    );
  };
  const foldRow = (fold: Extract<Row, { kind: 'fold' }>): ReactNode =>
    fold.n > 40 ? (
      <>
        <span>{t('{n} 行未改动', { n: fold.n })}</span>
        {fold.at === 0 && fold.a === 0 ? null : (
          <button type="button" onClick={() => unfold(fold, 'top')}>
            {t('向下 20 行')}
          </button>
        )}
        {fold.a + fold.n >= change.old.lines.length ? null : (
          <button type="button" onClick={() => unfold(fold, 'bottom')}>
            {t('向上 20 行')}
          </button>
        )}
        <button type="button" onClick={() => unfold(fold, 'all')}>
          {t('全部展开')}
        </button>
      </>
    ) : (
      <button type="button" onClick={() => unfold(fold, 'all')}>
        {t('展开 {n} 行未改动', { n: fold.n })}
      </button>
    );

  const draw = (item: Item): ReactNode => {
    if (item.kind === 'under') return <div className="under">{under?.get(item.key)}</div>;
    if (item.kind === 'fold') return <div className="dr-fold">{compact ? <span>{t('{n} 行未改动', { n: item.n })}</span> : foldRow(item)}</div>;
    if (item.kind === 'chunk') {
      const first = change.blocks[item.blocks[0]]!;
      const last = change.blocks[item.blocks[1]]!;
      const added = change.blocks.slice(item.blocks[0], item.blocks[1] + 1).some((block) => block.add > 0);
      const range: Range = added ? { side: 'new', from: first.b + 1, to: Math.max(first.b + 1, last.b + last.add) } : { side: 'old', from: first.a + 1, to: last.a + last.del };
      return (
        <div className={here >= item.blocks[0] && here <= item.blocks[1] ? 'dr-head on' : 'dr-head'}>
          <span className="num">{item.from === item.to ? t('第 {n} 行', { n: item.from }) : t('第 {from}–{to} 行', { from: item.from, to: item.to })}</span>
          {item.fold === undefined ? null : foldRow(item.fold)}
          <span className="spacer" />
          {actions?.(() => stretchOf(change, item.blocks), range, { its: blockStretches(change).slice(item.blocks[0], item.blocks[1] + 1), all: blockStretches(change) })}
        </div>
      );
    }
    if (layout === 'sides' && !compact) {
      const side = item as Exclude<SideRow, { kind: 'fold' }>;
      const changed = side.kind === 'change' ? side : undefined;
      const cell = (which: Side, line: number | undefined): ReactNode => {
        const tone = changed === undefined ? '' : line === undefined ? ' none' : which === 'old' ? ' del' : ' add';
        return (
          <>
            {number(which, line, tone)}
            <span className={`tx${tone}${which === 'new' ? sideOf(line) : ''}`}>{line === undefined ? null : words(which, line, changed?.block)}</span>
          </>
        );
      };
      return (
        <div className={`dr sides${changed !== undefined && changed.block === here ? ' here' : ''}`}>
          {cell('old', side.a)}
          {cell('new', side.b)}
        </div>
      );
    }
    const row = item as Exclude<Row, { kind: 'fold' }>;
    const block = 'block' in row ? row.block : undefined;
    const tone = row.kind === 'same' ? '' : ` ${row.kind}`;
    return (
      <div className={`dr${tone}${row.kind === 'del' ? '' : sideOf(row.b)}${compact ? ' one' : ''}${block !== undefined && block === here ? ' here' : ''}`}>
        {compact ? (
          number(row.kind === 'del' ? 'old' : 'new', row.kind === 'del' ? row.a : row.b, '')
        ) : (
          <>
            {number('old', 'a' in row ? row.a : undefined, '')}
            {number('new', 'b' in row ? row.b : undefined, '')}
          </>
        )}
        <span className="sg" aria-hidden="true">
          {row.kind === 'add' ? '+' : row.kind === 'del' ? '−' : ''}
        </span>
        <span className="tx">{row.kind === 'del' ? words('old', row.a, block) : words('new', row.b, block)}</span>
      </div>
    );
  };

  const note = change.blocks.length > 0 ? ends : ((props.before ?? '') !== (props.after ?? '') ? t('仅换行符不同，内容相同') : t('内容相同'));
  const inner: CSSProperties = { ...(cols === undefined ? {} : { minWidth: `calc(${String(cols)}ch + var(--gutters) + 12px)` }), ...(virtual ? { height: drawn.getTotalSize(), position: 'relative' } : {}) };
  return (
    <div
      ref={root}
      className={`difference${compact ? ' compact' : ''}${wide ? '' : ' nowrap'}${onPick === undefined ? '' : ' pickable'}`}
      style={{ '--digits': digits, ...style } as CSSProperties}
      {...(compact ? { tabIndex: 0, role: 'region', 'aria-label': t('{path} 的差异', { path }) } : {})}
      onMouseDown={(event) => {
        if (onPick === undefined || event.button !== 0) return;
        const from = numberAt(event);
        if (from === undefined) return;
        event.preventDefault();
        // Shift: from the lines already chosen to this one.
        if (event.shiftKey && picked !== undefined && picked.side === from.side) return onPick({ side: from.side, from: Math.min(picked.from, from.line), to: Math.max(picked.to, from.line) });
        setChoosing({ side: from.side, start: from.line, end: from.line });
      }}
      onMouseLeave={actions === undefined ? undefined : () => point(undefined)}
      onMouseOver={(event) => {
        if (actions !== undefined) point(event.target as Element);
        if (choosing === undefined) return;
        const over = numberAt(event) ?? lineUnder(event, choosing.side);
        if (over !== undefined && over.side === choosing.side && over.line !== choosing.end) setChoosing({ ...choosing, end: over.line });
      }}
    >
      {note === undefined ? null : (
        <p className="dr-note">
          <Icon name="info" />
          {note}
        </p>
      )}
      <div ref={list} className="dr-list" style={inner}>
        {virtual
          ? drawn.getVirtualItems().map((one) => (
              <div key={one.key} ref={drawn.measureElement} data-index={one.index} className="dr-at" style={{ transform: `translateY(${String(one.start - margin)}px)` }}>
                {draw(items[one.index]!)}
              </div>
            ))
          : items.map((item, index) => (
              <div key={keyOf(item)} data-at={index}>
                {draw(item)}
              </div>
            ))}
      </div>
    </div>
  );
}

/** The line number of a side in the row under the pointer, wherever in the row it is. */
function lineUnder(event: MouseEvent, side: Side): { side: Side; line: number } | undefined {
  const cell = (event.target as HTMLElement).closest('.dr')?.querySelector<HTMLElement>(`[data-side="${side}"]`);
  return cell === null || cell === undefined ? undefined : { side, line: Number(cell.dataset['line']) };
}

/** The most columns a drawn line takes: a wide character counts two. */
function columnsOf(items: readonly Item[], change: Compared): number {
  let most = 0;
  for (const item of items) {
    if (item.kind === 'fold' || item.kind === 'chunk' || item.kind === 'under') continue;
    const line = 'b' in item && item.b !== undefined ? change.now.lines[item.b]! : change.old.lines[(item as { a: number }).a]!;
    const text = shown(line).text;
    if (text.length * 2 <= most) continue;
    let size = 0;
    for (let i = 0; i < text.length; i += 1) size += text.charCodeAt(i) > 0x2e7f ? 2 : text[i] === '\t' ? 4 : 1;
    most = Math.max(most, size);
  }
  return most;
}

/** Both kinds of line end, when a file went from one to the other. */
function endsOf(before: string, after: string): string | undefined {
  const [was, is] = [before.includes('\r\n'), after.includes('\r\n')];
  return was === is ? undefined : t('换行符：{was} → {is}', { was: was ? 'CRLF' : 'LF', is: is ? 'CRLF' : 'LF' });
}
