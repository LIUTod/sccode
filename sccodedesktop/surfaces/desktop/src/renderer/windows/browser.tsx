/**
 * The browser of a session in the small window: its pages in one row, numbered, the person's and
 * the agent's; the one in front as a live picture, which takes the mouse and the keys as a page does; what the agent
 * does there, and the button that takes the pages over from it or gives them back. A page of the person's own fills the
 * window. With no page open it is an empty browser: words to look for, or an address.
 */

import { Fragment, useCallback, useEffect, useLayoutEffect, useMemo, useReducer, useRef, useState, type CSSProperties, type FormEvent, type KeyboardEvent, type ReactNode } from 'react';

import { standIn } from '@sccode/session/standinpath';

import { hostOf, partsOf } from '../address.ts';
import { bridge } from '../bridge.ts';
import { Segmented } from '../controls.tsx';
import { doingOf } from '../doing.ts';
import { drawnAgain } from '../drawnagain.ts';
import { LineFoot, over, Tabs, toggleSteps, useFills } from '../enlarged.tsx';
import { t } from '../i18n.ts';
import { Icon } from '../icons.tsx';
import { useLate } from '../late.ts';
import { openOutside } from '../following.ts';
import { keyInput, modifiersOf, ownKey, placed, type Own } from '../pagehands.ts';
import { chooseEngine, deed, drawn, ENGINES, failureOf, input, nameOf, onPicture, pages, remember, useBrowser, visit, watch, type BrowserView, type PageView, type StepView } from '../pages.ts';
import { copiedAnew } from '../picturecopy.ts';
import { causeOf } from '../problems.ts';
import { showConversation } from '../panels.tsx';
import { showPlace } from '../saved.ts';
import { useStore } from '../store.ts';
import { Elsewhere, Follow, middleCloses, More } from '../tabbed.tsx';
import { ago, clockFull } from '../when.ts';
import { Picking } from './browserpick.tsx';
import { AgentPointer } from './browserpointer.tsx';
import { Sites } from './browsersites.tsx';

const MAC = bridge.platform === 'darwin';
const KEYS = MAC ? { new: '⌘T', close: '⌘W', reload: '⌘R', back: '⌘[', forward: '⌘]' } : { new: 'Ctrl+T', close: 'Ctrl+W', reload: 'Ctrl+R', back: 'Alt+←', forward: 'Alt+→' };
const NO_PAGES: readonly PageView[] = [];
/** Where the pages closed here were, by session, the latest last: opened again with ⌘⇧T, for as long as the window lives. */
const closedAt = new Map<string, readonly string[]>();
const CLOSED = 10;
/** The room a page is told of settles this long after the window's edge was moved. */
const SETTLE_MS = 120;

/** What the agent's pages are called by, beside their number. */
const whoOf = (page: PageView): string | undefined => (page.by === 'person' ? undefined : page.by === 'agent' ? 'Agent' : page.by.member);

// ---------- whether it follows the agent, in the window's head

export function BrowserFollow({ session: id }: { readonly session: string }) {
  const { session, view } = useBrowser(id);
  if (view?.front === undefined || (!view.pinned && view.pages.every((page) => page.by === 'person'))) return null;
  return <Follow pinned={view.pinned} kept={t('固定在 {n} 号页', { n: view.front })} onPin={(on) => void deed(session, { what: 'pin', on })} />;
}

// ---------- the window

