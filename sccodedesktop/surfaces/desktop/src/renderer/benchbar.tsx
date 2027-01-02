/**
 * The foot of the workbench, drawn (the rules are in `benchbar.ts`): a line in the middle that says what it is for;
 * pressed, or with `@`, `/` or any letter typed, it opens where it stands into an input. On its left the sessions the
 * words go to, in the middle the words (`input.tsx`), on its right the keys for files and to send. The sessions are
 * chosen from a list, with `@`, or by pressing their cards. Sent, the words go up to the cards of those they are for.
 */

import { useEffect, useLayoutEffect, useMemo, useRef, useState, type FocusEvent, type KeyboardEvent } from 'react';
import { flushSync } from 'react-dom';

import { useWaiting } from './bench.ts';
import { add, drop, dropFn, foot, FOOT, lower, othersOf, raise, says, setOnFn, stillThere, useBlind, whoRows, written } from './benchbar.ts';
import { projectOf } from './belongs.ts';
import { askingOf, dotOf } from './historyrows.ts';
import { t } from './i18n.ts';
import { Icon } from './icons.tsx';
import { AddKey, InputWords, useInput, useSendKeys } from './input.tsx';
import { setBarHeight } from './inputheight.ts';
import { filesOf, setFiles, useDraft, useFiles, useLeft } from './inputs.ts';
import { letGo } from './attach.tsx';
import type { MentionRow } from './mention.ts';
import { MentionList } from './mentions.tsx';
import { OUT, reducedMotion } from './motion.ts';
import { useDropped } from './stagesay.tsx';
import { getState, useStore, type State } from './store.ts';
import { called } from './tabwords.ts';

const FLY_MS = 460;
/** Each sets out this much after the one before it. */
const AFTER_MS = 70;
/** The words on their way from the input to the card of each session they go to; nothing waits for them. */
function fly(text: string, ids: readonly string[]): void {
  const from = document.querySelector('.bar .field-words')?.getBoundingClientRect();
  if (from === undefined || reducedMotion()) return;
  ids.forEach((id, n) => {
    const card = document.querySelector(`.st-in[data-all] .st-card[data-node="${CSS.escape(id)}"] .st-mid`) ?? (ids.length === 1 ? document.querySelector('.st-in:not([data-all]) .st-what') : null);
    const to = card?.getBoundingClientRect();
    if (to === undefined || to.bottom < 0) return;
    const words = Object.assign(document.createElement('div'), { className: 'bar-flies', textContent: text.slice(0, 200) });
    words.setAttribute('aria-hidden', 'true');
    words.style.left = `${String(from.left)}px`;
    words.style.top = `${String(from.top)}px`;
    document.body.append(words);
    const end = (): void => words.remove();
    words.animate([{ transform: 'none' }, { transform: `translate(${String(to.left - from.left)}px, ${String(to.top - from.top)}px)`, opacity: 1, offset: 0.8 }, { transform: `translate(${String(to.left - from.left)}px, ${String(to.top - from.top)}px)`, opacity: 0 }], { duration: FLY_MS, delay: n * AFTER_MS, easing: OUT, fill: 'both' }).finished.then(end, end);
  });
}

const open = (who: boolean): void => {
  flushSync(() => raise(who));
  // Words may be written on a card too.
  document.querySelector<HTMLElement>('.bar textarea')?.focus();
};
/** Where a key pressed is for something else than writing. */
const TAKEN = 'input, textarea, select, webview, [contenteditable="true"], [role="dialog"], [role="listbox"], [role="menu"], .panel, .side-dock';

/** Nothing is being written: what it is for, or how what was left there begins. */
function Rest() {
  const left = useLeft(FOOT);
  const text = useDraft(FOOT, ({ text, quotes = [], pastes = [] }) => [text, ...quotes.map((one) => one.text), ...pastes.map((one) => one.text)].map((one) => one.trim()).find((one) => one !== '')?.slice(0, 200));
  const files = useFiles(FOOT).length;
  return (
    <button type="button" className="bar-call" data-act="write" onClick={() => open(true)}>
      {left ? (
        <>
          <span className="left-there">{t('草稿')}</span>
          {text === undefined && files === 0 ? null : <span className="ell">{text ?? t('{n} 个附件', { n: files })}</span>}
        </>
      ) : (
        t('输入 [@] 快速发送指令，[/] 使用功能')
          .split(/\[(.+?)\]/)
          .map((part, at) => (at % 2 === 1 ? <kbd key={at}>{part}</kbd> : part))
      )}
    </button>
  );
}

