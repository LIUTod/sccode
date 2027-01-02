/**
 * The terminals of the project in the small window: the person's and the agent's in one row,
 * each with its number, whose it is, how it stands and whether there is something new in it; one screen under them, or
 * two. Which one is in front is the service's to say (`session/front.ts`). Typing in one of the agent's takes it over;
 * the button over the screen gives it back.
 */

import { standIn } from '@sccode/session/standinpath';
import { useCallback, useEffect, useLayoutEffect, useMemo, useReducer, useRef, useState, type KeyboardEvent, type ReactNode, type RefObject } from 'react';

import { bridge } from '../bridge.ts';
import { onDark } from '../dress.ts';
import { LineFoot, showInput, Tabs, useFills } from '../enlarged.tsx';
import { engine } from '../engines.ts';
import type { TerminalEngine } from '../engines/terminal.ts';
import { PathName } from '../filechange.tsx';
import { Confirm } from '../floating.tsx';
import { followLink } from '../following.ts';
import { hand } from '../handed.ts';
import { t } from '../i18n.ts';
import { Icon } from '../icons.tsx';
import { usePrefs } from '../prefs.ts';
import { focusInput } from '../inputs.ts';
import { showConversation } from '../panels.tsx';
import { getState, useStore } from '../store.ts';
import { Elsewhere, Follow, middleCloses, More } from '../tabbed.tsx';
import { selectedLines } from '../termkeys.ts';
import { follow, FONT, FONTS, forget, keep, lookedAt, terminals, terms, type TerminalView } from '../terminals.ts';
import { newsOf, quietFor } from '../termnews.ts';
import { TermView, type Selected, type ViewSetup } from '../termview.ts';

const MAC = bridge.platform === 'darwin';
const NONE: readonly TerminalView[] = [];
/** The keys the window keeps, as this system writes them. */
const KEYS = MAC ? { find: '⌘F', clear: '⌘K', new: '⌘T', close: '⌘W', copy: '⌘C', paste: '⌘V' } : { find: 'Ctrl+Shift+F', clear: 'Ctrl+Shift+K', new: 'Ctrl+Shift+T', close: 'Ctrl+Shift+W', copy: 'Ctrl+Shift+C', paste: 'Ctrl+Shift+V' };

/** Whose it is, seen from this session: the person's, its agent's, or that of another session's agent. */
type Whose = 'person' | 'agent' | 'other';
const whoseOf = (one: TerminalView, session: string): Whose => (one.by === 'person' ? 'person' : one.session === session ? 'agent' : 'other');
/** Where it stands: on a server with its name before the folder there, which the shell may not have told yet. */
const standsAt = ({ on, cwd }: TerminalView): string => (on === undefined ? cwd : cwd === '~' ? on : `${on}:${cwd}`);
const labelOf = (one: TerminalView): string => `${String(one.n)} · ${one.name}`;

/** Sessions whose window opened a terminal by itself, there being none: once, so closing the last one is not undone. */
const begun = new Set<string>();

/** In its head: whether the one in front follows the agent. Said once the agent has one here, or one is kept. */
export function TerminalFollow({ session }: { readonly session: string }) {
  const all = terms.use((now) => now.all);
  const front = terms.use((now) => now.fronts[session]);
  const shown = all.find((one) => one.id === front?.front);
  if (shown === undefined || front === undefined || (!front.pinned && !all.some((one) => one.project === shown.project && one.by === 'agent' && one.session === session))) return null;
  return <Follow pinned={front.pinned} kept={t('固定在 {n} 号终端', { n: shown.n })} onPin={(on) => terminals.pin(session, on)} />;
}

