/**
 * What sites keep in the browser (sign-ins, data): each with how much, cleared one at a time, or all of it at once.
 * It stands where the list of pages does, or over an empty browser. A site is cleared for every session, so its pages
 * close whosever they are: said, and asked, before.
 */

import { useCallback, useEffect, useRef, useState, type KeyboardEvent } from 'react';

import { failure } from '../client.ts';
import { Confirm } from '../floating.tsx';
import { t } from '../i18n.ts';
import { deed, failureOf } from '../pages.ts';
import { causeOf } from '../problems.ts';
import { sizeOf } from '../settings/parts.tsx';
import { actions } from '../store.ts';
import { ago } from '../when.ts';

interface Site {
  readonly site: string;
  readonly cookies: number;
  readonly bytes: number;
  readonly opened?: string;
}

export function Sites({ session, onBack, onClose }: { readonly session: string; readonly onBack?: () => void; readonly onClose: () => void }) {
  const box = useRef<HTMLDivElement>(null);
  const [sites, setSites] = useState<readonly Site[] | undefined>();
  const [problem, setProblem] = useState<string | undefined>();
  /** What is about to be cleared, a site or all of it, and the button it was asked with. */
  const [asked, setAsked] = useState<{ readonly site: string | true; readonly at: Element } | undefined>();
  /** What is being cleared. */
  const [busy, setBusy] = useState<string | true | undefined>();
  const read = useCallback(async (): Promise<void> => {
    const answer = await actions.ask({ kind: 'browser-sites', session });
    const why = failure(answer);
    setProblem(why === undefined ? undefined : failureOf(why));
    if ('sites' in answer) setSites(answer.sites);
  }, [session]);
  useEffect(() => void read(), [read]);
  useEffect(() => {
    box.current?.focus({ preventScroll: true });
    const away = (event: MouseEvent): void => {
      if ((event.target as HTMLElement).closest('.pages-pop, [data-act="sites"]') === null) onClose();
    };
    window.addEventListener('mousedown', away);
    return () => window.removeEventListener('mousedown', away);
  }, [onClose]);
  const clear = async (site?: string): Promise<void> => {
    setBusy(site ?? true);
    const done = await deed(session, { what: 'clear', ...(site === undefined ? {} : { site }) });
    if (done && site === undefined) return onClose();
    await read();
    setBusy(undefined);
    box.current?.focus({ preventScroll: true });
  };
  const keys = (event: KeyboardEvent): void => {
    const by = event.key === 'ArrowDown' ? 1 : event.key === 'ArrowUp' ? -1 : 0;
    if (by === 0) return;
    event.preventDefault();
    const items = [...(box.current?.querySelectorAll<HTMLElement>('.site .btn') ?? [])];
    items[(items.indexOf(document.activeElement as HTMLElement) + by + items.length) % items.length]?.focus();
  };
  return (
    <div className="pages-pop sites" role="dialog" aria-label={t('网站数据')} tabIndex={-1} ref={box} onKeyDown={keys}>
      <div className="ph">{sites === undefined || sites.length === 0 ? t('网站数据') : t('网站数据 · {n} 个网站', { n: sites.length })}</div>
      {problem !== undefined ? <p className="none">{t('浏览器未能启动：{why}', { why: causeOf(problem) })}</p> : sites === undefined ? <p className="none late"><i className="spin" />{t('正在读取…')}</p> : sites.length === 0 ? <p className="none">{t('暂无网站数据')}</p> : null}
      {sites?.map(({ site, cookies, bytes, opened }) => (
        <div key={site} className={`site${asked?.site === site ? ' asked' : ''}`} data-site={site}>
          <span className="t">
            <span title={site}>{site}</span>
            <small>{[cookies === 0 ? undefined : t('{n} 个 Cookie', { n: cookies }), bytes === 0 ? undefined : sizeOf(bytes), opened === undefined ? undefined : Date.now() - Date.parse(opened) < 60_000 ? t('刚刚打开') : t('{time}前打开', { time: ago(opened) })].filter((part) => part !== undefined).join(' · ')}</small>
          </span>
          <button type="button" className="btn quiet small" aria-label={t('清除 {site} 的数据', { site })} disabled={busy !== undefined} onClick={(event) => setAsked({ site, at: event.currentTarget })}>
            {busy === site ? t('正在清除…') : t('清除')}
          </button>
        </div>
      ))}
      <div className="pf">
        {onBack === undefined ? null : (
          <button type="button" className="btn quiet small" onClick={onBack}>
            {t('全部页面')}
          </button>
        )}
        <span className="grow" />
        <button type="button" className="btn quiet small" data-act="clear-all" disabled={busy !== undefined} onClick={(event) => setAsked({ site: true, at: event.currentTarget })}>
          {busy === true ? t('正在清除…') : t('全部清除')}
        </button>
      </div>
      {asked === undefined ? null : (
        <Confirm
          at={asked.at}
          title={asked.site === true ? t('清除全部网站数据？') : t('清除 {site} 的数据？', { site: asked.site })}
          text={asked.site === true ? t('将关闭全部页面，并清除登录状态和网站数据。') : t('将关闭 {site} 的页面，并清除登录状态和数据。', { site: asked.site })}
          yes={t('清除')}
          onYes={() => void clear(asked.site === true ? undefined : asked.site)}
          onClose={() => setAsked(undefined)}
        />
      )}
    </div>
  );
}
