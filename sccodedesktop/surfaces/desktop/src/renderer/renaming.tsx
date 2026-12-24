/** A session's name being changed, in its place: in the list (`windows/sessions.tsx`), or in its tab. */

import { useLayoutEffect, useRef, useState } from 'react';

import type { SessionSummary } from '@sccode/session/protocol';

import { t } from './i18n.ts';
import { live } from './live.ts';
import { keep } from './sessionacts.ts';

/** The tab whose name is being changed. */
export const tabRenamed = live<{ readonly id?: string | undefined }>({});

/** Enter keeps it, Escape does not; left empty, it goes by its first words again. `onDone`: `back` when a key ended it. */
export function Renaming({ summary, onDone }: { readonly summary: SessionSummary; readonly onDone: (back: boolean) => void }) {
  const was = summary.title === '' ? t('新会话') : summary.title;
  const [title, setTitle] = useState(was);
  const box = useRef<HTMLInputElement>(null);
  const over = useRef(false);
  useLayoutEffect(() => box.current?.select(), []);
  const done = (kept: boolean, back: boolean): void => {
    if (over.current) return;
    over.current = true;
    if (kept && title.trim() !== was) void keep(summary.id, { title: title.trim() });
    onDone(back);
  };
  return (
    <input
      ref={box}
      className="rename"
      aria-label={t('会话名称')}
      placeholder={t('留空则使用第一句话')}
      value={title}
      autoFocus
      maxLength={200}
      onChange={(event) => setTitle(event.target.value)}
      onClick={(event) => event.stopPropagation()}
      onBlur={() => done(true, false)}
      onKeyDown={(event) => {
        event.stopPropagation();
        event.nativeEvent.stopImmediatePropagation();
        if (event.key === 'Enter' && !event.nativeEvent.isComposing) done(true, true);
        else if (event.key === 'Escape') done(false, true);
      }}
    />
  );
}
