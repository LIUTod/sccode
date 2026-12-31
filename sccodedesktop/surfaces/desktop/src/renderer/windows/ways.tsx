/**
 * The way of working: the change on trial, with the words it comes from, its turns one by one and the way back; the
 * lines the agent is told of it in every session, each with how it came there, changed or taken out where it stands;
 * and what the next change would be drafted from.
 */

import { Fragment, useLayoutEffect, useRef, useState, type CSSProperties, type KeyboardEvent } from 'react';

import type { GrowthView, TrialView } from '@sccode/session/protocol';

import { Empty, Waiting } from '../controls.tsx';
import { Confirm } from '../floating.tsx';
import { changeLine, endTrial, growth, setGoing, useGrowth } from '../growth.ts';
import { Against, Numbers, Said, SeedChanges, Sides } from '../growthparts.tsx';
import { beganWords, costWords, depthOf, endedWords, isHeading, linesOf, lineWords, marked, percentOf, plain, refusedWords } from '../growthwords.ts';
import { t } from '../i18n.ts';
import { Icon } from '../icons.tsx';
import { tokens } from '../meters.ts';
import { showPlace, showWords } from '../saved.ts';
import { Part } from '../sections.tsx';
import { UpkeepSwitch } from '../settings/growing.tsx';
import { actions, useStore } from '../store.ts';
import { Told } from '../told.tsx';
import { amid, dayAndTime } from '../when.ts';

/** So many lines of it are read at a glance; the rest on asking. */
const FEW = 12;

type Row = GrowthView['seed']['rows'][number];

/** The change on trial: what it changes, in whose words, what came of it so far, and the way back. */
function Trial({ trial }: { readonly trial: TrialView }) {
  const busy = growth.use((state) => state.busy);
  const [only, ...others] = trial.lines;
  // One line is said large; of several each is read as it is.
  const alone = others.length > 0 ? undefined : only === undefined ? trial.why : only.put;
  const rests = trial.lines.some((line) => (line.notes?.length ?? 0) > 0);
  return (
    <section className="g-trial" data-trial={trial.id} aria-label={t('验证中的准则')}>
      <header>
        <p className="g-on">
          {t('验证中 · 第 {n} 轮，满 {of} 轮后决定是否保留', { n: trial.after?.turns ?? 0, of: trial.of })}
          <small>{t('{when} 起', { when: amid(dayAndTime(trial.at)) })}</small>
        </p>
        <button type="button" className="btn quiet small" data-act="end-trial" disabled={busy !== undefined} onClick={() => void endTrial()}>
          {busy === 'trial' ? t('正在改回…') : t('立即改回')}
        </button>
      </header>
      <div className="g-what">
        {alone === undefined ? (
          <SeedChanges trial={trial} />
        ) : (
          <p className="g-one">
            <Told text={plain(alone)} />
          </p>
        )}
        {alone === undefined && rests ? null : trial.words.map((words, at) => <Said key={at} words={words} />)}
        <p className="g-why">
          {only === undefined ? null : <Told text={trial.why} />} <span>{beganWords(trial)}</span>
        </p>
      </div>
      <Sides trial={trial} />
      <details className="g-how">
        <summary>
          <Icon name="right" />
          {t('比较方法')}
        </summary>
        {trial.before === undefined || trial.after === undefined ? null : <Numbers before={trial.before} after={trial.after} names={[t('验证前'), t('验证中')]} />}
        <Against against={trial.against} />
        <p className="muted small">
          {t('验证满 {of} 轮后，与验证前的 {of} 轮比较：撤销、停止和纠正平均每 10 轮多出 1 次以上则改回，否则保留。连续发生的计为 1 次。', { of: trial.of })}
          {t('较小的变化无法识别；少数没有影响的修改也可能被改回。')}
          {trial.tokens === undefined ? '' : costWords(trial.tokens)}
        </p>
      </details>
    </section>
  );
}