export function TerminalWindow({ session, project }: { readonly session: string; readonly project: string }) {
  const all = terms.use((now) => now.all);
  const front = terms.use((now) => now.fronts[session]);
  const connected = useStore((state) => state.connected && !state.hostDown);
  /** The project as the terminals name it; undefined until they have been asked for. */
  const [named, setNamed] = useState<string | undefined>();
  const [layer, setLayer] = useState<'menu' | 'find' | undefined>();
  /** Where the menu opens: at the pointer; without, under its button. */
  const [menuAt, setMenuAt] = useState<{ readonly x: number; readonly y: number } | undefined>();
  const [second, setSecond] = useState<string | undefined>();
  const [link, setLink] = useState(false);
  const [asking, setAsking] = useState<TerminalView | undefined>();
  const [renaming, setRenaming] = useState<string | undefined>();
  const root = useRef<HTMLDivElement>(null);
  const row = useRef<HTMLDivElement>(null);
  const fills = useFills();
  const view = useRef<TermView | undefined>(undefined);
  const secondView = useRef<TermView | undefined>(undefined);
  const here = useMemo(() => (named === undefined ? NONE : all.filter((one) => one.project === named)), [all, named]);
  const shown = here.find((one) => one.id === front?.front) ?? here.at(-1);
  const beside = second === shown?.id ? undefined : here.find((one) => one.id === second);
  const elsewhere = front?.elsewhere === beside?.id ? undefined : here.find((one) => one.id === front?.elsewhere);
  useEffect(() => {
    const seen = [shown?.id, beside?.id].filter((id) => id !== undefined);
    seen.forEach(lookedAt);
    return () => seen.forEach(lookedAt);
  }, [shown?.id, beside?.id]);

  /** The person's own gets the cursor; one of the agent's only when they go into it themselves. */
  const focusSoon = useRef(false);
  const into = useRef(false);
  const go = useCallback(
    (one: TerminalView, inside = one.by === 'person'): void => {
      into.current = inside;
      if (inside) focusSoon.current = true;
      terminals.pick(session, one.id);
    },
    [session],
  );
  const open = useCallback(async (): Promise<void> => {
    const size = view.current?.room();
    const one = await terminals.open(session, project, size);
    if (one !== undefined) focusSoon.current = true;
  }, [session, project]);

  useEffect(() => {
    if (!connected) return;
    let live = true;
    // Opened by its button: the cursor goes in with it. A session coming to the front keeps it in the input.
    const wanted = document.activeElement?.closest('[data-tool="terminal"]') != null;
    void terminals.enter(session, project).then((found) => {
      if (!live || found === undefined) return;
      setNamed(found.project);
      if (found.any) {
        const first = terms.get().all.find((one) => one.id === terms.get().fronts[session]?.front);
        if (wanted && first?.by === 'person') focusSoon.current = true;
      } else if (wanted && !begun.has(session) && endedHere(session, found.project).length === 0) {
        begun.add(session);
        void open();
      }
    });
    return () => {
      live = false;
    };
  }, [connected, session, project, open]);

  useEffect(() => {
    if (!focusSoon.current || shown === undefined || view.current === undefined) return;
    focusSoon.current = false;
    view.current.focus();
  });

  const close = (one: TerminalView): void => {
    setLayer(undefined);
    if (one.busy && one.exited === undefined) setAsking(one);
    else terminals.close(one.id);
  };
  const step = (by: number): void => {
    const at = here.findIndex((one) => one.id === shown?.id);
    const next = here[(at + by + here.length) % here.length];
    if (next !== undefined) go(next, false);
  };

  /** Back to the words: what was over the terminal is gone, and the keys go to it again. */
  const back = (): void => {
    setLayer(undefined);
    setAsking(undefined);
    setRenaming(undefined);
    if (shown !== undefined) view.current?.focus();
  };
  const escape = (event: KeyboardEvent): void => {
    if (event.key !== 'Escape' || (layer === undefined && asking === undefined && renaming === undefined)) return;
    // Escape closes what is open here, not the small window around it.
    event.stopPropagation();
    back();
  };

  /** The second one takes the first's place, and the first its. */
  const swap = (): void => {
    if (shown === undefined || beside === undefined) return;
    setSecond(shown.id);
    go(beside);
  };
  const menu = (at?: { readonly x: number; readonly y: number }): void => {
    setMenuAt(at);
    setLayer('menu');
  };

  /** Out of the screen: to the input, or to the tab where the input is out of sight. */
  const leave = (): void => (fills ? row.current?.querySelector<HTMLElement>('.ttab.on [role="tab"]')?.focus() : focusInput());
  const key: ViewSetup['key'] = (pressed) => {
    if (pressed === 'leave') return leave();
    if (typeof pressed === 'object') {
      const one = here[pressed.tab - 1];
      if (one !== undefined) go(one, true);
      return;
    }
    if (shown === undefined) return;
    const at = FONTS.reduce((best, size, index) => (Math.abs(size - terms.get().kept.size) < Math.abs(FONTS[best]! - terms.get().kept.size) ? index : best), 0);
    if (pressed === 'find') setLayer('find');
    else if (pressed === 'clear') terminals.clear(shown.id);
    else if (pressed === 'new') void open();
    else if (pressed === 'close') close(shown);
    else if (pressed === 'size') keep({ size: FONT });
    else if (pressed === 'bigger') keep({ size: FONTS[Math.min(FONTS.length - 1, at + 1)]! });
    else if (pressed === 'smaller') keep({ size: FONTS[Math.max(0, at - 1)]! });
  };

  /** The same keys in the second one are about it. */
  const besideKey: ViewSetup['key'] = (pressed) => {
    if (beside === undefined) return;
    if (pressed === 'clear') terminals.clear(beside.id);
    else if (pressed === 'close') close(beside);
    else if (pressed === 'find') {
      swap();
      setLayer('find');
    } else key(pressed);
  };

  const nothing = named !== undefined && here.length === 0;
  const again = async (gone: TerminalView): Promise<void> => {
    const one = await terminals.open(session, project, view.current?.room(), gone);
    if (one === undefined) return;
    forget([gone]);
    focusSoon.current = true;
  };
  const ended = <Ended session={session} project={named} onAgain={(one) => void again(one)} />;
  const facts = shown === undefined ? null : <Facts one={shown} session={session} />;
  const foot = <Foot one={shown} link={link} />;
  const other =
    elsewhere === undefined ? undefined : (
      <Elsewhere onGo={() => go(elsewhere, false)}>{elsewhere.using === 'typing' ? t('Agent 正在 {n} 号终端输入', { n: elsewhere.n }) : t('Agent 正在使用 {n} 号终端', { n: elsewhere.n })}</Elsewhere>
    );
  return (
    <div className={fills ? 'terminal term-ink fills' : 'terminal term-ink'} ref={root} onKeyDown={escape}>
      {nothing ? (
        <>
          {ended}
          <div className="term-none">
            <Icon name="terminal" />
            <p>{t('没有打开的终端')}</p>
            <small>{t('在项目文件夹中运行；切换会话或关闭窗口后继续保留')}</small>
            <button type="button" className="btn primary small" onClick={() => void open()}>
              {t('打开终端')}
            </button>
          </div>
        </>
      ) : (
        <>
          <Tabs>
            <Row list={row} terminals={here} session={session} shown={shown?.id} beside={beside?.id} pinned={front?.pinned === true} renaming={renaming} onGo={go} onStep={step} onClose={close} onRename={setRenaming} onNamed={back} />
            <button type="button" className="icon" data-act="new" aria-label={t('新终端')} title={`${t('新终端')} (${KEYS.new})`} onClick={() => void open()}>
              <Icon name="plus" />
            </button>
            <More list={row} count={here.length} title={t('更多')} open={layer === 'menu'} onOpen={() => (layer === 'menu' ? setLayer(undefined) : menu())} />
          </Tabs>
          {ended}
          {fills ? null : other}
          {fills ? null : facts}
          <div className={`tscreens${beside === undefined ? '' : ' two'}`}>
            <Screen
              one={shown}
              session={session}
              view={view}
              finding={layer === 'find'}
              onKey={key}
              onDone={back}
              onMenu={menu}
              onLink={setLink}
              onLeave={leave}
              into={into}
              covered={layer === 'menu' || asking !== undefined}
            />
            {beside === undefined ? null : (
              <>
                <div className="split-bar">
                  <Dot one={beside} />
                  <span className="grow">{labelOf(beside)}</span>
                  <button type="button" className="lk" onClick={swap}>
                    {t('移到前面')}
                  </button>
                  <button type="button" className="lk" onClick={() => setSecond(undefined)}>
                    {t('关闭分屏')}
                  </button>
                </div>
                <Screen beside one={beside} session={session} view={secondView} finding={false} onKey={besideKey} onDone={back} onMenu={menu} onLink={setLink} onLeave={leave} into={into} covered={layer === 'menu'} />
              </>
            )}
          </div>
          {fills ? null : foot}
          {layer === 'menu' && shown !== undefined ? (
            <Menu
              one={shown}
              at={menuAt}
              row={row}
              fills={fills}
              terminals={here}
              session={session}
              pinned={front?.pinned === true}
              second={beside?.id}
              view={view.current}
              onKey={key}
              onGo={go}
              onBeside={setSecond}
              onRename={() => (setLayer(undefined), setRenaming(shown.id))}
              onClose={() => setLayer(undefined)}
              onCloseTerminal={() => close(shown)}
            />
          ) : null}
          {asking === undefined ? null : (
            <Confirm
              at={row.current?.querySelector(`.ttab[data-n="${String(asking.n)}"]`) ?? root.current!}
              title={t('关闭 {n} 号终端？', { n: asking.n })}
              text={`${t('前台程序 {program} 仍在运行，关闭终端将结束该程序。', { program: asking.name })}${asking.by === 'agent' ? t('由 Agent 打开的终端，会话关闭时也会结束。') : ''}`}
              yes={t('关闭终端')}
              onYes={() => terminals.close(asking.id)}
              onClose={back}
            />
          )}
        </>
      )}
      {fills ? (
        <LineFoot session={session} onLine={showConversation}>
          {other ?? (
            <>
              {facts}
              {nothing ? null : foot}
            </>
          )}
        </LineFoot>
      ) : null}
    </div>
  );
}

