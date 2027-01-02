/**
 * The small picture over the conversation of the page or the terminal the agent works in: it comes by itself when the
 * agent begins there and goes when it is done (`glance.ts`). It is only looked at: it takes no key and no focus. The
 * person moves it anywhere over the page, presses it for the whole window, or closes it for this turn; whether it
 * comes at all is theirs to say (设置 → 外观). While one of the two is in sight anyway, or a small window is open,
 * there is none.
 */

import { useEffect, useMemo, useReducer, useRef, useState } from 'react';

import { doingOf } from './doing.ts';
import { engine } from './engines.ts';
import type { TerminalEngine } from './engines/terminal.ts';
import { endsAt, glance, pageAtWork, putAt, readPut, terminalAtWork, type Glance, type Put } from './glance.ts';
import { t } from './i18n.ts';
import { Icon } from './icons.tsx';
import { reducedMotion } from './motion.ts';
import { bytesOf, drawn, nameOf, onPicture, pages, watch, type BrowserView, type PageView } from './pages.ts';
import { toggleSmallWindow } from './panels.tsx';
import { usePrefs } from './prefs.ts';
import { BENCH, useStore } from './store.ts';
import { FONT, follow, terms, type TerminalView } from './terminals.ts';
import { TermView } from './termview.ts';
import { AgentPointer } from './windows/browserpointer.tsx';
import { leadOf } from './work.ts';

const PUT = 'sccode.glance';
/** How wide it is, and its head (`styles/glance.css`); the most of its height a page takes, and a terminal's. */
const WIDE = 340;
const HEAD = 32;
const HIGH = 216;
const GOES_MS = 160;
/** The size of the letters of a terminal in it. */
const SMALL = 9;

const nothing = (): void => undefined;

/** What the agent works in, as long as it is to be shown. */
function useGlance(session: string): Glance | undefined {
  const lead = leadOf(session);
  const page = pages.use((now) => pageAtWork(now.views[lead]));
  const terminal = terms.use((now) => terminalAtWork(now.all, session));
  const running = useStore((state) => state.sessions[session]?.running === true);
  const kept = useRef<Glance | undefined>(undefined);
  const [turn, again] = useReducer((n: number) => n + 1, 0);
  const now = terminal !== undefined ? ({ tool: 'terminal', id: terminal } as const) : page !== undefined ? ({ tool: 'browser', id: page } as const) : undefined;
  kept.current = glance(kept.current, now, running, Date.now());
  const ends = kept.current === undefined ? Number.POSITIVE_INFINITY : endsAt(kept.current);
  useEffect(() => {
    if (ends === Number.POSITIVE_INFINITY) return;
    const timer = window.setTimeout(again, Math.max(0, ends - Date.now()) + 1);
    return () => window.clearTimeout(timer);
  }, [ends, turn]);
  return kept.current;
}

export function Glancing() {
  const session = useStore((state) => state.active);
  const { glance: wanted } = usePrefs();
  return session === BENCH || !wanted ? null : <Held key={session} session={session} />;
}

function Held({ session }: { readonly session: string }) {
  const now = useGlance(session);
  const running = useStore((state) => state.sessions[session]?.running === true);
  /** In sight already, or something else lies over the page. */
  const covered = useStore((state) => state.panels[session] !== undefined || (now !== undefined && state.docks[session]?.open === now.tool));
  const [closed, setClosed] = useState(false);
  // Closed for this turn: the next one's comes again.
  useEffect(() => {
    if (running) setClosed(false);
  }, [running]);
  /** The pointer is on it: it does not go from under it. */
  const [over, setOver] = useState(false);
  // Opened as a window it is gone from under the pointer without a word of it.
  useEffect(() => {
    if (covered) setOver(false);
  }, [covered]);
  // It stays for the moment it takes to go; opened as a window, it is that window at once.
  const last = useRef<Glance | undefined>(undefined);
  const shown = covered || closed ? undefined : (now ?? (over ? last.current : undefined));
  const [, gone] = useReducer((n: number) => n + 1, 0);
  if (shown !== undefined) last.current = shown;
  else if (covered || reducedMotion()) last.current = undefined;
  const leaves = shown === undefined && last.current !== undefined;
  useEffect(() => {
    if (!leaves) return;
    const timer = window.setTimeout(() => ((last.current = undefined), gone()), GOES_MS);
    return () => window.clearTimeout(timer);
  }, [leaves]);
  const drawnNow = shown ?? last.current;
  return drawnNow === undefined ? null : <Card session={session} of={drawnNow} leaves={leaves} onOver={setOver} onClose={() => (setOver(false), setClosed(true))} />;
}

