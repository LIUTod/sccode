/**
 * The small window beside the icon in the system's bar (`main/platform/smallwindow.ts`): what waits for the person,
 * answered there; what is at work, with its stop; what comes next; a line to begin another task with; today's tokens and
 * the way out. This page opens it and draws in it, so it shows what this page knows and what is pressed in it is pressed
 * here: no message from anywhere else can answer for the person. It is as high as what is in it, and gone when closed.
 */

import { useEffect, useLayoutEffect, useMemo, useRef, useState, type FormEvent } from 'react';
import { createRoot } from 'react-dom/client';

import { taskName } from '@sccode/session/titles';

import { bench, coming, lookAgain, useWaiting } from './bench.ts';
import { apart, atWork } from './benchrows.ts';
import { bridge } from './bridge.ts';
import { Choose } from './choose.tsx';
import { folderNames } from './historyrows.ts';
import { t } from './i18n.ts';
import { Icon } from './icons.tsx';
import { leaveToMethod } from './keys.ts';
import { live } from './live.ts';
import { keepInStep } from './marks.ts';
import { tokens } from './meters.ts';
import { dress, onPrefs, usePref, usePrefs } from './prefs.ts';
import { openSettings } from './settings/nav.ts';
import { wallState, wearWall } from './settings/wall.ts';
import { useInside, useMinute, useStill } from './still.ts';
import { actions, BENCH, getState, modelIn, useStore } from './store.ts';
import { openTasks } from './taskview.ts';
import { soon } from './when.ts';
import { AtWork, Row, Waiting } from './benchlist.tsx';
import { usePaths } from './workbench.tsx';

/** What is written there and not sent: still there when it is opened again. */
const draft = live<{ readonly text: string; readonly project?: string }>({ text: '' });

/** A line that becomes a new session of the project beside it. The app's own window stays where it is. */
function Begin({ up, onBegun }: { readonly up: boolean; readonly onBegun: (id: string) => void }) {
  const text = draft.use((now) => now.text);
  const chosen = draft.use((now) => now.project);
  const paths = usePaths(Infinity);
  const last = useStore((state) => state.projects.find((path) => paths.includes(path)));
  const project = chosen !== undefined && paths.includes(chosen) ? chosen : (last ?? paths[0]);
  const settings = useStore((state) => state.settings);
  const gone = useStore((state) => modelIn(state, BENCH).gone);
  const reached = useStore((state) => state.connected && !state.hostDown);
  const [sending, setSending] = useState(false);
  const [failed, setFailed] = useState<string | undefined>();
  const input = useRef<HTMLInputElement>(null);
  useEffect(() => input.current?.focus(), []);
  if (project === undefined) return null;
  const off = gone || !reached;
  const names = folderNames(paths);
  const send = async (event: FormEvent): Promise<void> => {
    event.preventDefault();
    const words = text.trim();
    if (words === '' || off || sending) return;
    setSending(true);
    setFailed(undefined);
    const id = await actions.begin(project, words);
    setSending(false);
    const { problem } = getState();
    if (id === undefined) return setFailed(problem === undefined ? t('消息未发送') : [problem.what, problem.why].filter((part) => part !== undefined).join(t('：')));
    draft.set({ text: '' });
    onBegun(id);
  };
  return (
    <>
      {failed === undefined ? null : (
        <p className="s-failed" role="alert">
          {failed}
        </p>
      )}
      <form className={up ? 's-begin up' : 's-begin'} onSubmit={(event) => void send(event)}>
        <input
          ref={input}
          type="text"
          value={text}
          placeholder={!gone ? t('输入任务') : Object.keys(settings?.models ?? {}).length === 0 ? t('尚未设置模型') : t('未选择默认模型')}
          aria-label={t('输入任务')}
          disabled={gone}
          readOnly={sending}
          spellCheck={false}
          onChange={(event) => draft.set({ text: event.target.value })}
        />
        <Choose inline small label={t('选择项目')} value={project} options={paths.map((path) => ({ value: path, name: names.get(path)! }))} onChange={(path) => draft.set({ project: path })} />
        <button type="submit" className="round go" aria-label={t('开始')} title={t('开始')} disabled={off || sending || text.trim() === ''}>
          <Icon name="send" />
        </button>
      </form>
    </>
  );
}

/** The task that runs next. */
function Next({ page, leave }: { readonly page: Window; readonly leave: () => void }) {
  const schedules = bench.use((now) => now.schedules);
  const next = useMemo(() => coming(schedules)[0], [schedules]);
  const now = useMinute(next !== undefined, page);
  if (next === undefined) return null;
  return (
    <section className="sec" data-sec="next">
      <h3>{t('接下来')}</h3>
      <ul className="b-sheet">
        <Row
          title={taskName(next)}
          end={soon(next.next, now).at}
          open={() => {
            leave();
            openTasks({ page: 'one', id: next.id });
          }}
        />
      </ul>
    </section>
  );
}

/** Nothing is known to be at work while the service is away. */
const STILL = {};

