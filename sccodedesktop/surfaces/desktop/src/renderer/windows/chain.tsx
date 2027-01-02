/** What stands between sccode and a server, one after the other, and what is wrong where it is broken. */

import { useEffect, useRef } from 'react';

import { BrandMark } from '../brand.tsx';
import { extending } from '../extending.ts';
import { t } from '../i18n.ts';
import { Icon } from '../icons.tsx';
import { handOverTo, useMending, type About } from '../mending.ts';
import { inVain } from '../mendingwords.ts';
import { openPage } from '../saved.ts';
import type { Link, Trouble } from '../servicechain.ts';
import { useKeysAfter } from './extendparts.tsx';
import { OpenSession } from './handled.tsx';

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

/** Why it does not work, what came as it came, and what can be done: the agent looks into it, or it is tried once more. */
export function Broken({ of, trouble, words, may, onRetry }: { readonly of: About; readonly trouble: Trouble; /** What the agent is told. */ readonly words: string; /** What is asked about before it is done (`MAY`). */ readonly may: string; readonly onRetry?: (() => void) | undefined }) {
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
      {mending === undefined ? null : <p className="ext-said">{inVain(mending)}</p>}
      {trouble.said === undefined ? null : (
        <pre className="out" tabIndex={0} aria-label={t('原始输出')}>
          {trouble.said}
        </pre>
      )}
      <div className="ext-btns">
        <button type="button" className="btn primary small" data-act="hand-over" onClick={() => void handOverTo(of, words, project)}>
          {t('让 sccode 处理')}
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
        {mending === undefined ? null : <OpenSession id={mending.session} />}
      </div>
      <p className="quiet">{may}</p>
    </div>
  );
}
