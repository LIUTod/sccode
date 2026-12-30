/**
 * Under a tab the pointer rests on: the session's whole name, its project, and how it stands. One card for the row; it
 * opens after a moment, goes along with the pointer from tab to tab, and closes on a press, a key, a scroll or when the
 * window is left. Nothing in it is pressed, so the pointer passes through it.
 */

import { useEffect, useLayoutEffect, useMemo, useRef, useState, type RefObject } from 'react';

import { byPressing } from './benchrows.ts';
import { shownPath } from './foldername.ts';
import { stateOf } from './historyrows.ts';
import { t } from './i18n.ts';
import { Icon } from './icons.tsx';
import { Path } from './settings/parts.tsx';
import { questionsIn, useStore } from './store.ts';
import { useTabName, useTabs } from './tabnames.ts';
import { startOf } from './tabwords.ts';
import { dayAndTime } from './when.ts';

const OPENS = 500;
const CLOSES = 140;

/** How a session in a tab stands, where that is something to see: a member too, which has no summary. */
export function useStands(id: string): ReturnType<typeof stateOf> {
  const summary = useStore((state) => state.summaries.find((one) => one.id === id));
  const running = useStore((state) => state.sessions[id]?.running === true || state.sessions[id]?.goesOn === true);
  const unread = useStore((state) => state.sessions[id]?.unread === true);
  const asks = useStore((state) => questionsIn(state, id).sort(byPressing)[0]?.kind);
  return useMemo(() => {
    const as = summary ?? { id, project: '', title: '', updated: '', running, turn: 0 };
    return stateOf({ ...as, running: running || as.running }, new Map(asks === undefined ? [] : [[id, asks]]), new Set(unread ? [id] : []));
  }, [id, summary, running, unread, asks]);
}

export function TabCard({ list }: { readonly list: RefObject<HTMLDivElement | null> }) {
  const [over, setOver] = useState<HTMLElement | undefined>();
  useEffect(() => {
    const row = list.current;
    if (row === null) return;
    let opens: number | undefined;
    let closes: number | undefined;
    let open = false;
    /** Over another tab, though the pointer may lie still: when one is closed the others move under it. A card opens once the pointer itself goes on. */
    let came = false;
    const still = (): void => (window.clearTimeout(opens), window.clearTimeout(closes));
    const show = (tab: HTMLElement | undefined): void => {
      still();
      open = tab !== undefined;
      setOver(tab);
    };
    const close = (): void => show(undefined);
    const enter = (event: PointerEvent): void => {
      const tab = (event.target as Element).closest<HTMLElement>('.tab');
      // A finger does not rest over anything; a button held is a drag.
      if (event.pointerType !== 'mouse' || event.buttons !== 0) return;
      still();
      came = tab !== null && !open;
      if (tab === null) closes = window.setTimeout(close, CLOSES);
      else if (open) show(tab);
    };
    const move = (event: PointerEvent): void => {
      const tab = (event.target as Element).closest<HTMLElement>('.tab');
      if (!came || tab === null || event.buttons !== 0) return;
      came = false;
      opens = window.setTimeout(() => tab.isConnected && show(tab), OPENS);
    };
    const leave = (): void => {
      still();
      came = false;
      if (open) closes = window.setTimeout(close, CLOSES);
    };
    row.addEventListener('pointerover', enter);
    row.addEventListener('pointermove', move);
    row.addEventListener('pointerleave', leave);
    row.addEventListener('pointerdown', close);
    row.addEventListener('scroll', close, { passive: true });
    window.addEventListener('keydown', close, true);
    window.addEventListener('resize', close);
    window.addEventListener('blur', close);
    return () => {
      still();
      row.removeEventListener('pointerover', enter);
      row.removeEventListener('pointermove', move);
      row.removeEventListener('pointerleave', leave);
      row.removeEventListener('pointerdown', close);
      row.removeEventListener('scroll', close);
      window.removeEventListener('keydown', close, true);
      window.removeEventListener('resize', close);
      window.removeEventListener('blur', close);
    };
  }, [list]);
  const id = over?.dataset['session'];
  return id === undefined ? null : <Card key="card" id={id} tab={over!} />;
}

function Card({ id, tab }: { readonly id: string; readonly tab: HTMLElement }) {
  const { title } = useTabName(id);
  const project = useTabs().find((one) => one.id === id)?.project;
  const lead = useStore((state) => ((member) => (member === undefined ? undefined : state.summaries.find((one) => one.id === member.lead)?.title))(state.sessions[id]?.member));
  const updated = useStore((state) => state.summaries.find((one) => one.id === id)?.updated);
  const stands = useStands(id);
  const box = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const element = box.current;
    if (element === null) return;
    // In the page's top layer: over the small windows, and cut off by none.
    if (!element.matches(':popover-open')) element.showPopover();
    const under = tab.getBoundingClientRect();
    element.style.left = `${String(Math.round(Math.max(8, Math.min(under.left + 4, window.innerWidth - element.offsetWidth - 8))))}px`;
    element.style.top = `${String(Math.round(under.bottom + 6))}px`;
  });
  // Closed under the pointer.
  if (project === undefined) return null;
  const start = startOf(id);
  const times = [start === undefined ? undefined : t('{when} 开始', { when: dayAndTime(start) }), updated === undefined || updated === '' ? undefined : t('{when} 更新', { when: dayAndTime(updated) })].filter((part) => part !== undefined);
  return (
    <div ref={box} className="tab-card" role="tooltip" popover="manual">
      <b>{title}</b>
      {lead === undefined ? null : <span>{t('主会话：{title}', { title: lead === '' ? t('新会话') : lead })}</span>}
      {stands === undefined ? null : (
        <span>
          <span className="slot">
            <i className={`dot ${stands.dot}`} />
          </span>
          <span className="ell">{stands.label}</span>
        </span>
      )}
      <span className="in">
        <Icon name="folder" />
        {project === '' ? t('无项目') : <Path path={shownPath(project)} />}
      </span>
      {times.length === 0 ? null : <small>{times.join(' · ')}</small>}
    </div>
  );
}
