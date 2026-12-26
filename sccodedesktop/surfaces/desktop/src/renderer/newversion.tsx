/**
 * A new version, where the person sees it: a button in the rail over the settings, there only while there is something to
 * do about one, and a card beside it with the three things that can be said: now, not now, no more of this. What is new
 * in it is on its page. How updates stand is the main process's (`main/platform/updates/updater.ts`).
 */

import { useEffect, useRef, useState, type ReactNode } from 'react';

import type { UpdateState } from '../main/platform/updates/updater.ts';
import { bench } from './bench.ts';
import { bridge } from './bridge.ts';
import { Floating } from './floating.tsx';
import { t } from './i18n.ts';
import { Icon } from './icons.tsx';
import { megabytes, putOffUpdate, sayUpdate, setUpdates, troubleOf, updatePage, useUpdates } from './settings/updates.tsx';
import { atWork } from './standing.ts';
import { actions } from './store.ts';
import { showsUpdate } from './updateshown.ts';

export const RAIL_UPDATE = 'update';

/** Whether there is something to do about a new version. */
export function useNewVersion(): boolean {
  const state = useUpdates();
  const before = useRef(false);
  before.current = showsUpdate(state, before.current);
  return before.current;
}

/** Its button. Its place opens in the rail, so what stands under it does not jump. */
export function RailUpdate({ shown, stop, onFocus }: { readonly shown: boolean; readonly stop: boolean; readonly onFocus: () => void }) {
  const state = useUpdates();
  const [open, setOpen] = useState(false);
  const button = useRef<HTMLButtonElement>(null);
  if (state === undefined) return null;
  // What went wrong is read in its card: the button stays as long as that is open.
  const there = shown || open;
  const busy = state.phase === 'fetching' || state.phase === 'waiting';
  return (
    <>
      <div className={`rail-fold rail-up${there ? '' : ' shut'}`}>
        <div>
          <button ref={button} type="button" className={`rail-btn new${open ? ' on' : ''}`} data-rail={RAIL_UPDATE} tabIndex={stop ? 0 : -1} aria-label={t('更新，有新版本 {version}', { version: state.version ?? '' })} aria-haspopup="dialog" aria-expanded={open} onFocus={onFocus} onClick={() => setOpen(!open)}>
            <span className="face">
              <Icon name="renew" />
              {!busy ? null : (
                <svg className={`up-ring${state.phase === 'waiting' ? ' up-waits' : ''}`} viewBox="0 0 32 32" aria-hidden="true">
                  <circle cx="16" cy="16" r="15" pathLength="100" style={{ strokeDashoffset: state.phase === 'waiting' ? 75 : 100 - doneOf(state) }} />
                </svg>
              )}
            </span>
            <span className="name" aria-hidden="true">
              {t('更新|rail')}
            </span>
          </button>
        </div>
      </div>
      {open ? <UpdateCard at={button.current!} beside onClose={() => setOpen(false)} /> : null}
    </>
  );
}

/** How much of it is fetched, of a hundred. */
const doneOf = (state: UpdateState): number => ((state.got ?? 0) / Math.max(1, state.size ?? 1)) * 100;

/** What can be done about it, and what comes of it. */
export function UpdateCard({ at, beside = false, onClose }: { readonly at: Element; readonly beside?: boolean; readonly onClose: () => void }) {
  const state = useUpdates();
  const running = bench.use((now) => atWork(now.doing).running);
  const phase = state?.phase;
  // Nothing is left to say of it: the release was taken back while this was open.
  const over = state === undefined || phase === 'idle' || phase === 'latest';
  useEffect(() => void (over && onClose()), [over]);
  if (over) return null;
  const { version = '', current, byHand, trouble } = state;
  const key = (act: string, name: string, run: () => void, kind = 'bare') => (
    <button type="button" className={`btn ${kind}`} data-act={act} onClick={run}>
      {name}
    </button>
  );
  const now = (name: string) => key('update-now', name, () => sayUpdate('install'), 'primary');
  const others = (
    <>
      {key('update-later', t('暂不更新'), () => {
        onClose();
        putOffUpdate();
        actions.say(t('更新按钮将在 24 小时后再次显示'));
      }, 'quiet')}
      {key('update-never', t('不再提醒'), () => {
        onClose();
        setUpdates({ remind: false });
        actions.say(t('已关闭更新提醒，可在「设置 → 关于」中更新或重新开启'));
      })}
    </>
  );
  const [fact, keys]: readonly [ReactNode, ReactNode] =
    phase === 'waiting'
      ? [bridge.platform === 'win32' && running > 0 ? t('{n} 个会话正在运行，结束后自动更新并重新打开窗口。', { n: running }) : t('有任务在运行或有待处理项，全部结束后自动更新并重新打开窗口。'), key('update-wait', t('取消更新'), () => sayUpdate('wait'), 'quiet')]
      : phase === 'fetching'
        ? [t('下载完成后会重新打开窗口。'), null]
        : phase === 'checking'
          ? [t('正在检查'), null]
          : phase === 'failed' && trouble !== undefined
            ? [<><b>{troubleOf(state)[0]}</b>{troubleOf(state)[1]}</>, key('update-now', t('重试'), () => sayUpdate('install'), 'quiet')]
            : byHand
              ? [t('当前安装方式不能自动更新，可在下载页获取新版本。'), <>{key('update-page', t('打开下载页'), () => void updatePage(), 'primary')}{others}</>]
              : [phase === 'found' ? t('下载完成后会重新打开窗口。') : t('安装包已下载。更新时会重新打开窗口。'), <>{now(t('立即更新'))}{others}</>];
  return (
    <Floating at={at} role="dialog" beside={beside} className="up-card" label={t('有新版本 {version}', { version })} first={keys === null ? '.link' : '.up-keys .btn'} onClose={onClose}>
      <header>
        <h2>{t('有新版本 {version}', { version })}</h2>
        <small>{t('当前 {version}', { version: current })}</small>
      </header>
      <button type="button" className="link" data-act="update-notes" onClick={() => void updatePage()}>
        {t('查看详细更新说明')}
        <Icon name="external" />
      </button>
      {phase !== 'fetching' ? null : (
        <div className="up-got">
          <div className="meter" role="progressbar" aria-label={t('正在下载 {version}', { version })} aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.floor(doneOf(state))}>
            <i style={{ transform: `translateX(${String(doneOf(state) - 100)}%)` }} />
          </div>
          <span className="num" aria-hidden="true">{`${megabytes(state.got ?? 0)} / ${megabytes(state.size ?? 0)} MB`}</span>
        </div>
      )}
      <p role="status">{fact}</p>
      {keys === null ? null : <div className="up-keys">{keys}</div>}
    </Floating>
  );
}