function Card({ session, of, leaves, onOver, onClose }: { readonly session: string; readonly of: Glance; readonly leaves: boolean; readonly onOver: (over: boolean) => void; readonly onClose: () => void }) {
  const box = useRef<HTMLElement>(null);
  const [put, setPut] = useState<Put>(() => readPut(localStorage.getItem(PUT)));
  const lead = leadOf(session);
  const view = pages.use((now) => (of.tool === 'browser' ? now.views[lead] : undefined));
  const page = view?.pages.find((one) => String(one.page) === of.id);
  const terminal = terms.use((now) => (of.tool === 'terminal' ? now.all.find((one) => one.id === of.id) : undefined));
  const dragged = useRef(false);

  const drag = (event: React.PointerEvent<HTMLElement>): void => {
    const element = box.current;
    const stage = element?.parentElement;
    dragged.current = false;
    if (element === null || stage === null || stage === undefined || event.button !== 0 || (event.target as HTMLElement).closest('[data-act]') !== null) return;
    const start = element.getBoundingClientRect();
    const around = stage.getBoundingClientRect();
    // The room it has: under the tools, over the input.
    const told = getComputedStyle(element);
    const [above, composer, over] = ['--tools-h', '--composer-h', '--over-h'].map((name) => parseFloat(told.getPropertyValue(name)) || 0) as [number, number, number];
    const below = composer + over;
    const room = { width: around.width, height: around.height - above - below };
    let at = { left: start.left - around.left, top: start.top - around.top - above };
    const move = (moved: PointerEvent): void => {
      const [dx, dy] = [moved.clientX - event.clientX, moved.clientY - event.clientY];
      if (!dragged.current) {
        if (Math.hypot(dx, dy) < 4) return;
        dragged.current = true;
        element.setPointerCapture(event.pointerId);
        element.classList.add('dragging');
      }
      at = { left: Math.max(8, Math.min(room.width - start.width - 8, start.left - around.left + dx)), top: Math.max(0, Math.min(room.height - start.height, start.top - around.top - above + dy)) };
      Object.assign(element.style, { left: `${String(at.left)}px`, top: `${String(at.top + above)}px`, right: 'auto', bottom: 'auto' });
    };
    const drop = (): void => {
      window.removeEventListener('pointermove', move);
      window.removeEventListener('pointerup', drop);
      window.removeEventListener('pointercancel', drop);
      if (!dragged.current) return;
      // The click this ends with is not a press.
      window.setTimeout(() => (dragged.current = false));
      element.classList.remove('dragging');
      const next = putAt({ ...at, width: start.width, height: start.height }, room);
      Object.assign(element.style, placed(next, start.height));
      localStorage.setItem(PUT, JSON.stringify(next));
      setPut(next);
    };
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', drop);
    window.addEventListener('pointercancel', drop);
  };
  const open = (): void => {
    if (!dragged.current) toggleSmallWindow(of.tool);
  };

  if (of.tool === 'browser' ? page === undefined || view === undefined : terminal === undefined) return null;
  const { name, does } = page !== undefined && view !== undefined ? ofPage(view, page) : ofTerminal(terminal!);
  const label = of.tool === 'browser' ? t('打开浏览器窗口') : t('打开终端窗口');
  return (
    <section ref={box} className={`glance${leaves ? ' goes' : ''}`} data-glance={of.tool} style={placed(put, HEAD + (page === undefined ? HIGH : pictured(page).height))} aria-label={of.tool === 'browser' ? t('浏览器') : t('终端')} inert={leaves} onPointerDown={drag} onPointerEnter={() => onOver(true)} onPointerLeave={() => onOver(false)}>
      <header>
        <Icon name={of.tool} />
        <span className={`said${of.rested === undefined ? ' acting' : ''}`}>{does ?? name}</span>
        <button type="button" className="icon" data-act="grow" aria-label={label} title={label} onClick={() => toggleSmallWindow(of.tool)}>
          <Icon name="grow" />
        </button>
        <button type="button" className="icon" data-act="close" aria-label={t('关闭')} title={t('关闭，本轮不再显示')} onClick={onClose}>
          <Icon name="x" />
        </button>
      </header>
      <div className="seen" title={name} onClick={open}>
        {page !== undefined && view !== undefined ? <PagePicture key={page.page} page={page} view={view} session={lead} /> : <ShellPicture key={`${of.id} ${String(terminal!.full)}`} one={terminal!} />}
      </div>
    </section>
  );
}

/** As the style of it, and never out of the room there is: under the tools, over the input. */
const placed = ({ side, edge, x, y }: Put, height: number): Pick<React.CSSProperties, 'left' | 'right' | 'top' | 'bottom'> => {
  const across = `min(${String(x)}px, calc(100% - ${String(WIDE + 8)}px))`;
  const [above, below] = ['var(--tools-h)', '(var(--composer-h) + var(--over-h))'];
  const down = (from: string, to: string): string => `min(calc(${from} + ${String(y)}px), calc(100% - ${to} - ${String(height)}px))`;
  return { left: side === 'left' ? across : 'auto', right: side === 'right' ? across : 'auto', top: edge === 'top' ? down(above, below) : 'auto', bottom: edge === 'bottom' ? down(below, above) : 'auto' };
};
/** A page made smaller, whole. */
function pictured({ size }: PageView): { readonly scale: number; readonly width: number; readonly height: number } {
  const scale = Math.min(WIDE / size.width, HIGH / size.height);
  return { scale, width: Math.round(size.width * scale), height: Math.round(size.height * scale) };
}

