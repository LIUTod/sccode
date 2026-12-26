/**
 * The rows of what waits for the person and what is at work, as the small window of the system's bar draws them
 * (`small.tsx`), and the row itself, which the workbench's lists are made of too.
 */

import { useState, type ReactNode } from 'react';

import { longWords } from '@sccode/session/words';

import { AskRow } from './askrow.tsx';
import type { WaitingRow, WorkRow } from './benchrows.ts';
import { projectOf } from './belongs.ts';
import { folderName } from './foldername.ts';
import { t } from './i18n.ts';
import { Icon } from './icons.tsx';
import { getPrefs } from './prefs.ts';
import { Ring } from './ring.tsx';
import { useMinute, useSeconds, type Held } from './still.ts';
import { actions, useStore } from './store.ts';
import { between } from './when.ts';

/** The small window `leave`s for what opens in the large one. */
type Leaves = { readonly leave?: (() => void) | undefined };

/** One row: a dot, what it is and a line about it, all of it the button that opens it; at its end what is said, or done, there. `about`: told on pointing at it. `after`: the dot stands after the name, where not every row has one: the names stay in line. */
export function Row({ of, dot, after = false, label, title, why, about = why, end, act, open, gone = false }: { /** The session it is of. */ readonly of?: string | undefined; readonly dot?: string | undefined; readonly after?: boolean; readonly label?: string | undefined; readonly title: string; readonly why?: string | undefined; readonly about?: string | undefined; readonly end?: ReactNode; readonly act?: ReactNode; readonly open: () => void; readonly gone?: boolean }) {
  const state = dot === undefined ? null : <i className={`dot ${dot}`} role={label === undefined ? undefined : 'img'} aria-label={label} />;
  return (
    <li className={gone ? 'gone' : undefined} data-of={of}>
      <button type="button" className="bench-row" title={about === undefined ? title : `${title}\n${about}`} onClick={open}>
        {after ? null : state}
        <span className="grow">
          <span>
            {after ? <span className="ell">{title}</span> : title}
            {after ? state : null}
          </span>
          {why === undefined ? null : <span className="why">{why}</span>}
        </span>
        {end === undefined ? null : <span className="time">{end}</span>}
      </button>
      {act}
    </li>
  );
}

export function Waiting({ held, leave }: { readonly held: Held<WaitingRow> } & Leaves) {
  const summaries = useStore((state) => state.summaries);
  if (held.rows.length === 0) return null;
  const left = held.rows.filter((row) => !held.gone(row)).length;
  return (
    <section className="sec" data-sec="waiting">
      <h3>
        <span>
          {t('待处理')}
          {left > 0 ? <b className="count wait">{left}</b> : null}
        </span>
      </h3>
      <ul className="b-sheet">
        {held.rows.map((row) => {
          const its = summaries.find((one) => one.id === row.session);
          return <AskRow key={row.key} leave={leave} row={row} gone={held.gone(row)} project={its?.project ?? ''} where={its === undefined ? undefined : folderName(projectOf(its))} />;
        })}
      </ul>
    </section>
  );
}

/** `page`: the other window it is drawn in, where each second counts. */
export function AtWork({ held, page, leave }: { readonly held: Held<WorkRow>; readonly page?: Window } & Leaves) {
  const counts = held.rows.some((row) => row.since !== undefined);
  const minute = useMinute(counts && page === undefined);
  const second = useSeconds(counts && page !== undefined, page);
  const long = (since: string): string => (page === undefined ? between(Math.max(0, minute.getTime() - Date.parse(since))) : longWords(second.getTime() - Date.parse(since), getPrefs().language));
  const [stopping, setStopping] = useState<ReadonlySet<string>>(new Set());
  if (held.rows.length === 0) return null;
  const stop = (session: string, since: string): void => {
    setStopping((had) => new Set([...had, session + since]));
    // Not told: the button is there again.
    void actions.stop(session).then((told) => !told && setStopping((had) => new Set([...had].filter((one) => one !== session + since))));
  };
  return (
    <section className="sec" data-sec="work">
      <h3>{t('进行中')}</h3>
      <ul className="b-sheet">
        {held.rows.map((row) => {
          const gone = held.gone(row);
          const { since } = row;
          return (
            <Row
              key={row.key}
              of={row.session}
              dot={gone ? 'ok' : row.waits === true ? 'hold' : 'running'}
              label={gone ? t('已结束') : row.waits === true ? t('等待中') : t('运行中')}
              title={row.title}
              why={(page === undefined ? [...row.facts, row.where] : [row.where, ...row.facts]).filter((fact) => fact !== undefined).join(' · ')}
              gone={gone}
              end={
                gone ? (
                  t('已结束')
                ) : (
                  <>
                    {row.share === undefined ? null : <Ring share={row.share} />}
                    {since === undefined ? null : long(since)}
                  </>
                )
              }
              act={
                gone || since === undefined ? null : (
                  <button type="button" className="icon" data-act="stop" disabled={stopping.has(row.session + since)} aria-label={t('停止 {name}', { name: row.title })} title={t('停止')} onClick={() => stop(row.session, since)}>
                    <Icon name="stop" />
                  </button>
                )
              }
              open={() => {
                leave?.();
                void actions.open(row.session);
              }}
            />
          );
        })}
      </ul>
    </section>
  );
}
