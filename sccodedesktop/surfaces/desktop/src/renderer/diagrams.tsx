/**
 * Mermaid in an answer, drawn: in the shell of a code block, and over the whole window — dragged to
 * move about, the wheel or the buttons to zoom, exported as SVG or copied as a picture.
 */

import { useEffect, useLayoutEffect, useRef, useState, type PointerEvent as Pressed } from 'react';
import { createPortal } from 'react-dom';

import { copiedWords, CopyButton, useCopied } from './copying.tsx';
import { engine } from './engines.ts';
import { drawing } from './find.ts';
import { t } from './i18n.ts';
import { Icon } from './icons.tsx';
import { DIAGRAM_TALL, diagramKind, diagramView, diagramWidth, standaloneSvg, type DiagramKind } from './md.ts';
import { offPage } from './offpage.ts';
import { putPicture } from './picturecopy.ts';
import { saveText } from './saved.ts';

type Drawn = { readonly ok: true; readonly svg: string; readonly width: number; readonly height: number } | { readonly ok: false; readonly line?: number; readonly message: string };
type Drawing = Extract<Drawn, { ok: true }>;

interface DiagramEngine {
  render(source: string, idPrefix: string, font: string, mono: string): Promise<Drawn>;
}

const KIND_WORDS: Readonly<Record<DiagramKind, () => string>> = {
  flowchart: () => t('流程图'),
  sequence: () => t('时序图'),
  class: () => t('类图'),
  state: () => t('状态图'),
  er: () => t('ER 图'),
  gantt: () => t('甘特图'),
  pie: () => t('饼图'),
  mindmap: () => t('思维导图'),
  timeline: () => t('时间线'),
  journey: () => t('用户旅程'),
  git: () => t('Git 图'),
  quadrant: () => t('象限图'),
  other: () => t('图|diagram'),
};

let drawings = 0;
/**
 * Each source is drawn once for the window's life: the drawing does not depend on the theme. A row that leaves the
 * page and comes back has its drawing at once, at its height.
 */
const drawnBefore = new Map<string, Promise<Drawn | undefined> | Drawn>();
const had = (source: string): Drawn | undefined => {
  const its = drawnBefore.get(source);
  return its === undefined || its instanceof Promise ? undefined : its;
};

function draw(source: string): Promise<Drawn | undefined> {
  const its = drawnBefore.get(source);
  if (its !== undefined) return Promise.resolve(its);
  if (drawnBefore.size >= 64) drawnBefore.delete(drawnBefore.keys().next().value ?? '');
  const style = getComputedStyle(document.documentElement);
  const drawing = engine<DiagramEngine>('diagram').then((diagrams) => diagrams?.render(source, `sc-diagram-${String((drawings += 1))}`, style.getPropertyValue('--font').trim() || 'system-ui', style.getPropertyValue('--mono').trim() || 'monospace'));
  drawnBefore.set(source, drawing);
  // An engine that did not load is tried again next time.
  void drawing.then((drawn) => (drawn === undefined ? drawnBefore.delete(source) : drawnBefore.set(source, drawn)));
  return drawing;
}

/** A colour as the page shows it, as every program reads it: `#rrggbb`, or `rgba()` where it is not solid. */
function plainColour(value: string): string {
  const pen = new OffscreenCanvas(1, 1).getContext('2d');
  if (pen === null) return value;
  pen.fillStyle = value;
  pen.fillRect(0, 0, 1, 1);
  const [red = 0, green = 0, blue = 0, alpha = 255] = pen.getImageData(0, 0, 1, 1).data;
  return alpha === 255 ? `#${[red, green, blue].map((part) => part.toString(16).padStart(2, '0')).join('')}` : `rgba(${String(red)}, ${String(green)}, ${String(blue)}, ${String(Math.round((alpha / 255) * 100) / 100)})`;
}