/** As many of the sessions as are named; the others are a number, and marked on their cards. */
const NAMED = 2;
const NO_ROWS: readonly MentionRow[] = [];
/** The project these are in, where it is one. */
const sharedBy = (its: State['summaries']): string => {
  const projects = new Set(its.map(projectOf));
  return projects.size === 1 ? [...projects][0]! : '';
};

function Open() {
  const { ids, who, lacks, lit, fn } = foot.use((now) => now);
  const sendKeys = useSendKeys();
  const waiting = useWaiting();
  const asking = useMemo(() => askingOf(waiting), [waiting]);
  const summaries = useStore((state) => state.summaries);
  const listed = useStore((state) => state.listedOnce);
  const its = useMemo(() => ids.flatMap((id) => summaries.find((one) => one.id === id) ?? []), [ids, summaries]);
  useEffect(() => {
    if (listed && its.length < ids.length) stillThere(its.map((one) => one.id));
  }, [listed, its, ids]);
  const project = sharedBy(its);
  const running = its.length > 0 && its.every((one) => one.running);
  const now = useInput({ id: FOOT, project, home: project, running, turns: true, member: false, to: othersOf(ids, fly) });
  const { input, ready, something, noGoalYet, goal, chip, commanding } = now;
  const blind = useBlind(ids);
  const chosen = useRef(now.choose);
  chosen.current = now.choose;
  useEffect(() => setOnFn((item, words) => chosen.current(item, words, false)), []);
  // Left with nothing written, it is a line again the next time.
  useEffect(() => () => void (written() || lower()), []);

  const [at, setAt] = useState(0);
  const rows = useMemo(() => (who ? whoRows('', ids) : NO_ROWS), [who, ids, summaries, waiting]);
  useEffect(() => setAt(0), [who]);
  const inHand = Math.min(at, rows.length - 1);
  const close = (): void => foot.set({ who: false });
  const pick = (row: MentionRow): void => {
    add(row.key);
    input.current?.focus();
  };
  const listKeys = (event: KeyboardEvent<HTMLElement>): void => {
    if (!who || event.nativeEvent.isComposing || event.keyCode === 229) return;
    const move = event.key === 'ArrowDown' ? 1 : event.key === 'ArrowUp' ? -1 : 0;
    if (move !== 0 && rows.length > 0) setAt((inHand + move + rows.length) % rows.length);
    else if ((event.key === 'Enter' || event.key === 'Tab') && !event.shiftKey && rows[inHand] !== undefined) pick(rows[inHand]);
    else if (event.key === 'Escape') close();
    else return;
    event.preventDefault();
    event.stopPropagation();
  };
  // What comes in is for the words. Not told by the key: an input method's has a name of its own on each system.
  const comes = (): void => void (who && close());
  const keys = (event: KeyboardEvent<HTMLElement>): void => {
    if (event.defaultPrevented || event.nativeEvent.isComposing) return;
    if (event.key === 'Escape') {
      event.preventDefault();
      event.stopPropagation();
      flushSync(lower);
      return document.querySelector<HTMLElement>('.bar-call')?.focus();
    }
    // Nothing is left of the words: what stands before them goes, the last first.
    if (event.key !== 'Backspace' || event.target !== input.current || input.current?.value !== '' || event.repeat) return;
    // As it is now: pressed twice at once, the second press is about what the first one left.
    const files = filesOf(FOOT);
    const now = foot.get();
    const last = now.ids.at(-1);
    if (now.fn !== undefined) dropFn();
    else if (files.length > 0) {
      letGo(files.slice(-1));
      setFiles(FOOT, files.slice(0, -1));
    } else if (last !== undefined) drop(last);
    else return;
    event.preventDefault();
  };
  const left = (event: FocusEvent<HTMLElement>): void => {
    // To a key of its own, or the whole window was left: it goes on after.
    if (event.currentTarget.contains(event.relatedTarget) || !document.hasFocus()) return;
    close();
    const { ids: now, itself } = foot.get();
    if (!written() && (now.length === 0 || itself)) lower();
  };
  const named = its.slice(0, NAMED);
  const more = its.slice(NAMED);

  return (
    <div className="capsule bar" data-keys={now.byKeys ? '' : undefined} role="group" aria-label={t('发送指令')} onKeyDownCapture={listKeys} onKeyDown={keys} onInput={comes} onCompositionStart={comes} onBlur={left}>
      <i className="bar-light" key={lit} aria-hidden="true" />
      {who ? <MentionList id="bar-who" list={{ rows, at: inHand, project: '', pick, hover: setAt }} /> : null}
      <div className="bar-to">
        {named.map((one) => (
          <button key={one.id} type="button" className="bar-one" data-of={one.id} aria-label={t('移除 {name}', { name: called(one) })} title={called(one)} onMouseDown={(event) => event.preventDefault()} onClick={() => (drop(one.id), input.current?.focus())}>
            <i className={`dot ${dotOf(one, asking)}`} aria-hidden="true" />
            <span className="ell">{called(one)}</span>
            <Icon name="x" />
          </button>
        ))}
        {more.length === 0 ? null : (
          <span className="bar-rest" title={more.map(called).join('\n')}>
            {t('另 {n} 个', { n: more.length })}
          </span>
        )}
        <button
          type="button"
          className={its.length === 0 ? 'bar-at' : 'bar-at more'}
          data-act="who"
          data-lacks={lacks ? '' : undefined}
          aria-haspopup="listbox"
          aria-expanded={who}
          aria-label={its.length === 0 ? t('选择会话') : t('添加会话')}
          title={its.length === 0 ? undefined : t('添加会话')}
          onMouseDown={(event) => event.preventDefault()}
          onClick={() => {
            now.setMenu(undefined);
            foot.set({ who: !who });
            input.current?.focus();
          }}
        >
          {its.length === 0 ? t('@ 选择会话') : '@'}
        </button>
        {fn === undefined ? null : (
          <span className="chip-fn">
            <Icon name={fn.item.icon} />
            {fn.item.of === undefined ? t(fn.item.name) : fn.item.name}
            <button type="button" aria-label={t('移除标记')} onClick={() => (dropFn(), input.current?.focus())}>
              <Icon name="x" />
            </button>
          </span>
        )}
      </div>
      <InputWords now={now} says={fn !== undefined && its.length > 0 ? t('按 [Enter] 执行') : says(ids, asking)} blind={blind} />
      <div className="bar-keys">
        <AddKey now={now} />
        <button
          type="button"
          className="round go"
          disabled={!ready || (!something && fn === undefined) || its.length === 0 || noGoalYet}
          aria-label={commanding ? t('运行') : goal !== undefined ? t('开始') : t('发送')}
          title={commanding ? t('运行（{keys}）', { keys: sendKeys.enter }) : goal !== undefined ? t('开始（{keys}）', { keys: sendKeys.enter }) : its.length === 0 ? t('先选择会话') : chip === undefined && running ? t('补充说明，下一步前发送（{keys}）', { keys: sendKeys.enter }) : t('发送（{keys}）', { keys: sendKeys.enter })}
          onMouseDown={(event) => event.preventDefault()}
          onClick={() => now.send()}
        >
          <Icon name="send" />
        </button>
      </div>
    </div>
  );
}

