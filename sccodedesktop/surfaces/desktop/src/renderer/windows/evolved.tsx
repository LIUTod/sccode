/**
 * What grew here as one tree, from the day it began at the root to today at the top: what is remembered at the left,
 * what was learnt at the right. A branch opens where it stands: what it came from, how it was proved, how often it was
 * used; there it is cut, or put back. Many stand on boughs (`evolvetree.ts`), and can be looked through. Under it every
 * change that was made, with the way back from each (`grown.tsx`).
 */

import { Fragment, memo, useDeferredValue, useEffect, useId, useMemo, useRef, useState, type CSSProperties, type KeyboardEvent, type RefObject } from 'react';

import type { LimbDetail, LimbSource, LimbView } from '@sccode/session/protocol';

import { Empty, Segmented, Waiting } from '../controls.tsx';
import { backLimb, cutLimb, evolve, fetchLimb, grove, openLimb, toggled, useEvolving } from '../evolve.ts';
import { MANY, rowsOf, sideOf, sifted, trunkOf, wayTo, type Bough, type Side, type Sift, type TreeRow } from '../evolvetree.ts';
import { cutWords, kindsIn, lowOf, placeWords, proofRows, proofWords, saidOf, usesWords } from '../evolvewords.ts';
import { wordsOf } from '../found.ts';
import { openWords } from '../growth.ts';
import { folderNames } from '../historyrows.ts';
import { t } from '../i18n.ts';
import { bare } from '../notesrows.ts';
import { showMemory, showSkill } from '../panels.tsx';
import { openPage } from '../saved.ts';
import { FindField, More } from '../sections.tsx';
import { useStore } from '../store.ts';
import { openTasks } from '../taskview.ts';
import { Told } from '../told.tsx';
import { dayName } from '../when.ts';
import { scrollerOf } from '../windowed.tsx';
import { Grown } from './grown.tsx';
import { Unread } from './learning.tsx';

/** As high as a row is (`evolve.css`). */
const ROW = 48;
/** So many rows are drawn at first, and so many more whenever the end of those comes near. */
const PART = 40;
/** So many of what one came from are shown at first. */
const SOURCES = 4;

/** What a branch came from: the words in their session, or the page. */
function Source({ source }: { readonly source: LimbSource }) {
  const { words, session, turn, url } = source;
  const where = placeWords(source);
  const said = (
    <>
      <span>
        <Told text={words} />
      </span>
      {where === '' ? null : <small>{where}</small>}
    </>
  );
  if (url !== undefined)
    return (
      <button type="button" className="ev-from" title={url} onClick={() => void openPage(url)}>
        {said}
      </button>
    );
  return session === undefined ? (
    <span className="ev-from">{said}</span>
  ) : (
    <button type="button" className="ev-from" title={t('打开会话')} onClick={() => openWords(session, turn, words)}>
      {said}
    </button>
  );
}

function Sources({ from, by }: { readonly from: readonly LimbSource[]; readonly by: LimbView['by'] }) {
  const [all, setAll] = useState(false);
  if (from.length === 0) return <p>{by === 'person' ? t('手动添加') : t('未记录来源')}</p>;
  const shown = all || from.length <= SOURCES + 1 ? from : from.slice(0, SOURCES);
  return (
    <>
      {shown.map((source, at) => (
        <Source key={at} source={source} />
      ))}
      {shown.length === from.length ? null : (
        <button type="button" className="link" onClick={() => setAll(true)}>
          {t('显示其余 {n} 条', { n: from.length - shown.length })}
        </button>
      )}
    </>
  );
}

/** Where a branch is looked after, besides here. */
function placeOf(limb: LimbView, path: string | undefined): { readonly name: string; readonly go: () => void } {
  switch (limb.kind) {
    case 'skill':
      return { name: t('查看技能|limb'), go: () => showSkill(path) };
    case 'schedule':
      return { name: t('查看任务'), go: () => openTasks({ page: 'list' }) };
    case 'rule':
      return { name: t('查看行为准则'), go: () => showMemory('ways') };
    case 'note':
      return { name: t('查看 Agent 笔记'), go: () => showMemory('notes', limb.name) };
  }
}