export function BrowserWindow({ session: id }: { readonly session: string }) {
  const { session, view } = useBrowser(id);
  const connected = useStore((state) => state.connected && !state.hostDown);
  /** A page not opened yet: the person is about to say what. */
  const [fresh, setFresh] = useState(false);
  const [second, setSecond] = useState<number | undefined>();
  const [menu, setMenu] = useState<'pages' | 'sites' | undefined>();
  const shut = useCallback(() => setMenu(undefined), []);
  const [room, setRoom] = useState<{ readonly width: number; readonly height: number } | undefined>();
  const root = useRef<HTMLDivElement>(null);
  const row = useRef<HTMLDivElement>(null);
  const address = useRef<HTMLInputElement>(null);
  const fills = useFills();
  const deck = over.use((now) => now.shown === 'steps');
  /** In the window: its tabs may stand in the head around it. */
  const holds = useCallback((what: Node | null): boolean => root.current?.contains(what) === true || row.current?.parentElement?.contains(what) === true, []);
  const name = useMemo(() => crypto.randomUUID(), []);
  const all = view?.pages ?? NO_PAGES;
  const front = all.find((page) => page.page === view?.front);
  const start = view !== undefined && (fresh || front === undefined);
  const shown = start ? undefined : front;
  const beside = shown === undefined || second === shown.page ? undefined : all.find((page) => page.page === second);
  // The steps stand over a page: where none is shown there is nothing of them for Escape to put away.
  useEffect(() => {
    if (start && deck) toggleSteps();
  }, [start, deck]);

  // Looked at while a page is shown here: its picture is made for this window's room.
  const looks = connected && shown !== undefined && room !== undefined;
  const looked = useRef(false);
  useEffect(() => {
    if (!looks) return;
    const timer = setTimeout(() => watch(session, name, { width: Math.round(room.width), height: Math.round(room.height), scale: window.devicePixelRatio, ...(beside === undefined ? {} : { second: beside.page }) }), looked.current ? SETTLE_MS : 0);
    looked.current = true;
    return () => clearTimeout(timer);
  }, [looks, session, name, room, beside?.page]);
  useEffect(() => {
    if (!looks) return;
    return () => {
      looked.current = false;
      watch(session, name);
    };
  }, [looks, session, name]);
  useEffect(() => {
    if (front !== undefined) remember(front);
  }, [front?.url, front?.title, front?.state]);

  // An element of the page shown is being chosen, for the conversation: over when the page goes on, asks something or
  // another is shown.
  const [picking, setPicking] = useState(false);
  const pickable = connected && shown !== undefined && shown.state !== 'failed' && shown.dialog === undefined && shown.signIn === undefined && shown.files === undefined;
  const loading = shown?.state === 'loading';
  useEffect(() => setPicking(false), [session, shown?.page, shown?.url, pickable]);
  useEffect(() => {
    if (loading) setPicking(false);
  }, [loading]);
  const endPicking = useCallback(() => setPicking(false), []);

  const choose = useCallback(
    (page: number): void => {
      setFresh(false);
      void deed(session, { what: 'choose', page });
    },
    [session],
  );
  const close = (page: PageView): void => {
    if (/^https?:/.test(page.url)) closedAt.set(session, [...(closedAt.get(session) ?? []), page.url].slice(-CLOSED));
    void deed(session, { what: 'close', page: page.page });
  };
  const go = async (words: string): Promise<void> => {
    if (words.trim() === '') return;
    opening.current = Math.max(0, ...all.map((page) => page.page));
    if (await visit(session, words, start ? undefined : shown?.page)) setFresh(false);
    opening.current = undefined;
    into();
  };
  /** The keys go to the page the person opened as soon as it stands here, unless their cursor is elsewhere by then. */
  const wanted = useRef(false);
  const into = (): void => {
    wanted.current = true;
    settle();
  };
  const [, settle] = useReducer((times: number) => times + 1, 0);
  useEffect(() => {
    if (!wanted.current || start) return;
    const keys = root.current?.querySelector<HTMLElement>('.bstage textarea');
    if (keys == null) return;
    wanted.current = false;
    if (document.activeElement === document.body || holds(document.activeElement)) keys.focus({ preventScroll: true });
  });
  // The page asked for is there before it has loaded: it is shown from then on.
  const opening = useRef<number | undefined>(undefined);
  useEffect(() => {
    if (opening.current !== undefined && front?.by === 'person' && front.page > opening.current) {
      setFresh(false);
      into();
    }
  }, [front?.page]);
  const own = (key: Own): void => {
    if (key === 'new') setFresh(true);
    else if (key === 'reopen') {
      const last = closedAt.get(session)?.at(-1);
      closedAt.set(session, closedAt.get(session)?.slice(0, -1) ?? []);
      if (last !== undefined) void visit(session, last).then((there) => there && setFresh(false));
    } else if (key === 'address') address.current?.focus();
    else if (shown === undefined) return;
    else if (key === 'close') close(shown);
    else if (key === 'reload' || key === 'back' || key === 'forward') void deed(session, { what: key, page: shown.page });
  };
  /** Whether the key was the browser's: said, and done. */
  const handled = (event: globalThis.KeyboardEvent): boolean => {
    if (event.key === 'Escape' && menu !== undefined) {
      shut();
      return true;
    }
    if (event.key === 'Escape' && picking) {
      endPicking();
      return true;
    }
    const key = ownKey(event, MAC);
    if (key === undefined || key === 'copy' || key === 'cut' || key === 'paste') return false;
    event.preventDefault();
    own(key);
    return true;
  };
  // What had the cursor may go away under it (a button that closed what it was on): the keys are still the browser's,
  // while the last press or key was here.
  const latest = useRef(handled);
  latest.current = handled;
  useEffect(() => {
    let inside = false;
    const pressed = (event: PointerEvent): void => void (inside = holds(event.target as Node));
    const keyed = (event: globalThis.KeyboardEvent): void => {
      const active = document.activeElement;
      if (active !== null && active !== document.body) inside = holds(active);
      else if (inside) {
        root.current?.focus({ preventScroll: true });
        if (latest.current(event)) event.stopImmediatePropagation();
      }
    };
    window.addEventListener('pointerdown', pressed, true);
    window.addEventListener('keydown', keyed, true);
    return () => {
      window.removeEventListener('pointerdown', pressed, true);
      window.removeEventListener('keydown', keyed, true);
    };
  }, []);
  // Opened by its button: the cursor goes in with it, into a page of the person's own.
  const known = view !== undefined;
  useEffect(() => {
    if (!known || document.activeElement?.closest('[data-tool="browser"]') == null) return;
    (front?.own === true ? root.current?.querySelector<HTMLElement>('.bstage textarea') : root.current)?.focus({ preventScroll: true });
  }, [known]);

  if (view === undefined) return <div className="browser" />;
  if (view.browser === undefined) return <Nothing title={t('未找到可用的浏览器')} more={t('安装 Chrome、Edge、Chromium 或 Brave 后可在此使用')} />;
  const mine = shown?.own === true && view.held === undefined;
  const its = shown === undefined || (mine && shown.behind === undefined) ? undefined : standing(view, shown, session, mine);
  const other = <AtWork view={view} shown={shown?.page} onGo={choose} />;
  const steps = <Steps steps={view.steps} held={view.held !== undefined} several={view.pages.length > 1} deck={fills} />;
  return (
    <div
      className={fills ? 'browser fills' : 'browser'}
      ref={root}
      tabIndex={-1}
      onKeyDown={(event) => handled(event.nativeEvent) && event.stopPropagation()}
    >
      {all.length === 0 ? null : (
        <Tabs>
          <Row list={row} view={view} shown={shown?.page} fresh={start} onGo={choose} onClose={close} />
          <button type="button" className="icon" data-act="new" aria-label={t('新页面')} title={`${t('新页面')} (${KEYS.new})`} onClick={() => setFresh(true)}>
            <Icon name="plus" />
          </button>
          <More list={row} count={all.length + (start ? 1 : 0)} title={t('全部页面')} open={menu !== undefined} onOpen={() => setMenu(menu === undefined ? 'pages' : undefined)} />
        </Tabs>
      )}
      {fills ? null : other}
      {start || shown === undefined ? (
        <Start view={view} onGo={go} onSites={() => setMenu('sites')} />
      ) : (
        <>
          <Bar key={shown.page} page={shown} held={view.held !== undefined} field={address} session={session} picking={picking} onPick={pickable ? () => setPicking(!picking) : undefined} onGo={go} />
          <div className={`bwork${mine ? ' own' : ''}${shown.phone === true ? ' tall' : ''}${beside === undefined ? '' : ' two'}`}>
            <Stage page={shown} view={view} session={session} own={mine} onRoom={setRoom} onOwn={own} {...(picking && pickable ? { onPicked: endPicking } : {})} />
            {beside === undefined ? null : (
              <>
                <div className="split-bar">
                  <span className="grow">{`${String(beside.page)} · ${nameOf(beside)}`}</span>
                  <button type="button" className="lk" onClick={() => (setSecond(shown.page), choose(beside.page))}>
                    {t('移到前面')}
                  </button>
                  <button type="button" className="lk" onClick={() => setSecond(undefined)}>
                    {t('关闭分屏')}
                  </button>
                </div>
                <Stage page={beside} view={view} session={session} own={mine} onOwn={own} />
              </>
            )}
            {fills || its === undefined ? null : (
              <div className="bstatus" role="status">
                {its.said}
                {its.key}
              </div>
            )}
            {view.steps.length === 0 || (fills ? !deck : mine || beside !== undefined) ? null : steps}
          </div>
          <Downloads view={view} />
        </>
      )}
      {menu === 'pages' ? (
        <Pages
          view={view}
          session={session}
          second={beside?.page}
          onGo={choose}
          onBeside={setSecond}
          onSites={() => setMenu('sites')}
          onClose={shut}
        />
      ) : menu === 'sites' ? (
        <Sites session={session} onClose={shut} {...(all.length === 0 ? {} : { onBack: () => setMenu('pages') })} />
      ) : null}
      {fills ? (
        <LineFoot
          session={id}
          onLine={showConversation}
          {...(its === undefined ? {} : its.insists ? { instead: its.said } : { rest: its.said })}
          first={
            shown === undefined || view.steps.length === 0 ? null : (
              <button type="button" className="btn quiet small" data-act="steps" aria-pressed={deck} onClick={toggleSteps}>
                {t('步骤 {n}', { n: view.steps.length })}
              </button>
            )
          }
          last={its?.key}
        >
          {other}
        </LineFoot>
      ) : null}
    </div>
  );
}

