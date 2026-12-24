/** The time zones there are, each by its own name in the window's language. */

import { useEffect, useState } from 'react';

import type { Option } from './choose.tsx';
import { t } from './i18n.ts';
import { getPrefs, type Language } from './prefs.ts';

export const localZone = (): string => Intl.DateTimeFormat().resolvedOptions().timeZone;

const names = new Map<string, string>();
/** `中国标准时间`, `Eastern Time`; its identifier where there is no name for it. */
export function zoneName(zone: string): string {
  const { language } = getPrefs();
  const key = `${language} ${zone}`;
  let name = names.get(key);
  if (name === undefined) {
    try {
      name = new Intl.DateTimeFormat(language === 'en' ? 'en' : 'zh-CN', { timeZone: zone, timeZoneName: 'longGeneric' }).formatToParts(new Date()).find((part) => part.type === 'timeZoneName')?.value ?? zone;
    } catch {
      name = zone;
    }
    names.set(key, name);
  }
  return name;
}

const lists = new Map<Language, readonly Option[]>();
/** A name takes a quarter of a millisecond and there are four hundred: a few at a time, not all in one frame. */
const PIECE = 16;

/** All of them, this computer's first; their names come in shortly after the first time they are asked for. */
export function useZones(chosen: string): readonly Option[] {
  const { language } = getPrefs();
  const [, setMade] = useState(0);
  useEffect(() => {
    if (lists.has(language)) return;
    const all = Intl.supportedValuesOf('timeZone');
    let at = 0;
    const next = (): void => {
      for (const end = Math.min(all.length, at + PIECE); at < end; at += 1) zoneName(all[at]!);
      if (at < all.length) timer = window.setTimeout(next);
      else {
        lists.set(language, all.map((zone) => ({ value: zone, name: zone.replace(/_/g, ' '), note: zoneName(zone) })));
        setMade((made) => made + 1);
      }
    };
    let timer = window.setTimeout(next, 200);
    return () => window.clearTimeout(timer);
  }, [language]);
  const local = localZone();
  const all = lists.get(language) ?? [];
  const own = (zone: string, note: string): Option => ({ value: zone, name: zone.replace(/_/g, ' '), note });
  return [own(local, t('{zone} · 本机', { zone: zoneName(local) })), ...(chosen === local ? [] : [own(chosen, zoneName(chosen))]), ...all.filter((one) => one.value !== local && one.value !== chosen)];
}
