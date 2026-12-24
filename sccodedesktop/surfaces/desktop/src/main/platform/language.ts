/** The window's language until the person chooses one: the first the system prefers that the window speaks; none of them, English. */

import type { Language } from './standing.ts';

export function languageOf(preferred: readonly string[]): Language {
  for (const one of preferred) {
    const name = one.toLowerCase().split(/[-_]/)[0];
    if (name === 'zh' || name === 'en') return name;
  }
  return 'en';
}
