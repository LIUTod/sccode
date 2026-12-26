/**
 * Updates, under the version. The main process looks, fetches and installs
 * (`main/platform/updates/`); this shows how that stands and passes on what the person says. Where there are none to
 * be had — while developing, or before the releases have an address — nothing is shown.
 */

import { useEffect, useState } from 'react';

import type { UpdateState } from '../../main/platform/updates/updater.ts';
import { bridge } from '../bridge.ts';
import { Segmented, Switch } from '../controls.tsx';
import { phrase, sentences, t } from '../i18n.ts';
import { live } from '../live.ts';
import { Markdown } from '../markdown.tsx';
import { getPrefs } from '../prefs.ts';
import { openPage } from '../saved.ts';
import { actions } from '../store.ts';
import { dayAndTime } from '../when.ts';
import type { Controls } from './controls.ts';
import { Row } from './parts.tsx';

/** How it stands, as the main process last said. */
export const updates = live<{ readonly state?: UpdateState | undefined }>({});
let following = false;
function follow(): void {
  if (following) return;
  following = true;
  bridge.on('updates.state', (state) => updates.set({ state: state as UpdateState }));
  void bridge.call('updates.state').then((state) => state !== undefined && state !== null && updates.set({ state: state as UpdateState }));
}

// The words in this table are keys, translated where they are shown.
const TROUBLES: Readonly<Record<NonNullable<UpdateState['trouble']>, readonly [what: string, then: string]>> = {
  network: [phrase('无法连接更新服务器'), phrase('检查网络连接后重试。')],
  signature: [phrase('更新信息的签名无效'), phrase('未下载任何文件。稍后重试；多次出现时，从下载页获取新版本。')],
  damaged: [phrase('下载的文件未通过校验'), phrase('文件已删除，当前版本不受影响。')],
  space: [phrase('磁盘空间不足，无法下载更新'), phrase('释放空间后重试。')],
  install: [phrase('版本 {version} 未能启动，已恢复到 {current}'), phrase('不会再自动安装此版本。')],
};
export const megabytes = (bytes: number): string => (bytes / 1_000_000).toFixed(1);
export const sayUpdate = (what: 'check' | 'download' | 'install' | 'wait'): void => void bridge.call(`updates.${what}`);
/** What went wrong, and what comes of it. */
export const troubleOf = ({ trouble = 'network', version = '', current }: UpdateState): readonly [what: string, then: string] => [t(TROUBLES[trouble][0], { version, current }), t(TROUBLES[trouble][1])];

/** The page of the new version: what is new in it, and its files to fetch by hand. */
export const updatePage = (): Promise<void> => bridge.call('updates.page').then((address) => (typeof address === 'string' ? openPage(address) : undefined));

const keeps = (what: string, ...args: unknown[]): void => void bridge.call(what, ...args).then((kept) => kept === false && actions.fail(t('设置未保存'), '', t('重新打开 sccode 后恢复为之前的设置。')));
export const setUpdates = (change: { readonly auto?: boolean; readonly channel?: string; readonly remind?: boolean }): void => keeps('updates.set', change);
export const putOffUpdate = (): void => keeps('updates.later');

export function useUpdates(): UpdateState | undefined {
  useEffect(follow, []);
  return updates.use((now) => now.state);
}

export const updateControls = {
  update: ({ query }) => {
    const state = useUpdates();
    if (state === undefined) return null;
    const { phase, checkedAt } = state;
    const when = checkedAt === undefined ? undefined : dayAndTime(checkedAt);
    const looked = phase === 'checking' ? t('正在检查') : when === undefined ? t('尚未检查') : phase === 'ready' && state.trouble !== undefined ? troubleOf(state)[0] : phase === 'latest' ? t('已是最新版本 · 上次检查：{when}', { when }) : t('上次检查：{when}', { when });
    return (
      <Row id="update" query={query ?? ''} note={looked}>
        <button type="button" className="btn quiet" disabled={['checking', 'fetching', 'waiting'].includes(phase)} onClick={() => sayUpdate('check')}>
          {t('检查更新')}
        </button>
      </Row>
    );
  },
  autoUpdate: ({ query }) => {
    const state = useUpdates();
    if (state === undefined) return null;
    return (
      <Row id="autoUpdate" query={query ?? ''} note={state.auto ? undefined : t('仅在点击「检查更新」时查找新版本')}>
        <Switch label={t('自动下载更新')} on={state.auto} onChange={(on) => setUpdates({ auto: on })} />
      </Row>
    );
  },
  remindUpdate: ({ query }) => {
    const state = useUpdates();
    if (state === undefined) return null;
    return (
      <Row id="remindUpdate" query={query ?? ''}>
        <Switch label={t('更新提醒')} on={state.remind} onChange={(on) => setUpdates({ remind: on })} />
      </Row>
    );
  },
  channel: ({ query }) => {
    const state = useUpdates();
    if (state?.previews !== true) return null;
    return (
      <Row id="channel" query={query ?? ''}>
        <Segmented<UpdateState['channel']>
          label={t('更新通道')}
          options={[
            { value: 'stable', name: t('稳定') },
            { value: 'preview', name: t('预览') },
          ]}
          value={state.channel}
          onChange={(to) => setUpdates({ channel: to })}
        />
      </Row>
    );
  },
} satisfies Controls;

