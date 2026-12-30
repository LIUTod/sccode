/**
 * ⌃Tab (Ctrl+Tab): the tab that was in front before this one, and on through them in the order last used while Control
 * is held; letting go chooses, Escape does not. Tapped, it only goes back and forth between two, and the list is not
 * shown: it opens once the key has been held a moment. The key is taken before anything else hears it, wherever the
 * cursor is: a terminal's program and a page could not tell it from Tab, so for them nothing is lost, and in every part
 * of the window it means the same.
 */

import { useEffect, useLayoutEffect, useRef, useState } from 'react';

import { t } from './i18n.ts';
import { lastUsed, stepped } from './lasttabs.ts';
import { Named } from './named.tsx';
import { actions, getState, useStore } from './store.ts';
import { isSwitch } from './tabkeys.ts';
import { useStands } from './tabcard.tsx';
import { useTabName } from './tabnames.ts';
import { projectName } from './foldername.ts';

/** Held this long, the list shows. */
const HELD_MS = 140;

interface Switching {
  readonly ids: readonly string[];
  readonly at: number;
  readonly shown: boolean;
}

function Row({ id, on }: { readonly id: string; readonly on: boolean }) {
  const { title, beside, place } = useTabName(id);
  const project = useStore((state) => state.sessions[id]?.project ?? state.summaries.find((one) => one.id === id)?.project ?? '');
  const stands = useStands(id);
  const box = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    if (on) box.current?.scrollIntoView({ block: 'nearest' });
  }, [on]);
  return (
    <div ref={box} className="switch-row" role="option" aria-selected={on} data-switch={id}>
      <span className="slot">{stands === undefined ? null : <i className={`dot ${stands.dot}`} title={stands.label} />}</span>
      <span className="title">{title}</span>
      {beside === undefined ? null : <span className="beside">{place === undefined ? beside : <Named {...place} />}</span>}
      {project === '' || beside === projectName(project) ? null : <span className="proj">{projectName(project)}</span>}
    </div>
  );
}

export function TabSwitch() {
  const [now, setNow] = useState<Switching | undefined>();
  const latest = useRef(now);
  const layer = useRef<HTMLDivElement>(null);
  useEffect(() => {
    let timer: number | undefined;
    const set = (next: Switching | undefined): void => {
      if (next === undefined) window.clearTimeout(timer);
      latest.current = next;
      setNow(next);
    };
    const choose = (): void => {
      const id = latest.current?.ids[latest.current.at];
      set(undefined);
      if (id !== undefined && getState().tabs.includes(id)) actions.activate(id);
    };
    const step = (by: 1 | -1): void => {
      const going = latest.current;
      if (going !== undefined) return set({ ...going, at: stepped(going.ids.length, going.at, by) });
      const { tabs, used, active } = getState();
      const ids = lastUsed(used, tabs);
      // From the workbench, the last one used is the one to go back to.
      const from = ids.indexOf(active);
      if (ids.length === 0 || (ids.length === 1 && from === 0)) return;
      const at = from < 0 && by > 0 ? 0 : stepped(ids.length, Math.max(0, from), by);
      set({ ids, at, shown: false });
      timer = window.setTimeout(() => latest.current !== undefined && set({ ...latest.current, shown: true }), HELD_MS);
    };
    const down = (event: KeyboardEvent): void => {
      if (isSwitch(event)) {
        event.preventDefault();
        event.stopImmediatePropagation();
        // Something that must be answered first is open over the page: the tabs behind it stay as they are.
        if (latest.current !== undefined || document.querySelector('.modal') === null) step(event.shiftKey ? -1 : 1);
        return;
      }
      if (latest.current === undefined || event.key === 'Control' || event.key === 'Shift') return;
      event.preventDefault();
      event.stopImmediatePropagation();
      if (event.key === 'Escape') set(undefined);
      else if (event.key === 'ArrowDown') step(1);
      else if (event.key === 'ArrowUp') step(-1);
      else if (event.key === 'Enter') choose();
    };
    const up = (event: KeyboardEvent): void => {
      if (latest.current !== undefined && event.key === 'Control') choose();
    };
    // Left with the key held (another application came to the front): nothing says it was let go, and nothing is chosen.
    const leave = (): void => set(undefined);
    // A press while Control is held is a right press on macOS: heard as it goes down, and nothing more made of it.
    const pressed = (event: PointerEvent): void => {
      if (latest.current === undefined) return;
      const id = (event.target as Element).closest<HTMLElement>('[data-switch]')?.dataset['switch'];
      event.preventDefault();
      event.stopImmediatePropagation();
      if (id === undefined) return set(undefined);
      set({ ...latest.current, at: latest.current.ids.indexOf(id) });
      choose();
    };
    window.addEventListener('keydown', down, true);
    window.addEventListener('keyup', up, true);
    window.addEventListener('blur', leave);
    window.addEventListener('pointerdown', pressed, true);
    return () => {
      window.clearTimeout(timer);
      window.removeEventListener('keydown', down, true);
      window.removeEventListener('keyup', up, true);
      window.removeEventListener('blur', leave);
      window.removeEventListener('pointerdown', pressed, true);
    };
  }, []);
  const shown = now?.shown === true;
  // In the page's top layer: over the small windows and what is open in them.
  useLayoutEffect(() => {
    if (shown) layer.current?.showPopover();
  }, [shown]);
  if (now === undefined || !shown) return null;
  return (
    <div ref={layer} className="switching" popover="manual" onContextMenu={(event) => event.preventDefault()}>
      <div className="switch-list" role="listbox" aria-label={t('最近使用的标签')}>
        {now.ids.map((id, at) => (
          <Row key={id} id={id} on={at === now.at} />
        ))}
      </div>
      <Said id={now.ids[now.at]!} />
    </div>
  );
}

/** The one chosen so far, for a screen reader: the focus stays where it was. */
function Said({ id }: { readonly id: string }) {
  const { title, beside } = useTabName(id);
  return (
    <span className="sr" role="status">
      {[title, beside].filter((part) => part !== undefined).join(' · ')}
    </span>
  );
}