export function BenchBar() {
  const on = foot.use((now) => now.on);
  const any = useStore((state) => state.settings !== undefined && state.settings.problem === undefined && state.summaries.some((one) => one.archived === undefined && one.last !== undefined));
  useEffect(() => {
    if (!any || on) return;
    const typed = (event: globalThis.KeyboardEvent): void => {
      if (event.defaultPrevented || event.isComposing || event.metaKey || event.ctrlKey || event.altKey || event.key.length !== 1 || event.key === ' ') return;
      const { pop, panels, active } = getState();
      if (pop !== undefined || panels[active] !== undefined || document.activeElement?.closest(TAKEN) != null || document.querySelector('[role="dialog"], [aria-modal="true"]') !== null) return;
      // It has the keys before the letter is put in: that one is its first.
      open(false);
    };
    window.addEventListener('keydown', typed);
    return () => window.removeEventListener('keydown', typed);
  }, [any, on]);
  // Files go to what is written here, as on a card; a line still, it opens as when it is pressed.
  const dropped = useDropped(FOOT, () => foot.get().on || raise(true), () => sharedBy(getState().summaries.filter((one) => foot.get().ids.includes(one.id))));
  // The page makes room for it as it grows, as a conversation does for its input.
  const its = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const element = its.current;
    if (element === null) return;
    const observer = new ResizeObserver(() => setBarHeight(element.offsetHeight));
    observer.observe(element);
    return () => {
      observer.disconnect();
      setBarHeight(0);
    };
  }, [any]);
  if (!any) return null;
  return (
    <div className="bench-bar" ref={its} data-to={dropped.over ? '' : undefined} {...dropped.on}>
      {on ? <Open /> : <Rest />}
    </div>
  );
}