function Small({ page, up }: { readonly page: Window; readonly up: boolean }) {
  const { trayWork, trayNext, trayAsk, trayUsed } = usePrefs();
  const questions = useStore((state) => state.questions);
  const summaries = useStore((state) => state.summaries);
  const connected = useStore((state) => state.connected);
  const down = useStore((state) => state.hostDown);
  const reached = connected && !down;
  const doing = bench.use((now) => (reached ? now.doing : STILL));
  const scheduled = bench.use((now) => now.schedules.some((one) => one.next !== undefined));
  const today = bench.use((now) => now.usage?.days.at(-1)?.tokens);
  /** Begun here since it was opened: these are shown at work whatever is chosen. */
  const [begun, setBegun] = useState<ReadonlySet<string>>(new Set());

  // Nothing goes from under the pointer, wherever in the window it is, nor from under the keys while they are in the list.
  const over = useInside();
  const list = useInside();
  const held = over.inside || list.inside;
  const all = useWaiting();
  const waiting = useStill(useMemo(() => all.filter((row) => row.card !== undefined), [all]), held);
  const going = useMemo(() => apart(atWork(doing, summaries, questions), waiting.rows), [doing, summaries, questions, waiting.rows]);
  const work = useStill(useMemo(() => (trayWork ? going : going.filter((row) => begun.has(row.session))), [going, trayWork, begun]), held);

  // Its height follows what is in it. Growing moves what is on the far side of the list: not while the pointer is there,
  // but for what the person has just done themselves; the list scrolls meanwhile.
  const box = useRef<HTMLDivElement>(null);
  const told = useRef(0);
  const own = useRef(false);
  const waits = useRef(false);
  waits.current = up ? list.inside : over.inside && !list.inside;
  const tell = (): void => {
    if (box.current === null) return;
    const [head, rows, low] = [...box.current.children] as [HTMLElement, HTMLElement, HTMLElement];
    const height = Math.ceil(head.offsetHeight + Math.min(rows.scrollHeight, Number.parseFloat(page.getComputedStyle(rows).maxHeight)) + low.offsetHeight);
    if (height === told.current || (height > told.current && told.current > 0 && waits.current && !own.current && box.current.querySelector('.choices') === null)) return;
    told.current = height;
    own.current = false;
    void bridge.call('platform.small-size', height);
  };
  useLayoutEffect(() => {
    const watch = new (page as Window & typeof globalThis).ResizeObserver(tell);
    for (const one of box.current!.querySelectorAll('.s-in > .stack, .s-low')) watch.observe(one);
    return () => watch.disconnect();
  }, []);
  useEffect(tell, [waits.current]);

  const leave = (): void => {
    void bridge.focus();
    page.close();
  };
  return (
    <div className={up ? 's-win up' : 's-win'} ref={box} onPointerEnter={over.on.onPointerEnter} onPointerLeave={over.on.onPointerLeave}>
      <header className="s-head">
        <b>sccode</b>
        <button
          type="button"
          className="icon"
          data-act="settings"
          aria-label={t('设置')}
          title={t('设置')}
          onClick={() => {
            leave();
            openSettings();
          }}
        >
          <Icon name="sliders" />
        </button>
        <button type="button" className="icon" data-act="main" aria-label={t('打开主窗口')} title={t('打开主窗口')} onClick={leave}>
          <Icon name="grow" />
        </button>
      </header>
      <main className="s-in" {...list.on}>
        <div className="stack">
          {reached ? null : (
            <p className="s-none" role="status">
              {down ? t('sccode 后台已停止，正在重新启动…') : t('正在连接 sccode 后台…')}
            </p>
          )}
          <Waiting held={waiting} leave={leave} />
          <AtWork held={work} page={page} leave={leave} />
          {trayNext ? <Next page={page} leave={leave} /> : null}
          {!reached || waiting.rows.length > 0 || work.rows.length > 0 || (trayNext && scheduled) ? null : <p className="s-none">{t('没有进行中的会话')}</p>}
        </div>
      </main>
      <div className="s-low">
        {!trayAsk ? null : (
          <Begin
            up={up}
            onBegun={(id) => {
              own.current = true;
              setBegun((had) => new Set([...had, id]));
            }}
          />
        )}
        <footer className="s-foot">
          {!trayUsed || today === undefined ? null : <span>{t('今天 {n} token', { n: tokens(today) })}</span>}
          <button type="button" className="btn plain small" data-act="quit" onClick={() => void bridge.call('platform.leave')}>
            {t('退出')}
          </button>
        </footer>
      </div>
    </div>
  );
}

/** Drawn again from here in another language, as the app's own window is (`main.tsx`); the wallpaper follows that window's. */
function Root(its: { readonly page: Window; readonly up: boolean }) {
  const covers = wallState.use((now) => now.covers);
  useLayoutEffect(() => void wearWall(its.page, its.up), [covers, its.page, its.up]);
  return <Small key={usePref('language')} {...its} />;
}

let opened: Window | null = null;
/** The self-test looks into it. */
export const smallPage = (): Window | null => opened;

/** Opens it: asked for by the main process, which lets one be opened then. `up`: it grows upwards. */
export function openSmall(up: boolean): void {
  opened?.close();
  lookAgain();
  const page = window.open('about:blank', 'sccode-small');
  opened = page;
  if (page === null) return;
  const { document: its } = page;
  const root = its.documentElement;
  root.dataset['platform'] = bridge.platform;
  root.dataset['small'] = '';
  dress(root);
  void wearWall(page, up);
  its.title = 'sccode';
  keepInStep(its);
  leaveToMethod(page);
  page.addEventListener('keydown', (event) => event.key === 'Escape' && page.close());
  const place = its.createElement('div');
  place.id = 'root';
  its.body.append(place);
  const drawn = createRoot(place);
  const unfollow = onPrefs(() => dress(root));
  page.addEventListener('pagehide', () => {
    unfollow();
    drawn.unmount();
    if (opened === page) opened = null;
  });
  // Measured once it is styled: nothing is drawn, or shown, before that.
  const styles = its.createElement('link');
  styles.rel = 'stylesheet';
  styles.href = document.querySelector<HTMLLinkElement>('link[rel="stylesheet"]')!.href;
  styles.onload = () => drawn.render(<Root page={page} up={up} />);
  its.head.append(styles);
}
