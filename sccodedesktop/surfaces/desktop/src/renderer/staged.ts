/** Which sessions stand on the workbench's stage (`workbench.tsx`), in their places; the one of them the person looks into; and the one that is seen alone, for that or because there is no other. */

import { live } from './live.ts';

export const staged = live<{ readonly stood: readonly string[]; readonly into?: string | undefined; readonly on?: string | undefined }>({ stood: [] });
