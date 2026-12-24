/**
 * One row of the sessions' window (`windows/sessions.tsx`), of each kind. What is at a row's end stands in one place
 * of one width: its time, or how it stands in words; under the pointer or the keyboard, what is done to it most.
 */

import { memo, type MouseEvent, type ReactNode } from 'react';

import type { SessionSummary } from '@sccode/session/protocol';

import { projectOf } from '../belongs.ts';
import { nameOf as folder, type Marked, type SearchHit } from '../found.ts';
import type { FoundItem } from '../foundrows.ts';
import { hasFailed, outcomeOf, runsStand, stateOf, type Asking, type HistoryItem, type SessionItem } from '../historyrows.ts';
import { t } from '../i18n.ts';
import { Icon } from '../icons.tsx';
import { Renaming } from '../renaming.tsx';
import { useStands } from '../tabcard.tsx';
import { called } from '../tabwords.ts';
import { Told } from '../told.tsx';
import { clock, dayAndTime, dayName, stamp } from '../when.ts';

export type Item = HistoryItem | FoundItem;

/** What the rows are drawn by, the same for all of them. */
export interface Shown {
  readonly asking: Asking;
  readonly unread: ReadonlySet<string>;
  /** The session in front, and its project: not said again on its own rows. */
  readonly active: string;
  readonly here: string | undefined;
  /** Each project by its name; two with the same are told apart. */
  readonly names: ReadonlyMap<string, string>;
  readonly words: readonly string[];
  readonly choosing: boolean;
  readonly picked: ReadonlySet<string>;
  /** Something is being done to those chosen. */
  readonly busy: boolean;
  /** Its menu is open, or a question about it is. */
  readonly hot: string | undefined;
  readonly renaming: string | undefined;
}
export interface Acts {
  readonly press: (item: Item, event: MouseEvent) => void;
  readonly focused: (item: Item) => void;
  readonly pick: (item: Item, event: MouseEvent) => void;
  readonly menu: (summary: SessionSummary, at: Element | { readonly x: number; readonly y: number }) => void;
  readonly archive: (summary: SessionSummary) => void;
  readonly renamed: (back: boolean) => void;
  readonly begin: (project: string) => void;
  /** The second thing that can be done with what was found. */
  readonly also: (run: () => void) => void;
}

const TWO = new Set<Item['kind']>(['hit', 'hits']);
/** Known before a row is drawn (`windowed.tsx`): one line, or two. */
export const heightOf = (item: Item): number => (item.kind === 'head' ? (item.fold === undefined ? 40 : 36) : TWO.has(item.kind) || (item.kind === 'found' && ((item.under?.text ?? '') !== '' || (item.before ?? '') !== '')) ? 52 : 36);

function Marks({ text, marks }: Marked): ReactNode {
  const pieces: ReactNode[] = [];
  let at = 0;
  for (const [from, to] of marks) {
    if (from < at || to > text.length) continue;
    pieces.push(text.slice(at, from), <b key={from}>{text.slice(from, to)}</b>);
    at = to;
  }
  return [...pieces, text.slice(at)];
}

/** How it stands, in the place of its time. */
const State = ({ dot, word, title }: { readonly dot: string; readonly word: string; readonly title?: string | undefined }) => (
  <span className="stand" title={title}>
    <i className={`dot ${dot}`} aria-hidden="true" />
    <span className="ell">{word}</span>
  </span>
);
const Time = ({ iso, today = false }: { readonly iso: string; readonly today?: boolean }) => <span className="time">{iso === '' ? '' : today ? clock(iso) : stamp(iso, undefined, true)}</span>;
/** Which project, where that is not the one in front. */
const Project = ({ path, shown }: { readonly path: string; readonly shown: Shown }) => (path === '' || path === shown.here ? null : <span className="proj" title={path}>{shown.names.get(path) ?? folder(path)}</span>);