/** The words of a line being written: Enter keeps them, Escape leaves without. `trial`: one runs, and ends when they are kept. */
function Writing({ was, trial, onKeep, onLeave }: { readonly was?: string; readonly trial: boolean; readonly onKeep: (text: string) => Promise<string | undefined>; readonly onLeave: () => void }) {
  const [text, setText] = useState(was === undefined ? '' : plain(was));
  const [problem, setProblem] = useState<string | undefined>();
  const [busy, setBusy] = useState(false);
  const box = useRef<HTMLTextAreaElement>(null);
  useLayoutEffect(() => {
    box.current?.focus({ preventScroll: true });
    box.current?.setSelectionRange(text.length, text.length);
  }, []);
  const keep = async (): Promise<void> => {
    if (busy || text.trim() === '') return;
    if (was !== undefined && text.trim() === plain(was)) return onLeave();
    setBusy(true);
    setProblem(await onKeep(marked(text, was)));
    setBusy(false);
  };
  return (
    <div className="mem-edit">
      <textarea
        ref={box}
        rows={1}
        value={text}
        aria-label={was === undefined ? t('添加准则') : t('编辑准则')}
        aria-invalid={problem !== undefined}
        placeholder={t('例如：先说结论，再说依据')}
        onChange={(event) => (setText(event.target.value), setProblem(undefined))}
        onKeyDown={(event: KeyboardEvent) => {
          // Its own keys: Escape leaves the line, not the window.
          event.stopPropagation();
          event.nativeEvent.stopImmediatePropagation();
          if (event.nativeEvent.isComposing) return;
          if (event.key === 'Escape') return onLeave();
          if (event.key !== 'Enter') return;
          event.preventDefault();
          void keep();
        }}
      />
      <div className="mem-foot">
        {problem === undefined ? <small>{trial ? t('保存后验证结束，验证中的准则保留。') : null}</small> : <small className="bad" role="alert">{problem}</small>}
        <button type="button" className="btn quiet small" onClick={onLeave}>
          {t('取消')}
        </button>
        <button type="button" className="btn primary small" disabled={busy || text.trim() === ''} onClick={() => void keep()}>
          {t('保存')}
        </button>
      </div>
    </div>
  );
}

/** What was just changed, until something else is: where, what it was, and what it is now; out, when it is nothing. */
interface Last {
  readonly at: number;
  readonly was: string;
  readonly now?: string;
  /** The whole as this left it: changed since, the way back is in the record of changes. */
  readonly text: string;
}