/** The drawing as a file of its own: the page's colours and font, which it takes from the page here, written into it. */
function alone(drawing: Drawing, at: HTMLElement): string {
  const style = getComputedStyle(at);
  const of = (name: string): string => style.getPropertyValue(name).replace(/\s+/g, ' ').trim();
  const ground = plainColour(of('--solid-window'));
  const colours = Object.fromEntries((['fg', 'muted', 'line', 'surface', 'surface-alt', 'border', 'accent'] as const).map((name) => [name, plainColour(of(`--pele-${name}`))]));
  return standaloneSvg(drawing.svg, { ...colours, bg: ground, font: of('--font') || 'system-ui', 'font-mono': of('--mono') || 'monospace', radius: of('--pele-radius') || '8px' }, ground);
}

/** Puts the drawing on the clipboard as a picture. Gives whether it is there. */
function copyPicture(drawing: Drawing, at: HTMLElement): Promise<boolean> {
  const picture = new Image();
  picture.src = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(alone(drawing, at))}`;
  const there = picture.decode();
  // The file is made in the page's worker: here it would be made in an idle moment, which a busy page has seconds later.
  const made = async (width: number, height: number, over: AbortSignal): Promise<Blob | null> => {
    await there;
    const canvas = document.createElement('canvas');
    [canvas.width, canvas.height] = [width, height];
    canvas.getContext('2d')?.drawImage(picture, 0, 0, width, height);
    try {
      // Twice at one size: a worker that breaks has taken the drawing with it, and from then on the work is done here.
      for (let turn = 0; turn < 2; turn += 1) {
        const drawn = await createImageBitmap(canvas);
        const file = await offPage('drawn', { drawn, type: 'image/png' }, [drawn], over);
        if (file !== undefined) return file;
      }
    } catch {
      // Not drawn at that size, or not waited for any more.
    }
    return null;
  };
  return putPicture(drawing.width, drawing.height, made, (blob) => navigator.clipboard.write([new ClipboardItem({ 'image/png': blob })]));
}

interface Look {
  readonly scale: number;
  /** How far its middle is from the middle of the window. */
  readonly x: number;
  readonly y: number;
}

const LEAST = 0.25;
const MOST = 4;
/** Opened, a small one is not blown up beyond this. */
const FIT_MOST = 1.4;
const within = (scale: number): number => Math.min(MOST, Math.max(LEAST, scale));

/** The drawing over the whole window; Escape or the close button ends it. */
function DiagramViewer({ drawing, source, title, onClose }: { readonly drawing: Drawing; readonly source: string; readonly title: string; readonly onClose: () => void }) {
  const canvas = useRef<HTMLDivElement>(null);
  const dialog = useRef<HTMLDivElement>(null);
  const [look, setLook] = useState<Look>({ scale: 1, x: 0, y: 0 });
  const [wantsSource, setWantsSource] = useState(false);
  const [held, setHeld] = useState(false);
  const { how, take } = useCopied();
  const from = useRef<{ readonly x: number; readonly y: number } | undefined>(undefined);
  const fit = (): void => {
    const box = canvas.current;
    if (box !== null) setLook({ scale: within(Math.min(FIT_MOST, (box.clientWidth - 48) / drawing.width, (box.clientHeight - 48) / drawing.height)), x: 0, y: 0 });
  };
  /** Zooms, the point `at` (from the middle) staying where it is. */
  const zoom = (by: number, at: { readonly x: number; readonly y: number } = { x: 0, y: 0 }): void =>
    setLook((now) => {
      const scale = within(now.scale * by);
      const grown = scale / now.scale;
      return { scale, x: at.x - (at.x - now.x) * grown, y: at.y - (at.y - now.y) * grown };
    });
  useLayoutEffect(fit, [drawing]);
  useEffect(() => {
    const before = document.activeElement;
    dialog.current?.focus();
    return () => (before instanceof HTMLElement ? before.focus({ preventScroll: true }) : undefined);
  }, []);
  useEffect(() => {
    const key = (event: KeyboardEvent): void => {
      if (event.key === 'Escape') onClose();
      else if (event.metaKey || event.ctrlKey || event.altKey) return;
      else if (event.key === '+' || event.key === '=') zoom(1.25);
      else if (event.key === '-') zoom(1 / 1.25);
      else if (event.key === '0') fit();
      else if (event.key.startsWith('Arrow')) setLook((now) => ({ ...now, x: now.x + (event.key === 'ArrowLeft' ? 60 : event.key === 'ArrowRight' ? -60 : 0), y: now.y + (event.key === 'ArrowUp' ? 60 : event.key === 'ArrowDown' ? -60 : 0) }));
      else return;
      event.preventDefault();
      event.stopPropagation();
    };
    window.addEventListener('keydown', key, true);
    return () => window.removeEventListener('keydown', key, true);
  }, [onClose]);
  // The wheel is the drawing's: listened to by hand, since a page's own listener cannot keep it from scrolling.
  useEffect(() => {
    const box = canvas.current;
    if (box === null || wantsSource) return;
    const wheel = (event: WheelEvent): void => {
      event.preventDefault();
      const frame = box.getBoundingClientRect();
      const lines = event.deltaMode === 1 ? 16 : 1;
      zoom(Math.exp(-Math.max(-120, Math.min(120, event.deltaY * lines)) * (event.ctrlKey ? 0.01 : 0.002)), { x: event.clientX - frame.left - frame.width / 2, y: event.clientY - frame.top - frame.height / 2 });
    };
    box.addEventListener('wheel', wheel, { passive: false });
    return () => box.removeEventListener('wheel', wheel);
  }, [wantsSource]);
  const press = (event: Pressed<HTMLDivElement>): void => {
    if (event.button !== 0) return;
    event.currentTarget.setPointerCapture(event.pointerId);
    from.current = { x: event.clientX - look.x, y: event.clientY - look.y };
    setHeld(true);
  };
  const move = (event: Pressed<HTMLDivElement>): void => {
    const start = from.current;
    if (start !== undefined) setLook((now) => ({ ...now, x: event.clientX - start.x, y: event.clientY - start.y }));
  };
  const release = (): void => {
    from.current = undefined;
    setHeld(false);
  };
  return createPortal(
    <div ref={dialog} className="diagram-view" role="dialog" aria-modal="true" aria-label={title} tabIndex={-1}>
      <div className="diagram-view-head">
        <span>{title}</span>
        <button type="button" className="text" aria-pressed={wantsSource} onClick={() => setWantsSource((now) => !now)}>
          {t('源码')}
        </button>
        <button type="button" className="icon" aria-label={t('关闭')} title={t('关闭')} onClick={onClose}>
          <Icon name="x" />
        </button>
      </div>
      {wantsSource ? (
        <pre className="diagram-view-source">
          <code>{source}</code>
        </pre>
      ) : (
        <div ref={canvas} className={held ? 'diagram-view-canvas held' : 'diagram-view-canvas'} onPointerDown={press} onPointerMove={move} onPointerUp={release} onPointerCancel={release}>
          <div className="diagram diagram-view-art" style={{ width: drawing.width * look.scale, height: drawing.height * look.scale, transform: `translate(calc(-50% + ${String(look.x)}px), calc(-50% + ${String(look.y)}px))` }} dangerouslySetInnerHTML={{ __html: drawing.svg }} />
        </div>
      )}
      <div className="diagram-view-bar" hidden={wantsSource}>
        <button type="button" className="icon" aria-label={t('缩小')} title={t('缩小')} onClick={() => zoom(1 / 1.25)}>
          <Icon name="minus" />
        </button>
        <span className="pct">{Math.round(look.scale * 100)}%</span>
        <button type="button" className="icon" aria-label={t('放大')} title={t('放大')} onClick={() => zoom(1.25)}>
          <Icon name="plus" />
        </button>
        <i className="sep" />
        <button type="button" className="text" onClick={fit}>
          {t('适应窗口')}
        </button>
        <button type="button" className="text" data-act="export-svg" onClick={() => void (canvas.current === null ? undefined : saveText(`${title}.svg`, alone(drawing, canvas.current.firstElementChild as HTMLElement)))}>
          {t('导出 SVG')}
        </button>
        <button type="button" className="text" data-act="copy-picture" onClick={() => (canvas.current === null ? undefined : take(copyPicture(drawing, canvas.current.firstElementChild as HTMLElement)))}>
          {copiedWords(how, t('复制为图片'))}
        </button>
      </div>
    </div>,
    document.body,
  );
}

/**
 * A Mermaid block drawn as a diagram: its source while the fence is open (the last lines, not pushing down), drawn
 * once the fence closes and the source has been still a moment; the source with the reason when it cannot be drawn;
 * the source on request; the whole drawing over the window.
 */
export function Diagram({ source, receiving }: { readonly source: string; readonly receiving: boolean }) {
  const [drawn, setDrawn] = useState<Drawn | null | undefined>(() => (receiving ? undefined : had(source)));
  const [fresh, setFresh] = useState(false);
  const [wantsSource, setWantsSource] = useState(false);
  const [viewing, setViewing] = useState(false);
  useEffect(() => {
    if (receiving) return;
    const before = had(source);
    if (before !== undefined) return setDrawn(before);
    let live = true;
    const timer = setTimeout(
      () =>
        void draw(source).then((result) => {
          if (!live) return;
          setFresh(true);
          setDrawn(result ?? null);
        }),
      180,
    );
    return () => {
      live = false;
      clearTimeout(timer);
    };
  }, [source, receiving]);
  const kind = diagramKind(source);
  const title = kind === undefined ? t('图|diagram') : KIND_WORDS[kind]();
  const view = diagramView({ receiving, drawn, wantsSource });
  const ok = drawn?.ok === true ? drawn : undefined;
  const failure = drawn === null ? t('无法加载绘图引擎') : drawn?.ok === false ? (drawn.line === undefined ? t('无法绘制') : t('无法绘制：第 {line} 行', { line: drawn.line })) : undefined;
  const badLine = drawn !== null && drawn?.ok === false ? drawn.line : undefined;
  const lines = source.split('\n');
  // As it comes, its last lines; the same while it is drawn, so that its height changes once.
  const shownLines = view === 'receiving' || view === 'drawing' ? lines.slice(-8) : lines;
  const firstShown = lines.length - shownLines.length + 1;
  return (
    <div className="codeblock diagram">
      <div className="code-head">
        <span className="lang">
          <span>mermaid · {title}</span>
          {view === 'receiving' || view === 'drawing' ? (
            <span className="dstate">
              <i className="spin" />
              {view === 'receiving' ? t('正在接收') : t('正在绘制')}
            </span>
          ) : null}
          {view === 'failed' && failure !== undefined ? <span className="dstate bad" title={drawn?.ok === false ? drawn.message : undefined}>{failure}</span> : null}
        </span>
        {ok !== undefined ? (
          <button type="button" className="text" aria-pressed={wantsSource} onClick={() => setWantsSource((now) => !now)}>
            {t('源码')}
          </button>
        ) : null}
        <CopyButton text={() => source} label={t('复制源码')} />
        {ok !== undefined ? (
          <button type="button" className="icon" aria-label={t('放大')} title={t('放大')} onClick={() => setViewing(true)}>
            <Icon name="grow" />
          </button>
        ) : null}
      </div>
      {view === 'drawn' && ok !== undefined ? (
        <div ref={drawing(() => source)} className={fresh ? 'diagram-art just-drawn' : 'diagram-art'} style={{ maxWidth: diagramWidth(ok), maxHeight: DIAGRAM_TALL }} dangerouslySetInnerHTML={{ __html: ok.svg }} />
      ) : (
        <pre ref={shownLines === lines ? undefined : drawing(() => source)}>
          <code>
            {shownLines.map((line, at) => (
              <span key={firstShown + at} className={badLine === firstShown + at ? 'line bad' : 'line'}>
                {line}
                {view === 'receiving' && at === shownLines.length - 1 ? <i className="caret" /> : '\n'}
              </span>
            ))}
          </code>
        </pre>
      )}
      {viewing && ok !== undefined ? <DiagramViewer drawing={ok} source={source} title={title} onClose={() => setViewing(false)} /> : null}
    </div>
  );
}
