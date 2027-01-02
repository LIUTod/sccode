/**
 * The machines among the instruments of the workbench (`gauges.tsx`): this computer and, after it, the servers, all told
 * the same way and always in the same places. How they stand goes by how many there are: one or two have a line each, up
 * to five a cell each, more a short line each. A server opens its own page.
 */

import { useMemo, type CSSProperties, type ReactNode } from 'react';

import { bench } from './bench.ts';
import { t } from './i18n.ts';
import { mendings } from './mending.ts';
import { toggleSmallWindow } from './panels.tsx';
import { Rolled } from './rolled.tsx';
import { Level } from './servermark.tsx';
import { atWork, DOT, lookOf, needing, servers, type Look, type ServerView } from './servers.ts';
import { askLine, lasted, NAMES, projectNames, reachedAt, share, shortWhy } from './serverwords.ts';
import { useSeconds } from './still.ts';
import { getState, useStore } from './store.ts';

interface Told {
  readonly name: string;
  /** None: it is not known yet. */
  readonly of: number | undefined;
  /** From where on it is too much. */
  readonly line?: number;
}
export interface Machine {
  readonly id: string;
  readonly name: string;
  readonly look: Look;
  readonly address: string;
  /** The projects that work with it. */
  readonly projects?: string | undefined;
  /** Whole, where there is no room for all of it. */
  readonly whole?: string | undefined;
  /** What is more to the point at the moment than its address. */
  readonly said?: string | undefined;
  readonly title?: string | undefined;
  readonly readings: readonly Told[];
  readonly open?: () => void;
}

function openServers(): void {
  const { active, panels } = getState();
  if (panels[active]?.tool !== 'servers') toggleSmallWindow('servers');
}
export function openServer(id: string): void {
  servers.set({ open: id, adding: false });
  openServers();
}

const READINGS = ['cpu', 'memory', 'disk'] as const;
const saidOf = (one: ServerView, doing: DoneThere | undefined): string | undefined =>
  one.asks !== undefined ? askLine(one.asks.kind) : doing?.looks === true ? (doing.is === 'wait' ? t('待批准') : t('正在检查')) : one.state === 'away' ? t('已断开 {time}', { time: lasted(one.since) }) : one.state === 'off' ? t('已暂停') : one.state === 'comes' ? t('正在连接') : one.trouble?.what === 'service' ? t('{name} 异常', { name: one.trouble.name }) : one.unread !== undefined ? t('无数据') : undefined;
const machineOf = (one: ServerView, doing: DoneThere | undefined): Machine => ({
  id: one.name,
  name: one.name,
  look: lookOf(one, doing?.is),
  address: one.ip ?? one.address,
  projects: projectNames(one),
  whole: [reachedAt(one), ...(one.projects.length === 0 ? [] : [projectNames(one)])].join(' · '),
  said: saidOf(one, doing),
  title: one.trouble !== undefined ? t('已持续 {time}', { time: lasted(one.trouble.since) }) : one.state === 'away' ? shortWhy(one.why) : t('打开 {name}', { name: one.name }),
  readings: READINGS.map((id) => {
    const its = one.readings.find((reading) => reading.id === id);
    return { name: NAMES[id](), of: its?.of, ...(its === undefined ? {} : { line: its.line }) };
  }),
  open: () => openServer(one.name),
});
/** What sccode does at one now; `looks`: it is being looked into, not only used by a session. */
export interface DoneThere {
  readonly is: 'live' | 'wait';
  readonly looks?: true;
}
export function useDoneThere(): ReadonlyMap<string, DoneThere> {
  const doing = bench.use((now) => now.doing);
  const all = mendings.use((now) => now.all);
  const questions = useStore((state) => state.questions);
  return useMemo(() => {
    const given = Object.values(all).flatMap(({ about, is, session }) => (about.kind !== 'machine' || is === 'ended' ? [] : [[about.name, { is: questions.some((one) => one.session === session) ? 'wait' : 'live', looks: true }] as const]));
    return new Map<string, DoneThere>([...[...atWork(doing)].map((name) => [name, { is: 'live' }] as const), ...given]);
  }, [doing, all, questions]);
}