const Nothing = ({ title, more, children }: { readonly title: string; readonly more: string; readonly children?: ReactNode }) => (
  <div className="browser">
    <div className="term-none">
      <Icon name="browser" />
      <p>{title}</p>
      <small>{more}</small>
      {children}
    </div>
  </div>
);

// ---------- the row

function Row({ list, view, shown, fresh, onGo, onClose }: { readonly list: React.RefObject<HTMLDivElement | null>; readonly view: BrowserView; readonly shown: number | undefined; readonly fresh: boolean; readonly onGo: (page: number) => void; readonly onClose: (page: PageView) => void }) {
  useLayoutEffect(() => {
    list.current?.querySelector('.ttab.on')?.scrollIntoView({ block: 'nearest', inline: 'nearest' });
  }, [shown, view.pages.length, fresh]);
  const keys = (event: KeyboardEvent): void => {
    const by = event.key === 'ArrowRight' ? 1 : event.key === 'ArrowLeft' ? -1 : 0;
    if (by === 0) return;
    event.preventDefault();
    const at = view.pages.findIndex((page) => page.page === shown);
    const next = view.pages[(at + by + view.pages.length) % view.pages.length];
    if (next !== undefined) onGo(next.page);
    window.requestAnimationFrame(() => list.current?.querySelector<HTMLElement>('.ttab.on [role="tab"]')?.focus());
  };
  return (
    <div className="ttab-list" role="tablist" aria-label={t('页面')} ref={list}>
      {view.pages.map((page) => {
        const on = page.page === shown;
        const who = whoOf(page);
        const acting = view.working?.now === true && view.working.page === page.page;
        return (
          <div key={page.page} className={`ttab${on ? ' on' : ''}${acting ? ' used' : ''}`} data-page={page.page} {...middleCloses(() => onClose(page))}>
            <button type="button" role="tab" aria-selected={on} tabIndex={on || (shown === undefined && page === view.pages[0]) ? 0 : -1} title={[nameOf(page), page.url, page.from === undefined ? undefined : t('由 {n} 号页打开', { n: page.from })].filter((part) => part !== undefined).join('\n')} onClick={() => onGo(page.page)} onKeyDown={keys}>
              {acting ? <Icon name="pointer" className="acting" /> : page.icon === undefined ? null : <img src={page.icon} alt="" />}
              <span className="name">{`${String(page.page)} · ${nameOf(page)}`}</span>
              {who === undefined ? null : <span className="kind">{who}</span>}
              {page.unseen === true ? <i className="fresh" title={t('尚未查看')} /> : null}
              {on && view.pinned ? <Icon name="pin" className="pinned" /> : null}
            </button>
            <button type="button" className="x" tabIndex={-1} aria-label={t('关闭 {n} 号页', { n: page.page })} title={on ? `${t('关闭')} (${KEYS.close})` : t('关闭')} onClick={() => onClose(page)}>
              <Icon name="x" />
            </button>
          </div>
        );
      })}
      {fresh && view.pages.length > 0 ? (
        <div className="ttab on">
          <button type="button" role="tab" aria-selected tabIndex={0}>
            <span className="name">{t('新页面')}</span>
          </button>
        </div>
      ) : null}
    </div>
  );
}

/** The agent at work on another page than the one shown, or asking for one to be looked at. */
function AtWork({ view, shown, onGo }: { readonly view: BrowserView; readonly shown: number | undefined; readonly onGo: (page: number) => void }) {
  const at = view.asked ?? (view.working?.now === true ? view.working.page : undefined);
  if (at === undefined || at === shown || !view.pages.some((page) => page.page === at)) return null;
  const step = view.steps.findLast((one) => one.page === at && one.state === 'running');
  const { what, name } = step === undefined ? {} : doingOf(step);
  return <Elsewhere onGo={() => onGo(at)}>{view.asked === at ? t('Agent 请求显示 {n} 号页', { n: at }) : what === undefined ? t('Agent 正在使用 {n} 号页', { n: at }) : t('Agent 正在 {n} 号页：{what}', { n: at, what: `${what}${name ?? ''}` })}</Elsewhere>;
}

// ---------- the address

