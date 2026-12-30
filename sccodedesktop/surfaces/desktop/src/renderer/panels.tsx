/**
 * The small window (设计规范, 小窗): opened from its button in the second row, it floats over the page; dragged by its
 * title it settles in the nearest corner, or docks when let go at the right edge (one about the whole app stands in the middle, larger, and stays there); it fills the page (the last two things said and the input staying) and
 * shrinks back. What it holds is the host's, fetched when it opens: nothing in it is made up.
 */

import { useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';

import { Caught } from './caught.tsx';
import { Empty } from './controls.tsx';
import { extending } from './extending.ts';
import { atRight, docks, dockWidth, fillsPage, roomToDock, waits, wide } from './dock.ts';
import { HeadRow, putAway } from './enlarged.tsx';
import { Icon } from './icons.tsx';
import { phrase, t } from './i18n.ts';
import { Members } from './members.tsx';
import { OUT, morph, reducedMotion } from './motion.ts';
import { place, type MemoryPart } from './notes.ts';
import { useWaits } from './rightmarks.ts';
import { Settings } from './settings.tsx';
import { AsideNote, AsidePane } from './aside.tsx';
import { actions, BENCH, getState, useStore, type Corner, type Panel, type SessionState, type Tool } from './store.ts';
import { BrowserFollow, BrowserWindow } from './windows/browser.tsx';
import { Budget } from './windows/budget.tsx';
import { Changes, ChangesHead } from './windows/changes.tsx';
import { Files, FilesHead } from './windows/files.tsx';
import { Jobs } from './windows/jobs.tsx';
import { Memory, MemoryHead } from './windows/memory.tsx';
import { Projects } from './windows/projects.tsx';
import { SessionsHead } from './windows/sessionplaces.tsx';
import { Sessions } from './windows/sessions.tsx';
import { Servers, ServersHead } from './windows/servers.tsx';
import { Skills, SkillsHead } from './windows/skills.tsx';
import { Tasks, TasksHead } from './windows/tasks.tsx';
import { TerminalFollow, TerminalWindow } from './windows/terminal.tsx';
import { Turns } from './windows/turns.tsx';
import { Usage } from './windows/usage.tsx';
import { leadOf } from './work.ts';

/** Each small window's title, translated where it is shown. */
export const TITLES: Readonly<Record<Tool, string>> = {
  changes: phrase('改动'),
  turns: phrase('回退'),
  members: phrase('成员'),
  jobs: phrase('后台命令'),
  browser: phrase('浏览器'),
  terminal: phrase('终端'),
  files: phrase('文件'),
  budget: phrase('上下文和用量上限'),
  settings: phrase('设置'),
  skills: phrase('技能和 MCP 服务'),
  memory: phrase('记忆'),
  tasks: phrase('任务|window'),
  usage: phrase('用量'),
  grown: phrase('自进化记录'),
  sessions: phrase('会话|tabs'),
  projects: phrase('项目'),
  aside: phrase('单独问'),
  servers: phrase('服务器'),
};

/** What a window holds: the same whether it floats, fills the page or is docked. */
export const Body = ({ panel }: { readonly panel: Pick<Panel, 'tool' | 'turn'> }) => (
  <Caught key={panel.tool === 'grown' ? 'memory' : panel.tool}>
    <Held panel={panel} />
  </Caught>
);
function Held({ panel }: { readonly panel: Pick<Panel, 'tool' | 'turn'> }) {
  // The session without its streaming words: a small window over a session at work is drawn again only per fact.
  const id = useStore((state) => (state.active === BENCH ? undefined : state.active));
  const lines = useStore((state) => (state.active === BENCH ? undefined : state.sessions[state.active]?.lines));
  const running = useStore((state) => (state.active === BENCH ? false : state.sessions[state.active]?.running === true));
  const project = useStore((state) => (state.active === BENCH ? '' : (state.sessions[state.active]?.project ?? '')));
  const size = useStore((state) => (state.active === BENCH ? 0 : (state.sessions[state.active]?.window ?? 128_000)));
  const session = useMemo(() => (id === undefined || lines === undefined ? undefined : ({ ...getState().sessions[id]!, lines, running, project, window: size, live: '' } satisfies SessionState)), [id, lines, running, project, size]);
  switch (panel.tool) {
    case 'sessions':
      return <Sessions />;
    case 'projects':
      return <Projects />;
    case 'skills':
      return <Skills />;
    case 'servers':
      return <Servers />;
    case 'memory':
    case 'grown':
      return <Memory />;
    case 'tasks':
      return <Tasks />;
    case 'usage':
      return <Usage />;
    case 'settings':
      return <Settings />;
    default:
      break;
  }
  if (session === undefined) return <Empty>{t('需要先打开一个会话。')}</Empty>;
  // Each session has its own: what was typed, opened or asked in the one before is not in it.
  switch (panel.tool) {
    case 'changes':
      return <Changes key={session.id} session={session} />;
    case 'turns':
      return <Turns key={session.id} session={session} />;
    case 'members':
      return <Members key={session.id} session={session} />;
    case 'browser':
      return <BrowserWindow key={session.id} session={session.id} />;
    case 'terminal':
      return <TerminalWindow key={session.id} session={session.id} project={session.project} />;
    case 'jobs':
      return <Jobs session={leadOf(session.id)} />;
    case 'files':
      return <Files key={session.id} session={session} />;
    case 'aside':
      return <AsidePane key={session.id} session={session.id} />;
    case 'budget':
      return <Budget key={session.id} session={session} />;
    default:
      return null;
  }
}

/** What a window's head has beside its name: whether what it shows follows the agent, or which part of it is shown. */
export function HeadExtra({ tool }: { readonly tool: Tool }) {
  const session = useStore((state) => state.active);
  if (tool === 'sessions') return <SessionsHead />;
  if (tool === 'tasks') return <TasksHead />;
  if (tool === 'memory' || tool === 'grown') return <MemoryHead />;
  if (tool === 'skills') return <SkillsHead />;
  if (tool === 'servers') return <ServersHead />;
  if (session === BENCH) return null;
  if (tool === 'aside') return <AsideNote />;
  return tool === 'browser' ? <BrowserFollow session={session} /> : tool === 'terminal' ? <TerminalFollow session={session} /> : tool === 'files' ? <FilesHead session={session} /> : tool === 'changes' ? <ChangesHead session={session} /> : null;
}

/** The small window of the tab in front, if one is open. */
export function SmallWindow() {
  const panel = useStore((state) => state.panels[state.active]);
  const corner = useStore((state) => state.corner);
  const asked = useStore((state) => state.dockWidth);
  const box = useRef<HTMLElement>(null);
  /** Held at the right edge: let go there, it docks. */
  const [aimed, setAimed] = useState(false);
  /** The place for the tabs in the head, while the window has the page to itself. */
  const [row, setRow] = useState<HTMLElement | null>(null);
  if (panel === undefined) return null;
  const large = wide(panel.tool);
  const fills = fillsPage(panel);
  const shrink = fills ? t('缩小（Esc）') : t('缩小');

  const drag = (event: React.PointerEvent<HTMLElement>): void => {
    const element = box.current;
    const stage = element?.parentElement?.getBoundingClientRect();
    if (element === null || stage === undefined || panel.full || large || event.button !== 0 || (event.target as HTMLElement).closest('button') !== null) return;
    const start = element.getBoundingClientRect();
    const dx = event.clientX - start.left;
    const dy = event.clientY - start.top;
    const head = event.currentTarget;
    head.setPointerCapture(event.pointerId);
    element.classList.add('dragging');
    element.classList.remove(`at-${corner}`);
    const place = (x: number, y: number): void => {
      element.style.left = `${Math.max(0, Math.min(stage.width - start.width, x - stage.left - dx))}px`;
      element.style.top = `${Math.max(0, Math.min(stage.height - start.height, y - stage.top - dy))}px`;
    };
    place(event.clientX, event.clientY);
    const may = docks(panel.tool) && roomNow();
    let right = false;
    const move = (moved: PointerEvent): void => {
      place(moved.clientX, moved.clientY);
      const now = may && atRight(moved.clientX, stage.right);
      if (now !== right) setAimed((right = now));
    };
    const drop = (event: PointerEvent): void => {
      head.removeEventListener('pointermove', move);
      head.removeEventListener('pointerup', drop);
      head.removeEventListener('pointercancel', drop);
      setAimed(false);
      if (right && event.type === 'pointerup') {
        element.classList.remove('dragging');
        return dockSmallWindow();
      }
      const before = element.getBoundingClientRect();
      const middle = { x: before.left + before.width / 2 - stage.left, y: before.top + before.height / 2 - stage.top };
      const next = `${middle.y < stage.height / 2 ? 't' : 'b'}${middle.x < stage.width / 2 ? 'l' : 'r'}` as Corner;
      element.style.left = '';
      element.style.top = '';
      element.classList.remove('dragging');
      element.classList.add(`at-${next}`);
      const after = element.getBoundingClientRect();
      // By its place, not by a transform: over a wallpaper the picture in it stays where it is in the window.
      const at = ({ left, top }: DOMRect): Keyframe => ({ left: `${String(left - stage.left)}px`, top: `${String(top - stage.top)}px`, right: 'auto', bottom: 'auto' });
      if (!reducedMotion()) element.animate([at(before), at(after)], { duration: 200, easing: OUT });
      // What stands beside it goes to the other side with it.
      morph(() => actions.setCorner(next));
    };
    head.addEventListener('pointermove', move);
    head.addEventListener('pointerup', drop);
    head.addEventListener('pointercancel', drop);
  };
  const page = document.querySelector<HTMLElement>('.page');

  return (
    <section ref={box} className={`panel ${large ? 'wide' : `at-${corner}`} is-${panel.tool}`} aria-label={t(TITLES[panel.tool])}>
      <header className="panel-head" title={large ? t('双击放大') : t('拖动移动位置，双击放大')} onPointerDown={drag} onDoubleClick={(event) => (event.target as HTMLElement).closest('button') === null && morph(() => actions.toggleFull())}>
        <span className="panel-title">{t(TITLES[panel.tool])}</span>
        {fills ? <div className="head-row" ref={setRow} /> : null}
        <HeadExtra tool={panel.tool} />
        {docks(panel.tool) ? (
          <button type="button" className="icon" data-act="dock" aria-label={t('侧边打开')} title={t('侧边打开，也可拖动标题栏到窗口右边')} onClick={() => dockSmallWindow()}>
            <Icon name="dock" />
          </button>
        ) : null}
        <button type="button" className="icon" data-act="full" aria-label={panel.full ? t('缩小') : t('放大')} title={panel.full ? shrink : t('放大')} onClick={() => morph(() => actions.toggleFull())}>
          <Icon name={panel.full ? 'shrink' : 'grow'} />
        </button>
        <Suspend tool={panel.tool} onPress={suspendSmallWindow} />
        <button type="button" className="icon" data-act="close" aria-label={t('关闭')} title={fills ? t('关闭') : t('关闭（Esc）')} onClick={() => closeSmallWindow()}>
          <Icon name="x" />
        </button>
      </header>
      <div className="panel-body soft-end">
        <HeadRow.Provider value={fills ? row : undefined}>
          <Body panel={panel} />
        </HeadRow.Provider>
      </div>
      {aimed && page !== null
        ? createPortal(
            <div className="dock-aim" style={{ width: dockWidth(asked, page.offsetWidth) }} aria-hidden="true">
              <span>
                <Icon name="dock" />
                {t('松开后在侧边打开')}
              </span>
            </div>,
            page,
          )
        : null}
    </section>
  );
}

/** Puts a window in the background; only where there is something to come back to (`rightmarks.ts`). */
export function Suspend({ tool, onPress }: { readonly tool: Tool; readonly onPress: () => void }) {
  if (!useWaits(tool)) return null;
  return (
    <button type="button" className="icon" data-act="suspend" aria-label={t('最小化')} title={t('最小化到窗口最右侧')} onClick={onPress}>
      <Icon name="suspend" />
    </button>
  );
}

/** Whether a tool's button changes what is docked: then the page gives way. */
const besidePage = (tool: Tool): boolean => (({ active, docks: sides, docked }) => sides[active]?.open === tool || (roomNow() && docked.includes(tool)))(getState());

/** Opens a small window out of its button (or closes it back into it). One open already shows the other tool at once: no window comes or goes. */
export function toggleSmallWindow(tool: Tool, turn?: number): void {
  // Every change is a part of the memory window, opened by its own name too.
  if (tool === 'grown') return showMemory('grown');
  const open = getState().panels[getState().active];
  const closing = open?.tool === tool && turn === undefined;
  const change = (): void => actions.togglePanel(tool, turn, roomNow());
  if (open !== undefined && !closing && !besidePage(tool)) change();
  else morph(change, open === undefined ? tool : undefined, closing ? tool : undefined);
}

/** Shows the memory window at one of its parts; `note`: with the note of these words in front. */
export function showMemory(part: MemoryPart, note?: string): void {
  place.set({ part, tidied: false, adding: false, wanted: note });
  const { active, panels } = getState();
  if (panels[active]?.tool === 'memory') return;
  const change = (): void => actions.togglePanel('memory', undefined, roomNow());
  if (panels[active] !== undefined && !besidePage('memory')) change();
  else morph(change, panels[active] === undefined ? 'memory' : undefined, undefined);
}

/** Shows a skill in its window, unfolded; `path`: its own, when it is still there. */
export function showSkill(path: string | undefined): void {
  extending.set({ part: 'skills', open: path, adding: false });
  const { active, panels } = getState();
  if (panels[active]?.tool !== 'skills') toggleSmallWindow('skills');
}

/** Whether the page in front has room for a docked window. */
const roomNow = (): boolean => roomToDock(document.querySelector<HTMLElement>('.page')?.offsetWidth ?? 0);

/** Docks the small window at the right; where there is no room, says so and leaves it. */
function dockSmallWindow(): void {
  if (roomNow()) morph(() => actions.dockPanel(), undefined, '.side-dock');
  else actions.say(t('窗口宽度不足，无法在侧边打开'));
}

/** Puts the small window into the strip at the right. */
function suspendSmallWindow(): void {
  const open = getState().panels[getState().active];
  if (open !== undefined) morph(() => actions.suspendPanel(), undefined, open.tool);
}

export function closeSmallWindow(): void {
  const open = getState().panels[getState().active];
  if (open !== undefined) morph(() => actions.closePanel(), undefined, open.tool);
}

/** Escape: one that has the page to itself gives back what stands over it, then the page; any other is closed. */
export function escapeSmallWindow(): void {
  if (!fillsPage(getState().panels[getState().active])) closeSmallWindow();
  else if (!putAway()) morph(() => actions.toggleFull());
}

/** Narrower than this, a small window covers the conversation whole. */
const BESIDE = 640;
/** The conversation in sight beside the small window: one that fills the page is made small, and closed where there is no beside. */
export function showConversation(): void {
  const open = getState().panels[getState().active];
  if (open === undefined) return;
  if ((document.querySelector('.panel')?.parentElement?.clientWidth ?? 0) < BESIDE) (waits(open.tool) ? suspendSmallWindow : closeSmallWindow)();
  else if (open.full) morph(() => actions.toggleFull());
}

