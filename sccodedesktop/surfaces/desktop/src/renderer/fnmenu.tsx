/**
 * The input's function menu, drawn (the rules are in `slash.ts`). A list over the input: with nothing
 * typed yet, everything there is, grouped; then the rows that answer to what is typed, a command's own words, or what
 * they can be, a line each: its name, what it does, the command that can be typed for it. Short when opened by `+`.
 * The input keeps the keys while it is open: arrows move, Enter chooses (what that does to the row in hand is said at
 * the foot), Tab completes, Escape closes.
 */

import { useEffect, useRef, type ReactNode } from 'react';

import { phrase, t } from './i18n.ts';
import { Icon } from './icons.tsx';
import { Leaving } from './leaving.ts';
import { within } from './longlist.tsx';
import type { Fn, Menu } from './slash.ts';
import { stays } from './store.ts';

const GROUPS: Readonly<Record<Fn['group'], string>> = { session: phrase('会话'), skills: phrase('技能'), agent: phrase('交给 Agent'), choose: phrase('模型和权限'), look: phrase('打开'), add: '' };
const HOW: Readonly<Record<Fn['how'], string>> = { now: phrase('立即执行'), type: phrase('继续输入'), agent: phrase('交给 Agent'), open: phrase('打开') };
/** The most rows drawn: more than anyone looks through, and what is left is found by typing. */
const MOST = 60;

/** The name with the typed words marked, where they are in it. */
function marked(name: string, query: string): ReactNode {
  const at = query === '' ? -1 : name.toLowerCase().indexOf(query.toLowerCase());
  if (at < 0) return name;
  return (
    <>
      {name.slice(0, at)}
      <mark>{name.slice(at, at + query.length)}</mark>
      {name.slice(at + query.length)}
    </>
  );
}

/** What the words after a command are, while there are none: `[要留下的内容]`. */
const wants = (item: Fn): string => (item.takes === undefined ? '' : item.takes.need === true ? t(item.takes.what) : `[${t(item.takes.what)}]`);

/** `over`: it is open over words that stay, so nothing in them is completed. `whom`: which sessions what is chosen is for, where that is not the one session these words are kept by. */
export function FnMenu({ id, items, view, over, whom, at, onPick, onHover }: { readonly id: string; readonly items: readonly Fn[]; readonly view: Menu | undefined; readonly over: boolean; readonly whom?: string | undefined; readonly at: number; readonly onPick: (item: Fn) => void; readonly onHover: (at: number) => void }) {
  const list = useRef<HTMLDivElement>(null);
  // In the list alone: a page it stands in is not scrolled, which would take the list from the place just found for it.
  useEffect(() => {
    const on = list.current?.querySelector<HTMLElement>('.fn-item.on');
    if (on != null) within(list.current!, on);
  }, [at]);
  const query = view?.kind === 'commands' || view?.kind === 'values' ? view.query : '';
  const grouped = view?.kind === 'commands' && query === '';
  // One row alone, its words being written: it shows what they are for, and is not in the way of the arrows.
  const alone = view?.kind === 'words';
  const rows: ReactNode[] = [];
  items.slice(0, MOST).forEach((item, index) => {
    if (grouped && item.group !== items[index - 1]?.group) rows.push(<div key={`g-${item.group}`} className="fn-group" role="presentation">{t(GROUPS[item.group])}</div>);
    const name = item.own === true ? item.name : t(item.name);
    const hint = item.own === true || item.hint === '' ? item.hint : t(item.hint);
    const words = item.of === undefined ? wants(item) : '';
    const side = item.side === '/' || item.side === '@' || item.side === '!' ? <kbd>{item.side}</kbd> : item.side;
    rows.push(
      <button
        key={item.id}
        id={`${id}-${String(index)}`}
        type="button"
        role="option"
        aria-selected={index === at}
        aria-disabled={item.off}
        className={`fn-item${index === at ? ' on' : ''}`}
        tabIndex={-1}
        {...(view === undefined ? {} : { title: hint === '' ? undefined : hint, 'aria-description': item.of === undefined ? t(HOW[item.how]) : undefined })}
        // The input keeps the focus, and with it the keys.
        onMouseDown={(event) => event.preventDefault()}
        onMouseMove={() => index !== at && onHover(index)}
        onClick={() => onPick(item)}
      >
        <Icon name={item.icon} />
        {view === undefined ? (
          <>
            <span className="t">
              <span>{name}</span>
              {hint === '' ? null : <small>{hint}</small>}
            </span>
            <span className="how">{side}</span>
          </>
        ) : (
          <>
            <b>{marked(name, query)}</b>
            <span className="fn-rest">
              <small>{hint}</small>
              {item.command === undefined ? null : (
                <span className="fn-typed">
                  {side}
                  <code>
                    /{marked(item.command, query)}
                    {words === '' || !(alone || index === at) ? null : <i> {words}</i>}
                  </code>
                </span>
              )}
            </span>
          </>
        )}
      </button>,
    );
  });
  const inHand = items[at];
  const none = view?.kind === 'values' ? t('没有匹配的选项') : t('没有匹配的功能');
  return (
    <Leaving seen={stays()} className={`fn ${view === undefined ? 'short' : 'lines'}`}>
      {view?.kind === 'unknown' ? <p className="fn-said">{t('没有 /{name} 功能', { name: view.name })}</p> : null}
      <div className="fn-list" id={id} role="listbox" aria-label={t('功能')} ref={list}>
        {items.length === 0 ? <div className="fn-none">{none}</div> : rows}
        {items.length > MOST ? <div className="fn-none">{t('还有 {n} 项，继续输入以筛选', { n: items.length - MOST })}</div> : null}
      </div>
      {view === undefined ? null : (
        <div className="fn-foot" aria-hidden="true">
          {alone ? null : (
            <span>
              <kbd>↑↓</kbd>
              {t('选择')}
            </span>
          )}
          {alone || over ? null : (
            <span>
              <kbd>Tab</kbd>
              {t('补全')}
            </span>
          )}
          <span>
            <kbd>Esc</kbd>
            {t('关闭')}
          </span>
          {whom === undefined ? null : (
            <span className="fn-whom">
              <span>{whom}</span>
            </span>
          )}
          <span className="fn-enter">
            <kbd>Enter</kbd>
            {inHand === undefined || inHand.of !== undefined ? t('执行') : t(HOW[inHand.how])}
          </span>
        </div>
      )}
    </Leaving>
  );
}