function Bar({ page, held, field, session, picking, onPick, onGo }: { readonly page: PageView; readonly held: boolean; readonly field: React.RefObject<HTMLInputElement | null>; readonly session: string; readonly picking: boolean; /** Absent: there is nothing to choose from now. */ readonly onPick: (() => void) | undefined; readonly onGo: (words: string) => Promise<void> }) {
  /** What is typed and not opened yet; it belongs to this page and is there again when it is (`key` in the window). */
  const its = `${session} ${String(page.page)}`;
  const [draft, setDraft] = useState<string | undefined>(drafts.get(its));
  const [on, setOn] = useState(false);
  const type = (words: string | undefined): void => {
    setDraft(words);
    if (words === undefined) drafts.delete(its);
    else drafts.set(its, words);
  };
  const project = useStore((state) => state.sessions[session]?.project);
  const { before, host, after } = partsOf(page.url, project);
  const web = /^https?:/.test(page.url);
  const send = (event: FormEvent): void => {
    event.preventDefault();
    const words = draft ?? page.url;
    type(undefined);
    field.current?.blur();
    void onGo(words);
  };
  // A page that is there within 150ms never turns the button into the one that stops it.
  const loading = useLate(page.state === 'loading');
  const step = (what: 'back' | 'forward' | 'reload' | 'stop'): void => void deed(session, { what, page: page.page });
  // Pressed again before the page is told of as laid out so, the key goes by its own last press.
  const [asked, setAsked] = useState<boolean | undefined>();
  const presses = useRef(0);
  const phone = asked ?? page.phone === true;
  const resize = (): void => {
    const press = (presses.current += 1);
    setAsked(!phone);
    void deed(session, { what: 'phone', page: page.page, on: !phone }).then(() => press === presses.current && setAsked(undefined));
  };
  return (
    <div className="bbar">
      <button type="button" className="icon" data-act="back" disabled={!page.back} aria-label={t('后退')} title={`${t('后退')} (${KEYS.back})`} onClick={() => step('back')}>
        <Icon name="left" />
      </button>
      <button type="button" className="icon" data-act="forward" disabled={!page.forward} aria-label={t('前进')} title={`${t('前进')} (${KEYS.forward})`} onClick={() => step('forward')}>
        <Icon name="right" />
      </button>
      <button type="button" className="icon" data-act="reload" aria-label={loading ? t('停止加载') : t('重新加载')} title={loading ? t('停止加载') : `${t('重新加载')} (${KEYS.reload})`} onClick={() => step(loading ? 'stop' : 'reload')}>
        <Icon name={loading ? 'x' : 'refresh'} />
      </button>
      <form className={`addr${on || draft !== undefined ? ' on' : ''}`} onSubmit={send}>
        {page.state === 'loading' ? <i className="dot running" /> : held ? <i className="dot waiting still" /> : null}
        <input
          ref={field}
          value={on || draft !== undefined ? (draft ?? page.url) : ''}
          aria-label={t('搜索或输入网址')}
          title={on ? undefined : page.url}
          placeholder={on ? t('搜索或输入网址') : ''}
          spellCheck={false}
          autoCapitalize="off"
          autoComplete="off"
          onFocus={(event) => {
            setOn(true);
            const box = event.currentTarget;
            window.requestAnimationFrame(() => box.select());
          }}
          onBlur={() => {
            setOn(false);
            if (draft === page.url || draft === '') type(undefined);
          }}
          onChange={(event) => type(event.target.value)}
          onKeyDown={(event) => {
            if (event.key !== 'Escape') return;
            event.stopPropagation();
            type(undefined);
            event.currentTarget.blur();
          }}
        />
        {on || draft !== undefined ? null : (
          <span className="url" aria-hidden="true">
            {before === 'https://' ? '' : before}
            <b>{host}</b>
            {after}
          </span>
        )}
      </form>
      <button type="button" className="icon" data-act="phone" aria-pressed={phone} aria-label={t('手机尺寸')} title={phone ? t('恢复默认尺寸') : t('按手机尺寸显示')} onClick={resize}>
        <Icon name="phone" />
      </button>
      <button type="button" className="icon" data-act="pick" aria-pressed={picking} disabled={onPick === undefined} aria-label={t('选取元素')} title={picking ? t('停止选取（Esc）') : t('选取页面元素，添加到输入框')} onClick={onPick}>
        <Icon name="pick" />
      </button>
      {web ? (
        <button type="button" className="icon" data-act="outside" aria-label={t('在系统浏览器中打开')} title={t('在系统浏览器中打开')} onClick={() => openOutside(page.url, project === undefined ? undefined : standIn(project)?.server)}>
          <Icon name="external" />
        </button>
      ) : null}
    </div>
  );
}
/** By the session and the number of the page: each session counts its own. */
const drafts = new Map<string, string>();

// ---------- an empty browser

function Start({ view, onGo, onSites }: { readonly view: BrowserView; readonly onGo: (words: string) => Promise<void>; readonly onSites: () => void }) {
  const { engine, recent } = pages.use((now) => now.kept);
  const field = useRef<HTMLInputElement>(null);
  const [words, setWords] = useState('');
  const [going, setGoing] = useState(false);
  const waits = useLate(going || view.starting === true);
  useEffect(() => field.current?.focus({ preventScroll: true }), []);
  const go = async (what: string): Promise<void> => {
    if (what.trim() === '' || going) return;
    setGoing(true);
    await onGo(what);
    setGoing(false);
  };
  return (
    <div className="bstart">
      <form
        className="bsearch"
        onSubmit={(event) => {
          event.preventDefault();
          void go(words);
        }}
      >
        {waits ? <i className="spin" /> : <Icon name="search" />}
        <input
          ref={field}
          value={words}
          aria-label={t('搜索或输入网址')}
          placeholder={t('搜索或输入网址')}
          spellCheck={false}
          autoCapitalize="off"
          autoComplete="off"
          onChange={(event) => setWords(event.target.value)}
          onKeyDown={(event) => {
            if (event.key !== 'Escape' || words === '') return;
            event.stopPropagation();
            setWords('');
          }}
        />
        <button type="submit" className="icon" aria-label={t('打开')} title={t('打开')} disabled={words.trim() === '' || going}>
          <Icon name="right" />
        </button>
      </form>
      <Segmented label={t('搜索引擎')} options={ENGINES.map((one) => ({ value: one.id, name: t(one.name) }))} value={engine} onChange={chooseEngine} />
      {view.problem === undefined ? null : <p className="bproblem">{t('浏览器未能启动：{why}', { why: causeOf(view.problem) })}</p>}
      {recent.length === 0 ? null : (
        <div className="brecent">
          <span className="sub">{t('最近打开')}</span>
          {recent.map((one) => (
            <button key={one.url} type="button" title={one.url} onClick={() => void go(one.url)}>
              <span>{one.title}</span>
              <small>{hostOf(one.url)}</small>
            </button>
          ))}
        </div>
      )}
      <p className="hint">
        {t('登录状态保存在本机，与系统浏览器相互独立')}
        <button type="button" className="lk" data-act="sites" onClick={onSites}>
          {t('网站数据')}
        </button>
      </p>
    </div>
  );
}

// ---------- a page

