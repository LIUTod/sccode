/**
 * Comments on lines of a change: the box one is written in, those gathered under their lines, the chip
 * in the input that carries them, and the card they are in the conversation once sent (`comments.ts` for their words).
 */

import { useEffect, useRef, useState } from 'react';

import type { Comment } from './comments.ts';
import { namesIn } from './changed.ts';
import { holding } from './find.ts';
import { t } from './i18n.ts';
import { Icon } from './icons.tsx';
import { keep, keptAt } from './kept.ts';
import { openChange, setComments, useComments, type Of } from './review.ts';

export const linesSaid = (from: number, to: number): string => (from === to ? t('第 {n} 行', { n: from }) : t('第 {from}–{to} 行', { from, to }));
const placeOf = (comment: Pick<Comment, 'path' | 'from' | 'to'>): string => `${comment.path}:${String(comment.from)}${comment.to === comment.from ? '' : `–${String(comment.to)}`}`;

/**
 * Where a comment is written, under its lines. Enter keeps it, Shift+Enter is a new line, Escape leaves it. What is typed
 * is kept under `name` until then: the box goes when its lines are scrolled away or something else is looked at.
 */
export function NoteBox({ name, at, words: before = '', onKeep, onLeave }: { readonly name: string; readonly at: Pick<Comment, 'from' | 'to' | 'side'>; readonly words?: string; readonly onKeep: (words: string) => void; readonly onLeave: () => void }) {
  const box = useRef<HTMLTextAreaElement>(null);
  const typed = `${name}:${at.side}${String(at.from)}-${String(at.to)}`;
  const [words] = useState(() => keptAt<string>(typed) ?? before);
  const [empty, setEmpty] = useState(words.trim() === '');
  const grow = (): void => {
    if (box.current === null) return;
    box.current.style.height = 'auto';
    box.current.style.height = `${String(Math.min(160, box.current.scrollHeight))}px`;
  };
  useEffect(() => {
    grow();
    // One that comes back leaves the keys and the view where they are.
    if (keptAt(typed) !== undefined) return;
    box.current?.focus({ preventScroll: true });
    box.current?.setSelectionRange(words.length, words.length);
    box.current?.closest('.note-box')?.scrollIntoView({ block: 'nearest' });
  }, []);
  const done = (): void => {
    const said = box.current?.value.trim() ?? '';
    if (said === '') return;
    keep(typed, undefined);
    onKeep(said);
  };
  const leave = (): void => {
    keep(typed, undefined);
    onLeave();
  };
  return (
    <div className="note-box">
      <textarea
        ref={box}
        rows={1}
        defaultValue={words}
        aria-label={t('意见，{lines}', { lines: linesSaid(at.from, at.to) })}
        placeholder={t('输入对这几行的意见')}
        onInput={(event) => (grow(), keep(typed, event.currentTarget.value), setEmpty(event.currentTarget.value.trim() === ''))}
        onKeyDown={(event) => {
          event.stopPropagation();
          if (event.nativeEvent.isComposing || event.keyCode === 229) return;
          if (event.key === 'Escape') leave();
          if (event.key === 'Enter' && !event.shiftKey) {
            event.preventDefault();
            done();
          }
        }}
      />
      <div className="row">
        <span className="time">
          {linesSaid(at.from, at.to)}
          {at.side === 'old' ? t('（修改前）') : ''}
        </span>
        <span className="spacer" />
        <button type="button" className="btn quiet small" onClick={leave}>
          {t('取消')}
        </button>
        <button type="button" className="btn primary small" disabled={empty} onClick={done}>
          {t('放入输入框')}
        </button>
      </div>
    </div>
  );
}

/** A comment kept, under its lines until it is sent. */
export function NoteKept({ comment, onChange, onRemove }: { readonly comment: Comment; readonly onChange: () => void; readonly onRemove: () => void }) {
  return (
    <div className="note-kept">
      <Icon name="comment" />
      <span className="grow">
        <span className="said">{comment.words}</span>
        <small>
          {linesSaid(comment.from, comment.to)} · {t('随下一条消息发送')}
        </small>
      </span>
      <button type="button" className="link quiet" onClick={onChange}>
        {t('修改')}
      </button>
      <button type="button" className="icon" aria-label={t('移除意见')} title={t('移除意见')} onClick={onRemove}>
        <Icon name="x" />
      </button>
    </div>
  );
}

/** In the input: how many comments go with the next words; a click goes to the first of them. */
export function CommentsChip({ session }: { readonly session: string }) {
  const comments = useComments(session);
  if (comments.length === 0) return null;
  return (
    <span className="chip comments" title={comments.map((comment) => `${placeOf(comment)}  ${comment.words}`).join('\n')}>
      <Icon name="comment" />
      <button type="button" className="chip-open" onClick={() => openChange(session, undefined, comments[0]!.path, { side: comments[0]!.side, at: comments[0]!.from })}>
        {t('{n} 条意见', { n: comments.length })}
      </button>
      <button type="button" aria-label={t('移除全部意见')} title={t('移除全部意见')} onClick={() => setComments(session, [])}>
        <Icon name="x" />
      </button>
    </span>
  );
}

const FEW = 4;
/** The comments sent, in the person's words: where each is, and what it says; a click goes there. */
export function CommentsSent({ session, comments }: { readonly session: Of; readonly comments: readonly Comment[] }) {
  const [all, setAll] = useState(false);
  return (
    <div className="notes-sent">
      <span className="sub">
        <Icon name="comment" />
        {t('对改动的意见 · {n} 条', { n: comments.length })}
      </span>
      <ul>
        {(all ? comments : comments.slice(0, FEW)).map((comment, at) => (
          <li key={at}>
            <button type="button" title={placeOf(comment)} onClick={() => openChange(session.id, undefined, comment.path, { side: comment.side, at: comment.from })}>
              <span className="at">
                {namesIn(comment.path).name}:{comment.from}
                {comment.to === comment.from ? '' : `–${String(comment.to)}`}
              </span>
              <span className="said">{comment.words}</span>
            </button>
          </li>
        ))}
      </ul>
      {comments.length > FEW ? (
        <button type="button" className="link" ref={all ? undefined : holding(() => comments.slice(FEW).map((comment) => comment.words).join('\n'))} onClick={() => setAll(!all)}>
          {all ? t('收起') : t('还有 {n} 个', { n: comments.length - FEW })}
        </button>
      ) : null}
    </div>
  );
}
