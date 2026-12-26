/**
 * Parts of an answer taken into the input, and long texts pasted in: a small bar over what is
 * selected in an answer (quote it, ask aside about it, copy it), the same three for a whole answer; a quote as a block
 * over the words, a paste as a chip that opens to be read and changed; and both as they show in what was sent.
 */

import { useEffect, useLayoutEffect, useRef, useState, type ReactNode, type RefObject } from 'react';
import { createPortal } from 'react-dom';

import { t } from './i18n.ts';
import { Icon } from './icons.tsx';
import { addQuote, focusInput, keepDraft, leaveGoal, type Paste, type Quote } from './inputs.ts';
import { copiedIcon, copiedWords, copyText, useCopied } from './copying.tsx';
import { usePassing } from './passing.ts';
import { KeptPictures } from './pictures.tsx';
import { answerOfKey } from './pieces.ts';
import { handedName } from './requestnow.ts';
import { elementSaid, placeSaid, type ElementSent } from './pointing.ts';
import { getState, projectIn } from './store.ts';

const linesOf = (text: string): number => text.replace(/\n$/, '').split('\n').length;

/** What can be done with words of an answer; `aside`: a question can be asked beside this session. */
function Taking({ words, turn, session, aside, onDone }: { readonly words: () => string; readonly turn: number | undefined; readonly session: string; readonly aside: boolean; readonly onDone?: () => void }) {
  const { how, take } = useCopied();
  const quote = (askAside: boolean): void => {
    // A question goes with what stood in the input before a goal that is being changed.
    if (askAside) {
      leaveGoal(session, projectIn(getState(), session) ?? '');
      keepDraft(session, { chip: { kind: 'aside', name: '' } });
    }
    addQuote(session, { text: words(), turn });
    focusInput();
    onDone?.();
  };
  return (
    <>
      <button type="button" data-act="quote" title={t('引用|words')} onClick={() => quote(false)}>
        <Icon name="quote" />
        <span>{t('引用|words')}</span>
      </button>
      {aside ? (
        <button type="button" data-act="aside" title={t('顺便问')} onClick={() => quote(true)}>
          <Icon name="aside" />
          <span>{t('顺便问')}</span>
        </button>
      ) : null}
      <button type="button" data-act="copy" title={t('复制')} onClick={() => take(copyText(words()))}>
        <Icon name={copiedIcon(how)} />
        <span>{copiedWords(how, t('复制'))}</span>
      </button>
    </>
  );
}

/** The words of an answer, and what they are of. */
export interface AnswerSaid {
  readonly text: string;
  readonly turn: number | undefined;
  readonly session: string;
  readonly aside: boolean;
}
/** The same in the line at the foot of a turn, for the answer that ends it: beside when it was and its tokens (`ending.tsx`). */
export function AnswerLineActs({ text, turn, session, aside }: AnswerSaid) {
  return usePassing() ? null : (
    <span className="line-acts" role="toolbar" aria-label={t('回复的操作')}>
      <Taking words={() => text} turn={turn} session={session} aside={aside} />
    </span>
  );
}
/** Under an answer with no such line under it (more was done after it, or the turn failed) while the pointer or the focus is on it. */
export function AnswerActs({ text, turn, session, aside }: AnswerSaid) {
  return usePassing() ? null : (
    <div className="selbar answer-acts" role="toolbar" aria-label={t('回复的操作')}>
      <Taking words={() => text} turn={turn} session={session} aside={aside} />
    </div>
  );
}

/** The turn a place in the conversation belongs to: its row says. */
function turnAt(element: Element): number | undefined {
  const turn = element.closest<HTMLElement>('[data-of]')?.dataset['of'];
  return turn === undefined ? undefined : Number(turn);
}