// ---------- those that ended with the service

const NO_ENDED: readonly TerminalView[] = [];
/** The person's of the project, and this session's agent's. */
const endedHere = (session: string, project: string | undefined): readonly TerminalView[] => {
  const all = terms.get().ended.filter((one) => one.project === project && (one.by === 'person' || one.session === session));
  return all.length === 0 ? NO_ENDED : all;
};

function Ended({ session, project, onAgain }: { readonly session: string; readonly project: string | undefined; readonly onAgain: (one: TerminalView) => void }) {
  terms.use((now) => now.ended);
  const all = endedHere(session, project);
  if (all.length === 0) return null;
  return (
    <section className="tended" aria-label={t('已结束的终端')}>
      <header>
        <span className="grow">{t('sccode 已停止，{n} 个终端已结束', { n: all.length })}</span>
        <button type="button" className="icon" aria-label={t('关闭')} title={t('关闭')} onClick={() => forget(all)}>
          <Icon name="x" />
        </button>
      </header>
      <ul>
        {all.map((one) => (
          <li key={`${one.id} ${one.opened}`} title={standsAt(one)}>
            <span className="name">{one.name}</span>
            <PathName path={standsAt(one)} />
            <button type="button" className="lk" title={t('在 {path} 重新打开', { path: standsAt(one) })} onClick={() => onAgain(one)}>
              {t('重新打开')}
            </button>
          </li>
        ))}
      </ul>
    </section>
  );
}

