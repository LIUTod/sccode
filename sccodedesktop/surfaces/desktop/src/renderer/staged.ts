/** Which sessions stand on the workbench's stage (`workbench.tsx`), in their places; the one of them the person looks into; the one that is meant without another word, for that, or because there is no other or it is the one open at rest; and the line the person opened or closed. */

import { live } from './live.ts';
import type { Chosen } from './stagerows.ts';

export const staged = live<{ readonly stood: readonly string[]; readonly into?: string | undefined; readonly on?: string | undefined; readonly open?: Chosen | undefined }>({ stood: [] });

/** The line that is open by itself, or that none is. */
export interface ByItself {
  readonly session: string | undefined;
}
/** `next`: the one it would be now. Under the pointer or the keys it stays as it was (`had`), with none open too; one that waits for the person (`asks`) opens all the same. */
export const byItself = (had: ByItself | undefined, next: string | undefined, { inside, asks, sessions }: { readonly inside: boolean; readonly asks: boolean; readonly sessions: readonly string[] }): ByItself =>
  inside && !asks && had !== undefined && (had.session === undefined || sessions.includes(had.session)) ? had : { session: next };
