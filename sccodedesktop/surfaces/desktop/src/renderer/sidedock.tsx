/**
 * The windows docked at the right (as many as the person puts there): the one open is a column beside
 * the conversation instead of a sheet over it, the others are marks in a strip at the edge. Its left edge is dragged to
 * change its width; it goes into the strip, back to a small window, over the whole page, or closes. When the page gets too narrow for
 * both it becomes a small window by itself.
 */

import { useEffect, useLayoutEffect, useRef, useState, type KeyboardEvent, type PointerEvent } from 'react';

import { asides } from './asides.ts';
import { DOCK_WIDTH, dockWidth, namesFit, openAt, roomToDock, type Docked, type Mark, type Side } from './dock.ts';
import { pageGives } from './giving.ts';
import { t } from './i18n.ts';
import { Icon, type IconName } from './icons.tsx';
import { morph } from './motion.ts';
import { deed } from './pages.ts';
import { Body, HeadExtra, Suspend, TITLES } from './panels.tsx';
import { useMarks } from './rightmarks.ts';
import { actions, BENCH, getState, useStore, type Tool } from './store.ts';
import { terminals } from './terminals.ts';
import { leadOf } from './work.ts';

const ICONS: Partial<Record<Tool, IconName>> = { changes: 'diff', members: 'members', jobs: 'background', browser: 'browser', terminal: 'terminal', files: 'files', aside: 'aside' };

/** As wide as it is (`.side-strip`). */
const STRIP_WIDE = 40;
const page = (): number => document.querySelector<HTMLElement>('.page')?.offsetWidth ?? 0;

/**
 * The strip at the edge: a mark for everything that goes on with its window closed, and for what the person put here. A press
 * opens it the way it was last used, beside the conversation or as a small window, at that page or terminal; a press on
 * what is shown beside the conversation puts it back in the strip.
 */
function Strip({ side }: { readonly side: Side }) {
  const active = useStore((state) => state.active);
  const small = useStore((state) => state.panels[state.active]?.tool);
  const marks = useMarks(side.tools, active, small);
  // Beside the one open only when there is another to go to.
  const shows = marks.some((mark) => mark.tool !== side.open);
  const stood = useRef({ active, shows, open: side.open });
  useLayoutEffect(() => {
    const was = stood.current;
    stood.current = { active, shows, open: side.open };
    // With a window that opens or closes beside the page, that is what moves (`motion.ts`).
    if (was.active === active && was.shows !== shows && was.open === side.open) pageGives(document.querySelector<HTMLElement>('.side-strip'), STRIP_WIDE);
  }, [active, shows, side.open]);
  return shows ? <Marks open={side.open} active={active} marks={marks} /> : null;
}

function Marks({ open: opened, active, marks }: { readonly open: Tool | undefined; readonly active: string; readonly marks: readonly Mark[] }) {
  const box = useRef<HTMLElement>(null);
  const [height, setHeight] = useState(Number.POSITIVE_INFINITY);
  const [focus, setFocus] = useState(0);
  useLayoutEffect(() => {
    const element = box.current;
    if (element === null) return;
    const watcher = new ResizeObserver(() => setHeight(element.clientHeight));
    watcher.observe(element);
    return () => watcher.disconnect();
  }, []);
  // How many there are is on the tool's button above; here it is told on pointing at the mark.
  const said = marks.map((mark) => (mark.n !== undefined ? `${String(mark.n)} · ${mark.name ?? ''}` : (mark.name ?? t(TITLES[mark.tool]))));
  const named = namesFit(said, height);
  const press = (mark: Mark): void => {
    const open = opened === mark.tool;
    if (open && mark.front) return morph(() => actions.openDock(undefined));
    if (mark.page !== undefined && !mark.front) void deed(leadOf(active), { what: 'choose', page: mark.page });
    if (mark.terminal !== undefined && !mark.front) terminals.pick(active, mark.terminal);
    if (open) return;
    if (mark.tool === 'aside') return void asides.look(active);
    if (getState().docked.includes(mark.tool) && roomToDock(page())) morph(() => actions.openDock(mark.tool));
    else morph(() => actions.showTool(active, mark.tool), `.side-strip [data-tool="${mark.tool}"]${mark.n === undefined ? '' : `[data-n="${String(mark.n)}"]`}`);
  };
  const at = Math.min(focus, marks.length - 1);
  return (
    <nav
      ref={box}
      className={`side-strip${named ? '' : ' tight'}`}
      aria-label={t('最小化的窗口')}
      onKeyDown={(event) => {
        const to = event.key === 'ArrowDown' ? at + 1 : event.key === 'ArrowUp' ? at - 1 : event.key === 'Home' ? 0 : event.key === 'End' ? marks.length - 1 : undefined;
        if (to === undefined) return;
        event.preventDefault();
        const next = (to + marks.length) % marks.length;
        setFocus(next);
        event.currentTarget.querySelectorAll<HTMLButtonElement>('button')[next]?.focus();
      }}
    >
      {marks.map((mark, index) => {
          const full = `${mark.name !== undefined ? `${t(TITLES[mark.tool])} ${said[index]!}` : mark.count === undefined ? said[index]! : `${said[index]!} · ${String(mark.count)}`}${mark.dot === 'unsaved' ? ` · ${t('未保存')}` : ''}`;
        const shown = opened === mark.tool && mark.front;
        return (
          <button
            key={mark.key}
            type="button"
            className={shown ? 'on' : undefined}
            data-tool={mark.tool}
            data-n={mark.n}
            data-front={mark.front ? '' : undefined}
            aria-pressed={shown}
            aria-label={shown ? t('收起{title}', { title: full }) : t('展开{title}', { title: full })}
            title={full}
            tabIndex={index === at ? 0 : -1}
            onFocus={() => setFocus(index)}
            onClick={() => press(mark)}
          >
            {mark.icon === undefined ? <Icon name={ICONS[mark.tool] ?? 'grid'} /> : <img src={mark.icon} alt="" />}
            {mark.dot === undefined ? null : <i className={`dot ${mark.dot}`} />}
            {named ? <span>{said[index]}</span> : mark.n === undefined ? null : <b>{mark.n}</b>}
          </button>
        );
      })}
    </nav>
  );
}