function SessionRow({ item, tab, shown, acts }: { readonly item: SessionItem; readonly tab: number; readonly shown: Shown; readonly acts: Acts }) {
  const { summary, waits, found } = item;
  const { id } = summary;
  const stands = waits === undefined ? stateOf(summary, shown.asking, shown.unread) : { dot: waits.dot, label: waits.tag };
  const from = summary.from === undefined ? undefined : 'imported' in summary.from ? t('导入') : t('另开');
  const on = shown.picked.has(id);
  const name = summary.title === '' ? t('新会话') : summary.title;
  const put = summary.archived === undefined ? t('归档') : t('取消归档');
  return (
    <div
      role="gridcell"
      className={`hist-row can${item.run === true ? ' run' : ''}${shown.hot === id ? ' hot' : ''}${on ? ' picked' : ''}${id === shown.active ? ' here' : ''}`}
      onContextMenu={(event) => {
        event.preventDefault();
        acts.focused(item);
        acts.menu(summary, { x: event.clientX, y: event.clientY });
      }}
    >
      <button type="button" role="checkbox" className="pick-box row-box" tabIndex={-1} aria-checked={on} aria-label={t('选择「{title}」', { title: name })} title={t('选择；按住 Shift 选择一段')} disabled={shown.busy} onClick={(event) => acts.pick(item, event)}>
        {on ? <Icon name="check" /> : null}
      </button>
      {shown.renaming === id ? (
        <Renaming summary={summary} onDone={acts.renamed} />
      ) : (
        <button type="button" className="title" data-row={item.key} tabIndex={tab} title={[name, summary.project, stands?.label, dayAndTime(summary.updated)].filter((part) => part !== undefined && part !== '').join('\n')} onFocus={() => acts.focused(item)} onClick={(event) => acts.press(item, event)} {...(id === shown.active ? { 'aria-current': 'true' as const } : {})}>
          {item.run === true && hasFailed(summary) ? <i className="dot bad" aria-hidden="true" /> : null}
          <span className="ell">{item.run === true ? outcomeOf(summary, shown.asking) : found === undefined || summary.title === '' ? name : <Marks {...found} />}</span>
          {from === undefined ? null : <span className="kind">{from}</span>}
          {summary.belongs === undefined ? null : <span className="kind">{t('副本')}</span>}
          {found === undefined || summary.archived === undefined ? null : <span className="kind">{t('已归档')}</span>}
          {waits === undefined || waits.why === '' ? null : <span className="last">{waits.more === 0 ? waits.why : `${waits.why} · ${t('其余 {n} 项', { n: waits.more })}`}</span>}
        </button>
      )}
      {item.project ? <Project path={projectOf(summary)} shown={shown} /> : null}
      <span className="end">
        {stands === undefined || (item.run === true && stands.dot !== 'unread') ? <Time iso={summary.updated} today={item.today} /> : <State dot={stands.dot} word={('word' in stands ? stands.word : undefined) ?? stands.label} title={stands.label} />}
        <span className="more-acts">
          {shown.choosing ? null : (
            <button type="button" className="icon" data-act="archive" tabIndex={-1} aria-label={put} title={put} onClick={() => acts.archive(summary)}>
              <Icon name="archive" />
            </button>
          )}
          <button type="button" className="icon more" tabIndex={-1} aria-label={t('更多操作')} aria-haspopup="menu" title={t('更多操作')} onClick={(event) => (acts.focused(item), acts.menu(summary, event.currentTarget))}>
            <Icon name="more" />
          </button>
        </span>
      </span>
    </div>
  );
}

/** Where in its session something was said. */
const whereSaid = (hit: SearchHit): string =>
  [hit.member === undefined ? undefined : t('成员 {name}', { name: hit.member.name }), hit.turn === 0 ? t('导入的内容') : t('第 {n} 轮', { n: hit.turn }), hit.who === 'tool' ? t('工具结果') : undefined, hit.undone === true ? t('已撤销') : undefined].filter((part) => part !== undefined).join(' · ');

function TabRow({ item, tab, shown, acts }: { readonly item: Extract<Item, { kind: 'tab' }>; readonly tab: number; readonly shown: Shown; readonly acts: Acts }) {
  const now = useStands(item.tab.id);
  const stands = item.waits === undefined ? now : { dot: item.waits.dot, label: item.waits.tag };
  return (
    <div role="gridcell" className={`hist-row${item.tab.id === shown.active ? ' here' : ''}`}>
      <button type="button" className="title" data-row={item.key} tabIndex={tab} onFocus={() => acts.focused(item)} onClick={(event) => acts.press(item, event)}>
        <span className="ell">{item.tab.title}</span>
        {item.waits === undefined ? null : <span className="last">{item.waits.why}</span>}
      </button>
      <Project path={item.tab.project} shown={shown} />
      <span className="end">{stands === undefined ? null : <State dot={stands.dot} word={('word' in stands ? stands.word : undefined) ?? stands.label} title={stands.label} />}</span>
    </div>
  );
}

