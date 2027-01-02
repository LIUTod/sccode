/** One session: how full its context is and what that is made of, how fast the model answers, its budget and what is used of it. */

import type { Why } from '@sccode/session/missed';
import { useState, type ReactNode } from 'react';

import { amountOf, grouped } from '../amounts.ts';
import { Segmented } from '../controls.tsx';
import { phrase, t } from '../i18n.ts';
import { NEARLY, metersOf, missedOf, percent, seconds, tokens } from '../meters.ts';
import { setPrefs, usePrefs } from '../prefs.ts';
import { usePurse } from '../purse.ts';
import { useWidth } from '../review.ts';
import { Field } from '../settings/parts.tsx';
import { actions, type SessionState } from '../store.ts';
import { Context } from './context.tsx';

/** From this width what is read, and the course of the turns, stand beside the context. */
const WIDE = 720;

/** One line of the page: its name, and what it comes to. */
const Line = ({ name, title, children, of }: { readonly name: string; readonly title?: string | undefined; readonly children: ReactNode; readonly of: string }) => (
  <section className={`budget-line of-${of}`} aria-label={name}>
    <h4 title={title}>{name}</h4>
    <div className="budget-said">{children}</div>
  </section>
);
/** What opens at the end of a page is seen at once. */
const inSight = (element: HTMLElement | null): void => element?.scrollIntoView({ block: 'nearest' });

function Speed({ session }: { readonly session: SessionState }) {
  const { firstMs, speed, hit } = metersOf(session.lines, session.window);
  const none = (value: string | undefined): string => value ?? '—';
  return (
    <Line of="speed" name={t('速度')} title={t('服务商未提供的数据显示为「—」。')}>
      <span title={t('最近一次')}>
        {t('开始回复用时')} <b>{none(firstMs === undefined ? undefined : seconds(firstMs))}</b>
      </span>
      <span title={t('输出速度：最近 5 次，从开始回复算起')}>
        <b>{none(speed === undefined ? undefined : String(Math.round(speed)))}</b> token/s
      </span>
      <span title={t('占本会话读取量的比例')}>
        {t('缓存命中')} <b>{none(hit === undefined ? undefined : `${String(percent(hit))}%`)}</b>
      </span>
    </Line>
  );
}

/** What came between, in the order it is told: the reasons there are, and what each comes to. */
const WHYS: readonly (readonly [readonly Exclude<Why, 'new'>[], string, string])[] = [
  [['pause'], phrase('间隔较长'), phrase('距上一步超过 5 分钟，服务可能已清除缓存')],
  [['model'], phrase('换过模型'), phrase('每个模型的缓存是分开的，换模型后之前的内容重新读取')],
  [['level'], phrase('改过思考强度'), phrase('思考强度改变后，服务重新读取之前的内容')],
  [['packed'], phrase('压缩过'), phrase('压缩后重新读取')],
  // What is read in pieces of a size of the service's own, a request that begins otherwise, and what it gives no reason for.
  [['other', 'begun', 'step'], phrase('其他'), phrase('服务没有从缓存中读取')],
];

/** Where the rest went of what this session read, that did not come from the cache. */
function Rest({ session }: { readonly session: SessionState }) {
  const { hit } = metersOf(session.lines, session.window);
  const { parts } = missedOf(session.lines);
  if (hit === undefined || Object.values(parts).every((one) => one.tokens === 0)) return null;
  return (
    <Line of="missed" name={t('未命中')} title={t('没有从缓存中读取的部分及其原因')}>
      {parts.new.tokens === 0 ? null : (
        <span data-why="new" title={t('每一步新增的对话和结果，首次读取，不在缓存中')}>
          {t('新内容')} <b>{tokens(parts.new.tokens)}</b>
        </span>
      )}
      {WHYS.map(([whys, name, title]) => {
        const times = whys.reduce((sum, why) => sum + parts[why].times, 0);
        return times === 0 ? null : (
          <span key={name} data-why={whys[0]} title={t(title)}>
            {t(name)} {t('{n} 次|missed', { n: times })} <b>{tokens(whys.reduce((sum, why) => sum + parts[why].tokens, 0))}</b>
          </span>
        );
      })}
    </Line>
  );
}