/** What stands behind a branch, and the key that cuts it, or puts it back. */
function Behind({ limb, detail, id }: { readonly limb: LimbView; readonly detail: LimbDetail | null | undefined; readonly id: string }) {
  const busy = evolve.use((now) => now.busy);
  const cut = limb.state === 'cut';
  const proof = detail === null || detail === undefined ? undefined : proofWords(detail.proof, limb.state);
  const rows = proofRows(detail?.proof);
  const uses = usesWords(limb);
  const place = placeOf(limb, detail?.path);
  return (
    <div className="ev-detail" id={id} role="region" aria-label={bare(limb.name)}>
      {detail === undefined ? (
        <Waiting />
      ) : detail === null ? (
        <Empty>{t('无法读取。')}</Empty>
      ) : (
        <dl>
          <dt>{t('来源')}</dt>
          <dd>
            <Sources from={detail.from} by={limb.by} />
          </dd>
          {proof === undefined ? null : (
            <>
              <dt>{t('验证')}</dt>
              <dd>
                <p>{proof}</p>
                {rows.length === 0 ? null : (
                  <table className="ev-runs">
                    <thead>
                      <tr>
                        <th scope="col">{t('重做的任务')}</th>
                        <th scope="col">{t('之前|proof')}</th>
                        <th scope="col">{t('之后|proof')}</th>
                      </tr>
                    </thead>
                    <tbody>
                      {rows.map(({ task, other, before, after }, at) => (
                        <tr key={at}>
                          <th scope="row">{other ? t('{task}（无关任务）', { task }) : task}</th>
                          <td>{before}</td>
                          <td>
                            <b>{after}</b>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                )}
              </dd>
            </>
          )}
          {uses === undefined ? null : (
            <>
              <dt>{t('使用|limb')}</dt>
              <dd>
                <p>{uses}</p>
              </dd>
            </>
          )}
          {detail.cut === undefined ? null : (
            <>
              <dt>{t('裁剪')}</dt>
              <dd>
                <p>
                  {cutWords(detail.cut)}
                  {detail.cut.why === undefined ? null : <small>{detail.cut.why}</small>}
                </p>
              </dd>
            </>
          )}
        </dl>
      )}
      <div className="ev-keys">
        <button type="button" className="btn quiet small" data-act={cut ? 'back-limb' : 'cut-limb'} disabled={busy !== undefined} onClick={() => void (cut ? backLimb(limb.id) : cutLimb(limb.id))}>
          {busy === limb.id ? t('正在处理…') : cut ? t('恢复') : t('裁剪')}
        </button>
        {cut && limb.kind !== 'skill' ? null : (
          <button type="button" className="btn plain small" onClick={place.go}>
            {place.name}
          </button>
        )}
      </div>
    </div>
  );
}

function Tip({ limb, open, on, behind }: { readonly limb: LimbView; readonly open: boolean; readonly on: string | undefined; readonly behind: string }) {
  return (
    <button type="button" className="ev-tip" data-side={sideOf(limb.kind)} data-state={limb.state} data-limb={limb.id} aria-expanded={open} aria-controls={open ? behind : undefined} title={bare(limb.name)} onClick={() => (open ? grove.set({ at: undefined }) : openLimb(limb, on))}>
      <b>
        <Told text={limb.name} />
      </b>
      <small>{lowOf(limb)}</small>
    </button>
  );
}

const TURNED = 'translate(112 0) scale(-1 1)';
/** A branch from the trunk up to where its name stands; a cut one ends half way. */
function Branch({ limb }: { readonly limb: LimbView }) {
  const cut = limb.state === 'cut';
  return (
    <g className="ev-branch" data-state={limb.state} transform={sideOf(limb.kind) === 'left' ? TURNED : undefined}>
      <path d={cut ? 'M56 45C56 32 64 24 82 21.5' : 'M56 45C56 29 70 20 104 20'} />
      {cut ? <path d="M80.5 16.5l3.5 10" /> : <circle cx="107" cy="20" r="3.5" />}
    </g>
  );
}

function BoughTip({ bough, name, side, open }: { readonly bough: Bough; readonly name: string; readonly side: Side; readonly open: boolean }) {
  return (
    <button type="button" className="ev-tip ev-bough" data-side={side} data-bough={bough.id} aria-expanded={open} title={name} onClick={() => grove.set((now) => ({ open: toggled(now.open, bough.id), whole: now.whole.filter((one) => one !== bough.id) }))}>
      <b>
        {name}
        <i>{bough.limbs.length}</i>
      </b>
      <small>{kindsIn(bough.limbs)}</small>
    </button>
  );
}

/** One height of the trunk with what grows from it, and what stands behind it where that is opened. `grows`: how long after the others it comes, as the tree is first drawn; `at`: the opened one of its branches. */
const Height = memo(function Height({ row, trunk, grows, at, opened, name, detail }: { readonly row: TreeRow; readonly trunk: string; readonly grows: number | undefined; readonly at: string | undefined; readonly opened: boolean; readonly name: string; readonly detail: LimbDetail | null | undefined }) {
  const { left, right, bough, side, step, more } = row;
  const id = useId();
  const limb = [left, right].find((one) => one !== undefined && one.id === at);
  const slot = (here: Side, its: LimbView | undefined) =>
    its !== undefined ? <Tip limb={its} open={limb === its} on={row.on} behind={id} /> : bough !== undefined && side === here ? <BoughTip bough={bough} name={name} side={here} open={opened} /> : null;
  return (
    <Fragment>
      <div className="ev-row" data-row={grows === undefined ? 'late' : bough !== undefined ? 'bough' : step !== undefined ? 'in' : undefined} style={grows === undefined ? undefined : ({ '--i': grows } as CSSProperties)}>
        <span>{slot('left', left)}</span>
        <svg viewBox="0 0 112 48" preserveAspectRatio="none" aria-hidden="true">
          <path className="ev-trunk" d={trunk} />
          {left === undefined ? null : <Branch limb={left} />}
          {right === undefined ? null : <Branch limb={right} />}
          {bough === undefined ? null : (
            <g className="ev-branch ev-thick" transform={side === 'left' ? TURNED : undefined}>
              <path d="M56 46C56 29 68 20 100 20" />
              <circle cx="105" cy="20" r="5" />
            </g>
          )}
        </svg>
        <span>
          {slot('right', right)}
          {more === undefined ? null : (
            <button type="button" className="link ev-more" data-more={more.bough} onClick={() => grove.set((now) => ({ whole: [...now.whole, more.bough] }))}>
              {t('显示其余 {n} 条', { n: more.count })}
            </button>
          )}
        </span>
      </div>
      {limb === undefined ? null : <Behind limb={limb} detail={detail} id={id} />}
    </Fragment>
  );
});

/** Draws the first of many rows, and more whenever the end of those is near the view; `least`: as many at any rate. */
function useDrawn(count: number, least: number): readonly [drawn: number, rest: RefObject<HTMLDivElement | null>] {
  const [asked, setAsked] = useState(PART);
  const rest = useRef<HTMLDivElement>(null);
  const drawn = Math.min(count, Math.max(asked, least));
  useEffect(() => {
    if (rest.current === null) return;
    const watch = new IntersectionObserver((seen) => void (seen.at(-1)?.isIntersecting === true && setAsked(drawn + PART)), { root: scrollerOf(rest.current), rootMargin: '400px' });
    watch.observe(rest.current);
    return () => watch.disconnect();
  }, [drawn, count]);
  return [drawn, rest];
}

/** The keys go from one name to the next, whichever side it is on. */
function walk(event: KeyboardEvent<HTMLElement>): void {
  if (!['ArrowDown', 'ArrowUp', 'Home', 'End'].includes(event.key)) return;
  const all = [...event.currentTarget.querySelectorAll<HTMLElement>('.ev-tip, .ev-more')];
  const at = all.indexOf(event.target as HTMLElement);
  if (at < 0) return;
  event.preventDefault();
  all[event.key === 'Home' ? 0 : event.key === 'End' ? all.length - 1 : Math.min(all.length - 1, Math.max(0, at + (event.key === 'ArrowDown' ? 1 : -1)))]?.focus();
}

function Rows({ rows, began, found, grows, settled }: { readonly rows: readonly TreeRow[]; readonly began: string | undefined; readonly found: boolean; /** Still growing, as the page is entered. */ readonly grows: boolean; readonly settled: () => void }) {
  const at = grove.use((now) => now.at?.id);
  const on = grove.use((now) => now.on);
  const open = grove.use((now) => now.open);
  const wanted = grove.use((now) => now.wanted);
  const details = evolve.use((now) => now.details);
  const names = useMemo(() => folderNames(rows.flatMap(({ bough }) => (bough === undefined || bough.id === 'week' || bough.id === 'all' ? [] : [bough.id]))), [rows]);
  const called = (bough: Bough | undefined): string => (bough === undefined ? '' : bough.id === 'week' ? t('最近 7 天') : bough.id === 'all' ? t('所有项目') : (names.get(bough.id) ?? bough.id));
  const target = wanted === undefined ? -1 : rows.findIndex(({ left, right }) => left?.id === wanted || right?.id === wanted);
  const [drawn, rest] = useDrawn(rows.length, target + 1);
  const box = useRef<HTMLDivElement>(null);
  // Asked for from elsewhere: in sight, with the keys on it.
  useEffect(() => {
    if (target < 0) return;
    const its = [...(box.current?.querySelectorAll<HTMLElement>('[data-limb]') ?? [])].find((one) => one.dataset['limb'] === wanted);
    its?.focus({ preventScroll: true });
    its?.scrollIntoView({ block: 'center' });
    grove.set({ wanted: undefined });
  }, [target, wanted]);
  // It has grown once the last of its branches stands.
  useEffect(() => {
    if (!grows) return;
    let here = true;
    void Promise.allSettled(box.current?.getAnimations({ subtree: true }).map((one) => one.finished) ?? []).then(() => here && settled());
    return () => void (here = false);
  }, [grows]);
  const its = at === undefined ? [] : rows.filter(({ left, right }) => left?.id === at || right?.id === at);
  const opened = (its.find((row) => row.on === on) ?? its[0])?.key;
  const boughs = !found && rows.some((row) => row.bough !== undefined);
  return (
    <div className="ev-tree" ref={box} role="group" aria-label={t('进化清单')} data-grows={grows || undefined} onKeyDown={walk} onClickCapture={settled}>
      <div className="ev-sides">
        <span>{boughs ? '' : t('记住的')}</span>
        <i>{t('今天')}</i>
        <span>{boughs ? '' : t('学会的')}</span>
      </div>
      {rows.slice(0, drawn).map((row, n) => {
        const here = row.key === opened ? at : undefined;
        return <Height key={row.key} row={row} trunk={trunkOf(n, rows.length)} grows={n >= PART ? undefined : Math.min(12, row.step ?? rows.length - n)} at={here} opened={row.bough !== undefined && open.includes(row.bough.id)} name={called(row.bough)} detail={here === undefined ? undefined : details[here]} />;
      })}
      {drawn < rows.length ? <div ref={rest} style={{ height: (rows.length - drawn) * ROW }} /> : null}
      <div className="ev-root">
        <i />
        {began === undefined ? null : <span>{began}</span>}
      </div>
    </div>
  );
}

const SIFTS: readonly Sift[] = ['all', 'on', 'trying', 'cut'];

function Tree({ limbs, began }: { readonly limbs: readonly LimbView[]; readonly began: string | undefined }) {
  const { sift, query, open, whole, wanted, at } = grove.use((now) => now);
  // Only as the page is entered: from the first thing done here on, what is shown is there at once.
  const [grows, setGrows] = useState(true);
  const settled = (): void => setGrows(false);
  const typed = useDeferredValue(query);
  const words = useMemo(() => wordsOf(typed), [typed]);
  const now = useMemo(() => new Date(), [limbs]);
  const shown = useMemo(() => sifted(limbs, sift, words, saidOf, at), [limbs, sift, words, at]);
  const rows = useMemo(() => rowsOf(shown, { open, whole, found: words.length > 0, held: at }, now), [shown, open, whole, words, now, at]);
  // Asked for from elsewhere: nothing keeps it out of sight, and it is opened.
  useEffect(() => {
    if (wanted === undefined) return;
    const limb = limbs.find((one) => one.id === wanted);
    if (limb === undefined) return grove.set({ wanted: undefined });
    const way = wayTo(limb, limbs, now);
    grove.set((its) => ({ sift: 'all', query: '', open: way.open === undefined || its.open.includes(way.open) ? its.open : [...its.open, way.open], whole: way.whole === undefined || its.whole.includes(way.whole) ? its.whole : [...its.whole, way.whole] }));
    openLimb(limb, way.open);
  }, [wanted, limbs]);
  const count = (of: Sift): number => (of === 'all' ? limbs.length : limbs.filter((one) => one.state === of).length);
  const name = (of: Sift): string => (of === 'all' ? t('全部|limbs') : of === 'on' ? t('在用|limb') : of === 'trying' ? t('验证中|limb') : t('已裁剪|limb'));
  const since = began === undefined ? undefined : t('{date} 开始使用', { date: dayName(began).date ?? dayName(began).name });
  if (limbs.length === 0)
    return (
      <>
        <div className="ev-tree ev-new" data-grows="true">
          <div className="ev-sides">
            <span />
            <i>{t('今天')}</i>
            <span />
          </div>
          <div className="ev-row">
            <span />
            <svg viewBox="0 0 112 48" aria-hidden="true">
              <path className="ev-trunk" d={trunkOf(0, 1)} />
            </svg>
            <span />
          </div>
          <div className="ev-root">
            <i />
            {since === undefined ? null : <span>{since}</span>}
          </div>
        </div>
        <div className="page-none ev-none">
          <p>{t('暂无条目')}</p>
          <small>{t('会话中的纠正、决定和反复出错的步骤会在此记为条目。')}</small>
        </div>
      </>
    );
  return (
    <>
      <header className="ev-head">
        <p>{t('来自会话中的纠正、决定和反复出错的步骤。')}</p>
        <div className="ev-sift">
          <Segmented label={t('显示的条目')} value={sift} onChange={(to) => (settled(), grove.set({ sift: to, at: undefined }))} options={SIFTS.map((value) => ({ value, name: name(value), count: count(value) }))} />
          {limbs.length > MANY || query !== '' ? <FindField className="ev-find" label={t('搜索进化清单')} value={query} onChange={(to) => (settled(), grove.set({ query: to, at: undefined }))} field={{ placeholder: t('搜索|limbs') }} /> : null}
        </div>
      </header>
      {rows.length === 0 ? (
        <div className="page-none">
          <p>{t('没有匹配的条目。')}</p>
          <button type="button" className="btn quiet small" onClick={() => (settled(), grove.set({ sift: 'all', query: '' }))}>
            {t('清除条件')}
          </button>
        </div>
      ) : (
        <Rows key={`${sift} ${String(words.length > 0)}`} rows={rows} began={since} found={words.length > 0} grows={grows} settled={settled} />
      )}
    </>
  );
}
export function Evolved() {
  const connected = useStore((state) => state.connected);
  useEvolving('tree', connected);
  const tree = evolve.use((now) => now.tree);
  const off = evolve.use((now) => now.learning?.on === false);
  // The branch left open is read again with the page.
  useEffect(() => {
    const { at, wanted } = grove.get();
    if (connected && at !== undefined && wanted === undefined) void fetchLimb(at.id);
  }, [connected]);
  return (
    <div className="ev-page">
      {tree === undefined ? (
        <div className="late">
          <Waiting />
        </div>
      ) : tree === null ? (
        <Unread part="tree" />
      ) : (
        <Tree limbs={tree.limbs} began={tree.began} />
      )}
      {off ? <p className="part-foot">{t('自行学习已关闭：在用的条目继续使用；空闲时不再回看会话、编写技能。')}</p> : null}
      <div className="ev-record">
        <More name={t('变化记录')} now={t('每次修改的时间、内容和依据，可单独撤销')} open={tree === null}>
          <Grown />
        </More>
      </div>
    </div>
  );
}