function RowOf({ item, tab, shown, acts }: { readonly item: Item; readonly tab: number; readonly shown: Shown; readonly acts: Acts }) {
  /** The row's own button: the whole row is pressed by it. */
  const main = { type: 'button', 'data-row': item.key, tabIndex: tab, onFocus: () => acts.focused(item), onClick: (event: MouseEvent) => acts.press(item, event) } as const;
  switch (item.kind) {
    case 'session':
      return <SessionRow item={item} tab={tab} shown={shown} acts={acts} />;
    case 'tab':
      return <TabRow item={item} tab={tab} shown={shown} acts={acts} />;
    case 'head':
      if (item.fold === undefined)
        return (
          <div role="gridcell" className="day">
            {item.name}
            {item.date === undefined ? null : <span className="time">{item.date}</span>}
            {item.note === undefined ? null : (
              <small className={item.busy === true ? 'ell late' : 'ell'} title={item.hint}>
                {item.note}
              </small>
            )}
          </div>
        );
      return (
        <div role="gridcell" className="fold-row">
          <button {...main} className={item.project === undefined ? 'fold' : 'fold block'} title={item.title} aria-expanded={item.open}>
            <Icon name="right" />
            <span className="ell">{item.name}</span>
            <span className="n">{item.count}</span>
            {item.note === undefined ? null : <small>{item.note}</small>}
          </button>
          {item.project === undefined ? null : (
            <button type="button" className="icon" data-act="begin" tabIndex={-1} aria-label={t('在 {name} 新建会话', { name: item.name })} title={t('在 {name} 新建会话', { name: item.name })} onClick={() => acts.begin(item.project!)}>
              <Icon name="plus" />
            </button>
          )}
        </div>
      );
    case 'deleted':
      return (
        <div role="gridcell" className="hist-row off">
          <span className="title">
            <span className="ell">{called(item.view)}</span>
          </span>
          <span className="proj">{t('{date} 清除', { date: dayName(item.view.until).date ?? dayName(item.view.until).name })}</span>
          <button {...main} className="btn quiet small">
            {t('恢复')}
          </button>
        </div>
      );
    case 'runs': {
      const latest = item.its[0]!;
      const stands = runsStand(item.its, shown.asking, shown.unread);
      const failed = item.its.filter(hasFailed).length;
      const last = [stands === undefined ? t('上次{how}', { how: outcomeOf(latest, shown.asking) }) : undefined, failed === 0 || (failed === 1 && hasFailed(latest)) ? undefined : t('{n} 次失败', { n: failed })].filter((part) => part !== undefined);
      return (
        <div role="gridcell" className={`hist-row${!item.open && item.its.some((one) => one.id === shown.active) ? ' here' : ''}`}>
          <button {...main} className="title" aria-expanded={item.open} title={`${item.name}\n${latest.project}`}>
            <span className="ell">{item.name}</span>
            <span className="kind times">
              {t('{n} 次', { n: item.its.length })}
              <Icon name="right" />
            </span>
            {last.length === 0 ? null : <span className="last">{last.join(' · ')}</span>}
          </button>
          {item.project ? <Project path={projectOf(latest)} shown={shown} /> : null}
          <span className="end">{stands === undefined ? <Time iso={latest.updated} today={item.today} /> : <State dot={stands.dot} word={stands.word ?? stands.label} title={stands.label} />}</span>
        </div>
      );
    }
    case 'hit':
    case 'hits': {
      const { hit } = item;
      const run = item.kind === 'hit' && item.run === true;
      return (
        <div role="gridcell" className={`hist-row two${run ? ' run' : ''}`} data-hit={item.key}>
          <button {...main} className="title" {...(item.kind === 'hits' ? { 'aria-expanded': item.open } : {})}>
            <span className="line">
              <span className="ell">{run ? dayAndTime(hit.at) : hit.title === '' ? t('新会话') : hit.title}</span>
              {item.kind === 'hit' ? null : (
                <span className="kind times">
                  {t('{n} 处', { n: item.n })}
                  <Icon name="right" />
                </span>
              )}
            </span>
            <small className="ell">
              {whereSaid(hit)}
              {hit.snippet.text === '' ? null : ' · '}
              <Marks {...hit.snippet} />
            </small>
          </button>
          <Project path={hit.project} shown={shown} />
          <span className="end">{run ? null : <Time iso={hit.at} />}</span>
        </div>
      );
    }
    case 'found': {
      const under = (item.before ?? '') !== '' || (item.under?.text ?? '') !== '';
      return (
        <div role="gridcell" className={under ? 'hist-row two' : 'hist-row'} data-hit={item.key}>
          <Icon name={item.icon} />
          <button {...main} className="title">
            <span className="line">
              <span className="ell">
                {item.path === undefined ? null : <span className="path-of">{item.path} </span>}
                {item.told === true ? <Told text={item.title.text} words={shown.words} /> : <Marks {...item.title} />}
              </span>
            </span>
            {under ? (
              <small className="ell">
                {item.before}
                {(item.before ?? '') !== '' && (item.under?.text ?? '') !== '' ? ' · ' : ''}
                {item.under === undefined ? null : <Marks {...item.under} />}
              </small>
            ) : null}
          </button>
          {item.meta === undefined ? null : <span className="meta ell">{item.meta}</span>}
          {item.also === undefined ? null : (
            <button type="button" className="btn quiet small also" data-act="also" tabIndex={tab} onFocus={main.onFocus} onClick={() => acts.also(item.also!.run)}>
              {item.also.name}
            </button>
          )}
        </div>
      );
    }
    case 'rest':
      return (
        <div role="gridcell" className="hist-row">
          <button {...main} className="title link-like">
            {t('显示其余 {n} 条', { n: item.n })}
          </button>
        </div>
      );
  }
}
export const Row = memo(RowOf);
