/** Which sessions stand on the workbench's stage (`workbench.tsx`), in their places; the one of them the person looks into; the one that is meant without another word, for that, or because there is no other or it is the one open at rest; and the line the person opened or closed. */

import { live } from './live.ts';
import type { Chosen } from './stagerows.ts';

export const staged = live<{ readonly stood: readonly string[]; readonly into?: string | undefined; readonly on?: string | undefined; readonly open?: Chosen | undefined }>({ stood: [] });