/** The most this session may use from now on: typed as a person types a number, set with Enter or the key, or taken away. */
function Purse({ session }: { readonly session: SessionState }) {
  const { limit, spent } = usePurse(session.id, session.lines, true);
  const over = limit !== undefined && spent >= limit;
  // Used up, it is what the person comes for.
  const [typed, setTyped] = useState<string | undefined>();
  const [closed, setClosed] = useState(false);
  const rest = limit === undefined ? '' : grouped(Math.max(0, limit - spent));
  const open = typed !== undefined || (over && !closed);
  const more = amountOf(typed ?? '');
  const wrong = typed !== undefined && typed.trim() !== '' && more === undefined;
  const close = (): void => (setTyped(undefined), setClosed(true));
  const setTo = async (value: number | null): Promise<void> => {
    const answer = await actions.ask({ kind: 'budget', session: session.id, tokens: value });
    const problem = 'error' in answer ? answer.error : undefined;
    actions.fail(t('未能更改用量上限'), problem);
    if (problem === undefined) (setTyped(undefined), setClosed(false));
  };
  return (
    <Line of="purse" name={t('用量上限')} title={t('达到上限后停止，含成员的用量。')}>
      {limit === undefined ? (
        <>
          <span>{t('已用 {used} token', { used: tokens(spent) })}</span>
          <span>{t('未设上限')}</span>
        </>
      ) : (
        <>
          <span className={spent >= limit * NEARLY ? 'warn' : undefined}>
            <b>{t('已用 {n}%', { n: percent(spent / limit) })}</b>
          </span>
          <span>{t('{used} / {limit} token', { used: tokens(spent), limit: tokens(limit) })}</span>
        </>
      )}
      {open ? null : (
        <button type="button" className="btn quiet small" data-act="budget-edit" onClick={() => setTyped(rest)}>
          {limit === undefined ? t('设上限') : t('更改')}
        </button>
      )}
      {limit === undefined ? null : (
        <span className={`meter thin${spent >= limit * NEARLY ? ' warn' : ''}`}>
          <i style={{ width: `${String(Math.min(100, (spent / limit) * 100))}%` }} />
        </span>
      )}
      {!open ? null : (
        <form
          className="purse-set"
          ref={inSight}
          onSubmit={(event) => {
            event.preventDefault();
            if (more !== undefined) void setTo(more);
          }}
          onKeyDown={(event) => {
            if (event.key !== 'Escape' || event.nativeEvent.isComposing) return;
            event.stopPropagation();
            event.preventDefault();
            close();
          }}
        >
          <Field label={t('从现在起最多使用（token）')} wrong={wrong ? '' : undefined}>
            <input id="budget-more" type="text" inputMode="numeric" autoComplete="off" spellCheck={false} placeholder="200,000" autoFocus={typed !== undefined} value={typed ?? ''} onChange={(event) => setTyped(event.target.value)} />
          </Field>
          {limit === undefined ? null : (
            <button type="button" className="btn quiet small" data-act="no-limit" onClick={() => void setTo(null)}>
              {t('取消上限')}
            </button>
          )}
          <button type="button" className="btn quiet small" onClick={close}>
            {t('取消')}
          </button>
          <button type="submit" className="btn primary small" data-act="set-budget" disabled={more === undefined}>
            {t('设定')}
          </button>
          {wrong ? <small role="alert">{t('填写 token 数，例如 200,000')}</small> : null}
        </form>
      )}
    </Line>
  );
}

/** Which readings the row of tools shows. */
function Readings() {
  const { readings } = usePrefs();
  return (
    <Line of="readings" name={t('工具栏数据')} title={readings === 'few' ? t('显示上下文和已设定的用量上限') : t('另外显示开始回复用时、输出速度、缓存命中，以及 DeepSeek 和 todapi 的余额')}>
      <Segmented
        label={t('工具栏数据')}
        options={[
          { value: 'few', name: t('简洁') },
          { value: 'all', name: t('详细') },
        ]}
        value={readings}
        onChange={(value) => setPrefs({ readings: value })}
      />
    </Line>
  );
}

export function Budget({ session }: { readonly session: SessionState }) {
  const [box, width] = useWidth();
  const wide = width >= WIDE;
  return (
    <div className={wide ? 'budget wide' : 'budget'} ref={box}>
      <Context
        session={session}
        wide={wide}
        under={
          <div className="budget-lines">
            <Speed session={session} />
            <Rest session={session} />
            <Purse key={session.id} session={session} />
            <Readings />
          </div>
        }
      />
    </div>
  );
}
