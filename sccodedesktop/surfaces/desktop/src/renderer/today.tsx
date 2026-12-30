/**
 * What today's work used, on the workbench: the tokens, growing as they are used, against what a day comes to on
 * average, by model; and what they went to, the most first. The usage window has every day of it.
 */

import { useMemo, type CSSProperties } from 'react';

import { bench } from './bench.ts';
import { grownBy } from './benchrows.ts';
import { Segmented } from './controls.tsx';
import { projectName } from './foldername.ts';
import { folderNames } from './historyrows.ts';
import { t } from './i18n.ts';
import { live } from './live.ts';
import { tokens } from './meters.ts';
import { toggleSmallWindow } from './panels.tsx';
import { openSessions } from './sessionsview.ts';
import { inkOf } from './stagerows.ts';
import { useModelTitle } from './modeltitle.ts';
import { actions, useStore } from './store.ts';
import { called } from './tabwords.ts';
import { folded, paceOf } from './usageview.ts';
import { counted, Wheel } from './wheel.tsx';

type By = 'project' | 'session' | 'model';
const chosen = live<{ readonly by: By }>({ by: 'project' });
/** So many of them; what the others come to is one row more. */
const ROWS = 4;

export function Today() {
  const month = bench.use((now) => now.usage);
  const day = bench.use((now) => now.day);
  const more = bench.use((now) => grownBy(now.grown));
  const by = chosen.use((now) => now.by);
  const summaries = useStore((state) => state.summaries);
  const titled = useModelTitle();
  const names = useMemo(() => folderNames((day?.projects ?? []).map((one) => one.project)), [day]);
  if (month === undefined || day === undefined) return null;
  const pace = paceOf(month.days);
  const total = day.total.tokens + more;
  // No token yet, ever: nothing to hold today against.
  if (total === 0 && pace.mean === undefined) return null;
  const most = Math.max(total, pace.mean ?? 0) * 1.04;
  const models = folded(day.models, 3, false);
  const inks = [...models.shown.map((one) => ({ key: one.model, name: titled(one.model), tokens: one.tokens })), ...(models.rest === undefined ? [] : [{ key: 'rest', name: t('其余 {n} 项', { n: models.rest.count }), tokens: models.rest.tokens }])];
  const rows: Readonly<Record<By, () => readonly { readonly key: string; readonly name: string; readonly title: string; readonly tokens: number; readonly open?: () => void }[]>> = {
    project: () => day.projects.map((one) => ({ key: one.project, name: names.get(one.project) ?? projectName(one.project), title: one.project, tokens: one.tokens, ...(one.project === '' ? {} : { open: () => openSessions({ project: one.project }) }) })),
    session: () =>
      day.sessions.map((one) => {
        const name = called(summaries.find((its) => its.id === one.id) ?? { title: one.title });
        return { key: one.id, name, title: name, tokens: one.tokens, open: () => void actions.open(one.id) };
      }),
    model: () => day.models.map((one) => ({ key: one.model, name: titled(one.model), title: one.model, tokens: one.tokens })),
  };
  const { shown, rest } = folded(rows[by](), ROWS, false);
  const greatest = shown[0]?.tokens ?? 1;
  return (
    <section className="sec" data-sec="today">
      <h3>
        {t('今天')}
        <button type="button" className="link" data-tool="usage" onClick={() => toggleSmallWindow('usage')}>
          {t('全部')}
        </button>
      </h3>
      <div className="td-sum">
        <Wheel n={total} className="big" />
        <small>token</small>
        {pace.times === undefined ? null : <small className="td-pace num">{t('日均的 {n} 倍', { n: pace.times.toFixed(1) })}</small>}
      </div>
      <div className="td-mean" data-mean={pace.mean === undefined ? undefined : ''}>
        <div className="st-bar">
          {inks.map((one, n) => (
            <i key={one.key} title={`${one.name} · ${t('{n} token', { n: tokens(one.tokens) })}`} style={{ flexGrow: one.tokens / most, '--ink': `${String(inkOf(n, inks.length))}%` } as CSSProperties} />
          ))}
          {/* What came since the day was told: whose it is, is told with the end of the turn. */}
          {more === 0 ? null : <i data-new="" style={{ flexGrow: more / most }} />}
          <s style={{ flexGrow: Math.max(0, 1 - total / most) }} />
        </div>
        {pace.mean === undefined ? null : (
          <s style={{ '--at': pace.mean / most } as CSSProperties}>
            <span className="num">{t('日均 {n}', { n: tokens(Math.round(pace.mean)) })}</span>
          </s>
        )}
      </div>
      {inks.length === 0 ? null : (
        <ul className="td-models">
          {inks.map((one, n) => (
            <li key={one.key} title={one.name}>
              <i aria-hidden="true" style={{ '--ink': `${String(inkOf(n, inks.length))}%` } as CSSProperties} />
              <span className="ell">{one.name}</span>
            </li>
          ))}
        </ul>
      )}
      {shown.length === 0 ? null : (
        <>
          <div className="td-by">
            <h4>{t('分布')}</h4>
            <Segmented label={t('今天的用量分布')} options={[{ value: 'project', name: t('项目|usage') }, { value: 'session', name: t('会话') }, { value: 'model', name: t('模型') }]} value={by} onChange={(next) => chosen.set({ by: next })} />
          </div>
          <ul className="td-rows" data-by={by}>
            {[...shown, ...(rest === undefined ? [] : [{ key: 'rest', name: t('其余 {n} 项', { n: rest.count }), title: '', tokens: rest.tokens, open: () => toggleSmallWindow('usage') }])].map((row) => {
              const line = (
                <>
                  <span className="ell">{row.name}</span>
                  <span className="td-bar">
                    <i style={{ width: `${String(Math.min(100, (row.tokens / greatest) * 100))}%` }} />
                  </span>
                  <span className="num">{counted(row.tokens)}</span>
                </>
              );
              return (
                <li key={row.key}>
                  {row.open === undefined ? (
                    <div title={row.title}>{line}</div>
                  ) : (
                    <button type="button" title={row.title} onClick={row.open}>
                      {line}
                    </button>
                  )}
                </li>
              );
            })}
          </ul>
        </>
      )}
    </section>
  );
}