// ---------- the row

function Dot({ one }: { readonly one: TerminalView }) {
  if (one.exited !== undefined) return <i className={`dot ${one.exited.code === 0 ? 'ok' : 'bad'}`} />;
  return <i className={`dot ${one.busy ? 'running' : 'idle'}`} />;
}

/** Something in it the person has not seen: blue for one the agent has just opened, grey for what one printed since. */
function News({ one }: { readonly one: TerminalView }) {
  const looked = terms.use((now) => now.looked[one.id]);
  const news = newsOf(one, looked, performance.timeOrigin);
  return news === undefined ? null : <i className={news === 'itself' ? 'fresh' : 'fresh printed'} title={news === 'itself' ? t('尚未查看') : t('有新输出')} />;
}

const stateOf = (one: TerminalView): string => (one.exited !== undefined ? t('已退出（退出码 {code}）', { code: one.exited.code }) : one.busy ? t('正在运行 {program}', { program: one.name }) : t('空闲'));

/** Which session a terminal of an agent's belongs to, by its title. */
const titleOf = (id: string | undefined): string => {
  const title = getState().summaries.find((one) => one.id === id)?.title ?? '';
  return title === '' ? t('会话') : title;
};

function Row(props: {
  readonly list: React.RefObject<HTMLDivElement | null>;
  readonly terminals: readonly TerminalView[];
  readonly session: string;
  readonly shown: string | undefined;
  readonly beside: string | undefined;
  readonly pinned: boolean;
  readonly renaming: string | undefined;
  readonly onGo: (one: TerminalView, into?: boolean) => void;
  readonly onStep: (by: number) => void;
  readonly onClose: (one: TerminalView) => void;
  readonly onRename: (id: string) => void;
  readonly onNamed: () => void;
}) {
  const { shown, session } = props;
  const { list } = props;
  useLayoutEffect(() => {
    list.current?.querySelector('.ttab.on')?.scrollIntoView({ block: 'nearest', inline: 'nearest' });
  }, [shown, props.terminals.length]);
  const keys = (event: KeyboardEvent): void => {
    const by = event.key === 'ArrowRight' ? 1 : event.key === 'ArrowLeft' ? -1 : 0;
    if (by === 0) return;
    event.preventDefault();
    props.onStep(by);
    window.requestAnimationFrame(() => list.current?.querySelector<HTMLElement>('.ttab.on [role="tab"]')?.focus());
  };
  return (
    <div className="ttab-list" role="tablist" aria-label={t('终端')} ref={list}>
      {props.terminals.map((one) => {
        const whose = whoseOf(one, session);
        const on = one.id === shown;
        if (props.renaming === one.id) return <Rename key={one.id} one={one} onDone={props.onNamed} />;
        return (
          <div key={one.id} className={`ttab${on ? ' on' : ''}${one.using === undefined ? '' : ' used'}${whose === 'other' ? ' other' : ''}`} data-n={one.n} {...middleCloses(() => props.onClose(one))}>
            <button
              type="button"
              role="tab"
              aria-selected={on}
              tabIndex={on ? 0 : -1}
              title={[whose === 'person' ? undefined : t('由会话「{title}」打开', { title: titleOf(one.session) }), stateOf(one), standsAt(one)].filter((part) => part !== undefined).join('\n')}
              onClick={() => props.onGo(one)}
              onDoubleClick={() => props.onRename(one.id)}
              onKeyDown={keys}
            >
              {one.using === undefined ? <Dot one={one} /> : <Icon name="pointer" className="acting" />}
              <span className="name">{labelOf(one)}</span>
              {whose === 'person' ? null : <span className={`kind${one.taken ? ' taken' : ''}`}>{one.taken ? t('已接手') : whose === 'agent' ? 'Agent' : t('其他会话')}</span>}
              {on || one.id === props.beside ? null : <News one={one} />}
              {on && props.pinned ? <Icon name="pin" className="pinned" /> : null}
            </button>
            <button type="button" className="x" tabIndex={-1} aria-label={t('关闭 {n} 号终端', { n: one.n })} title={on ? `${t('关闭')} (${KEYS.close})` : t('关闭')} onClick={() => props.onClose(one)}>
              <Icon name="x" />
            </button>
          </div>
        );
      })}
    </div>
  );
}