const NONE = '—';
const over = ({ of, line }: Told): boolean => of !== undefined && line !== undefined && of >= line;
const near = ({ of, line }: Told): number => (of ?? 0) / (line ?? 0.9);
const Name = ({ of: { look, name, open, projects = '' } }: { readonly of: Pick<Machine, 'look' | 'name' | 'open' | 'projects'> }) => (
  <>
    <i className={`dot ${DOT[look]}`} aria-hidden="true" />
    {open === undefined ? (
      <b>{name}</b>
    ) : (
      <button type="button" onClick={open}>
        {name}
      </button>
    )}
    {projects === '' ? null : <span className="gg-of">{projects}</span>}
  </>
);
const Said = ({ of: { said, address } }: { readonly of: Machine }) => <small className={said === undefined ? undefined : 'said'}>{said ?? address}</small>;
const Readings = ({ of }: { readonly of: readonly Told[] }) =>
  of.map((one) => (
    <p key={one.name} className="gg-row" data-over={over(one) ? '' : undefined}>
      <span>{one.name}</span>
      <Level of={one.of ?? 0} over={over(one)} />
      <b>
        <Rolled text={one.of === undefined ? NONE : share(one.of)} counts />
      </b>
    </p>
  ));
/** Its three readings as columns, always in the same order, and the one nearest its limit in words. */
const Short = ({ of: one }: { readonly of: Machine }): ReactNode => {
  const most = one.readings.reduce((so, its) => (near(its) > near(so) ? its : so));
  return (
    <>
      <Name of={{ ...one, projects: undefined }} />
      <span className="gg-columns" aria-hidden="true">
        {one.readings.map((its) => (
          <i key={its.name} className={over(its) ? 'over' : undefined} style={{ '--of': its.of ?? 0 } as CSSProperties} />
        ))}
      </span>
      {one.said === undefined ? (
        <small data-over={over(most) ? '' : undefined}>
          {most.name}{' '}
          <b>
            <Rolled text={most.of === undefined ? NONE : share(most.of)} counts />
          </b>
        </small>
      ) : (
        <small className="said">{one.look === 'bad' ? t('已断开') : one.said}</small>
      )}
    </>
  );
};

/** So many machines have a line each, so many a cell; and there is room for so many short lines. */
const [LINES, CELLS, SHORT] = [2, 5, 20];

export function Machines({ own, list }: { readonly own: Machine; readonly list: readonly ServerView[] }) {
  useSeconds(list.some(({ since, trouble }) => since !== undefined || trouble !== undefined));
  const doing = useDoneThere();
  const shape = list.length + 1 <= LINES ? 'line' : list.length + 1 <= CELLS ? 'cell' : 'short';
  const shown = list.length + 1 > SHORT ? list.slice(0, SHORT - 2) : list;
  const rest = list.slice(shown.length);
  const calls = needing(rest);
  return (
    <div className={`gg-part gg-machines in-${shape}`}>
      {[own, ...shown.map((one) => machineOf(one, doing.get(one.name)))].map((one) => (
        <div key={one.id} className={one.look === 'bad' || one.look === 'off' ? `gg-machine late${shape === 'cell' ? ' gg-cell gg-rows' : ''}` : `gg-machine${shape === 'cell' ? ' gg-cell gg-rows' : ''}`} data-look={one.look} title={shape === 'short' ? [one.whole ?? one.address, ...one.readings.map(({ name, of }) => `${name} ${of === undefined ? NONE : share(of)}`)].join(' · ') : one.title}>
          {shape === 'short' ? (
            <Short of={one} />
          ) : (
            <>
              <h4>
                <Name of={one} />
                {shape === 'cell' ? <Said of={one} /> : null}
              </h4>
              <Readings of={one.readings} />
              {shape === 'line' ? <Said of={one} /> : null}
            </>
          )}
        </div>
      ))}
      {rest.length === 0 ? null : (
        <div className="gg-machine" data-look={calls > 0 ? 'wait' : 'off'}>
          <Name of={{ look: calls > 0 ? 'wait' : 'off', name: t('其余 {n} 台', { n: rest.length }), open: openServers }} />
          {calls === 0 ? null : <small className="said">{t('{n} 台需要处理', { n: calls })}</small>}
        </div>
      )}
    </div>
  );
}
