/**
 * The turns as one line, down to now: each as thick as what it changed, those that changed no file together in one
 * piece. A row goes to its turn in the conversation. The end of the line can be drawn up, moved with the arrows or put
 * before a turn by that row's key: what stands after it goes, and what that does to each file is listed under the
 * line. Nothing is done until that is agreed to.
 */

import { useEffect, useLayoutEffect, useMemo, useRef, useState, type CSSProperties, type KeyboardEvent, type PointerEvent } from 'react';

import type { UndoPlan } from '@sccode/session/requests/changes';
import type { TurnView } from '@sccode/session/transcript';

import { turnsThatChanged, type TurnThatChanged } from '../changed.ts';
import { Empty, Waiting } from '../controls.tsx';
import { Counts } from '../filechange.tsx';
import { t } from '../i18n.ts';
import { Icon } from '../icons.tsx';
import { causeOf } from '../problems.ts';
import { leaveUndo, lookAtUndo, useTurnChanged, useUndoAhead } from '../review.ts';
import { getPrefs } from '../prefs.ts';
import { showConversation } from '../panels.tsx';
import { transcriptOf } from '../steady.ts';
import { actions, type SessionState } from '../store.ts';
import { besideCut, piecesOf, weightOf, type Piece } from '../turnpieces.ts';
import { askedOf } from '../turnwords.ts';
import { turnsSaid, UndoPreview } from '../undoing.tsx';
import { Windowed, type WindowedHandle } from '../windowed.tsx';

/** After the last arrow it is worked out what going back there would do. */
const SETTLES = 160;
/** Held this near an end of what is in view, the line goes on under the pointer. */
const EDGE = 28;

/** The time of day; the date too when it was another day. */
function when(iso: string): string {
  const at = new Date(iso);
  const time: Intl.DateTimeFormatOptions = { hour: '2-digit', minute: '2-digit', hour12: false };
  const today = at.toDateString() === new Date().toDateString();
  return at.toLocaleString(getPrefs().language === 'en' ? 'en-GB' : 'zh-CN', today ? time : { ...time, month: 'numeric', day: 'numeric' });
}

function TurnRow({ session, turn, changed, goes, onBack }: { readonly session: string; readonly turn: TurnView; readonly changed: TurnThatChanged | undefined; /** It would be taken back. */ readonly goes: boolean; readonly onBack: () => void }) {
  const found = useTurnChanged(session, turn.n, changed?.over === true);
  const count = changed === undefined ? 0 : (found?.count ?? changed.recorded.length);
  const running = turn.state === 'running';
  return (
    <div className={`turn-row${count === 0 ? ' none' : ''}${goes ? ' goes' : ''}`}>
      <span className="turns-way">{running ? <i className="dot running" /> : <i className="weight" data-weight={count === 0 ? 0 : Math.max(1, weightOf((found?.added ?? 0) + (found?.removed ?? 0)))} />}</span>
      <button type="button" className="grow" title={`${t('在对话中查看第 {n} 轮', { n: turn.n })}\n${count === 0 ? t('无文件改动') : t('修改 {n} 个文件', { n: count })}`} onClick={() => (showConversation(), void actions.openAt(session, turn.n))}>
        <span className="n">{turn.n}</span>
        <span className="asked">{askedOf(turn)}</span>
        {running ? (
          <span className="time">{t('运行中')}</span>
        ) : count === 0 || found === undefined || found === null ? null : (
          <span className="turns-sum">
            <Counts added={found.added} removed={found.removed} />
          </span>
        )}
        <time dateTime={turn.started}>{when(turn.started)}</time>
      </button>
      <button type="button" className="btn quiet small" data-act="before-turn" title={t('撤销该轮及之后的对话和文件改动。先列出将还原和保留的文件，确认后执行。')} onClick={onBack}>
        {t('回到这一轮之前')}
      </button>
    </div>
  );
}

const heightOf = (piece: Piece): number => (piece.kind === 'still' ? 28 : 32);