function Rename({ one, onDone }: { readonly one: TerminalView; readonly onDone: () => void }) {
  const field = useRef<HTMLInputElement>(null);
  useEffect(() => field.current?.select(), []);
  return (
    <input
      ref={field}
      className="ttab-name"
      aria-label={t('{n} 号终端的名称', { n: one.n })}
      defaultValue={one.name}
      maxLength={80}
      autoFocus
      onBlur={onDone}
      onKeyDown={(event) => {
        if (event.key !== 'Enter' || event.nativeEvent.isComposing) return;
        terminals.rename(one.id, event.currentTarget.value);
        onDone();
      }}
    />
  );
}

// ---------- what is known of the one in front

function Facts({ one, session }: { readonly one: TerminalView; readonly session: string }) {
  const whose = whoseOf(one, session);
  const facts: { readonly text: ReactNode; readonly title?: string | undefined; /** Gives way when there is no room for all. */ readonly long?: true }[] = [];
  if (whose === 'person') facts.push({ text: t('手动打开') });
  if (whose === 'other') facts.push({ text: t('来自「{title}」', { title: titleOf(one.session) }), long: true });
  facts.push(one.on !== undefined ? { text: t('在 {name} 上', { name: one.on }) } : one.confined ? { text: t('在沙箱中') } : { text: t('不在沙箱中') });
  if (one.exited !== undefined) facts.push({ text: t('已退出（退出码 {code}）', { code: one.exited.code }) });
  else if (whose === 'person') facts.push({ text: t('Agent 可读，不可输入') });
  else if (one.taken) facts.push({ text: t('Agent 的输入已暂停') });
  else if (one.busy) {
    facts.push({ text: t('正在运行 {program}', { program: one.name }), title: one.title, long: true });
    if (one.using !== 'typing') facts.push({ text: <Quiet key={one.printed} since={one.printed ?? one.opened} /> });
  }
  const using = one.using === undefined ? undefined : one.using === 'typing' ? t('Agent 正在输入') : one.using === 'waiting' ? t('Agent 正在等待') : t('Agent 正在读取画面');
  return (
    <div className="tfacts">
      {facts.map((fact, at) => (
        <span key={at} className={fact.long === true ? 'fact long' : 'fact'} title={fact.title ?? (typeof fact.text === 'string' ? fact.text : undefined)}>
          {fact.text}
        </span>
      ))}
      {using === undefined ? null : (
        <span className="reading" role="status">
          <i className="dot" />
          {using}
        </span>
      )}
    </div>
  );
}

/** How long the program in front has printed nothing: at work, waiting for an answer, or stuck. */
function Quiet({ since }: { readonly since: string }) {
  const [, again] = useReducer((times: number) => times + 1, 0);
  const quiet = quietFor(Date.now() - Date.parse(since));
  useEffect(() => {
    const timer = setTimeout(again, quiet.next + 5);
    return () => clearTimeout(timer);
  });
  if (!('n' in quiet)) return null;
  return quiet.unit === 'seconds' ? t('{n} 秒无变化', quiet) : quiet.unit === 'minutes' ? t('{n} 分钟无变化', quiet) : t('{n} 小时无变化', quiet);
}

/** The line under the screens: what a press or a key does there. */
function Foot({ one, link }: { readonly one: TerminalView | undefined; readonly link: boolean }) {
  const theirs = one !== undefined && one.exited === undefined && one.by === 'agent';
  return (
    <div className="tfoot">
      {link ? (
        <span>{t('按住 {key} 点击可打开链接', { key: MAC ? '⌘' : 'Ctrl' })}</span>
      ) : (
        <>
          {theirs ? <span>{one.taken ? t('Agent 仍可读取画面；交还后可继续输入') : t('在此输入即接手，Agent 的输入暂停，直到交还')}</span> : null}
          <span className="hand">{t('选中文字可加到对话')}</span>
        </>
      )}
    </div>
  );
}

// ---------- the screen

/** The words selected, handed to the input as a file named by where they are from. */
function handOn(one: TerminalView, view: TermView | undefined, fills: boolean): void {
  const chosen = view === undefined ? undefined : selectedLines(view.term.getSelection());
  if (view === undefined || chosen === undefined) return;
  hand(`${t('终端 {n} · {name} · {lines} 行', { n: one.n, name: one.name, lines: chosen.lines })}.txt`, `${chosen.text}\n`);
  view.term.clearSelection();
  // Seen where it went, also where the input is out of sight.
  if (fills) showInput();
}