/** The last picture of the pages shown lately: one that comes back is there at once, and then as it is now. */
const lately = new Map<string, ImageBitmap>();
const LATELY = 6;
function keepPicture(key: string, picture: ImageBitmap): void {
  lately.get(key)?.close();
  lately.delete(key);
  lately.set(key, picture);
  for (const old of [...lately.keys()].slice(0, Math.max(0, lately.size - LATELY))) {
    lately.get(old)?.close();
    lately.delete(old);
  }
}
const bytesOf = (base64: string): Uint8Array<ArrayBuffer> => {
  const text = atob(base64);
  const bytes = new Uint8Array(text.length);
  for (let at = 0; at < text.length; at += 1) bytes[at] = text.charCodeAt(at);
  return bytes;
};

type Choices = NonNullable<Awaited<ReturnType<typeof input>>['choices']>;

function Stage({ page, view, session, own, onRoom, onOwn, onPicked }: { readonly page: PageView; readonly view: BrowserView; readonly session: string; readonly own: boolean; readonly onRoom?: (room: { readonly width: number; readonly height: number }) => void; readonly onOwn: (key: Own) => void; /** An element is being chosen here: called when that is over. */ readonly onPicked?: () => void }) {
  const box = useRef<HTMLDivElement>(null);
  const canvas = useRef<HTMLCanvasElement>(null);
  const field = useRef<HTMLTextAreaElement>(null);
  const [size, setSize] = useState<{ readonly width: number; readonly height: number }>({ width: 0, height: 0 });
  const [there, setThere] = useState(false);
  const [choices, setChoices] = useState<Choices | undefined>();
  const redrawn = useRef<(() => void) | undefined>(undefined);
  const key = `${session} ${String(page.page)}`;
  const at = size.width === 0 ? undefined : placed(size, page.size);

  useLayoutEffect(() => {
    const element = box.current!;
    const look = (): void => {
      const room = { width: element.clientWidth, height: element.clientHeight };
      if (room.width < 40 || room.height < 40) return;
      setSize((now) => (now.width === room.width && now.height === room.height ? now : room));
      onRoom?.(room);
    };
    const sizes = new ResizeObserver(look);
    sizes.observe(element);
    look();
    return () => sizes.disconnect();
  }, [onRoom]);

  // Drawn as each comes, past the window's own drawing; the next is let come once this one stands.
  useLayoutEffect(() => {
    const draw = (picture: ImageBitmap): void => {
      const to = canvas.current;
      if (to === null) return;
      if (to.width !== picture.width || to.height !== picture.height) {
        to.width = picture.width;
        to.height = picture.height;
      }
      to.getContext('2d', { alpha: false })?.drawImage(picture, 0, 0);
    };
    const had = lately.get(key);
    if (had !== undefined) draw(had);
    setThere(had !== undefined);
    setChoices(undefined);
    // A page that stands still sends no other.
    const lasts = drawnAgain(canvas.current!, () => {
      const last = lately.get(key);
      if (last !== undefined) draw(last);
    });
    let latest = 0;
    const ends = onPicture((picture) => {
      if (picture.session !== session || picture.page !== page.page) return false;
      void createImageBitmap(new Blob([bytesOf(picture.jpeg)], { type: 'image/jpeg' })).then(
        (bitmap) => {
          drawn(session, picture.frame);
          if (picture.frame < latest) return bitmap.close();
          latest = picture.frame;
          draw(bitmap);
          keepPicture(key, bitmap);
          setThere(true);
          redrawn.current?.();
        },
        () => drawn(session, picture.frame),
      );
      return true;
    });
    return () => (ends(), lasts());
  }, [key, session, page.page]);

  // ---------- the person's hands
  const where = (event: { readonly clientX: number; readonly clientY: number }): { x: number; y: number } => {
    const frame = canvas.current!.getBoundingClientRect();
    const share = page.size.width / Math.max(1, frame.width);
    return { x: Math.round(Math.max(0, Math.min(page.size.width - 1, (event.clientX - frame.left) * share))), y: Math.round(Math.max(0, Math.min(page.size.height - 1, (event.clientY - frame.top) * share))) };
  };
  const send = (given: Parameters<typeof input>[2]): ReturnType<typeof input> => input(session, page.page, given);
  const moving = useRef<{ x: number; y: number; buttons: number; modifiers: number } | undefined>(undefined);
  const pressed = useRef<number | undefined>(undefined);
  const move = (event: React.MouseEvent | MouseEvent): void => {
    const first = moving.current === undefined;
    moving.current = { ...where(event), buttons: event.buttons, modifiers: modifiersOf(event) };
    if (first)
      window.requestAnimationFrame(() => {
        const now = moving.current;
        moving.current = undefined;
        if (now === undefined) return;
        void send({ what: 'mouse', type: 'move', ...now, ...(pressed.current === 0 ? { button: 'left' as const } : {}) }).then(({ cursor }) => {
          if (cursor !== undefined && box.current !== null) box.current.style.cursor = cursor;
        });
      });
  };
  const BUTTONS = ['left', 'middle', 'right'] as const;
  const press = (event: React.MouseEvent): void => {
    event.preventDefault();
    if (event.button === 3 || event.button === 4) return onOwn(event.button === 3 ? 'back' : 'forward');
    if (event.button > 2) return;
    setChoices(undefined);
    const spot = where(event);
    // The field the keys go to stands where the press was: an input method puts its words beside it.
    const frame = box.current!.getBoundingClientRect();
    if (field.current !== null) {
      field.current.style.left = `${String(Math.min(frame.width - 4, Math.max(0, event.clientX - frame.left)))}px`;
      field.current.style.top = `${String(Math.min(frame.height - 20, Math.max(0, event.clientY - frame.top)))}px`;
      field.current.focus({ preventScroll: true });
    }
    const button = BUTTONS[event.button]!;
    const count = event.detail;
    pressed.current = event.button;
    void send({ what: 'mouse', type: 'down', ...spot, button, buttons: event.buttons, count, modifiers: modifiersOf(event) }).then((answer) => {
      if (answer.choices !== undefined) setChoices(answer.choices);
    });
    const drag = (moved: MouseEvent): void => {
      if (moved.target !== canvas.current) move(moved);
    };
    const up = (let_: MouseEvent): void => {
      if (let_.button !== event.button) return;
      window.removeEventListener('mouseup', up);
      window.removeEventListener('mousemove', drag);
      pressed.current = undefined;
      void send({ what: 'mouse', type: 'up', ...where(let_), button, buttons: let_.buttons, count, modifiers: modifiersOf(let_) });
    };
    window.addEventListener('mouseup', up);
    window.addEventListener('mousemove', drag);
  };
  useEffect(() => {
    const element = box.current!;
    let dx = 0;
    let dy = 0;
    let waiting = false;
    const wheel = (event: WheelEvent): void => {
      event.preventDefault();
      if (event.ctrlKey) return;
      setChoices(undefined);
      const share = page.size.width / Math.max(1, canvas.current!.getBoundingClientRect().width);
      const unit = event.deltaMode === 1 ? 16 : 1;
      dx += event.deltaX * unit * share;
      dy += event.deltaY * unit * share;
      if (waiting) return;
      waiting = true;
      const spot = where(event);
      window.requestAnimationFrame(() => {
        waiting = false;
        void send({ what: 'mouse', type: 'wheel', ...spot, dx: Math.round(dx), dy: Math.round(dy), modifiers: modifiersOf(event) });
        dx = 0;
        dy = 0;
      });
    };
    element.addEventListener('wheel', wheel, { passive: false });
    return () => element.removeEventListener('wheel', wheel);
  }, [session, page.page, page.size.width]);

  const composing = useRef(false);
  const copy = async (what: 'copy' | 'cut'): Promise<void> => {
    const { text } = await send({ what });
    if (text === undefined || text === '') return;
    copiedAnew();
    await bridge.call('browser.copy', text);
  };
  const down = (event: KeyboardEvent<HTMLTextAreaElement>): void => {
    if (composing.current || event.nativeEvent.isComposing) return;
    const mine = ownKey(event.nativeEvent, MAC);
    // The window's own keys go up to it; the clipboard's come back as what they bring.
    if (mine === 'paste') return event.stopPropagation();
    if (mine === 'copy' || mine === 'cut') {
      event.preventDefault();
      event.stopPropagation();
      void copy(mine);
      return;
    }
    if (mine !== undefined) return;
    const given = keyInput('down', event.nativeEvent, MAC);
    if (given === undefined) return;
    event.preventDefault();
    // Every other key is the page's: Escape closes what is open there, not this window.
    event.stopPropagation();
    void send(given);
  };
  const up = (event: KeyboardEvent<HTMLTextAreaElement>): void => {
    if (composing.current) return;
    const given = keyInput('up', event.nativeEvent, MAC);
    if (given !== undefined && ownKey(event.nativeEvent, MAC) === undefined) void send(given);
  };
  const words = (text: string): void => {
    if (text !== '') void send({ what: 'text', text });
    if (field.current !== null) field.current.value = '';
  };

  return (
    <div
      ref={box}
      className={`bstage${view.held === undefined ? '' : ' held'}${own ? ' own' : ''}`}
      data-page={page.page}
      style={{ '--page': `${String(page.size.width)} / ${String(page.size.height)}` } as CSSProperties}
      onMouseMove={(event) => event.target === canvas.current && move(event)}
      onContextMenu={(event) => event.preventDefault()}
    >
      <canvas ref={canvas} role="img" aria-label={t('{title} 的实时画面', { title: nameOf(page) })} className={there ? 'there' : ''} style={at === undefined ? { display: 'none' } : { left: at.left, width: at.width, height: at.height }} onMouseDown={press} />
      <textarea
        ref={field}
        aria-label={t('向 {n} 号页输入', { n: page.page })}
        autoCapitalize="off"
        autoComplete="off"
        spellCheck={false}
        // While an element is chosen, the page gets no keys either.
        disabled={onPicked !== undefined}
        onKeyDown={down}
        onKeyUp={up}
        onPaste={(event) => {
          event.preventDefault();
          const text = event.clipboardData.getData('text/plain');
          if (text !== '') void send({ what: 'paste', text });
        }}
        onCompositionStart={() => (composing.current = true)}
        onCompositionUpdate={(event) => void send({ what: 'compose', text: event.data })}
        onCompositionEnd={(event) => {
          composing.current = false;
          words(event.data);
        }}
        onInput={(event) => {
          if (!composing.current && !(event.nativeEvent as InputEvent).isComposing) words(event.currentTarget.value);
        }}
      />
      {at === undefined ? null : <AgentPointer key={key} page={page} view={view} session={session} at={at} hidden={!there || view.held !== undefined || page.state === 'failed' || onPicked !== undefined} />}
      {at === undefined || onPicked === undefined ? null : <Picking page={page} session={session} at={at} where={where} redrawn={redrawn} onEnd={onPicked} />}
      {choices === undefined || at === undefined ? null : (
        <div className="bchoices" role="listbox" style={{ left: at.left + choices.box.x * at.scale, top: Math.min(at.height - 40, (choices.box.y + choices.box.height) * at.scale), minWidth: choices.box.width * at.scale }}>
          {choices.options.map((option, index) => (
            <button
              key={index}
              type="button"
              role="option"
              aria-selected={option.chosen}
              disabled={option.off}
              onClick={() => {
                setChoices(undefined);
                void send({ what: 'option', option: index });
                field.current?.focus({ preventScroll: true });
              }}
            >
              <span>{option.text}</span>
              {option.chosen ? <Icon name="check" /> : null}
            </button>
          ))}
        </div>
      )}
      {!there && page.state !== 'failed' ? (
        <div className="bwait">
          <i className="spin" />
        </div>
      ) : null}
      <Asked page={page} session={session} />
    </div>
  );
}

