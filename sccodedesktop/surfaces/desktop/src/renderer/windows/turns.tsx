/**
 * The turns: each with what was asked, how many files it changed and when. A row goes to its turn in the
 * conversation. Its button opens, in its place, what going back there does to each file; nothing is done until that is
 * agreed to.
 */

import { defaultRangeExtractor, useVirtualizer } from '@tanstack/react-virtual';
import { useCallback, useEffect, useLayoutEffect, useRef, useState, type ReactNode } from 'react';

import type { TurnView } from '@sccode/session/transcript';

import { turnsThatChanged, type TurnThatChanged } from '../changed.ts';
import { Empty, Hint, Waiting } from '../controls.tsx';
import { t } from '../i18n.ts';
import { leaveUndo, lookAtUndo, useTurnChanged, useUndoAhead } from '../review.ts';
import { getPrefs } from '../prefs.ts';
import { showConversation } from '../panels.tsx';
import { transcriptOf } from '../steady.ts';
import { actions, type SessionState } from '../store.ts';
import { turnsSaid, UndoPreview } from '../undoing.tsx';
import { scrollerOf } from '../windowed.tsx';

/** As many rows as this are all drawn; of more, only those in view. */
const ALL_DRAWN = 80;
/** A row's height until it is measured. */
const ROW = 58;

const askedIn = (turn: TurnView): string => {
  const words = turn.items.find((item) => item.kind === 'words' && item.who !== 'agent');
  // Looked at only as far as a row can show: what was asked may hold a whole file.
  return words?.kind === 'words' ? words.parts.flatMap((part) => (part.type === 'text' ? [part.text.trimStart().slice(0, 1000)] : [])).join(' ').replace(/\s+/g, ' ').slice(0, 120) : '';
};

/** The time of day; the date too when it was another day. */
function when(iso: string): string {
  const at = new Date(iso);
  const time: Intl.DateTimeFormatOptions = { hour: '2-digit', minute: '2-digit', hour12: false };
  const today = at.toDateString() === new Date().toDateString();
  return at.toLocaleString(getPrefs().language === 'en' ? 'en-GB' : 'zh-CN', today ? time : { ...time, month: 'numeric', day: 'numeric' });
}

function Changed({ session, turn, changed }: { readonly session: string; readonly turn: number; readonly changed: TurnThatChanged | undefined }) {
  const found = useTurnChanged(session, turn, changed?.over === true);
  const count = changed === undefined ? 0 : (found?.count ?? changed.recorded.length);
  return <>{count === 0 ? t('无文件改动') : t('修改 {n} 个文件', { n: count })}</>;
}

