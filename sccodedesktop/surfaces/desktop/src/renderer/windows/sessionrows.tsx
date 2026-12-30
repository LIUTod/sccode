/**
 * One row of the sessions' window (`windows/sessions.tsx`), of each kind. A session has two lines: its name, and how it
 * stands now; at its head a dot where that is something to see at a glance, at its end when, and in which project.
 * Under the pointer or the keyboard the box that chooses it takes the place of the dot, what is done to it most that of
 * its end.
 */

import { memo, type MouseEvent, type ReactNode } from 'react';

import type { SessionSummary } from '@sccode/session/protocol';

import { projectOf } from '../belongs.ts';
import { nameOf as folder, type Marked, type SearchHit } from '../found.ts';
import type { FoundItem } from '../foundrows.ts';
import type { Doings } from '../benchrows.ts';
import { shownPath } from '../foldername.ts';
import { hasFailed, lineOf, outcomeOf, runsStand, stateOf, type Asking, type HistoryItem, type Pieces, type SessionItem, type Waits } from '../historyrows.ts';
import { t } from '../i18n.ts';
import { Icon } from '../icons.tsx';
import { Named } from '../named.tsx';
import { Renaming } from '../renaming.tsx';
import { called } from '../tabwords.ts';
import { Told } from '../told.tsx';
import { clock, dayAndTime, dayName, stamp } from '../when.ts';

export type Item = HistoryItem | FoundItem;

/** What the rows are drawn by, the same for all of them. */
export interface Shown {
  readonly asking: Asking;
  readonly waits: ReadonlyMap<string, Waits>;
  readonly doing: Doings;
  readonly unread: ReadonlySet<string>;
  /** The session in front. */
  readonly active: string;
  /** The place does not say which project. */
  readonly project: boolean;
  /** Each project by its name; two with the same are told apart. */
  readonly pieces: ReadonlyMap<string, Pieces>;
  readonly words: readonly string[];
  readonly choosing: boolean;
  readonly picked: ReadonlySet<string>;
  /** Something is being done to those chosen. */
  readonly busy: boolean;
  /** Its menu is open, or a question about it is. */
  readonly hot: string | undefined;
  readonly renaming: string | undefined;
  /** What the one gone to came to last stands beside the list. */
  readonly look: boolean;
}
export interface Acts {
  readonly press: (item: Item, event: MouseEvent) => void;
  readonly focused: (item: Item) => void;
  readonly pick: (item: Item, event: MouseEvent) => void;
  readonly menu: (summary: SessionSummary, at: Element | { readonly x: number; readonly y: number }) => void;
  readonly look: (item: Item) => void;
  readonly pin: (summary: SessionSummary) => void;
  readonly archive: (summary: SessionSummary) => void;
  readonly renamed: (back: boolean) => void;
  /** The second thing that can be done with what was found. */
  readonly also: (run: () => void) => void;
}

/** Known before a row is drawn (`windowed.tsx`): one line, or two. */
export function heightOf(item: Item): number {
  if (item.kind === 'head' || item.kind === 'rest' || (item.kind === 'session' && item.run === true)) return 36;
  return item.kind === 'found' && (item.under?.text ?? '') === '' && (item.before ?? '') === '' ? 36 : 52;
}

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

const Dot = ({ stands }: { readonly stands: { readonly dot: string; readonly label: string } | undefined }) => (stands === undefined ? null : <span className="slot"><i className={`dot ${stands.dot}`} role="img" aria-label={stands.label} /></span>);
/** When, and in which project where the place does not say it. */
function End({ iso, today = false, path, shown, children }: { readonly iso: string; readonly today?: boolean; readonly path?: string; readonly shown: Shown; readonly children?: ReactNode }) {
  return (
    <span className="end">
      <span className="time">{iso === '' ? '' : today ? clock(iso) : stamp(iso, undefined, true)}</span>
      {path === undefined || path === '' || !shown.project ? null : <Named className="proj" title={shownPath(path)} of={shown.pieces.get(path) ?? [folder(path)]} />}
      {children}
    </span>
  );
}

