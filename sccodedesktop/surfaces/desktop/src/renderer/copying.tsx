/** Putting text on the clipboard, and what a key that copies says of it: that it is there, or that it is not. */

import { useCallback, useEffect, useRef, useState } from 'react';

import { t } from './i18n.ts';
import { Icon, type IconName } from './icons.tsx';
import { copiedAnew } from './picturecopy.ts';
import { Ticked } from './settling.ts';

/** Puts text on the clipboard; the page's own way when the clipboard interface refuses or is not there. Gives whether it is there now. */
export async function copyText(text: string): Promise<boolean> {
  copiedAnew();
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    // The focus and what was marked on the page are as before.
    const [had, marked] = [document.activeElement as HTMLElement | null, getSelection()];
    const range = marked !== null && marked.rangeCount > 0 ? marked.getRangeAt(0) : undefined;
    const box = document.createElement('textarea');
    box.value = text;
    document.body.append(box);
    box.select();
    const done = document.execCommand('copy');
    box.remove();
    had?.focus({ preventScroll: true });
    if (range !== undefined && !range.collapsed) {
      marked!.removeAllRanges();
      marked!.addRange(range);
    }
    return done;
  }
}

export type Copied = 'copied' | 'failed';
/** How long it is said: that it failed is read, not only seen. */
const SAID_MS: Readonly<Record<Copied, number>> = { copied: 1500, failed: 4000 };

/** What became of the copy asked for last (`take`), for a moment after it is known. */
export function useCopied(): { readonly how: Copied | undefined; readonly take: (asked: Promise<boolean>) => void } {
  const [last, setLast] = useState<{ readonly how: Copied }>();
  useEffect(() => {
    if (last === undefined) return;
    const timer = setTimeout(() => setLast(undefined), SAID_MS[last.how]);
    return () => clearTimeout(timer);
  }, [last]);
  const asks = useRef(0);
  const take = useCallback((asked: Promise<boolean>): void => {
    const mine = (asks.current += 1);
    void asked.catch(() => false).then((done) => {
      if (mine === asks.current) setLast({ how: done ? 'copied' : 'failed' });
    });
  }, []);
  return { how: last?.how, take };
}

/** What stands in the key: `name`, or for that moment how it went. */
export const copiedWords = (how: Copied | undefined, name: string): string => (how === undefined ? name : how === 'copied' ? t('已复制') : t('未能复制'));
const copiedIcon = (how: Copied | undefined): IconName => (how === undefined ? 'copy' : how === 'copied' ? 'check' : 'warn');

/** The sign of a key that copies, and for that moment of how it went: that it is there is drawn. */
export const CopiedSign = ({ how }: { readonly how: Copied | undefined }) => (how === 'copied' ? <Ticked /> : <Icon name={copiedIcon(how)} />);

/** How it went, where the key has no words of its own. */
export function CopiedSaid({ how, className = '' }: { readonly how: Copied; readonly className?: string }) {
  return (
    <span className={`copied${how === 'failed' ? ' failed' : ''}${className === '' ? '' : ` ${className}`}`} role="status">
      <CopiedSign how={how} />
      {copiedWords(how, '')}
    </span>
  );
}

/** A copy button that says for a moment how it went. */
export function CopyButton({ text, label }: { readonly text: () => string; readonly label: string }) {
  const { how, take } = useCopied();
  return how !== undefined ? (
    <CopiedSaid how={how} />
  ) : (
    <button type="button" className="icon" aria-label={label} title={label} onClick={() => take(copyText(text()))}>
      <Icon name="copy" />
    </button>
  );
}