export function Turns({ session }: { readonly session: SessionState }) {
  const view = transcriptOf(session.lines);
  const changed = turnsThatChanged(session.lines, session.running);
  const ahead = useUndoAhead(session.id);
  const box = useRef<HTMLDivElement>(null);
  const list = useRef<HTMLOListElement>(null);
  const last = view.undos.at(-1);
  // Undone, and nothing said since: the turns taken back can be brought back whole.
  const back = last !== undefined && last.to === view.current && last.left.length > 0 ? last : undefined;

  // A plan that brings turns back belongs to no row here: it stands at the end.
  const row = view.turns.find((turn) => turn.after === ahead?.to);
  const looked = row === undefined ? -1 : view.turns.indexOf(row);

  // ---- of a long session, only the rows in view; the one looked at stays, with what is open in it
  const count = view.turns.length + (back === undefined ? 0 : 1);
  const long = count > ALL_DRAWN;
  const [scroller, setScroller] = useState<HTMLElement | null>(null);
  const [margin, setMargin] = useState(0);
  useLayoutEffect(() => {
    if (!long || list.current === null) return;
    const around = scrollerOf(list.current);
    setScroller(around);
    setMargin(Math.round(list.current.getBoundingClientRect().top - around.getBoundingClientRect().top + around.scrollTop));
  }, [long]);
  // The same function while the turns are the same: with another, the place of every row is worked out again.
  const nameOfRow = useCallback((at: number) => view.turns[at]?.n ?? 'back', [view.turns]);
  const drawn = useVirtualizer({
    count: long ? count : 0,
    getScrollElement: () => scroller,
    estimateSize: () => ROW,
    overscan: 8,
    scrollMargin: margin,
    getItemKey: nameOfRow,
    rangeExtractor: (range) => [...new Set([...(looked < 0 ? [] : [looked]), ...defaultRangeExtractor(range)])].sort((a, b) => a - b),
  });

  // Opened at its end, where the last turns are; one looked at comes into view as it opens.
  const what = `${String(ahead?.to)} ${String(ahead?.plan !== undefined)}`;
  useEffect(() => {
    if (long) {
      if (scroller !== null) drawn.scrollToIndex(looked < 0 ? count - 1 : looked, { align: looked < 0 ? 'end' : 'auto' });
      return;
    }
    const at = box.current?.querySelector('.looked-at') ?? (ahead === undefined ? box.current?.querySelector('li:last-child') : null);
    at?.scrollIntoView({ block: 'nearest' });
  }, [what, long, scroller]);
  // Left, it is not still open when the window comes back.
  useEffect(() => () => leaveUndo(session.id), [session.id]);

  if (view.turns.length === 0 && back === undefined) return <Empty>{t('发送第一条消息后，可从这里回到任意一轮之前。')}</Empty>;
  const preview =
    ahead === undefined ? null : ahead.problem !== undefined ? (
      <p className="undo-note" role="alert">
        {t('未能核对将还原的文件：{error}', { error: ahead.problem })}
      </p>
    ) : ahead.plan === undefined ? (
      <Waiting />
    ) : (
      <UndoPreview key={ahead.to} session={session} plan={ahead.plan} onCancel={() => leaveUndo(session.id)} />
    );
  const rowOf = (turn: TurnView): ReactNode => (
    <>
      <div className="turn-row">
        <span className="slot">{turn.state === 'running' ? <i className="dot running" /> : null}</span>
        <button type="button" className="grow" title={t('在对话中查看第 {n} 轮', { n: turn.n })} onClick={() => (showConversation(), void actions.openAt(session.id, turn.n))}>
          <span className="asked">
            <b>{t('第 {n} 轮', { n: turn.n })}</b> <span className="muted">{askedIn(turn)}</span>
          </span>
          <span className="why">
            {turn.state === 'running' ? t('运行中') : <Changed session={session.id} turn={turn.n} changed={changed.get(turn.n)} />} · {when(turn.started)}
          </span>
        </button>
        {turn === row ? null : (
          <button type="button" className="btn quiet small" onClick={() => lookAtUndo(session.id, turn.after)}>
            {t('回到这一轮之前')}
          </button>
        )}
      </div>
      {turn === row ? preview : null}
    </>
  );
  const backRow = (undo: NonNullable<typeof back>): ReactNode => (
    <>
      <div className="turn-row">
        <span className="slot" />
        <span className="grow">
          <span className="asked muted">{t('最近一次撤销：{turns}', { turns: turnsSaid(undo.left) })}</span>
        </span>
        {ahead !== undefined && row === undefined ? null : (
          <button type="button" className="btn quiet small" onClick={() => lookAtUndo(session.id, undo.from)}>
            {t('恢复')}
          </button>
        )}
      </div>
      {row === undefined ? preview : null}
    </>
  );
  const nameOf = (turn: TurnView | undefined): string | undefined => (turn !== undefined ? (turn === row ? 'looked-at' : undefined) : ahead !== undefined && row === undefined ? 'looked-at' : 'undone');
  const bodyOf = (turn: TurnView | undefined): ReactNode => (turn !== undefined ? rowOf(turn) : back === undefined ? null : backRow(back));
  return (
    <div className="turns" ref={box}>
      {long ? (
        <ol className="list in-view" ref={list} style={{ height: drawn.getTotalSize() }}>
          {drawn.getVirtualItems().map(({ key, index, start }) => (
            <li key={key} ref={drawn.measureElement} data-index={index} aria-setsize={count} aria-posinset={index + 1} className={nameOf(view.turns[index])} style={{ transform: `translateY(${String(start - margin)}px)` }}>
              {bodyOf(view.turns[index])}
            </li>
          ))}
        </ol>
      ) : (
        <ol className="list">
          {[...view.turns, ...(back === undefined ? [] : [undefined])].map((turn) => (
            <li key={turn?.n ?? 'back'} className={nameOf(turn)}>
              {bodyOf(turn)}
            </li>
          ))}
        </ol>
      )}
      <Hint>{t('撤销该轮及之后的对话和文件改动。先列出将还原和保留的文件，确认后执行。')}</Hint>
    </div>
  );
}