export function Turns({ session }: { readonly session: SessionState }) {
  const view = transcriptOf(session.lines);
  const { turns } = view;
  const changed = turnsThatChanged(session.lines, session.running);
  const ahead = useUndoAhead(session.id);
  const page = useRef<HTMLDivElement>(null);
  const list = useRef<WindowedHandle>(null);
  const last = view.undos.at(-1);
  // Undone, and nothing said since: the turns taken back can be brought back whole.
  const back = last !== undefined && last.to === view.current && last.left.length > 0 ? last : undefined;

  // A plan that brings turns back belongs to no turn here: the line ends where it did.
  const asked = ahead === undefined ? -1 : turns.findIndex((turn) => turn.after === ahead.to);
  /** Where the end of the line is while it is moved; what that would do is asked once it stands. */
  const [held, setHeld] = useState<number | undefined>();
  const [dragged, setDragged] = useState(false);
  const cut = Math.min(held ?? (asked < 0 ? turns.length : asked), turns.length);
  const [opened, setOpened] = useState<ReadonlySet<number>>(new Set());
  const pieces = useMemo(() => piecesOf(turns, changed, opened, cut), [turns, changed, opened, cut]);
  const now = pieces.findIndex((piece) => piece.kind === 'now');

  // ---- the end of the line, moved
  const settling = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const put = (at: number): void => {
    clearTimeout(settling.current);
    setHeld(undefined);
    if (at >= turns.length) leaveUndo(session.id);
    else lookAtUndo(session.id, turns[at]!.after);
  };
  const putting = useRef(put);
  putting.current = put;
  const aim = (at: number): void => {
    clearTimeout(settling.current);
    setHeld(at);
    settling.current = setTimeout(() => putting.current(at), SETTLES);
  };
  const knob = useRef<HTMLButtonElement>(null);
  const kept = useRef(false);
  // Moved in the list, it would lose the focus. Where the person has put it since, it stays.
  useLayoutEffect(() => {
    if (kept.current && (document.activeElement === null || document.activeElement === document.body)) knob.current?.focus({ preventScroll: true });
    if (held !== undefined && !dragged) list.current?.show(now);
  }, [cut]);
  const onKey = (event: KeyboardEvent): void => {
    const by = event.key === 'ArrowUp' ? -1 : event.key === 'ArrowDown' ? 1 : 0;
    if (by !== 0 || event.key === 'Home' || event.key === 'End') {
      event.preventDefault();
      return aim(event.key === 'Home' ? 0 : event.key === 'End' ? turns.length : besideCut(pieces, by === -1 ? -1 : 1));
    }
    if (event.key === 'Enter' && cut < turns.length) {
      event.preventDefault();
      return page.current?.parentElement?.querySelector<HTMLElement>('.undo-preview .btn.primary')?.focus();
    }
    if (event.key !== 'Escape' || cut === turns.length) return;
    event.stopPropagation();
    put(turns.length);
  };
  /** Lets go of the pointer without going anywhere: the window it was held in is gone. */
  const letGo = useRef<(() => void) | undefined>(undefined);
  const onDown = (event: PointerEvent): void => {
    if (event.button !== 0 || page.current === null) return;
    event.preventDefault();
    const box = page.current;
    let [y, at, frame] = [event.clientY, cut, 0];
    kept.current = true;
    knob.current?.focus({ preventScroll: true });
    clearTimeout(settling.current);
    setHeld(at);
    setDragged(true);
    const aimed = (): number => {
      let found: number | undefined;
      for (const row of [...box.querySelectorAll<HTMLElement>('[data-until]')].sort((a, b) => Number(a.dataset['until']) - Number(b.dataset['until']))) {
        const { top, height } = row.getBoundingClientRect();
        if (y > top + height / 2) found = Number(row.dataset['until']);
        else return found ?? Number(row.dataset['from']);
      }
      return found ?? turns.length;
    };
    const follow = (): void => {
      const next = aimed();
      if (next !== at) setHeld((at = next));
    };
    const roll = (): void => {
      const { top, bottom } = box.getBoundingClientRect();
      const by = y < top + EDGE ? -8 : y > bottom - EDGE ? 8 : 0;
      const was = box.scrollTop;
      box.scrollTop += by;
      frame = box.scrollTop === was ? 0 : requestAnimationFrame(roll);
      if (frame !== 0) follow();
    };
    const move = (its: globalThis.PointerEvent): void => {
      y = its.clientY;
      follow();
      if (frame === 0) roll();
    };
    const over = (): void => {
      letGo.current?.();
      setDragged(false);
      putting.current(at);
    };
    const heard = [['pointermove', move], ['pointerup', over], ['pointercancel', over]] as const;
    letGo.current?.();
    letGo.current = () => {
      cancelAnimationFrame(frame);
      for (const [name, does] of heard) window.removeEventListener(name, does);
      letGo.current = undefined;
    };
    for (const [name, does] of heard) window.addEventListener(name, does);
  };

  // Opened at its end, where the last turns are; what is asked about comes into view, also over the files listed under it.
  const what = `${String(ahead?.to)} ${String(ahead?.plan !== undefined)}`;
  const first = useRef(true);
  useLayoutEffect(() => {
    if (first.current && page.current !== null) page.current.scrollTop = page.current.scrollHeight;
    first.current = false;
    if (ahead !== undefined) list.current?.show(now);
  }, [what]);
  // Left, it is not still open when the window comes back.
  useEffect(
    () => () => {
      clearTimeout(settling.current);
      letGo.current?.();
      leaveUndo(session.id);
    },
    [session.id],
  );
  // Until the next is worked out, the one before stands there, faint: what is under the line does not jump.
  const before = useRef<UndoPlan | undefined>(undefined);
  if (ahead === undefined) before.current = undefined;
  else if (ahead.plan !== undefined) before.current = ahead.plan;
  const plan = ahead === undefined || ahead.problem !== undefined ? undefined : before.current;

  if (turns.length === 0 && back === undefined) return <Empty>{t('发送第一条消息后，可从这里回到任意一轮之前。')}</Empty>;
  const stay = cut === 0 ? t('对话开头') : t('第 {n} 轮之后', { n: turns[cut - 1]?.n ?? 0 });
  const rowOf = (piece: Piece) => {
    const goes = piece.at >= cut;
    if (piece.kind === 'now')
      return (
        <div className={`turns-now${cut < turns.length ? ' moved' : ''}`}>
          <span className="turns-way">
            <button ref={knob} type="button" className="turns-knob" role="slider" aria-orientation="vertical" aria-valuemin={0} aria-valuemax={turns.length} aria-valuenow={cut} aria-valuetext={cut === turns.length ? t('现在') : stay} aria-label={t('回退位置')} title={t('向上拖动，或按 ↑，选择回退位置')} onKeyDown={onKey} onPointerDown={onDown} onFocus={() => (kept.current = true)} onBlur={() => (kept.current = document.activeElement === knob.current)} />
          </span>
          <span className="n" />
          <b>{cut === turns.length ? t('现在') : t('回到这里')}</b>
          {cut === turns.length ? null : <small>{stay}</small>}
        </div>
      );
    if (piece.kind === 'still') {
      const [from, to] = [piece.turns[0]!.n, piece.turns.at(-1)!.n];
      return (
        <div className={`turn-row none still${goes ? ' goes' : ''}`} data-from={piece.at} data-until={piece.at + piece.turns.length}>
          <span className="turns-way">
            <i className="weight" data-weight={0} />
          </span>
          <button type="button" className="grow" aria-expanded={false} title={t('逐轮显示')} onClick={() => setOpened(new Set([...opened, ...piece.turns.map((turn) => turn.n)]))}>
            <span className="n">
              <Icon name="right" />
            </span>
            <span className="asked">{t('第 {turns} 轮：无文件改动', { turns: `${String(from)}–${String(to)}` })}</span>
          </button>
        </div>
      );
    }
    const { turn, at } = piece;
    return (
      <div className="turn-at" data-from={at} data-until={at + 1}>
        <TurnRow
          session={session.id}
          turn={turn}
          changed={changed.get(turn.n)}
          goes={goes}
          onBack={() => {
            kept.current = true;
            put(at);
            knob.current?.focus({ preventScroll: true });
          }}
        />
      </div>
    );
  };
  return (
    <div className="turns">
      <div className={`turns-list${dragged ? ' held' : ''}`} ref={page} style={{ '--n': `${String(String(turns.at(-1)?.n ?? 1).length)}ch` } as CSSProperties}>
        <Windowed items={pieces} height={heightOf} keep={now} handle={list} label={t('轮次')}>
          {rowOf}
        </Windowed>
        {back === undefined ? null : (
          <div className="turns-aside">
            <span className="turns-way" />
            <span className="n" />
            <span className="asked">{t('最近一次撤销：{turns}', { turns: turnsSaid(back.left) })}</span>
            {ahead !== undefined && asked < 0 ? null : (
              <button type="button" className="btn quiet small" data-act="bring-back" onClick={() => lookAtUndo(session.id, back.from)}>
                {t('恢复')}
              </button>
            )}
          </div>
        )}
      </div>
      {ahead === undefined ? null : ahead.problem !== undefined ? (
        <p className="undo-note" role="alert">
          {t('未能核对将还原的文件：{error}', { error: causeOf(ahead.problem) })}
        </p>
      ) : plan === undefined ? (
        <Waiting />
      ) : (
        <UndoPreview key={plan.to} session={session} plan={plan} waiting={held !== undefined || ahead.plan === undefined} onCancel={() => put(turns.length)} />
      )}
    </div>
  );
}