/** What the agent is told, line by line, but for what is on trial, which stands above. `adding`: one of the person's own is being written. */
function Using({ view, adding, onAdded }: { readonly view: GrowthView; readonly adding: boolean; readonly onAdded: () => void }) {
  const [all, setAll] = useState(false);
  const [editing, setEditing] = useState<number | undefined>();
  const [last, setLast] = useState<Last | undefined>();
  const list = useRef<HTMLUListElement>(null);
  /** The line and the button the keys go on from once it is drawn again. */
  const next = useRef<{ readonly at: number; readonly act: string } | undefined>(undefined);
  useLayoutEffect(() => {
    if (next.current === undefined) return;
    const { at, act } = next.current;
    const button = list.current?.querySelector<HTMLElement>(`[data-at="${String(at)}"] [data-act="${act}"]`);
    if (button === null || button === undefined) return;
    next.current = undefined;
    button.focus({ preventScroll: true });
  });
  const { rows, path } = view.seed;
  const trial = view.trial !== undefined;
  const lines = linesOf(rows).filter(({ from }) => from === undefined || from.id !== view.trial?.id);
  const shown = all || lines.length <= FEW + 3 ? lines : lines.slice(0, FEW);
  const change = async (to: { readonly at: number; readonly was?: string; readonly now?: string }, then?: Omit<Last, 'text'>): Promise<string | undefined> => {
    const why = await changeLine(to);
    if (why === undefined) setLast(then === undefined ? undefined : { ...then, text: growth.get().view?.seed.text ?? '' });
    return why;
  };
  const stands = last !== undefined && last.text === view.seed.text ? last : undefined;
  const gone = stands?.now === undefined ? stands : undefined;
  /** Taken out at once; asked before, when a trial ends by it. */
  const [asking, setAsking] = useState<{ readonly at: Element; readonly row: Row } | undefined>();
  const out = async ({ at, text }: Row): Promise<void> => {
    next.current = { at, act: 'back' };
    const why = await change({ at, was: text }, { at, was: text });
    actions.fail(t('更改未生效'), why);
    if (why !== undefined) next.current = undefined;
  };
  const back = async (): Promise<void> => {
    if (stands === undefined) return;
    next.current = { at: stands.at, act: 'edit' };
    const why = await change({ at: stands.at, now: stands.was, ...(stands.now === undefined ? {} : { was: stands.now }) });
    actions.fail(t('更改未生效'), why);
    if (why !== undefined) next.current = undefined;
  };
  const undo = (
    <button type="button" className="link" data-act="back" onClick={() => void back()}>
      {t('撤销')}
    </button>
  );
  const Gone = gone === undefined ? null : (
    <li key="gone" className="way gone" data-at={gone.at}>
      <p className="mem-text">
        <Told text={plain(gone.was)} />
      </p>
      {undo}
    </li>
  );
  const line = (row: Row) => {
    const { at, text, from } = row;
    if (editing === at)
      return (
        <li key={at} className="way" data-at={at}>
          <Writing
            was={text}
            trial={trial}
            onLeave={() => ((next.current = { at, act: 'edit' }), setEditing(undefined))}
            onKeep={async (now) => {
              const why = await change({ at, was: text, now }, { at, was: text, now });
              if (why === undefined) ((next.current = { at, act: 'edit' }), setEditing(undefined));
              return why;
            }}
          />
        </li>
      );
    const said = lineWords(row);
    const changed = stands?.now !== undefined && stands.at === at;
    const words = (from?.words ?? []).filter((one) => one.text !== '');
    const heading = isHeading(text);
    return (
      <li key={at} className={heading ? 'way h' : 'way'} data-at={at} style={{ '--in': depthOf(text) } as CSSProperties}>
        <p className="mem-text">
          <Told text={plain(text)} />
        </p>
        <span className="way-acts">
          <button type="button" className="icon" data-act="edit" aria-label={t('编辑「{line}」', { line: plain(text) })} title={t('编辑')} onClick={() => setEditing(at)}>
            <Icon name="rename" />
          </button>
          <button type="button" className="icon" data-act="out" aria-label={t('删除「{line}」', { line: plain(text) })} title={t('删除')} onClick={(event) => (trial ? setAsking({ at: event.currentTarget, row }) : void out(row))}>
            <Icon name="trash" />
          </button>
        </span>
        {said.length === 0 && words.length === 0 && !changed ? null : (
          <div className="way-from">
            {words.slice(-1).map((one, k) => (
              <Said key={k} words={one} />
            ))}
            {said.map((one) => (
              <span key={one}>{one}</span>
            ))}
            {changed ? (
              <span className="way-was">
                <span className="ell">{t('原为「{was}」', { was: plain(stands.was) })}</span>
                {undo}
              </span>
            ) : null}
          </div>
        )}
      </li>
    );
  };
  // One taken out stands where it stood: before the line that has its number now.
  const under = gone === undefined ? -1 : shown.findIndex((row) => row.at >= gone.at);
  return (
    <Part
      name={t('使用中|way')}
      count={lines.filter((row) => !isHeading(row.text)).length}
      note={t('每个会话开始时交给 Agent，由手动添加和对话中的纠正形成')}
      side={
        <button type="button" className="btn quiet small" data-act="seed-file" title={t('可直接编辑该文件，保存后立即生效。')} onClick={() => void showPlace(path)}>
          {showWords()}
        </button>
      }
    >
      {adding ? (
        <Writing
          trial={trial}
          onLeave={onAdded}
          onKeep={async (now) => {
            next.current = { at: rows.length, act: 'edit' };
            const why = await change({ at: rows.length, now });
            if (why !== undefined) next.current = undefined;
            else (setAll(true), onAdded());
            return why;
          }}
        />
      ) : null}
      {lines.length === 0 && gone === undefined ? (
        adding ? null : <p className="part-none">{trial ? t('除验证中的准则外，暂无其他内容。') : t('暂无内容。可手动添加，也会根据对话中的纠正自动生成。')}</p>
      ) : (
        <ul className="way-list" ref={list} aria-label={t('使用中|way')}>
          {under < 0 ? [...shown.map(line), Gone] : [...shown.slice(0, under).map(line), Gone, ...shown.slice(under).map(line)]}
        </ul>
      )}
      {shown.length === lines.length ? null : (
        <button type="button" className="part-way show-all" onClick={() => setAll(true)}>
          <span>{t('显示全部 {n} 行', { n: lines.length })}</span>
          <Icon name="down" />
        </button>
      )}
      {asking === undefined ? null : (
        <Confirm at={asking.at} title={t('删除「{line}」？', { line: plain(asking.row.text) })} text={t('删除后验证结束，验证中的准则保留。')} yes={t('删除')} onClose={() => setAsking(undefined)} onYes={() => void out(asking.row)} />
      )}
    </Part>
  );
}

