/** Putting text on the clipboard, and the button that says it did. */

import { useEffect, useState } from 'react';

import { t } from './i18n.ts';
import { Icon } from './icons.tsx';

/** Puts text on the clipboard; the page's own way when the clipboard interface is not there. */
export async function copyText(text: string): Promise<void> {
  try {
    await navigator.clipboard.writeText(text);
  } catch {
    const box = document.createElement('textarea');
    box.value = text;
    document.body.append(box);
    box.select();
    document.execCommand('copy');
    box.remove();
  }
}

/** A copy button that says it copied for a moment. */
export function CopyButton({ text, label }: { readonly text: () => string; readonly label: string }) {
  const [done, setDone] = useState(false);
  useEffect(() => {
    if (!done) return;
    const timer = setTimeout(() => setDone(false), 1500);
    return () => clearTimeout(timer);
  }, [done]);
  return done ? (
    <span className="copied" role="status">
      <Icon name="check" />
      {t('已复制')}
    </span>
  ) : (
    <button type="button" className="icon" aria-label={label} title={label} onClick={() => void copyText(text()).then(() => setDone(true))}>
      <Icon name="copy" />
    </button>
  );
}
