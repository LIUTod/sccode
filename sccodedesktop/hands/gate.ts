/** The lock's decision as the record keeps it. */

import type { HandContext } from '@sccode/kernel';

import type { Decision } from './lock/lock.ts';

export function toGate(decision: Decision): Parameters<HandContext['gate']>[0] {
  return {
    allow: decision.allow,
    by: decision.by,
    ...(decision.rule === undefined ? {} : { rule: decision.rule }),
    ...(decision.note === undefined ? {} : { note: decision.note }),
    ...(decision.words === undefined ? {} : { words: decision.words }),
    ...(decision.kept === undefined ? {} : { kept: decision.kept }),
  };
}