/** The bar over the words selected in an answer. */
export function SelectionBar({ chat, session, aside }: { readonly chat: RefObject<HTMLElement | null>; readonly session: string; readonly aside: boolean }) {
  const [taken, setTaken] = useState<{ readonly text: string; readonly turn: number | undefined; readonly rect: DOMRect } | undefined>();
  const bar = useRef<HTMLDivElement>(null);
  useEffect(() => {
    let pressed = false;
    const look = (): void => {
      const selection = document.getSelection();
      const box = chat.current;
      const text = selection?.toString().trim() ?? '';
      if (selection === null || selection.rangeCount === 0 || text === '' || box === null || pressed) return setTaken(undefined);
      const range = selection.getRangeAt(0);
      const wordsAt = (node: Node): Element | null => (node instanceof Element ? node : node.parentElement)?.closest('.msg.agent .md, .course-said .md') ?? null;
      // In a turn that is over what was said on the way is in one row with its steps: each thing said for itself.
      const holds = (words: Element | null): Element | string => words?.closest('.course-in') ?? answerOfKey(words?.closest<HTMLElement>('[data-entry]')?.dataset['entry'] ?? '');
      // Within one answer: a very long one is several rows.
      const answer = wordsAt(range.commonAncestorContainer) ?? (holds(wordsAt(range.startContainer)) === holds(wordsAt(range.endContainer)) ? wordsAt(range.startContainer) : null);
      if (answer === null || !box.contains(answer)) return setTaken(undefined);
      setTaken({ text, turn: turnAt(answer), rect: range.getBoundingClientRect() });
    };
    // While the button is down the selection is still being made.
    const down = (event: PointerEvent): void => {
      if (event.target instanceof Element && event.target.closest('.selbar') !== null) return;
      pressed = true;
      setTaken(undefined);
    };
    const up = (): void => {
      pressed = false;
      requestAnimationFrame(look);
    };
    const box = chat.current;
    document.addEventListener('selectionchange', look);
    document.addEventListener('pointerdown', down);
    document.addEventListener('pointerup', up);
    box?.addEventListener('scroll', look, { passive: true });
    return () => {
      document.removeEventListener('selectionchange', look);
      document.removeEventListener('pointerdown', down);
      document.removeEventListener('pointerup', up);
      box?.removeEventListener('scroll', look);
    };
  }, [chat]);
  // Over the words, within the page; under them where there is no room above.
  useLayoutEffect(() => {
    const element = bar.current;
    const page = element?.offsetParent;
    const box = chat.current;
    if (taken === undefined || element === null || page === null || page === undefined || box === null) return;
    const from = page.getBoundingClientRect();
    const view = box.getBoundingClientRect();
    const tools = parseFloat(getComputedStyle(box).getPropertyValue('--tools-h')) || 0;
    const above = taken.rect.top - element.offsetHeight - 8;
    const top = above > view.top + tools ? above : taken.rect.bottom + 8;
    const left = Math.min(Math.max(taken.rect.left + taken.rect.width / 2 - element.offsetWidth / 2, view.left + 8), view.right - element.offsetWidth - 8);
    element.style.top = `${String(top - from.top)}px`;
    element.style.left = `${String(left - from.left)}px`;
    element.style.visibility = taken.rect.bottom < view.top + tools || taken.rect.top > view.bottom ? 'hidden' : 'visible';
  }, [taken, chat]);
  if (taken === undefined) return null;
  return (
    // The selection stays while its bar is pressed.
    <div ref={bar} className="selbar over-words" role="toolbar" aria-label={t('选中文字的操作')} style={{ visibility: 'hidden' }} onMouseDown={(event) => event.preventDefault()}>
      <Taking words={() => taken.text} turn={taken.turn} session={session} aside={aside} onDone={() => document.getSelection()?.removeAllRanges()} />
    </div>
  );
}

/** A quote over the words being written. */
export function QuoteIn({ quote, onRemove }: { readonly quote: Quote; readonly onRemove: () => void }) {
  return (
    <div className="quote-in">
      <div className="grow">
        <small>{quote.aside === true ? t('引用 · 顺便问的问答') : quote.turn === undefined ? t('引用|words') : t('引用 · 第 {n} 轮的回复', { n: quote.turn })}</small>
        <p>{quote.text}</p>
      </div>
      <button type="button" className="icon" aria-label={t('移除引用')} title={t('移除引用')} onClick={onRemove}>
        <Icon name="x" />
      </button>
    </div>
  );
}

/** A quote in words that were sent: its beginning, all of it on a click. */
export function QuoteSaid({ text }: { readonly text: string }) {
  const [open, setOpen] = useState(false);
  return (
    <button type="button" className={`quote-said${open ? ' open' : ''}`} aria-expanded={open} title={open ? t('收起') : t('展开引用')} onClick={() => setOpen(!open)}>
      {text}
    </button>
  );
}

interface TextViewProps {
  readonly title: string;
  readonly text: string;
  readonly onChange?: ((text: string) => void) | undefined;
  /** Its long lines go on in the next. */
  readonly wraps?: boolean;
  /** Words being written, not a text to be looked at: set as the input sets them, and the caret where it was. */
  readonly caret?: number | undefined;
  /** What its foot offers; absent: it has none. */
  readonly foot?: ReactNode;
  readonly onKey?: ((event: React.KeyboardEvent<HTMLTextAreaElement>) => void) | undefined;
  readonly onClose: () => void;
}