/** What a page wants before it goes on, or why it is not there: over its picture. */
function Asked({ page, session }: { readonly page: PageView; readonly session: string }) {
  const { dialog } = page;
  if (dialog !== undefined) return <Dialog key={`${dialog.kind} ${dialog.message}`} page={page} session={session} />;
  if (page.signIn !== undefined) return <SignIn page={page} session={session} />;
  if (page.files !== undefined)
    return (
      <Veil title={t('此页面请求选择文件')}>
        <div className="row">
          <button type="button" className="btn quiet small" onClick={() => void deed(session, { what: 'files', page: page.page, paths: [] })}>
            {t('取消')}
          </button>
          <button type="button" className="btn primary small" onClick={() => void bridge.pickFiles().then((paths) => paths.length > 0 && deed(session, { what: 'files', page: page.page, paths: page.files?.several === true ? paths : paths.slice(0, 1) }))}>
            {t('选择文件')}
          </button>
        </div>
      </Veil>
    );
  if (page.state === 'failed')
    return (
      <Veil title={t('无法打开此页面')} whole>
        <p>{failureOf(page.error ?? '')}</p>
        <div className="row">
          <button type="button" className="btn small" onClick={() => void deed(session, { what: 'reload', page: page.page })}>
            {t('重试')}
          </button>
        </div>
      </Veil>
    );
  return null;
}
const Veil = ({ title, whole = false, children }: { readonly title: string; readonly whole?: boolean; readonly children: ReactNode }) => (
  <div className={`tveil${whole ? ' whole' : ''}`}>
    <div className="tconfirm" role="alertdialog" aria-label={title}>
      <strong>{title}</strong>
      {children}
    </div>
  </div>
);

