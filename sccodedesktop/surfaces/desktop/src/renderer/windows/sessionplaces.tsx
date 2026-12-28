/**
 * Where the sessions' window looks (`sessionsview.ts`), down its left: all of them, those that stand in one way, then
 * the projects, each with how many there are; at last what is there only sometimes. One of them is chosen at a time.
 * Where the window is too narrow for that, one button beside the field has the same choice.
 */

import { useRef, useState } from 'react';

import { Choose } from '../choose.tsx';
import { ALWAYS, FILTERS, SOMETIMES, type Filter, type Pieces } from '../historyrows.ts';
import { t } from '../i18n.ts';
import { Icon } from '../icons.tsx';
import { Named } from '../named.tsx';
import { change, goTo, leave, view } from '../sessionsview.ts';
import { actions } from '../store.ts';
import { AppMarks } from './appmarks.tsx';

export interface PlacesShown {
  readonly counts: Readonly<Record<Filter, number>>;
  readonly projects: readonly { readonly path: string; readonly name: string; readonly pieces: Pieces; readonly count: number }[];
  readonly filter: Filter;
  readonly project: string | undefined;
  /** Something else is shown beside them: none is the one in front. */
  readonly away?: boolean;
  /** One was pressed, the one in front too. */
  readonly onGo?: () => void;
}
/** So many projects stand there before the others are asked for. */
const PROJECTS = 8;

const sometimes = ({ counts, filter, project }: PlacesShown): Filter[] => SOMETIMES.filter((one) => counts[one] > 0 || (project === undefined && filter === one));

export function Places(shown: PlacesShown) {
  const { counts, projects, filter, project, away = false, onGo } = shown;
  const [all, setAll] = useState(false);
  const box = useRef<HTMLElement>(null);
  const few = all || projects.length <= PROJECTS + 1 ? projects : projects.filter((one, at) => at < PROJECTS || one.path === project);
  const is = (one: Filter): boolean => project === undefined && filter === one;
  const front = (on: boolean): 'true' | undefined => (on && !away ? 'true' : undefined);
  const go = (to: Parameters<typeof goTo>[0]): void => {
    goTo(to);
    onGo?.();
  };
  const place = (one: Filter) => (
    <button key={one} type="button" className="place on-line" data-place={one} aria-current={front(is(one))} tabIndex={is(one) ? 0 : -1} onClick={() => go({ filter: one })}>
      <span className="ell">{t(FILTERS[one])}</span>
      {one === 'all' || counts[one] === 0 ? null : <span className="num">{counts[one]}</span>}
    </button>
  );
  const others = sometimes(shown);
  return (
    <nav
      ref={box}
      className="places soft-end"
      aria-label={t('会话范围')}
      onKeyDown={(event) => {
        const its = [...(box.current?.querySelectorAll<HTMLElement>('.place') ?? [])];
        const from = its.indexOf(event.target as HTMLElement);
        const to = { ArrowDown: from + 1, ArrowUp: from - 1, Home: 0, End: its.length - 1 }[event.key];
        if (to === undefined || from < 0) return;
        event.preventDefault();
        const next = its[(to + its.length) % its.length];
        next?.focus();
        next?.click();
      }}
    >
      {ALWAYS.map(place)}
      {projects.length === 0 ? null : <h4>{t('项目')}</h4>}
      {few.map(({ path, name, pieces, count }) => (
        <div key={path} className="place-row">
          <button type="button" className="place on-line" data-place={path} title={path} aria-current={front(path === project)} tabIndex={path === project ? 0 : -1} onClick={() => go({ project: path })}>
            <Named of={pieces} />
            {count === 0 ? null : <span className="num">{count}</span>}
          </button>
          {path === '' ? null : (
            <button type="button" className="icon" data-act="begin" tabIndex={-1} aria-label={t('在 {name} 新建会话', { name })} title={t('在 {name} 新建会话', { name })} onClick={() => (leave(), void actions.newSession(path))}>
              <Icon name="plus" />
            </button>
          )}
        </div>
      ))}
      {few.length === projects.length ? null : (
        <button type="button" className="place more" onClick={() => setAll(true)}>
          {t('其余 {n} 个', { n: projects.length - few.length })}
        </button>
      )}
      {others.length === 0 ? null : <h4>{t('其他')}</h4>}
      {others.map(place)}
    </nav>
  );
}

/** The same choice in one button. */
export function PlaceChoice(shown: PlacesShown) {
  const { counts, projects, filter, project } = shown;
  const count = (name: string, n: number): string => (n === 0 ? name : `${name} ${String(n)}`);
  return (
    <Choose
      small
      label={t('会话范围')}
      value={project === undefined ? filter : `project:${project}`}
      options={[
        ...[...ALWAYS, ...sometimes(shown)].map((value) => ({ value, name: value === 'all' ? t(FILTERS.all) : count(t(FILTERS[value]), counts[value]) })),
        ...projects.map((one) => ({ value: `project:${one.path}`, name: count(one.name, one.count), note: one.path, drawn: <Named of={one.pieces} after={count('', one.count)} /> })),
      ]}
      onChange={(value) => goTo(value.startsWith('project:') ? { project: value.slice('project:'.length) } : { filter: value as Filter })}
    />
  );
}

/** At the head of the window: what brings a session into the list. */
export function SessionsHead() {
  const { project, page } = view.use((now) => now);
  return (
    <span className="ses-new">
      <button type="button" className="btn quiet small" data-act="import" aria-current={page === undefined ? undefined : 'page'} title={t('从其他平台导入会话和配置')} onClick={() => change({ page: {} })}>
        <AppMarks />
        <span className="ses-word">{t('从其他平台导入')}</span>
      </button>
      <button type="button" className="btn primary small" data-act="new" title={t('新建会话')} onClick={() => (leave(), void actions.newSession(project === '' ? undefined : project))}>
        <Icon name="plus" />
        <span className="ses-word">{t('新建会话')}</span>
      </button>
    </span>
  );
}
