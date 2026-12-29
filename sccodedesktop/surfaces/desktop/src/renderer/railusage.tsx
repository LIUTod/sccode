/**
 * Tokens used, in the rail: a square a day for the last thirty, today the last of them, and what today came to. The more
 * a day used, the stronger its ink. The whole of it is one button, which opens the usage window on the same days. The
 * button under it, one of the rail's own, folds it away and brings it back; how it was left is kept.
 */

import { useState, type CSSProperties } from 'react';

import { bench } from './bench.ts';
import { usedToday } from './benchrows.ts';
import { t } from './i18n.ts';
import { Icon } from './icons.tsx';
import { tokens } from './meters.ts';
import { toggleSmallWindow } from './panels.tsx';
import { setPrefs, usePrefs } from './prefs.ts';
import { atWork } from './standing.ts';
import { useStore } from './store.ts';
import { inksOf } from './usageview.ts';
import { weekdayOf } from './when.ts';

export const RAIL_USAGE = 'usage';
export const RAIL_USAGE_FOLD = 'usage-fold';

/** Whether there is anything to show: not before the first tokens. */
export const useUsed = (): boolean => bench.use((now) => now.usage?.days.some((day) => day.tokens > 0) === true);

/** `on`: its window is open. `focus`: which of the rail's buttons is its Tab stop. */
export function RailUsage({ on, focus, onFocus }: { readonly on: boolean; readonly focus: string; readonly onFocus: (id: string) => void }) {
  const { railUsage: unfolded } = usePrefs();
  const days = bench.use((now) => now.usage)?.days ?? [];
  const reached = useStore((state) => state.connected && !state.hostDown);
  const running = bench.use((now) => reached && atWork(now.doing).running > 0);
  const [at, setAt] = useState<number | undefined>();
  const last = days.length - 1;
  // The number beside it on the workbench is the same.
  const today = bench.use((now) => tokens(usedToday(now)));
  const inks = inksOf(days);
  const day = at === undefined ? undefined : days[at];
  const point = (event: React.PointerEvent): void => {
    const { target } = event;
    // Between two squares the one last pointed at stays.
    if (!(target as HTMLElement).classList.contains('plot')) setAt(target instanceof HTMLElement && target.dataset['day'] !== undefined ? Number(target.dataset['day']) : undefined);
  };
  return (
    <>
      <div className={`rail-fold${unfolded ? '' : ' shut'}`}>
        <div>
          <button
            type="button"
            className={`rail-used${on ? ' on' : ''}${running ? ' running' : ''}`}
            data-tool={RAIL_USAGE}
            tabIndex={focus === RAIL_USAGE ? 0 : -1}
            aria-label={t('用量，今天 {n} token', { n: today })}
            aria-pressed={on}
            onFocus={() => onFocus(RAIL_USAGE)}
            onPointerOver={point}
            onPointerLeave={() => setAt(undefined)}
            onClick={() => toggleSmallWindow('usage')}
          >
            <span className="plot" aria-hidden="true">
              {days.map((one, index) => (
                <i key={one.day} data-day={index} data-ink={inks[index]} className={index === last ? 'now' : undefined} />
              ))}
            </span>
            <b>{today}</b>
            <small>{t('今天')}</small>
            {day === undefined ? null : (
              <span className="use-tip" aria-hidden="true" style={{ '--y': `${String(12 + Math.floor(at! / 3) * 16)}px` } as CSSProperties}>
                <span>{day.tokens === 0 ? t('没有用量') : t('{n} token', { n: at === last ? today : tokens(day.tokens) })}</span>
                <small>{`${at === last ? t('今天') : day.day.slice(5)} ${weekdayOf(new Date(`${day.day}T12:00`))}`}</small>
              </span>
            )}
          </button>
        </div>
      </div>
      <button
        type="button"
        className="rail-btn"
        data-rail={RAIL_USAGE_FOLD}
        tabIndex={focus === RAIL_USAGE_FOLD ? 0 : -1}
        aria-label={unfolded ? t('用量') : t('用量，今天 {n} token', { n: today })}
        aria-expanded={unfolded}
        onFocus={() => onFocus(RAIL_USAGE_FOLD)}
        onClick={() => setPrefs({ railUsage: !unfolded })}
      >
        <span className="face">
          <Icon name="bars" />
        </span>
        <span className="name" aria-hidden="true">
          {t('用量')}
        </span>
        {unfolded ? null : (
          <span className="tip" aria-hidden="true">
            {t('今天 {n} token', { n: today })}
          </span>
        )}
      </button>
    </>
  );
}
