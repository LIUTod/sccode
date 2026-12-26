/**
 * A number whose figures turn to the new one, each on a wheel of its own (`styles/stage.css`): for the few numbers of
 * the workbench that grow while they are looked at. The compositor turns them. What is read, copied and searched is the
 * number itself, once.
 */

import { memo, type CSSProperties } from 'react';

import { getPrefs } from './prefs.ts';

/** From how much on it is said in a unit, what one of it is, and how many figures stand behind the point, always as many: a figure that comes and goes would move the others. */
const UNITS: Readonly<Record<'zh' | 'en', readonly (readonly [from: number, one: number, places: number])[]>> = {
  zh: [
    [100_000_000, 100_000_000, 2],
    [10_000, 10_000, 1],
  ],
  en: [
    [1_000_000_000, 1_000_000_000, 2],
    [1_000_000, 1_000_000, 2],
    [10_000, 1000, 1],
  ],
};
/** What the language writes for so many; Chinese after a space, as the rest of the window does. */
const unitOf = (language: 'zh' | 'en', one: number): string => {
  const unit = new Intl.NumberFormat(language === 'zh' ? 'zh-CN' : 'en', { notation: 'compact' }).formatToParts(one).find((part) => part.type === 'compact')?.value ?? '';
  return language === 'zh' ? ` ${unit}` : unit;
};

/** 8,339 · 57.3 万 · 1.24 亿; in English 8,339 · 573.0K · 1.24M. */
export function counted(n: number, language: 'zh' | 'en' = getPrefs().language): string {
  const whole = Math.max(0, Math.round(n));
  const units = UNITS[language];
  const rounded = ([, one, places]: (typeof units)[number]): number => Math.round((whole * 10 ** places) / one) / 10 ** places;
  // Rounded, as `tokens` does everywhere else; what comes to the next unit by that is said in that one, not as 10000.0 万.
  let at = units.findIndex(([from]) => whole >= from);
  if (at > 0 && rounded(units[at]!) * units[at]![1] >= units[at - 1]![0]) at -= 1;
  const unit = units[at];
  return unit === undefined ? whole.toLocaleString('en-US') : `${rounded(unit).toFixed(unit[2])}${unitOf(language, unit[1])}`;
}

export const Wheel = memo(function Wheel({ n, className = '' }: { readonly n: number; readonly className?: string }) {
  const text = counted(n);
  return (
    <span className={`wheel ${className}`.trim()}>
      <span className="sr">{text}</span>
      <span className="wheels" aria-hidden="true">
        {[...text].map((one, at) =>
          // Each by its place from the last: the units stay the units when tens come.
          /\d/.test(one) ? <i key={text.length - at} style={{ '--n': one } as CSSProperties} /> : <span key={text.length - at} data-said={one} data-point={/[.,]/.test(one) ? '' : undefined} />,
        )}
      </span>
    </span>
  );
});