function Dialog({ page, session }: { readonly page: PageView; readonly session: string }) {
  const dialog = page.dialog!;
  const [text, setText] = useState(dialog.value ?? '');
  const answer = (accept: boolean): void => void deed(session, { what: 'answer', page: page.page, accept, ...(dialog.kind === 'prompt' && accept ? { text } : {}) });
  const leaving = dialog.kind === 'beforeunload';
  return (
    <Veil title={leaving ? t('离开此页面？') : t('{host} 的消息', { host: hostOf(page.url) })}>
      <p>{leaving ? t('未保存的更改将丢失') : dialog.message}</p>
      <form
        onSubmit={(event) => {
          event.preventDefault();
          answer(true);
        }}
      >
        {dialog.kind === 'prompt' ? <input className="bfield" autoFocus value={text} aria-label={dialog.message} onChange={(event) => setText(event.target.value)} /> : null}
        <div className="row">
          {dialog.kind === 'alert' ? null : (
            <button type="button" className="btn quiet small" onClick={() => answer(false)}>
              {leaving ? t('留在此页') : t('取消')}
            </button>
          )}
          <button type="submit" className="btn primary small" autoFocus={dialog.kind !== 'prompt'}>
            {leaving ? t('离开') : t('确定')}
          </button>
        </div>
      </form>
    </Veil>
  );
}

function SignIn({ page, session }: { readonly page: PageView; readonly session: string }) {
  const [user, setUser] = useState('');
  const [password, setPassword] = useState('');
  return (
    <Veil title={t('登录 {host}', { host: hostOf(page.signIn!) })} whole>
      <form
        onSubmit={(event) => {
          event.preventDefault();
          void deed(session, { what: 'sign-in', page: page.page, user, password });
          setPassword('');
        }}
      >
        <input className="bfield" autoFocus autoComplete="off" value={user} placeholder={t('用户名')} aria-label={t('用户名')} onChange={(event) => setUser(event.target.value)} />
        <input className="bfield" type="password" autoComplete="off" value={password} placeholder={t('密码')} aria-label={t('密码')} onChange={(event) => setPassword(event.target.value)} />
        <p className="hint">{t('用户名和密码不会提供给模型，也不会写入记录')}</p>
        <div className="row">
          <button type="submit" className="btn primary small" disabled={user === ''}>
            {t('登录')}
          </button>
        </div>
      </form>
    </Veil>
  );
}

// ---------- what the agent does there

/** Who has the pages, in words, and the key that hands them over; `insists`: the person has something to do. On a page of the person's own (`mine`): only that it is behind its files. */
function standing(view: BrowserView, page: PageView, session: string, mine: boolean): { readonly said: ReactNode; readonly key: ReactNode; readonly insists: boolean } {
  if (view.held !== undefined)
    return {
      insists: true,
      said: (
        <span className="bsaid">
          <span className="held-word">{t('已暂停 Agent 的操作')}</span>
          <span className="time">{page.proof === true ? t('完成人工验证后交还') : view.held.waiting ? t('Agent 正在等待交还') : t('手动操作中，{time} 起', { time: clockFull(view.held.since) })}</span>
        </span>
      ),
      key: (
        <button type="button" className="btn primary small" data-act="give-back" onClick={() => void deed(session, { what: 'give-back' })}>
          {t('交还')}
        </button>
      ),
    };
  const step = view.steps.findLast((one) => one.page === page.page && one.state === 'running');
  const doing = step === undefined ? undefined : doingOf(step);
  return {
    insists: page.proof === true,
    said: (
      <span className="bsaid">
        {page.proof === true ? (
          <span className="held-word">{t('网页要求人工验证，需接手完成')}</span>
        ) : doing === undefined ? (
          <span className="time">{page.behind === 'entered' ? t('文件已更改；页面中有未保存的内容，未重新加载') : page.behind === 'gone' ? t('文件已不存在，显示的是此前的内容') : t('点击画面或「接手」后转为手动操作，Agent 暂停')}</span>
        ) : (
          <span title={doing.ref}>{`${view.pages.length > 1 ? `${t('{n} 号页', { n: page.page })} · ` : ''}${t('正在{what}', { what: `${doing.what}${doing.name ?? ''}` })}`}</span>
        )}
      </span>
    ),
    key: mine ? null : (
      <button type="button" className="btn primary small" data-act="take" onClick={() => void deed(session, { what: 'take' })}>
        {t('接手')}
      </button>
    ),
  };
}

const DOTS: Readonly<Record<StepView['state'], string>> = { running: 'running', done: 'ok', failed: 'bad' };
function Steps({ steps, held, several, deck }: { readonly steps: readonly StepView[]; readonly held: boolean; readonly several: boolean; /** Over the picture. */ readonly deck: boolean }) {
  const list = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    if (list.current !== null) list.current.scrollTop = list.current.scrollHeight;
  }, [steps.length]);
  const how = (step: StepView): string => (step.state === 'done' ? t('已完成') : step.state === 'failed' ? t('未完成') : step.what === 'held' ? t('进行中 · Agent 的操作已暂停') : t('运行中'));
  /** Where the page went from the address it was at: its way in alone while the site stays the same. */
  const went = (to: string, before: string | undefined): string => (before !== undefined && hostOf(before) === hostOf(to) ? partsOf(to).after || '/' : hostOf(to) + partsOf(to).after);
  return (
    <div className={deck ? 'bsteps deck' : 'bsteps'}>
      <span className="sub">{t('步骤')}</span>
      <div className="roll" ref={list}>
        <ol className="list">
          {steps.map((step, at) => {
            const { what, name, ref } = doingOf(step);
            const before = steps.slice(0, at).findLast((one) => one.page === step.page && (one.to !== undefined || one.what === 'open'));
            const facts = [how(step), step.ms === undefined ? undefined : t('{n} 秒', { n: (step.ms / 1000).toFixed(1) }), step.member, step.to === undefined || step.what === 'open' ? undefined : t('跳转至 {where}', { where: went(step.to, before?.to ?? before?.name) }), step.state === 'failed' ? failureOf(step.why ?? '') : undefined];
            return (
              <li key={step.id}>
                <span className="slot">
                  <i className={`dot ${step.what === 'held' && step.state === 'running' ? 'waiting still' : DOTS[step.state]}`} />
                </span>
                <span className="grow">
                  <span title={ref}>
                    {what}
                    {name === undefined ? null : step.what === 'open' ? <code className="c">{name.trim()}</code> : name}
                  </span>
                  <span className="why">{[several && step.page !== undefined ? t('{n} 号页', { n: step.page }) : undefined, ...facts].filter((fact) => fact !== undefined && fact !== '').join(' · ')}</span>
                </span>
                <span className="time">{clockFull(step.at)}</span>
              </li>
            );
          })}
        </ol>
        <p className="hint">{held ? t('交还后，Agent 先读取当前页面再继续') : t('登录状态只保存在本机；从网页读取的内容会标明来源')}</p>
      </div>
    </div>
  );
}

