/**
 * What the person said yes or no to in these steps, a script's own calls too: read from the record's gates. A yes
 * for once is not among them: its step says it while it is open (`stepview.ts`); nor what a rule or the mode answered:
 * no one was asked.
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
