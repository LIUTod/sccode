/**
 * What the person said yes or no to, left in the conversation where it happened: read from the record's
 * gates. A yes that became a rule, and a no with its reason, have a line each. A yes for once is said on its step
 * (`stepview.ts`), and what a rule or the mode answered leaves nothing: no one was asked.
 */

import type { CallView } from '@sccode/session/transcript';

export interface Receipt {
  readonly kind: 'session' | 'always' | 'refused';
  readonly call: CallView;
  /** What the person said with a no. */
  readonly words?: string;
}

const all = (calls: readonly CallView[]): CallView[] => calls.flatMap((call) => [call, ...all(call.nested)]);

export function receiptsOf(calls: readonly CallView[]): Receipt[] {
  return all(calls).flatMap((call): Receipt[] => {
    if (call.gate?.by !== 'person') return [];
    const { allow, kept, words } = call.gate;
    if (!allow) return [{ kind: 'refused', call, ...(words === undefined ? {} : { words }) }];
    return kept === undefined ? [] : [{ kind: kept, call }];
  });
}