function Screen({ one, session, view, beside = false, finding, covered, onKey, onDone, onMenu, onLink, onLeave, into }: {
  readonly one: TerminalView | undefined;
  readonly session: string;
  readonly view: { current: TermView | undefined };
  /** The second of two. */
  readonly beside?: boolean;
  readonly finding: boolean;
  /** The menu or a question is open: what is selected is not acted on beside it. */
  readonly covered: boolean;
  readonly onKey: ViewSetup['key'];
  readonly onDone: () => void;
  readonly onMenu: (at: { readonly x: number; readonly y: number }) => void;
  readonly onLink: (over: boolean) => void;
  readonly onLeave: () => void;
  readonly into: { current: boolean };
}) {
  const box = useRef<HTMLDivElement>(null);
  const fills = useFills();
  const size = terms.use((now) => now.kept.size);
  const { theme, accent } = usePrefs();
  const [drawing, setDrawing] = useState<'loading' | 'ready' | 'failed'>('loading');
  const [again, setAgain] = useState(0);
  const [selected, setSelected] = useState<Selected | undefined>();
  const [found, setFound] = useState<{ readonly at: number; readonly of: number }>({ at: -1, of: 0 });
  // What the keys do changes with the row; the screen is made once.
  const keyed = useRef(onKey);
  keyed.current = onKey;
  /** The server it runs on, which `localhost` in it means. */
  const on = useRef<string | undefined>(undefined);
  on.current = one?.on;

  useEffect(() => {
    let live = true;
    void engine<TerminalEngine>('terminal').then((loaded) => {
      if (!live || box.current === null) return;
      if (loaded === undefined) return setDrawing('failed');
      view.current = new TermView({
        box: box.current,
        engine: loaded,
        size: terms.get().kept.size,
        follow,
        write: terminals.write,
        resize: terminals.resize,
        key: (key) => keyed.current(key),
        selected: setSelected,
        open: (address) => followLink(address, on.current),
        link: onLink,
        touched: (terminal) => terminals.touch(session, terminal),
        found: (at, of) => setFound({ at, of }),
        beside,
      });
      setDrawing('ready');
    });
    return () => {
      live = false;
      view.current?.dispose();
      view.current = undefined;
    };
  }, [session, view, again, beside, onLink]);

  const lent = one !== undefined && one.by === 'agent' && !one.taken;
  const id = one?.id;
  useEffect(() => {
    view.current?.show(id === undefined ? undefined : { id, lent });
  }, [drawing, id, lent, view]);
  useEffect(() => setSelected(undefined), [id]);
  // The marks of the words looked for go with the bar, however it was closed.
  useEffect(() => {
    if (finding) return () => view.current?.find('');
  }, [finding, view]);
  useEffect(() => view.current?.font(size), [drawing, size, view]);
  // The way to the service broke and came back: the following went with it.
  const connected = useStore((state) => state.connected && !state.hostDown);
  const broken = useRef(false);
  useEffect(() => {
    if (!connected) broken.current = true;
    else if (broken.current) {
      broken.current = false;
      view.current?.again();
    }
  }, [connected, view]);
  // The colours follow the theme, whether the settings or the system changed it.
  useEffect(() => {
    const look = (): void => view.current?.look();
    look();
    return onDark(look);
  }, [drawing, theme, accent, view]);

  // While the person's cursor is in it, the front stays where it is (`session/front.ts`).
  const inside = useRef(false);
  const hold = (held: boolean): void => {
    if (inside.current === held) return;
    inside.current = held;
    terminals.hold(session, held);
  };
  useEffect(() => () => hold(false), []);
  // Another one came to the front under the cursor. The agent's, unless the person went into it themselves: the cursor
  // leaves, or the next key would take it over. Otherwise it is held as the last one was.
  useEffect(() => {
    if (!inside.current || beside) return;
    if (lent && !into.current) document.querySelector<HTMLElement>('.ttab.on [role="tab"]')?.focus();
    else terminals.hold(session, true);
    into.current = false;
  }, [id]);

  const chosen = selected === undefined || finding || covered ? undefined : selectedLines(selected.text);
  const add = (): void => {
    if (one !== undefined) handOn(one, view.current, fills);
  };
  const press = (event: React.MouseEvent): void => {
    event.preventDefault();
    // Where it is the custom: what is selected is copied, else the clipboard goes in. On macOS a menu comes.
    if (MAC) return onMenu({ x: event.clientX, y: event.clientY });
    if (view.current?.term.hasSelection() === true) void view.current.copy().then(() => view.current?.term.clearSelection());
    else void view.current?.paste();
  };
  const using = one?.using !== undefined;

  return (
    <div className={`tscreen${one?.taken === true ? ' taken' : using ? ' agent-reading' : ''}`}>
      <div className="tbox" ref={box} role="group" aria-label={one === undefined ? t('终端') : t('{n} 号终端的画面', { n: one.n })} onContextMenu={press} onFocus={() => hold(true)} onBlur={() => hold(false)} />
      {drawing === 'failed' ? (
        <div className="term-none over">
          <p>{t('未能加载终端')}</p>
          <button type="button" className="btn quiet small" onClick={() => (setDrawing('loading'), setAgain(again + 1))}>
            {t('重试')}
          </button>
        </div>
      ) : null}
      {one?.taken === true && !finding ? (
        <button
          type="button"
          className="btn quiet small handback"
          onClick={() => {
            terminals.giveBack(one.id);
            // The next key in it would take it over again.
            onLeave();
          }}
        >
          {t('交还给 Agent')}
        </button>
      ) : null}
      {finding ? <Find found={found} onFind={(words, back, grow) => view.current?.find(words, back, grow)} onDone={onDone} /> : null}
      {chosen === undefined || selected === undefined ? null : (
        <Picked at={selected}>
          <button type="button" onClick={add}>
            <Icon name="plus" />
            {t('加到对话')}
          </button>
          <button type="button" title={KEYS.copy} onClick={() => void view.current?.copy().then(() => (view.current?.term.clearSelection(), view.current?.focus()))}>
            <Icon name="copy" />
            {t('复制')}
          </button>
        </Picked>
      )}
    </div>
  );
}