/** Files whose line was closed; it does not come back with the window. */
const seen = new Set<string>();
function Downloads({ view }: { readonly view: BrowserView }) {
  const [, again] = useReducer((times: number) => times + 1, 0);
  const file = view.downloads.at(-1);
  const its = file === undefined ? '' : (file.path ?? file.name);
  if (file === undefined || seen.has(its)) return null;
  const share = file.total > 0 ? Math.round((file.received / file.total) * 100) : undefined;
  return (
    <div className="bdown" role="status">
      <Icon name="download" />
      <span className="grow">{file.name}</span>
      {file.state === 'running' ? <small>{share === undefined ? t('正在下载') : t('正在下载 {n}%', { n: share })}</small> : file.state === 'failed' ? <small className="bad">{t('下载未完成')}</small> : null}
      {file.path === undefined ? null : (
        <button type="button" className="link" onClick={() => void showPlace(file.path!)}>
          {t('在文件夹中显示')}
        </button>
      )}
      <button type="button" className="icon" aria-label={t('关闭')} title={t('关闭')} onClick={() => (seen.add(its), again())}>
        <Icon name="x" />
      </button>
    </div>
  );
}

// ---------- every page, as a list

function Pages({ view, session, second, onGo, onBeside, onSites, onClose }: { readonly view: BrowserView; readonly session: string; readonly second: number | undefined; readonly onGo: (page: number) => void; readonly onBeside: (page: number | undefined) => void; readonly onSites: () => void; readonly onClose: () => void }) {
  const menu = useRef<HTMLDivElement>(null);
  useEffect(() => {
    menu.current?.querySelector<HTMLElement>('.pg.on, .pg')?.focus();
    const away = (event: MouseEvent): void => {
      if ((event.target as HTMLElement).closest('.pages-pop, [data-act="more"]') === null) onClose();
    };
    window.addEventListener('mousedown', away);
    return () => window.removeEventListener('mousedown', away);
  }, [onClose]);
  const keys = (event: KeyboardEvent): void => {
    const by = event.key === 'ArrowDown' ? 1 : event.key === 'ArrowUp' ? -1 : 0;
    if (by === 0) return;
    event.preventDefault();
    const items = [...(menu.current?.querySelectorAll<HTMLElement>('.pg') ?? [])];
    items[(items.indexOf(document.activeElement as HTMLElement) + by + items.length) % items.length]?.focus();
  };
  const theirs = view.pages.filter((page) => page.by !== 'person').length;
  // A page stands under the one it was opened from.
  const under = (from: number | undefined): readonly PageView[] => view.pages.filter((page) => (view.pages.some((one) => one.page === page.from) ? page.from : undefined) === from);
  const line = (page: PageView, deep: number): ReactNode => {
    const now = view.working?.now === true && view.working.page === page.page;
    const { host, after } = partsOf(page.url);
    return (
      <Fragment key={page.page}>
        <div className="pg-line">
          <button type="button" role="menuitemradio" aria-checked={page.page === view.front} className={`pg${page.page === view.front ? ' on' : ''}`} style={deep === 0 ? undefined : { paddingLeft: 8 + 22 * Math.min(3, deep) }} onClick={() => (onClose(), onGo(page.page))}>
            <span className="no">{page.page}</span>
            <span className="t">
              <span>{nameOf(page)}</span>
              <small>{[page.from === undefined ? `${host}${after}` : t('由 {n} 号页打开', { n: page.from }), whoOf(page) ?? t('手动打开')].join(' · ')}</small>
            </span>
            <span className="r">{now ? <span className="now">{t('正在操作')}</span> : page.unseen === true ? <><i className="fresh" />{t('新|page')}</> : Date.now() - Date.parse(page.used) < 60_000 ? t('刚刚') : t('{time}前', { time: ago(page.used) })}</span>
          </button>
          {page.page === view.front ? null : (
            <button type="button" className="icon" data-act="beside" aria-pressed={second === page.page} aria-label={t('分屏显示')} title={t('分屏显示')} onClick={() => (onBeside(second === page.page ? undefined : page.page), onClose())}>
              <Icon name="sides" />
            </button>
          )}
        </div>
        {under(page.page).map((child) => line(child, deep + 1))}
      </Fragment>
    );
  };
  return (
    <div className="pages-pop" role="menu" aria-label={t('全部页面')} ref={menu} onKeyDown={keys}>
      <div className="ph">{theirs === 0 ? t('{n} 个页面', { n: view.pages.length }) : t('{n} 个页面 · Agent 打开 {m} 个', { n: view.pages.length, m: theirs })}</div>
      {under(undefined).map((page) => line(page, 0))}
      {view.gone.map((page) => (
        <div key={page.page} className="pg gone">
          <span className="no">{page.page}</span>
          <span className="t">
            <span>{page.what}</span>
            <small>{t('无法打开（{why}）· 已关闭', { why: failureOf(page.why) })}</small>
          </span>
        </div>
      ))}
      <div className="pf">
        <button type="button" className="btn quiet small" data-act="sites" onClick={onSites}>
          {t('网站数据')}
        </button>
        <span className="grow" />
        {theirs === 0 ? null : (
          <button type="button" className="btn quiet small" onClick={() => (onClose(), void deed(session, { what: 'close-agents' }))}>
            {t('关闭 Agent 打开的页面')}
          </button>
        )}
      </div>
    </div>
  );
}
