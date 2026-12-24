/**
 * The model's words as Markdown: code with its language, wrapping and copying, long code folded;
 * tables that scroll sideways and copy as Markdown or CSV; task lists; alert quotes; external links marked and opened
 * in the person's own browser; the project's own pictures shown (`wordpicture.tsx`), those from the web offered as links
 * (the page reaches no network).
 *
 * Worked out block by block (`stream.ts`): a finished block is drawn once and kept, so while words stream only the last
 * block is read again, and the same rows serve the stream and the record.
 */

import { createContext, memo, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import ReactMarkdown, { type Components } from 'react-markdown';
import remarkGfm from 'remark-gfm';
import remarkMath from 'remark-math';

import { growingBlocks, soleFence } from './blocks.ts';
import { bridge } from './bridge.ts';
import { CopyButton, copyText } from './copying.tsx';
import { Diagram } from './diagrams.tsx';
import { engine } from './engines.ts';
import { FileLink } from './filelinks.tsx';
import { fenceInfo, fileOf } from './fileplace.ts';
import { highlighted } from './highlight.ts';
import { t } from './i18n.ts';
import { Icon, type IconName } from './icons.tsx';
import { lately } from './bytext.ts';
import { addressOf, csvOf, foldOf, markdownTableOf, mathOf, remarkAlerts, type AlertKind } from './md.ts';
import { reducedMotion } from './motion.ts';
import { blockStates } from './stream.ts';
import { partsOf, remarkMarks, remarkNumbers, type Note, type Part } from './wordparts.ts';
import { InLink, WordPicture } from './wordpicture.tsx';

const PLUGINS = [remarkGfm, remarkMath, remarkAlerts, remarkMarks, remarkNumbers];

interface HastNode {
  readonly type: string;
  readonly value?: string;
  readonly tagName?: string;
  readonly properties?: { readonly className?: unknown };
  readonly children?: readonly HastNode[];
  /** What stands after the language on a fence's first line. */
  readonly data?: { readonly meta?: string | null };
}

const textIn = (node: HastNode | undefined): string => (node === undefined ? '' : node.type === 'text' ? (node.value ?? '') : (node.children ?? []).map(textIn).join(''));

interface Katex {
  renderToString(tex: string, options: Readonly<Record<string, unknown>>): string;
}

/** Laid out before: a row that comes back to the page has its formulas at once. */
const laidOut = new Map<string, string | null>();

/** A formula laid out by the formula engine, loaded the first time one is shown; its source until then, or if it fails. */
function useFormula(tex: string, display: boolean): string | null | undefined {
  const name = `${display ? 'd' : 'i'}${tex}`;
  const [html, setHtml] = useState<string | null | undefined>(() => laidOut.get(name));
  useEffect(() => {
    const had = laidOut.get(name);
    if (had !== undefined) return setHtml(had);
    let live = true;
    const keep = (made: string | null): void => {
      if (laidOut.size >= 512) laidOut.delete(laidOut.keys().next().value ?? '');
      laidOut.set(name, made);
      setHtml(made);
    };
    void engine<Katex>('katex').then((katex) => {
      if (!live) return;
      if (katex === undefined) return setHtml(null);
      try {
        // No trust: commands that reach out (links, styles, classes) stay off.
        keep(katex.renderToString(tex, { displayMode: display, throwOnError: true, output: 'html', strict: 'ignore', trust: false }));
      } catch {
        keep(null);
      }
    });
    return () => {
      live = false;
    };
  }, [tex, display]);
  return html;
}

function FormulaInline({ tex }: { readonly tex: string }) {
  const html = useFormula(tex, false);
  return typeof html === 'string' ? <span className="formula" dangerouslySetInnerHTML={{ __html: html }} /> : <code className={html === null ? 'formula-source failed' : 'formula-source'}>{tex}</code>;
}

function FormulaBlock({ tex }: { readonly tex: string }) {
  const html = useFormula(tex, true);
  return (
    <div className="formula-block">
      {typeof html === 'string' ? <div dangerouslySetInnerHTML={{ __html: html }} /> : <code className={html === null ? 'formula-source failed' : 'formula-source'}>{tex}</code>}
      <CopyButton text={() => tex} label={t('复制 LaTeX')} />
    </div>
  );
}

/**
 * A fenced block of code: its language on top with wrapping and copying; colours once the fence is closed, in the same
 * element as the plain text so nothing moves; longer than 20 lines it shows 19 and opens on a click.
 */
function CodeBlock({ node, uncoloured }: { readonly node: HastNode | undefined; readonly uncoloured: boolean }) {
  const code = node?.children?.find((child) => child.tagName === 'code');
  const classes = Array.isArray(code?.properties?.className) ? (code.properties.className as string[]) : [];
  const { language, file } = fenceInfo(`${classes.find((name) => name.startsWith('language-'))?.slice('language-'.length) ?? ''} ${code?.data?.meta ?? ''}`);
  const text = textIn(code).replace(/\n$/, '');
  if (mathOf(classes) === 'display') return <FormulaBlock tex={text} />;
  return <Fenced text={text} language={language} file={file} uncoloured={uncoloured} />;
}

interface FencedWords {
  readonly text: string;
  readonly language: string | undefined;
  /** The file it says it is from. */
  readonly file: string | undefined;
  readonly uncoloured: boolean;
}

function Fenced({ text, language, file, uncoloured }: FencedWords) {
  if (language === 'mermaid') return <Diagram source={text} receiving={uncoloured} />;
  return <FencedCode text={text} language={language} file={file} uncoloured={uncoloured} />;
}

function FencedCode({ text, language, file, uncoloured }: FencedWords) {
  const [wrap, setWrap] = useState(false);
  const [open, setOpen] = useState(false);
  const fold = foldOf(text);
  const shown = fold.folded && !open ? fold.head : text;
  const html = uncoloured ? undefined : highlighted(shown, language);
  return (
    <div className={`codeblock${fold.folded && !open ? ' folded' : ''}`}>
      <div className="code-head">
        <span className="lang">
          <span>{language ?? t('代码')}</span>
          {file === undefined ? null : (
            <>
              <i className="sep">·</i>
              <FileLink words={file}>
                <b>{file}</b>
              </FileLink>
            </>
          )}
          {fold.folded ? (
            <>
              <i className="sep">·</i>
              <span>{t('{n} 行', { n: fold.lines })}</span>
            </>
          ) : null}
        </span>
        {language === 'diff' ? null : <button type="button" className={wrap ? 'icon on' : 'icon'} aria-pressed={wrap} aria-label={t('自动换行')} title={t('自动换行')} onClick={() => setWrap((now) => !now)}>
          <Icon name="wrap" />
        </button>}
        <CopyButton text={() => text} label={t('复制')} />
      </div>
      <pre className={wrap ? 'wrap' : undefined}>
        {html === undefined ? <code>{shown}</code> : <code className={language === 'diff' ? 'hljs of-diff' : 'hljs'} dangerouslySetInnerHTML={{ __html: html }} />}
      </pre>
      {fold.folded ? (
        <div className="unfold">
          <button type="button" onClick={() => setOpen((now) => !now)}>
            {open ? t('收起') : t('展开全部 {n} 行', { n: fold.lines })}
          </button>
        </div>
      ) : null}
    </div>
  );
}

/** A table in a box that scrolls sideways, its right edge faded while there is more; copied or saved from the cells as drawn. */
function TableBox({ whole, children }: { /** All of it is here. */ readonly whole: boolean; readonly children: ReactNode }) {
  const box = useRef<HTMLDivElement>(null);
  const around = useRef<HTMLDivElement>(null);
  const [menu, setMenu] = useState(false);
  const [more, setMore] = useState(false);
  const [copied, setCopied] = useState(false);
  const cells = (): string[][] => [...(box.current?.querySelectorAll('tr') ?? [])].map((row) => [...row.querySelectorAll('th, td')].map((cell) => cell.textContent ?? ''));
  /** The menu goes, and the keys are on the button it came from. */
  const closed = (): void => {
    setMenu(false);
    around.current?.querySelector<HTMLButtonElement>('.table-copy')?.focus({ preventScroll: true });
  };
  const copy = (as: 'markdown' | 'csv'): void => {
    closed();
    void copyText(as === 'csv' ? csvOf(cells()) : markdownTableOf(cells())).then(() => setCopied(true));
  };
  useEffect(() => {
    if (!copied) return;
    const timer = setTimeout(() => setCopied(false), 1500);
    return () => clearTimeout(timer);
  }, [copied]);
  useEffect(() => {
    const element = box.current;
    if (element === null) return;
    const look = (): void => setMore(element.scrollWidth - element.clientWidth - element.scrollLeft > 1);
    const sized = new ResizeObserver(look);
    sized.observe(element);
    if (element.firstElementChild !== null) sized.observe(element.firstElementChild);
    element.addEventListener('scroll', look, { passive: true });
    return () => {
      sized.disconnect();
      element.removeEventListener('scroll', look);
    };
  }, []);
  // Open, it is closed by a press anywhere else and by Escape, and the arrow keys go through it.
  useEffect(() => {
    if (!menu) return;
    const items = (): HTMLButtonElement[] => [...(around.current?.querySelectorAll<HTMLButtonElement>('.table-menu button') ?? [])];
    items()[0]?.focus({ preventScroll: true });
    const away = (event: PointerEvent): void => {
      if (!(event.target instanceof Node) || around.current?.contains(event.target) !== true) setMenu(false);
    };
    const key = (event: KeyboardEvent): void => {
      const step = event.key === 'ArrowDown' ? 1 : event.key === 'ArrowUp' ? -1 : 0;
      if (event.key === 'Escape') {
        closed();
      } else if (step !== 0) {
        const all = items();
        all[(all.indexOf(document.activeElement as HTMLButtonElement) + step + all.length) % all.length]?.focus({ preventScroll: true });
      } else return;
      event.preventDefault();
      event.stopPropagation();
    };
    window.addEventListener('pointerdown', away, true);
    window.addEventListener('keydown', key, true);
    return () => {
      window.removeEventListener('pointerdown', away, true);
      window.removeEventListener('keydown', key, true);
    };
  }, [menu]);
  return (
    <div className={more ? 'table-box more' : 'table-box'} ref={around}>
      <div className="scroll" ref={box}>
        <table>{children}</table>
      </div>
      {!whole ? null : (
        <button type="button" className="icon table-copy" aria-label={t('复制表格')} title={t('复制表格')} aria-haspopup="menu" aria-expanded={menu} onClick={() => setMenu((now) => !now)}>
          <Icon name="copy" />
        </button>
      )}
      {!copied ? null : (
        <span className="copied table-copied" role="status">
          <Icon name="check" />
          {t('已复制')}
        </span>
      )}
      {menu ? (
        <div className="table-menu" role="menu">
          <button type="button" role="menuitem" onClick={() => copy('markdown')}>
            {t('复制为 Markdown')}
          </button>
          <button type="button" role="menuitem" onClick={() => copy('csv')}>
            {t('复制为 CSV')}
          </button>
          {/* The mark at its start tells a spreadsheet that it is UTF-8. */}
          <button type="button" role="menuitem" data-act="export-csv" onClick={() => (closed(), void bridge.saveText(`${t('表格')}.csv`, `\uFEFF${csvOf(cells())}`))}>
            {t('导出 CSV')}
          </button>
        </div>
      ) : null}
    </div>
  );
}

const ALERTS: Readonly<Record<AlertKind, { readonly icon: IconName; readonly word: () => string }>> = {
  note: { icon: 'info', word: () => t('注意') },
  tip: { icon: 'info', word: () => t('提示') },
  important: { icon: 'info', word: () => t('重要') },
  warning: { icon: 'warn', word: () => t('警告') },
  caution: { icon: 'danger', word: () => t('危险') },
};

const outward = (href: string | undefined, children: ReactNode) => (
  <a
    href={href}
    className={href !== undefined && /^https?:/i.test(href) ? 'outward' : undefined}
    onClick={(event) => {
      event.preventDefault();
      if (href !== undefined) void bridge.openExternal(href);
    }}
  >
    {children}
  </a>
);
/** A link to a file of the project, by its path, opens it here. */
const link: NonNullable<Components['a']> = ({ href, children }) => {
  const file = href === undefined ? undefined : fileOf(href);
  const said = <InLink.Provider value={true}>{children}</InLink.Provider>;
  return file === undefined ? (
    outward(href, said)
  ) : (
    <FileLink words={file.path + (/^#L\d/.test(file.after) ? file.after : '')} said={said}>
      {outward(href, said)}
    </FileLink>
  );
};

/** A picture from the web: the page reaches no network, so it is offered as a link to open in the browser. */
function WebPicture({ address, alt }: { readonly address: string; readonly alt: string }) {
  const linked = useContext(InLink);
  let host = address;
  try {
    host = new URL(address).host;
  } catch {
    /* not an address: shown as it was written */
  }
  const inner = (
    <>
      <Icon name="image" />
      <span>{alt === '' ? t('网络图片') : alt}</span>
      <small>{host}</small>
      <Icon name="external" />
    </>
  );
  // In a link, the link is what a press opens.
  if (linked) return <span className="md-img-link">{inner}</span>;
  return (
    <button type="button" className="md-img-link" title={address} onClick={() => void bridge.openExternal(address)}>
      {inner}
    </button>
  );
}
const picture: NonNullable<Components['img']> = ({ src, alt }) => {
  const address = typeof src === 'string' ? src : '';
  return /^(?:https?:)?\/\//i.test(address) ? <WebPicture address={address} alt={alt ?? ''} /> : <WordPicture address={address} alt={alt ?? ''} />;
};

/** Code within a line; `sure`: all of it is here, so a file it names can be opened. */
const InlineCode = ({ sure, children }: { readonly sure: boolean; readonly children: ReactNode }) => (
  <FileLink words={sure && typeof children === 'string' ? children : undefined}>
    <code>{children}</code>
  </FileLink>
);

function componentsFor(uncoloured: boolean): Components {
  return {
    pre: ({ node }) => <CodeBlock node={node as HastNode | undefined} uncoloured={uncoloured} />,
    code: ({ className, children }) => (mathOf(className?.split(' ')) === 'inline' ? <FormulaInline tex={String(children ?? '')} /> : <InlineCode sure={!uncoloured} children={children} />),
    table: ({ children }) => <TableBox whole={!uncoloured}>{children}</TableBox>,
    sup: ({ node, children }) => {
      const id = (node as { properties?: { dataNote?: unknown } } | undefined)?.properties?.dataNote;
      return typeof id === 'string' ? <Mark id={id} /> : <sup>{children}</sup>;
    },
    div: ({ node, children, className }) => {
      const kind = (node as { properties?: { dataAlert?: AlertKind } } | undefined)?.properties?.dataAlert;
      const alert = kind === undefined ? undefined : ALERTS[kind];
      if (alert === undefined) return <div className={className}>{children}</div>;
      return (
        <div className={className} role="note">
          <div className="alert-title">
            <Icon name={alert.icon} />
            {alert.word()}
          </div>
          {children}
        </div>
      );
    },
    // A task list says how far the work is; it is not a choice, so it is drawn as marks, not as boxes to tick.
    input: ({ checked }) => (
      <span className={checked === true ? 'task-mark done' : 'task-mark'} role="img" aria-label={checked === true ? t('已完成') : t('未完成')}>
        {checked === true ? <Icon name="check" /> : null}
      </span>
    ),
    a: link,
    img: picture,
  };
}

const coloured = componentsFor(false);
const plain = componentsFor(true);

const read = (text: string, uncoloured: boolean): ReactNode => ReactMarkdown({ remarkPlugins: PLUGINS, urlTransform: addressOf, components: uncoloured ? plain : coloured, children: text });
/** By the words alone: what they show besides them (a file's link, a footnote's number), the elements ask for as they are drawn. */
const readLately = lately(300_000, (text) => read(text, false));

/** `growing`: more is still added to it, so what is made of it now is not kept; once finished it is not drawn again for that. */
const Block = memo(
  function Block({ text, uncoloured, growing = false }: { readonly text: string; readonly uncoloured: boolean; readonly growing?: boolean }) {
    const fence = soleFence(text);
    if (fence !== undefined) return <Fenced text={fence.text} language={fence.language} file={fence.file} uncoloured={uncoloured} />;
    return growing || uncoloured ? read(text, uncoloured) : readLately(text);
  },
  (was, now) => was.text === now.text && was.uncoloured === now.uncoloured,
);

/** The number each footnote's mark shows, and whether its note is here to go to. */
const Notes = createContext<{ readonly numbers: Readonly<Record<string, number>>; readonly here: ReadonlySet<string> }>({ numbers: {}, here: new Set() });

/** Brings a place of the same answer into view and has it stand out for a moment. */
function goWithin(from: Element, selector: string): void {
  const place = from.closest('.md:not(.inner)')?.querySelector<HTMLElement>(selector);
  if (place === null || place === undefined) return;
  place.scrollIntoView({ block: 'center', behavior: reducedMotion() ? 'auto' : 'smooth' });
  place.focus({ preventScroll: true });
  place.classList.remove('gone-to');
  void place.offsetWidth;
  place.classList.add('gone-to');
}

/** A footnote's mark: its number, which goes to the note at the answer's end; the words themselves where there is none. */
function Mark({ id }: { readonly id: string }) {
  const { numbers, here } = useContext(Notes);
  const number = numbers[id];
  if (number === undefined) return `[^${id}]`;
  return (
    <sup className="note-mark">
      <button type="button" data-mark={id} disabled={!here.has(id)} aria-label={t('脚注 {n}', { n: number })} onClick={(event) => goWithin(event.currentTarget, `[data-note="${CSS.escape(id)}"]`)}>
        {number}
      </button>
    </sup>
  );
}

/** What stands folded in an answer (`<details>`): closed until it is opened, unless the words say otherwise. */
function Details({ summary, open, inner }: { readonly summary: string; readonly open: boolean; readonly inner: string }) {
  const [shown, setShown] = useState(open);
  return (
    <div className={shown ? 'details open' : 'details'}>
      <button type="button" className="details-head" aria-expanded={shown} onClick={() => setShown((now) => !now)}>
        <Icon name="right" className="chev" />
        <span>{summary === '' ? t('详细内容') : summary}</span>
      </button>
      {shown ? <div className="md inner"><Drawn parts={partsOf(blockStates(inner, false), false).parts} /></div> : null}
    </div>
  );
}

const Drawn = ({ parts, growing = false }: { readonly parts: readonly Part[]; readonly growing?: boolean }) =>
  parts.map((part, n) => (part.kind === 'words' ? <Block key={part.at} text={part.text} uncoloured={part.plain} growing={growing && n === parts.length - 1} /> : <Details key={part.at} summary={part.summary} open={part.open} inner={part.inner} />));

const NoteList = memo(function NoteList({ notes }: { readonly notes: readonly Note[] }) {
  return (
    <>
      <hr />
      <ol className="notes">
        {notes.map((note) => (
          <li key={note.id} value={note.number} data-note={note.id} tabIndex={-1}>
            <Block text={note.text} uncoloured={false} />
            <button type="button" className="note-back" aria-label={t('回到脚注 {n} 的位置', { n: note.number })} title={t('回到正文')} onClick={(event) => goWithin(event.currentTarget, `[data-mark="${CSS.escape(note.id)}"]`)}>
              ↩
            </button>
          </li>
        ))}
      </ol>
    </>
  );
});

/** Words already said do not change: each block is drawn once. `streaming` leaves an open code fence uncoloured. */
export const Markdown = memo(function Markdown({ text, streaming = false }: { readonly text: string; readonly streaming?: boolean }) {
  const [split] = useState(growingBlocks);
  const { parts, notes, numbers } = partsOf(blockStates(text, streaming, split), streaming);
  // The same object while the marks are the same: nothing that shows one is drawn again as words arrive.
  const name = JSON.stringify([numbers, notes.map((note) => note.id)]);
  const marks = useMemo(() => ({ numbers, here: new Set(notes.map((note) => note.id)) }), [name]);
  return (
    <Notes.Provider value={marks}>
      <div className={streaming ? 'md streaming' : 'md'}>
        <Drawn parts={parts} growing={streaming} />
        {notes.length === 0 ? null : <NoteList notes={notes} />}
      </div>
    </Notes.Provider>
  );
});