/** What can be done with the words selected, by the end of the selection and within the screen. */
function Picked({ at, children }: { readonly at: Selected; readonly children: ReactNode }) {
  const pop = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const element = pop.current;
    const around = element?.parentElement;
    if (element === null || around === null || around === undefined) return;
    const left = Math.max(6, Math.min(around.clientWidth - element.offsetWidth - 6, at.x - element.offsetWidth / 2 + 12));
    // Under the words, else over them; over their end only when they fill the screen.
    const most = around.clientHeight - element.offsetHeight - 6;
    const [below, above] = [at.y + 14, at.top - element.offsetHeight];
    const top = below <= most ? Math.max(6, below) : above >= 6 ? Math.min(above, most) : most;
    element.style.left = `${String(left)}px`;
    element.style.top = `${String(top)}px`;
  });
  return (
    <div className="sel-pop" ref={pop} role="toolbar" aria-label={t('所选文字')} onMouseDown={(event) => event.preventDefault()}>
      {children}
    </div>
  );
}

function Find({ found, onFind, onDone }: { readonly found: { readonly at: number; readonly of: number }; readonly onFind: (words: string, back?: boolean, grow?: boolean) => void; readonly onDone: () => void }) {
  const field = useRef<HTMLInputElement>(null);
  const [words, setWords] = useState('');
  useEffect(() => field.current?.focus(), []);
  const next = (back: boolean): void => {
    if (words !== '') onFind(words, back);
  };
  return (
    <div className="tfind" role="search">
      <input
        ref={field}
        aria-label={t('在终端中查找')}
        placeholder={t('查找')}
        spellCheck={false}
        value={words}
        onChange={(event) => {
          setWords(event.target.value);
          onFind(event.target.value, false, true);
        }}
        onKeyDown={(event) => {
          if (event.key !== 'Enter' || event.nativeEvent.isComposing) return;
          event.preventDefault();
          next(!event.shiftKey);
        }}
      />
      <span className="num" aria-live="polite">
        {words === '' ? '' : found.of === 0 ? t('无结果') : found.at < 0 ? `${String(found.of)}+` : `${String(found.at + 1)}/${String(found.of)}`}
      </span>
      <button type="button" className="icon" aria-label={t('上一个')} title={`${t('上一个')} (Enter)`} disabled={words === ''} onClick={() => next(true)}>
        <Icon name="up" />
      </button>
      <button type="button" className="icon" aria-label={t('下一个')} title={`${t('下一个')} (Shift+Enter)`} disabled={words === ''} onClick={() => next(false)}>
        <Icon name="down" />
      </button>
      <button type="button" className="icon" aria-label={t('关闭查找')} title={t('关闭（Esc）')} onClick={onDone}>
        <Icon name="x" />
      </button>
    </div>
  );
}

// ---------- the menu