interface Words {
  readonly name: string;
  /** What is done there at this moment. */
  readonly does?: string | undefined;
}
function ofPage(view: BrowserView, page: PageView): Words {
  const step = view.steps.findLast((one) => one.page === page.page && one.state === 'running');
  const doing = step === undefined ? undefined : doingOf(step);
  return { name: nameOf(page), does: page.proof === true ? t('网页要求人工验证，需接手完成') : doing === undefined ? undefined : t('正在{what}', { what: `${doing.what}${doing.name ?? ''}` }) };
}
const ofTerminal = (one: TerminalView): Words => ({ name: t('{n} 号终端 · {name}', { n: one.n, name: one.name }) });

/** The page as it looks now, and the agent's pointer over it. */
function PagePicture({ page, view, session }: { readonly page: PageView; readonly view: BrowserView; readonly session: string }) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const name = useMemo(() => crypto.randomUUID(), []);
  const connected = useStore((state) => state.connected && !state.hostDown);
  const [there, setThere] = useState(false);
  const { scale, width, height } = pictured(page);
  useEffect(() => {
    if (!connected) return;
    watch(session, name, { width, height, scale: window.devicePixelRatio, glance: true });
    return () => watch(session, name);
  }, [connected, session, name, width, height]);
  useEffect(() => {
    let latest = 0;
    return onPicture((picture) => {
      if (picture.session !== session || picture.page !== page.page) return false;
      void createImageBitmap(new Blob([bytesOf(picture.jpeg)], { type: 'image/jpeg' })).then(
        (bitmap) => {
          drawn(session, picture.frame);
          const to = canvas.current;
          if (to !== null && picture.frame >= latest) {
            latest = picture.frame;
            if (to.width !== bitmap.width || to.height !== bitmap.height) Object.assign(to, { width: bitmap.width, height: bitmap.height });
            to.getContext('2d', { alpha: false })?.drawImage(bitmap, 0, 0);
            setThere(true);
          }
          bitmap.close();
        },
        () => drawn(session, picture.frame),
      );
      return true;
    });
  }, [session, page.page]);
  return (
    <div className="gpage" style={{ width, height }}>
      <canvas ref={canvas} className={there ? 'there' : ''} style={{ width, height }} aria-hidden="true" />
      <AgentPointer page={page} view={view} session={session} at={{ left: 0, width, height, scale }} hidden={!there || view.held !== undefined || page.state === 'failed'} small />
    </div>
  );
}

/** Of a letter of the code's face: how wide it is, and a line of it high. */
const [ACROSS, DOWN] = [0.602, 1.25];
/** A program that has the whole screen is shown whole, as small as can still be made out. */
const sizeFor = ({ full, cols, rows }: TerminalView): number => (full ? Math.max(5.5, Math.min(SMALL, (WIDE - 16) / (cols * ACROSS), (HIGH - 12) / (rows * DOWN))) : Math.min(SMALL, FONT));

/** A terminal's last lines; neither its size nor what is typed in it is touched. */
function ShellPicture({ one }: { readonly one: TerminalView }) {
  const { id } = one;
  const letters = sizeFor(one);
  const box = useRef<HTMLDivElement>(null);
  const { theme, accent } = usePrefs();
  const view = useRef<TermView | undefined>(undefined);
  useEffect(() => {
    let live = true;
    void engine<TerminalEngine>('terminal').then((loaded) => {
      const at = box.current;
      if (!live || at === null || loaded === undefined) return;
      const made = new TermView({ box: at, engine: loaded, size: letters, follow, write: nothing, resize: nothing, key: nothing, selected: nothing, open: nothing, link: nothing, touched: nothing, found: nothing, beside: true });
      view.current = made;
      // The line the cursor is in stays in sight, at the foot once there are more above it than the picture holds.
      const settle = (): void => {
        const { term } = made;
        const screen = term.element?.querySelector<HTMLElement>('.xterm-screen');
        if (screen === null || screen === undefined || term.rows === 0) return;
        const line = screen.offsetHeight / term.rows;
        const down = (term.buffer.active.cursorY + 1) * line;
        at.style.transform = `translateY(${String(-Math.max(0, Math.round(down - at.clientHeight)))}px)`;
      };
      made.term.onRender(settle);
      made.show({ id, lent: true });
    });
    return () => {
      live = false;
      view.current?.dispose();
      view.current = undefined;
    };
  }, [id]);
  useEffect(() => view.current?.look(), [theme, accent]);
  useEffect(() => view.current?.font(letters), [letters]);
  return (
    <div className="gshell term-ink" inert>
      <div ref={box} />
    </div>
  );
}
