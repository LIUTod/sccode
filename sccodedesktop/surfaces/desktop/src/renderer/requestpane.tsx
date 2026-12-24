/**
 * A request to merge, once it is made (`requests.ts` follows it): under the branch, its checks and comments in a line
 * each, with the press that puts them into the input; and all of them, where there is room. What reviewers wrote is
 * shown as the text it is: nothing in it is loaded or run.
 */

import { useEffect, type ReactNode } from 'react';

import type { CheckView, RequestNow, TalkView } from '@sccode/session/requests/changes';

import { bridge } from './bridge.ts';
import { PathName } from './filechange.tsx';
import { phrase, t } from './i18n.ts';
import { Icon } from './icons.tsx';
import { useLate } from './late.ts';
import { checksSaid, failedIn, newIn, saidThere, unreadSaid } from './requestnow.ts';
import { askRequest, hand, see, useLookedAt, useNewInAll, useRequest, useSeen, type OfBranch } from './requests.ts';
import { dayAndTime } from './when.ts';

const DOTS = { bad: 'bad', running: 'running', ok: 'ok', none: 'missed' } as const;

function Hand({ project, of, what, ids, primary = false }: { readonly project: string; readonly of: OfBranch; readonly what: 'checks' | 'comments'; readonly ids?: readonly string[]; readonly primary?: boolean }) {
  const handing = useRequest(project, of)?.handing;
  const reading = useLate(handing === what && ids === undefined);
  return (
    <button type="button" className={primary ? 'btn quiet small' : 'link'} data-act={`hand-${what}`} disabled={handing !== undefined} title={what === 'checks' ? t('将未通过的检查和日志末尾放入输入框') : t('将评论放入输入框')} onClick={() => void hand(project, of, what, ids)}>
      {reading ? t('正在读取…') : t('交给 Agent')}
    </button>
  );
}
const Again = ({ project, of, asking }: { readonly project: string; readonly of: OfBranch; readonly asking: boolean }) => (
  <button type="button" className={`icon${asking ? ' asking' : ''}`} data-act="request-again" aria-label={t('刷新')} title={t('刷新')} disabled={asking} onClick={() => void askRequest(project, of, true)}>
    <Icon name="refresh" />
  </button>
);
const Open = ({ url, label }: { readonly url: string; readonly label: string }) => (
  <button type="button" className="icon" aria-label={label} title={label} onClick={() => void bridge.openExternal(url)}>
    <Icon name="external" />
  </button>
);

/** Under the branch: how its request stands. `made`: one was made here just now, so that it cannot be read is said too. */
export function RequestLines({ project, of, made, open, onOpen }: { readonly project: string; readonly of: OfBranch; readonly made: boolean; /** All of it is shown. */ readonly open: boolean; readonly onOpen: (open: boolean) => void }) {
  const known = useLookedAt(project, of);
  const { request, unread } = known ?? {};
  const seen = useSeen(request);
  const over = request !== undefined && request.state !== 'open';
  // What failed is said here: seen.
  useEffect(() => {
    if (request !== undefined && request.state === 'open') see(request, 'checks');
  }, [request]);
  const problem = unread === undefined ? null : (
    <p className="request-unread" title={unread.said}>
      {unreadSaid(unread)}
    </p>
  );
  if (request === undefined)
    return !made || problem === null ? null : (
      <div className="request-now" role="group" aria-label={t('合并请求')}>
        <div className="request-top">
          {problem}
          <Again project={project} of={of} asking={known?.asking === true} />
        </div>
      </div>
    );
  const name = t('合并请求 #{n}', { n: request.number });
  const checks = checksSaid(request);
  const fresh = newIn(request, seen).length;
  const all = saidThere(request).length;
  return (
    <div className="request-now" role="group" aria-label={name} data-request={request.number}>
      <div className="request-top">
        <Icon name="branch" />
        <button type="button" className="request-name" title={request.title} aria-expanded={open} data-act="request-details" onClick={() => onOpen(!open)}>
          {name}
        </button>
        {request.state === 'open' ? (request.draft === true ? <small>{t('草稿')}</small> : null) : <small>{request.state === 'merged' ? t('已合并') : t('已关闭|request')}</small>}
        <span className="spacer" />
        <Again project={project} of={of} asking={known?.asking === true} />
        <Open url={request.url} label={t('在浏览器中打开合并请求')} />
      </div>
      {over ? null : (
        <>
          <div className="request-line" data-of="checks">
            <i className={`dot ${DOTS[checks.mood]}`} />
            <span className="grow" title={failedIn(request).map((check) => check.name).join('\n') || checks.words}>
              {checks.words}
            </span>
            {failedIn(request).length === 0 ? null : <Hand project={project} of={of} what="checks" />}
          </div>
          <div className="request-line" data-of="comments">
            <i className={`dot ${fresh > 0 ? 'news-new' : 'missed'}`} />
            <span className="grow">{fresh > 0 ? t('{n} 条新评论', { n: fresh }) : all > 0 ? t('{n} 条评论', { n: all }) : t('没有评论')}</span>
            {all === 0 ? null : <Hand project={project} of={of} what="comments" />}
          </div>
        </>
      )}
      {problem}
    </div>
  );
}