const NONE: Side = { tools: [] };

/** What stands at the right of the page: the one open, and the strip. */
export function SideDock() {
  const side = useStore((state) => (state.active === BENCH ? undefined : state.docks[state.active])) ?? NONE;
  const dock = openAt(side);
  return (
    <>
      {dock === undefined ? null : <Column dock={dock} />}
      <Strip side={side} />
    </>
  );
}

function Column({ dock }: { readonly dock: Docked }) {
  const asked = useStore((state) => state.dockWidth);
  const box = useRef<HTMLElement>(null);
  /** The side question goes back to its card, which is its small window. */
  const ofAside = dock.tool === 'aside';
  const undock = (forced: boolean): void => (ofAside ? asides.toCard(getState().active, forced) : forced ? actions.undock(true) : morph(() => actions.undock(), '.side-dock'));
  const small = ofAside ? t('移到输入框上方') : t('恢复为小窗');

  // The page changing size: its width kept to what the page allows, and out of the way when there is no room.
  useEffect(() => {
    const around = box.current?.closest<HTMLElement>('.page');
    if (around === null || around === undefined) return;
    const fit = new ResizeObserver(() => {
      if (!roomToDock(around.offsetWidth)) undock(true);
      else box.current?.style.setProperty('width', `${String(dockWidth(asked, around.offsetWidth))}px`);
    });
    fit.observe(around);
    return () => fit.disconnect();
  }, [asked, ofAside]);

  const title = t(TITLES[dock.tool]);

  const drag = (event: PointerEvent<HTMLElement>): void => {
    if (event.button !== 0) return;
    const grip = event.currentTarget;
    const right = box.current!.getBoundingClientRect().right;
    grip.setPointerCapture(event.pointerId);
    // Drawn straight on the element while it moves; kept once let go.
    let now = box.current!.offsetWidth;
    const move = (moved: globalThis.PointerEvent): void => {
      now = dockWidth(right - moved.clientX, page());
      box.current?.style.setProperty('width', `${String(now)}px`);
    };
    const done = (): void => {
      grip.removeEventListener('pointermove', move);
      actions.setDockWidth(now);
    };
    grip.addEventListener('pointermove', move);
    grip.addEventListener('pointerup', done, { once: true });
    grip.addEventListener('pointercancel', done, { once: true });
  };
  const keys = (event: KeyboardEvent): void => {
    const by = event.key === 'ArrowLeft' ? 24 : event.key === 'ArrowRight' ? -24 : 0;
    if (by === 0) return;
    event.preventDefault();
    actions.setDockWidth(dockWidth(box.current!.offsetWidth + by, page()));
  };

  return (
    <aside ref={box} className="side-dock" style={{ width: dockWidth(asked, page()) }} aria-label={title}>
      <div className="dock-grip" role="separator" aria-orientation="vertical" aria-label={t('调整宽度')} aria-valuenow={dockWidth(asked, page())} tabIndex={0} title={t('拖动调整宽度，双击恢复默认')} onPointerDown={drag} onKeyDown={keys} onDoubleClick={() => actions.setDockWidth(DOCK_WIDTH)} />
      <header className={`dock-head${dock.tool === 'changes' ? ' for-changes' : ''}`}>
        <span className="panel-title">{title}</span>
        <HeadExtra tool={dock.tool} />
        <button type="button" className="icon" data-act="undock" aria-label={small} title={small} onClick={() => undock(false)}>
          <Icon name="undock" />
        </button>
        <button type="button" className="icon" data-act="full" aria-label={t('放大')} title={t('放大')} onClick={() => morph(() => actions.growDock(), '.side-dock')}>
          <Icon name="grow" />
        </button>
        <Suspend tool={dock.tool} onPress={() => morph(() => actions.openDock(undefined))} />
        <button type="button" className="icon" data-act="close" aria-label={t('关闭')} title={t('关闭')} onClick={() => morph(() => actions.closeDock())}>
          <Icon name="x" />
        </button>
      </header>
      <div className="panel-body soft-end">
        <Body panel={dock} />
      </div>
    </aside>
  );
}
