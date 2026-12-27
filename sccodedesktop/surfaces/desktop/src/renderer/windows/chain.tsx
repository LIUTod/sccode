/** What stands between sccode and a server, one after the other, and what is wrong where it is broken. */

import { useEffect, useRef } from 'react';

import { BrandMark } from '../brand.tsx';
import { extending, handOverTo, useMending } from '../extending.ts';
import { t } from '../i18n.ts';
import { Icon } from '../icons.tsx';
import { openPage } from '../saved.ts';
import type { Link, Trouble } from '../servicechain.ts';
import { actions } from '../store.ts';
import { useKeysAfter } from './extendparts.tsx';

/** `calls`: one of its tools is being called now, so the light goes along the whole of it. */
export function Chain({ name, links, calls }: { readonly name: string; readonly links: readonly Link[]; readonly calls: boolean }) {
  return (
    <ol className={calls ? 'ext-chain whole calls' : 'ext-chain whole'} aria-label={t('sccode 到 {name} 的连接', { name })}>
      <li data-is="ok">
        <span className="node mark">
          <BrandMark className="mark" />
        </span>
        <b>sccode</b>
      </li>
      {links.map((link) => (
        <li key={link.id} data-link={link.id} data-is={link.is}>
          <span className="node">
            <Icon name={link.glyph} />
            {link.is === 'ok' ? (
              <i className="tick">
                <Icon name="check" />
              </i>
            ) : null}
          </span>
          <b title={link.title ?? link.name}>{link.name}</b>
          <small title={link.words}>{link.words}</small>
        </li>
      ))}
    </ol>
  );
}

/** What a program prints while it starts, the end of it in sight. */
export function Printed({ text }: { readonly text: string }) {
  const box = useRef<HTMLPreElement>(null);
  useEffect(() => {
    if (box.current !== null) box.current.scrollTop = box.current.scrollHeight;
  }, [text]);
  return (
    <section className="whole">
      <h4>{t('输出')}</h4>
      <pre className="ext-log" ref={box} tabIndex={0} role="log" aria-label={t('输出')}>
        {text}
      </pre>
    </section>
  );
}

/** The session the agent works on it in, while it does; and the way there. */
export function Handled({ of, title }: { readonly of: string; readonly title: string }) {
  const mending = useMending(of);
  if (mending === undefined || mending.is === 'ended') return null;
  return (
    <div className="ext-why calm whole" role="status">
      <div className="ext-doing">
        <i className={mending.is === 'waits' ? 'dot waiting' : 'dot running'} />
        <span>{mending.is === 'waits' ? t('sccode 正在处理，等待批准或回答：{title}', { title }) : t('sccode 正在处理：{title}', { title })}</span>
        <OpenSession id={mending.session} />
      </div>
    </div>
  );
}

export const OpenSession = ({ id, plain = false }: { readonly id: string; readonly plain?: boolean }) => (
  <button type="button" className={`btn small ${plain ? 'plain' : 'quiet'}`} data-act="session" disabled={id === ''} onClick={() => void actions.open(id)}>
    {t('打开会话')}
  </button>
);

/** Why it does not work, what came as it came, and what can be done: the agent looks into it, or it is tried once more. */
export function Broken({ of, trouble, words, onRetry }: { readonly of: string; readonly trouble: Trouble; /** What the agent is told. */ readonly words: string; readonly onRetry?: (() => void) | undefined }) {
  const mending = useMending(of);
  const project = extending.use((now) => now.project);
  const shown = mending === undefined || mending.is === 'ended';
  useKeysAfter(shown);
  if (!shown) return null;
  return (
    <div className="ext-why whole" role="alert">
      <div>
        <b>{trouble.title}</b>
        <p>{trouble.words}</p>
      </div>
      {trouble.said === undefined ? null : (
        <pre className="out" tabIndex={0} aria-label={t('原始输出')}>
          {trouble.said}
        </pre>
      )}
      <div className="ext-btns">
        <button type="button" className="btn primary small" data-act="hand-over" title={t('在新会话中处理')} onClick={() => void handOverTo(of, words, project)}>
          {t('由 sccode 处理')}
        </button>
        {onRetry === undefined ? null : (
          <button type="button" className="btn quiet small" data-act="retry" onClick={onRetry}>
            {t('重试')}
          </button>
        )}
        {trouble.lacks.map((one) => (
          <button key={one.name} type="button" className="btn quiet small" data-act="page" onClick={() => void openPage(one.page)}>
            {t('{name} 下载页面', { name: one.name })}
            <Icon name="external" />
          </button>
        ))}
        {mending === undefined ? null : <OpenSession id={mending.session} plain />}
      </div>
    </div>
  );
}