const STATES: Readonly<Record<CheckView['state'], readonly [dot: string, words: string]>> = {
  failed: ['bad', phrase('未通过')],
  running: ['running', phrase('运行中')],
  stopped: ['missed', phrase('已取消')],
  passed: ['ok', phrase('通过')],
  skipped: ['missed', phrase('已跳过|check')],
};
const ORDER = Object.keys(STATES);

function Checks({ request }: { readonly request: RequestNow }) {
  const checks = [...(request.checks ?? [])].sort((a, b) => ORDER.indexOf(a.state) - ORDER.indexOf(b.state));
  return checks.length === 0 ? null : (
    <ul className="check-list">
      {checks.map((check) => (
        <li key={check.name} data-check={check.state}>
          <i className={`dot ${STATES[check.state][0]}`} />
          <span className="grow" title={check.name}>
            {check.name}
          </span>
          <small>{check.state === 'failed' && check.allowed === true ? t('未通过（允许失败）') : t(STATES[check.state][1])}</small>
          {check.url === undefined ? null : <Open url={check.url} label={t('在浏览器中打开 {name}', { name: check.name })} />}
        </li>
      ))}
      {request.more === undefined ? null : <li>{t('另有 {n} 项未列出', { n: request.more })}</li>}
    </ul>
  );
}

function Talk({ project, of, talk, fresh }: { readonly project: string; readonly of: OfBranch; readonly talk: TalkView; readonly fresh: ReadonlySet<string> }) {
  const theirs = talk.said.filter((one) => one.mine !== true).map((one) => one.id);
  return (
    <li className="talk">
      <div className="talk-top">
        {theirs.some((id) => fresh.has(id)) ? <i className="dot news-new" role="img" aria-label={t('新评论')} title={t('新评论')} /> : null}
        {talk.path === undefined ? <span className="grow">{t('对整个合并请求')}</span> : <PathName path={`${talk.path}${talk.line === undefined ? '' : `:${String(talk.line)}`}`} />}
        {talk.past === true ? <small>{t('代码已变化')}</small> : null}
        <Hand project={project} of={of} what="comments" ids={theirs} />
        {talk.url === undefined ? null : <Open url={talk.url} label={t('在浏览器中打开评论')} />}
      </div>
      {talk.said.map((one) => (
        <div key={one.id} className="talk-said">
          <span className="by">
            {one.by} <time dateTime={one.at}>{dayAndTime(one.at)}</time>
          </span>
          <p>{one.words}</p>
        </div>
      ))}
    </li>
  );
}

/** All of its checks and comments. Taken away it may be laid out elsewhere: seen they are when its window says that it is closed (`closeAll`). */
export function RequestDetails({ project, of, head }: { readonly project: string; readonly of: OfBranch; /** What stands over it, where it has a place of its own. */ readonly head?: (title: ReactNode) => ReactNode }) {
  const known = useRequest(project, of);
  const { request, unread } = known ?? {};
  const fresh = useNewInAll(request);
  if (request === undefined) return null;
  return (
    <>
      {head?.(
        <>
          <b>{t('合并请求 #{n}', { n: request.number })}</b>
          <span className="request-title" title={request.title}>
            {request.title}
          </span>
          <time className="time" dateTime={request.at}>
            {t('读取于 {time}', { time: dayAndTime(request.at) })}
          </time>
          <Again project={project} of={of} asking={known?.asking === true} />
          <Open url={request.url} label={t('在浏览器中打开合并请求')} />
        </>,
      )}
      <div className="request-all">
        {unread === undefined ? null : (
          <p className="request-unread" title={unread.said}>
            {unreadSaid(unread)}
          </p>
        )}
        <section aria-label={t('检查')}>
          <div className="request-part">
            <h3>{t('检查')}</h3>
            <span className="grow">{checksSaid(request).words}</span>
            {failedIn(request).length === 0 ? null : <Hand project={project} of={of} what="checks" primary />}
          </div>
          <Checks request={request} />
        </section>
        <section aria-label={t('评论')}>
          <div className="request-part">
            <h3>{t('评论')}</h3>
            <span className="grow">{request.talks.length === 0 ? t('没有评论') : t('{n} 条|comments', { n: saidThere(request).length })}</span>
            {request.talks.length === 0 ? null : <Hand project={project} of={of} what="comments" ids={fresh.size > 0 ? [...fresh] : saidThere(request)} primary />}
          </div>
          {request.talks.length === 0 ? null : (
            <ul className="talks">
              {[...request.talks].reverse().map((talk) => (
                <Talk key={talk.said[0]!.id} project={project} of={of} talk={talk} fresh={fresh} />
              ))}
            </ul>
          )}
        </section>
      </div>
    </>
  );
}