function SessionRow({ item, tab, shown, acts }: { readonly item: SessionItem; readonly tab: number; readonly shown: Shown; readonly acts: Acts }) {
  const { summary, found } = item;
  const { id } = summary;
  const stands = stateOf(summary, shown.asking, shown.unread);
  const run = item.run === true;
  const line = run ? '' : lineOf(summary, shown.waits.get(id), shown.doing[id]);
  const from = summary.from === undefined ? undefined : 'imported' in summary.from ? t('已导入') : t('续');
  const on = shown.picked.has(id);
  const name = summary.title === '' ? t('新会话') : summary.title;
  const put = summary.archived === undefined ? t('归档') : t('取消归档');
  const pin = summary.pinned === undefined ? t('置顶|act') : t('取消置顶');
  return (
    <div
      role="gridcell"
      className={`hist-row can${run ? ' run' : ' two'}${shown.hot === id ? ' hot' : ''}${on ? ' picked' : ''}${id === shown.active ? ' here' : ''}${stands?.dot === 'unread' ? ' unseen' : ''}`}
      onContextMenu={(event) => {
        event.preventDefault();
        acts.focused(item);
        acts.menu(summary, { x: event.clientX, y: event.clientY });
      }}
    >
      <Dot stands={stands} />
      <button type="button" role="checkbox" className="pick-box row-box" tabIndex={-1} aria-checked={on} aria-label={t('选择「{title}」', { title: name })} title={t('选择；按住 Shift 选择一段')} disabled={shown.busy} onClick={(event) => acts.pick(item, event)}>
        {on ? <Icon name="check" /> : null}
      </button>
      {shown.renaming === id ? (
        <Renaming summary={summary} onDone={acts.renamed} />
      ) : (
        <button type="button" className="title" data-row={item.key} tabIndex={tab} title={[name, line, shownPath(summary.project), dayAndTime(summary.updated)].filter((part) => part !== undefined && part !== '').join('\n')} onFocus={() => acts.focused(item)} onClick={(event) => acts.press(item, event)} {...(id === shown.active ? { 'aria-current': 'true' as const } : {})}>
          <span className="line">
            <span className="ell">{run ? outcomeOf(summary, shown.asking) : found === undefined || summary.title === '' ? name : <Marks {...found} />}</span>
            {from === undefined ? null : <span className="kind">{from}</span>}
            {summary.belongs === undefined ? null : <span className="kind">{t('副本')}</span>}
            {found === undefined || summary.archived === undefined ? null : <span className="kind">{t('已归档')}</span>}
          </span>
          {line === '' ? null : <small className="ell">{line}</small>}
        </button>
      )}
      <End iso={summary.updated} today={item.today} {...(run ? {} : { path: projectOf(summary) })} shown={shown}>
        <span className="more-acts">
          {shown.choosing ? null : (
            <button type="button" className="icon" data-act="look" tabIndex={-1} aria-label={t('预览')} aria-pressed={shown.look && tab === 0} title={t('预览（→）')} onClick={() => acts.look(item)}>
              <Icon name="eye" />
            </button>
          )}
          {shown.choosing || summary.archived !== undefined ? null : (
            <button type="button" className="icon" data-act="pin" tabIndex={-1} aria-label={pin} aria-pressed={summary.pinned !== undefined} title={pin} onClick={() => acts.pin(summary)}>
              <Icon name="pin" />
            </button>
          )}
          {shown.choosing ? null : (
            <button type="button" className="icon" data-act="archive" tabIndex={-1} aria-label={put} title={put} onClick={() => acts.archive(summary)}>
              <Icon name="archive" />
            </button>
          )}
          <button type="button" className="icon more" tabIndex={-1} aria-label={t('更多操作')} aria-haspopup="menu" title={t('更多操作')} onClick={(event) => (acts.focused(item), acts.menu(summary, event.currentTarget))}>
            <Icon name="more" />
          </button>
        </span>
      </End>
    </div>
  );
}

/** Where in its session something was said. */
const whereSaid = (hit: SearchHit): string =>
  [hit.member === undefined ? undefined : t('成员 {name}', { name: hit.member.name }), hit.turn === 0 ? t('导入的内容') : t('第 {n} 轮', { n: hit.turn }), hit.who === 'tool' ? t('工具结果') : undefined, hit.undone === true ? t('已撤销') : undefined].filter((part) => part !== undefined).join(' · ');

function RowOf({ item, tab, shown, acts }: { readonly item: Item; readonly tab: number; readonly shown: Shown; readonly acts: Acts }) {
  /** The row's own button: the whole row is pressed by it. */
  const main = { type: 'button', 'data-row': item.key, tabIndex: tab, onFocus: () => acts.focused(item), onClick: (event: MouseEvent) => acts.press(item, event) } as const;
  switch (item.kind) {
    case 'session':
      return <SessionRow item={item} tab={tab} shown={shown} acts={acts} />;
    case 'head':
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
    case 'deleted': {
      const { project, until } = item.view;
      const gone = t('{date} 清除', { date: dayName(until).date ?? dayName(until).name });
      return (
        <div role="gridcell" className="hist-row two off">
          <span className="title">
            <span className="line">
              <span className="ell">{called(item.view)}</span>
            </span>
            <small className="ell">{shown.project && project !== '' ? <Named before={`${gone} · `} of={shown.pieces.get(project) ?? [folder(project)]} /> : gone}</small>
          </span>
          <button {...main} className="btn quiet small">
            {t('恢复')}
          </button>
        </div>
      );
    }
    case 'runs': {
      const latest = item.its[0]!;
      const stands = runsStand(item.its, shown.asking, shown.unread);
      const failed = item.its.filter(hasFailed).length;
      // How it stands: the one that waits or runs, else how the latest ended; then how many failed before it.
      const now = item.its.find((one) => shown.waits.has(one.id)) ?? item.its.find((one) => one.running);
      const line = [now === undefined ? t('上次{how}', { how: outcomeOf(latest, shown.asking) }) : lineOf(now, shown.waits.get(now.id), shown.doing[now.id]), failed === 0 || (failed === 1 && hasFailed(latest)) ? undefined : t('{n} 次失败', { n: failed })].filter((part) => part !== undefined && part !== '');
      return (
        <div role="gridcell" className={`hist-row two${!item.open && item.its.some((one) => one.id === shown.active) ? ' here' : ''}`}>
          <Dot stands={stands} />
          <button {...main} className="title" aria-expanded={item.open} title={`${item.name}\n${latest.project}`}>
            <span className="line">
              <span className="ell">{item.name}</span>
              <span className="kind times">
                {t('{n} 次', { n: item.its.length })}
                <Icon name="right" />
              </span>
            </span>
            <small className="ell">{line.join(' · ')}</small>
          </button>
          <End iso={latest.updated} today={item.today} path={projectOf(latest)} shown={shown} />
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
          {run ? null : <End iso={hit.at} path={hit.project} shown={shown} />}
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
