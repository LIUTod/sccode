/** 数据: bringing in what was done elsewhere and a copy of it all; where everything is, how much room it takes, and clearing what comes back by itself. */

import { useCallback, useEffect, useState } from 'react';

import type { Response } from '@sccode/session/protocol';

import { bridge } from '../bridge.ts';
import { failure } from '../client.ts';
import { phrase, t } from '../i18n.ts';
import { causeOf } from '../problems.ts';
import { showPlace } from '../saved.ts';
import { More, Part, Way } from '../sections.tsx';
import { openSessions } from '../sessionsview.ts';
import { actions } from '../store.ts';
import type { Controls } from './controls.ts';
import { nav } from './nav.ts';
import { Path, Row, sizeOf, Stands, usePointed } from './parts.tsx';
import { shortPath } from './paths.ts';

type Kinds = Extract<Response, { room: unknown }>['room'];
interface WindowRoom {
  readonly pictures: number;
  readonly cache: number;
  readonly freed: number;
}
const KINDS: Readonly<Record<string, string>> = {
  sessions: phrase('会话记录'),
  undo: phrase('撤销用的备份'),
  copies: phrase('项目的独立副本'),
  knowledge: phrase('Agent 笔记、技能和自进化记录'),
  browser: phrase('浏览器数据'),
  pictures: phrase('壁纸图片'),
  caches: phrase('缓存'),
  other: phrase('其他'),
};

export const dataControls = {
  home: ({ query }) => {
    const { home = '' } = bridge.about;
    return (
      <Row id="home" query={query ?? ''}>
        <Path path={shortPath(home, bridge.platform)} whole={home} />
        <button type="button" className="btn quiet" aria-label={t('打开文件夹')} onClick={() => void bridge.call('settings.open-home').catch((error: unknown) => actions.fail(t('未能打开文件夹'), error instanceof Error ? error.message : String(error)))}>
          {t('打开')}
        </button>
      </Row>
    );
  },
  copy: ({ query }) => {
    const [state, setState] = useState<{ readonly busy: boolean; readonly path?: string; readonly problem?: string }>({ busy: false });
    const copy = async (): Promise<void> => {
      const to = await bridge.call('settings.pick-folder', t('选择导出位置'));
      if (typeof to !== 'string') return;
      setState({ busy: true });
      const answer = await actions.ask({ kind: 'copy-home', to });
      setState(answer.ok ? { busy: false, path: (answer as { copied: string }).copied } : { busy: false, problem: answer.error });
    };
    return (
      <Row id="copy" query={query ?? ''} note={state.path === undefined ? (state.problem === undefined ? undefined : t('未能导出：{why}', { why: causeOf(state.problem) })) : <Stands how="ok">{t('已导出到 {path}', { path: shortPath(state.path, bridge.platform) })}</Stands>}>
        {state.path === undefined ? (
          <button type="button" className="btn quiet" disabled={state.busy} onClick={() => void copy()}>
            {state.busy ? t('正在导出…') : t('导出…')}
          </button>
        ) : (
          <button type="button" className="btn quiet" onClick={() => void showPlace(state.path!)}>
            {bridge.platform === 'darwin' ? t('在访达中显示') : t('在文件夹中显示')}
          </button>
        )}
      </Row>
    );
  },
} satisfies Controls;

export function Data() {
  const { copy: Copy, home: Home } = dataControls;
  const asked = nav.use((now) => now.row === 'room');
  const [room, setRoom] = useState<{ readonly kind: string; readonly bytes: number }[] | undefined>();
  const [freed, setFreed] = useState<number | undefined>();
  const [busy, setBusy] = useState(false);
  const box = usePointed<HTMLDivElement>('room');
  const bringing = usePointed<HTMLDivElement>('import');
  const read = useCallback(async (clear: boolean): Promise<void> => {
    setBusy(clear);
    let problem: string | undefined;
    const own = (bridge.call('settings.room', clear) as Promise<WindowRoom | undefined>).catch((error: unknown) => void (problem = error instanceof Error ? error.message : String(error)));
    const [answer, window] = await Promise.all([actions.ask({ kind: 'room', ...(clear ? { clear: true as const } : {}) }), own]);
    setBusy(false);
    if (clear) actions.fail(t('未能清除缓存'), failure(answer) ?? problem);
    if (!('room' in answer)) return setRoom([]);
    const kinds = new Map((answer.room as Kinds).map((one) => [one.kind as string, one.bytes]));
    kinds.set('pictures', window?.pictures ?? 0);
    kinds.set('caches', (kinds.get('caches') ?? 0) + (window?.cache ?? 0));
    // What takes no room is not listed.
    setRoom(Object.keys(KINDS).map((kind) => ({ kind, bytes: kinds.get(kind) ?? 0 })).filter((one) => one.bytes > 0));
    if (clear) setFreed((answer.freed ?? 0) + (window?.freed ?? 0));
  }, []);
  useEffect(() => void read(false), [read]);
  const total = (room ?? []).reduce((sum, one) => sum + one.bytes, 0);
  return (
    <>
      <Part name={t('导入和导出')}>
        <div data-row="import" ref={bringing}>
          <Way act="import" name={t('从其他应用导入')} note={t('会话、模型连接、MCP 服务、技能和定时任务')} onPress={() => openSessions({ page: {} })} />
        </div>
        <Copy />
      </Part>
      <Part name={t('存储')} side={room === undefined ? null : <span className="set-total">{t('共 {size}', { size: sizeOf(total) })}</span>}>
        <Home />
        <div ref={box} data-row="room" className="set-room">
          <div className="room-bar" aria-hidden="true">
            {(room ?? []).map((one) => <i key={one.kind} data-kind={one.kind} style={{ flexGrow: Math.max(one.bytes / Math.max(total, 1), 0.012) }} />)}
          </div>
          <More name={t('占用明细')} open={asked}>
            <ul>
              {(room ?? Object.keys(KINDS).map((kind) => ({ kind, bytes: undefined }))).map((one) => (
                <li key={one.kind}>
                  <i data-kind={one.kind} />
                  <span>{t(KINDS[one.kind]!)}</span>
                  <span className="num">{one.bytes === undefined ? '…' : sizeOf(one.bytes)}</span>
                </li>
              ))}
            </ul>
          </More>
        </div>
        <Row id="caches" note={freed === undefined ? undefined : <Stands how="ok">{freed === 0 ? t('没有可清除的缓存') : t('已清除 {size}', { size: sizeOf(freed) })}</Stands>}>
          <button type="button" className="btn quiet" disabled={busy || room === undefined} onClick={() => void read(true)}>
            {busy ? t('正在清除…') : t('清除')}
          </button>
        </Row>
      </Part>
    </>
  );
}