/** Looking for a new version, and how one stands. */
export function Updates() {
  const state = useUpdates();
  const { update: Update, autoUpdate: Auto, remindUpdate: Remind, channel: Channel } = updateControls;
  if (state === undefined) return null;
  return (
    <>
      <Update />
      <Auto />
      <Remind />
      <Channel />
      {/* Read aloud when it changes, except for how far a download is. */}
      <div role="status">
        <Now state={state} />
      </div>
    </>
  );
}

function Now({ state }: { readonly state: UpdateState }) {
  const { phase, version = '', current, trouble, byHand } = state;
  const [open, setOpen] = useState(false);
  const button = (name: string, what: 'page' | Parameters<typeof sayUpdate>[0], primary = true) => (
    <button type="button" className={`btn small ${primary ? 'primary' : 'quiet'}`} onClick={() => (what === 'page' ? void updatePage() : sayUpdate(what))}>
      {name}
    </button>
  );
  const notes = state.notes?.[getPrefs().language] ?? '';
  const said =
    phase === 'found'
      ? { dot: 'unread', what: t('有新版本 {version}', { version }), act: byHand ? button(t('打开下载页'), 'page') : button(t('下载'), 'download'), why: byHand ? t('当前安装方式不能自动更新，可在下载页获取新版本。') : undefined }
      : phase === 'fetching'
        ? { dot: 'running', what: t('正在下载 {version}', { version }), act: <span className="num" aria-hidden="true">{`${megabytes(state.got ?? 0)} / ${megabytes(state.size ?? 0)} MB`}</span>, why: undefined }
        : phase === 'ready'
          ? { dot: 'ok', what: t('有新版本 {version}，重启后生效', { version }), act: button(t('立即重启'), 'install'), why: sentences(bridge.platform === 'win32' ? t('已下载。安装时后台服务需要退出，因此在运行中的任务结束后安装。') : t('已下载。重启会重新打开窗口，后台服务在运行中的任务结束后更新。'), !state.held && t('不重启时，下次打开 sccode 时安装。')) }
          : phase === 'waiting'
            ? { dot: 'running', what: t('等待任务结束后重启，安装 {version}', { version }), act: button(t('取消'), 'wait', false), why: t('有任务在运行或有待处理项，全部结束后自动重启。') }
            : phase === 'failed' && trouble !== undefined
              ? { dot: 'bad', what: troubleOf(state)[0], act: button(t('重试'), 'check', false), why: troubleOf(state)[1] }
              : undefined;
  if (said === undefined) return null;
  return (
    <div className="update">
      <div className="line">
        <span className="slot">
          <i className={`dot still ${said.dot}`} />
        </span>
        <span className="grow">{said.what}</span>
        {said.act}
      </div>
      {phase !== 'fetching' ? null : (
        <div className="meter" role="progressbar" aria-label={t('正在下载 {version}', { version })} aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.floor(((state.got ?? 0) / Math.max(1, state.size ?? 1)) * 100)}>
          <i style={{ transform: `translateX(${String(((state.got ?? 0) / Math.max(1, state.size ?? 1) - 1) * 100)}%)` }} />
        </div>
      )}
      {said.why === undefined ? null : <p className="why">{said.why}</p>}
      {notes === '' || phase === 'failed' ? null : (
        <>
          <button type="button" className="btn quiet small notes" aria-expanded={open} onClick={() => setOpen(!open)}>
            {t('更新内容')}
          </button>
          {open ? (
            <div className="prose">
              <Markdown text={notes} />
            </div>
          ) : null}
        </>
      )}
    </div>
  );
}