function Menu(props: {
  readonly one: TerminalView;
  readonly at: { readonly x: number; readonly y: number } | undefined;
  readonly row: RefObject<HTMLDivElement | null>;
  readonly fills: boolean;
  readonly terminals: readonly TerminalView[];
  readonly session: string;
  readonly pinned: boolean;
  readonly second: string | undefined;
  readonly view: TermView | undefined;
  readonly onKey: ViewSetup['key'];
  readonly onGo: (one: TerminalView, into?: boolean) => void;
  readonly onBeside: (id: string | undefined) => void;
  readonly onRename: () => void;
  readonly onClose: () => void;
  readonly onCloseTerminal: () => void;
}) {
  const { one, view, onClose } = props;
  const menu = useRef<HTMLDivElement>(null);
  const shells = terms.use((now) => now.shells);
  const { size, shell } = terms.use((now) => now.kept);
  // In the page's top layer: the small window it belongs to does not cut it off.
  useLayoutEffect(() => {
    const element = menu.current;
    if (element === null) return;
    element.showPopover();
    const button = props.row.current?.parentElement?.querySelector('[data-act="more"]')?.getBoundingClientRect();
    const { offsetWidth: width, offsetHeight: height } = element;
    const at = props.at ?? { x: (button?.right ?? 0) - width, y: (button?.bottom ?? 0) + 4 };
    element.style.left = `${String(Math.max(8, Math.min(at.x, window.innerWidth - width - 8)))}px`;
    element.style.top = `${String(Math.max(8, Math.min(at.y, window.innerHeight - height - 8)))}px`;
  }, [shells.length]);
  useEffect(() => {
    window.addEventListener('resize', onClose);
    return () => window.removeEventListener('resize', onClose);
  }, [onClose]);
  useEffect(() => {
    void terminals.shells();
    menu.current?.querySelector<HTMLElement>('[role^="menuitem"]')?.focus();
    const away = (event: MouseEvent): void => {
      if ((event.target as HTMLElement).closest('.tmenu, [data-act="more"]') === null) onClose();
    };
    window.addEventListener('mousedown', away);
    return () => window.removeEventListener('mousedown', away);
  }, [onClose]);
  const keys = (event: KeyboardEvent): void => {
    const by = event.key === 'ArrowDown' ? 1 : event.key === 'ArrowUp' ? -1 : 0;
    if (by === 0) return;
    event.preventDefault();
    const items = [...(menu.current?.querySelectorAll<HTMLElement>('button:not(:disabled)') ?? [])];
    items[(items.indexOf(document.activeElement as HTMLElement) + by + items.length) % items.length]?.focus();
  };
  const item = (what: string, does: () => void, hint?: string): ReactNode => (
    <button type="button" role="menuitem" className="on-line" onClick={() => (onClose(), does())}>
      <span>{what}</span>
      {hint === undefined ? null : <kbd>{hint}</kbd>}
    </button>
  );
  const choice = (what: string, on: boolean, does: () => void, kind: 'menuitemradio' | 'menuitemcheckbox'): ReactNode => (
    <button key={what} type="button" role={kind} className="on-line" aria-checked={on} onClick={does}>
      <span>{what}</span>
      {on ? <Icon name="check" /> : null}
    </button>
  );
  const chosen = shells.some((known) => known.path === shell) ? shell : shells[0]?.path;
  return (
    <div className="tmenu" popover="manual" role="menu" aria-label={t('更多')} ref={menu} onKeyDown={keys} onContextMenu={(event) => event.preventDefault()}>
      {props.terminals.length < 2 ? null : (
        <>
          <div className="tmenu-head">{t('全部终端')}</div>
          {props.terminals.map((each) => (
            <div key={each.id} className="tmenu-line">
              <button type="button" role="menuitemradio" className="on-line" aria-checked={each.id === one.id} title={stateOf(each)} onClick={() => (onClose(), props.onGo(each))}>
                <Dot one={each} />
                <span>{labelOf(each)}</span>
                {each.id === one.id || each.id === props.second ? null : <News one={each} />}
                {each.by === 'person' ? null : <small>{each.taken ? t('已接手') : each.session === props.session ? 'Agent' : t('其他会话')}</small>}
              </button>
              {each.id === one.id ? null : (
                <button type="button" className="icon" data-act="beside" aria-pressed={props.second === each.id} aria-label={t('分屏显示')} title={t('分屏显示')} onClick={() => (props.onBeside(props.second === each.id ? undefined : each.id), onClose())}>
                  <Icon name="sides" />
                </button>
              )}
            </div>
          ))}
          <hr />
        </>
      )}
      {view?.term.hasSelection() === true ? (
        <>
          {item(t('加到对话'), () => handOn(one, view, props.fills))}
          {item(t('复制'), () => void view.copy().then(() => (view.term.clearSelection(), view.focus())), KEYS.copy)}
        </>
      ) : null}
      {item(t('粘贴'), () => void view?.paste().then(() => view.focus()), KEYS.paste)}
      {item(t('查找'), () => props.onKey('find'), KEYS.find)}
      {item(t('清屏'), () => props.onKey('clear'), KEYS.clear)}
      {item(t('重命名'), props.onRename)}
      {choice(t('固定在前面'), props.pinned, () => (onClose(), terminals.pin(props.session, !props.pinned)), 'menuitemcheckbox')}
      <div className="tmenu-row">
        <span>{t('字号')}</span>
        <button type="button" className="icon" aria-label={t('缩小字号')} disabled={size <= FONTS[0]} onClick={() => props.onKey('smaller')}>
          −
        </button>
        <button type="button" className="num" aria-label={t('恢复默认字号')} title={t('恢复默认字号')} onClick={() => props.onKey('size')}>
          {String(size)}
        </button>
        <button type="button" className="icon" aria-label={t('放大字号')} disabled={size >= FONTS.at(-1)!} onClick={() => props.onKey('bigger')}>
          +
        </button>
      </div>
      {shells.length < 2 || standIn(one.project) !== undefined ? null : (
        <>
          <hr />
          <div className="tmenu-head">{t('新终端使用')}</div>
          {shells.map((known) => choice(known.name, known.path === chosen, () => keep({ shell: known.path }), 'menuitemradio'))}
        </>
      )}
      <hr />
      {item(t('关闭终端'), props.onCloseTerminal, KEYS.close)}
    </div>
  );
}