/** A long text over the window: to be read, or (with `onChange`) changed. */
export function TextView({ title, text, onChange, wraps = false, caret, foot, onKey, onClose }: TextViewProps) {
  const box = useRef<HTMLTextAreaElement>(null);
  const close = useRef(onClose);
  close.current = onClose;
  useEffect(() => {
    const app = document.querySelector<HTMLElement>('.app');
    const was = document.activeElement;
    app?.setAttribute('inert', '');
    box.current?.focus();
    box.current?.setSelectionRange(caret ?? 0, caret ?? 0);
    const keys = (event: KeyboardEvent): void => {
      if (event.key !== 'Escape' || event.isComposing) return;
      event.stopImmediatePropagation();
      event.preventDefault();
      close.current();
    };
    window.addEventListener('keydown', keys, true);
    return () => {
      window.removeEventListener('keydown', keys, true);
      app?.removeAttribute('inert');
      if (was instanceof HTMLElement && was.isConnected) was.focus();
      else focusInput();
    };
  }, []);
  return createPortal(
    <div className="text-view" onClick={(event) => event.target === event.currentTarget && onClose()}>
      <section role="dialog" aria-modal="true" aria-label={title}>
        <header>
          <span>{title}</span>
          <small>{t('{n} 行', { n: linesOf(text) })}</small>
          <span className="spacer" />
          <button type="button" className="icon" aria-label={t('关闭（Esc）')} title={t('关闭（Esc）')} onClick={onClose}>
            <Icon name="x" />
          </button>
        </header>
        <textarea ref={box} className={caret !== undefined ? 'prose' : wraps ? 'wraps' : undefined} spellCheck={false} readOnly={onChange === undefined} aria-label={title} value={text} onChange={(event) => onChange?.(event.target.value)} onKeyDown={onKey} />
        {foot === undefined ? null : <footer>{foot}</footer>}
      </section>
    </div>,
    document.body,
  );
}

/** A text beside the words being written: opened on a click. A pasted one can be changed or poured into them; one handed over is looked at, and stays what it is. */
export function PasteChip({ paste, onChange, onPour, onRemove }: { readonly paste: Paste; readonly onChange: (text: string) => void; readonly onPour: () => void; readonly onRemove: () => void }) {
  const [open, setOpen] = useState(false);
  const handed = paste.name === undefined ? undefined : handedName(paste.name);
  const name = handed ?? t('粘贴的文字 · {n} 行', { n: linesOf(paste.text) });
  return (
    <span className="chip paste">
      <button type="button" className="paste-open on-line" title={handed === undefined ? t('查看和编辑') : t('查看')} onClick={() => setOpen(true)}>
        <Icon name="doc" />
        {name}
      </button>
      <button type="button" aria-label={t('移除 {name}', { name })} onClick={onRemove}>
        <Icon name="x" />
      </button>
      {open ? (
        <TextView
          title={handed ?? t('粘贴的文字')}
          text={paste.text}
          onChange={handed === undefined ? onChange : undefined}
          wraps={handed !== undefined}
          foot={
            handed !== undefined ? undefined : (
              <>
                <button type="button" className="btn quiet small" onClick={() => (onPour(), setOpen(false))}>
                  {t('并入消息')}
                </button>
                <span className="spacer" />
                <button type="button" className="btn primary small" onClick={() => setOpen(false)}>
                  {t('完成')}
                </button>
              </>
            )
          }
          onClose={() => setOpen(false)}
        />
      ) : null}
    </span>
  );
}

/** An element of a page in words that were sent: its picture, and what it is; a click shows the facts that went with it. */
export function ElementSaid({ element, session }: { readonly element: ElementSent; readonly session: string }) {
  const [open, setOpen] = useState(false);
  const name = elementSaid(element.name);
  return (
    <span className="element-said">
      <KeptPictures session={session} paths={element.picture === undefined ? [] : [element.picture]} />
      <button type="button" className="chip paste-said" title={[name, placeSaid(element.text)].join('\n')} onClick={() => setOpen(true)}>
        <Icon name="pick" />
        <span>{name}</span>
      </button>
      {open ? <TextView title={name} text={element.text} onClose={() => setOpen(false)} /> : null}
    </span>
  );
}

/** A text that went with words that were sent. */
export function PasteSaid({ name, text }: { readonly name: string; readonly text: string }) {
  const [open, setOpen] = useState(false);
  const handed = handedName(name);
  return (
    <>
      <button type="button" className="chip paste-said" data-told={handed === undefined ? '' : undefined} title={t('查看')} onClick={() => setOpen(true)}>
        <Icon name="doc" />
        {handed ?? t('粘贴的文字 · {n} 行', { n: linesOf(text) })}
      </button>
      {open ? <TextView title={handed ?? t('粘贴的文字')} text={text} wraps={handed !== undefined} onClose={() => setOpen(false)} /> : null}
    </>
  );
}