/** What drafting waits for, in a line; undefined: for more to be said, which its dots say. */
function waiting({ drafting }: GrowthView): string | undefined {
  if (drafting.now === true) return t('正在更新…');
  switch (drafting.waits) {
    case 'paused':
      return t('已关闭');
    case undefined:
    case 'today':
      return t('每天最多更新一次');
    case 'trial':
      return t('当前验证结束后更新');
    case 'turns':
      return t('满 {of} 轮对话后开始，现有 {turns} 轮', { turns: drafting.turns, of: drafting.turnsOf });
    case 'tried':
      return t('有新的纠正后更新');
    default:
      return undefined;
  }
}

/** What the next change comes from, and whether there will be one; stopped by itself, why, and the way on. */
function Coming({ view }: { readonly view: GrowthView }) {
  const busy = growth.use((state) => state.busy === 'going');
  const { drafting, ended } = view;
  const { last } = drafting;
  const waits = waiting(view);
  return (
    <Part name={t('下一次更新')} note={t('根据纠正和决定更新，验证 {n} 轮后保留或改回', { n: drafting.turnsOf })}>
      {drafting.state === 'stopped' ? (
        <div className="g-drafting" data-state="stopped">
          <div className="g-row">
            <span className="g-name">
              <i className="state-dot wait" aria-hidden="true" />
              {t('已自动停止')}
            </span>
            <span className="spacer" />
            <button type="button" className="btn primary small" disabled={busy} onClick={() => void setGoing(true)}>
              {t('重新开启')}
            </button>
          </div>
          <p className="muted small">{t('最近 {n} 次更新均未保留，当前使用原来的内容。', { n: view.back.length })}</p>
          {view.back.length === 0 ? null : (
            <ul className="g-backs">
              {view.back.map((trial) => (
                <li key={trial.id}>
                  <span>
                    <Told text={trial.why} />
                  </span>
                  <span className="muted">{trial.ended?.by === 'person' ? t('手动改回') : trial.before === undefined || trial.after === undefined ? '' : `${percentOf(trial.before)} → ${percentOf(trial.after)}`}</span>
                </li>
              ))}
            </ul>
          )}
        </div>
      ) : (
        <div className="g-next" data-act="grow" data-state={drafting.state}>
          <span className="g-three" aria-hidden="true">
            {Array.from({ length: drafting.of }, (_, at) => (
              <i key={at} className={at < drafting.notes ? 'on' : undefined} />
            ))}
          </span>
          <div className="g-coming">
            <span>{t('新的纠正和决定 {n} / {of} 条，满后更新', { n: Math.min(drafting.notes, drafting.of), of: drafting.of })}</span>
            {drafting.said.length === 0 && waits === undefined ? null : (
              <div className="way-from">
                {drafting.said.map((words, at) => (words.text === '' ? <span key={at}>{words.note}</span> : <Said key={at} words={words} />))}
                {waits === undefined ? null : <span>{waits}</span>}
              </div>
            )}
          </div>
          <UpkeepSwitch id="grow" />
        </div>
      )}
      {ended?.ended === undefined ? null : (
        <div className="g-last" data-ended={ended.ended.to}>
          <span>{t('上次验证')}</span>
          <small>
            {dayAndTime(ended.ended.at)}
            {ended.lines.flatMap(({ put }) => (put === undefined ? [] : [<Fragment key={put}> · <Told text={plain(put)} /></Fragment>])).slice(0, 1)}
            {` · ${endedWords(ended) ?? t('验证已结束')}`}
          </small>
        </div>
      )}
      {last === undefined ? null : (
        <div className="g-last">
          <span>{t('上次更新')}</span>
          <small>
            <Told text={last.refused === undefined ? t('{when} · 已开始验证 · {n} token', { when: dayAndTime(last.at), n: tokens(last.tokens) }) : t('{when} · 未采用：{why} · {n} token', { when: dayAndTime(last.at), why: refusedWords(last.refused), n: tokens(last.tokens) })} />
          </small>
        </div>
      )}
    </Part>
  );
}

export function Ways({ adding, onAdded }: { readonly adding: boolean; readonly onAdded: () => void }) {
  const connected = useStore((state) => state.connected);
  useGrowth('view', connected);
  const view = growth.use((state) => state.view);
  if (view === undefined)
    return (
      <div className="late">
        <Waiting />
      </div>
    );
  if (view === null) return <Empty>{t('无法读取。')}</Empty>;
  const { trial } = view;
  return (
    <div className="page-parts g-ways">
      {trial === undefined ? null : <Trial key={trial.id} trial={trial} />}
      <Using view={view} adding={adding} onAdded={onAdded} />
      <Coming view={view} />
    </div>
  );
}
