/** The latest steps of a member at work (`crewtree.tsx`, `steps.tsx`): three rows at most, the one under way last. */

import { useLayoutEffect, useRef, type ReactNode } from 'react';

import type { CallView } from '@sccode/session/transcript';
import { step } from '@sccode/session/words';

import { t } from './i18n.ts';
import { OUT, reducedMotion } from './motion.ts';
import { getPrefs } from './prefs.ts';
import { onServer } from './servers.ts';
import { stateOf } from './stepview.ts';

const ROW = 22;

/** `asking`: the last of them waits for the person. Rows come in at the bottom, those that begin while it is here; the fourth moves the others up by one. `after`: what stands at the end of the one under way. */
export function Lately({ steps, project, asking, after }: { readonly steps: readonly CallView[]; readonly project: string; readonly asking: boolean; readonly after?: (call: CallView) => ReactNode }) {
  const list = useRef<HTMLOListElement>(null);
  const was = useRef<string | undefined>(undefined);
  const first = steps[0]?.id;
  /** Those that stand here from the first on; where there was none yet, the first takes the place of the words that said so. */
  const stood = useRef<readonly CallView['id'][]>(steps.map(({ id }) => id));
  if (stood.current.length === 0 && first !== undefined) stood.current = [first];
  useLayoutEffect(() => {
    if (was.current !== undefined && first !== was.current && !reducedMotion()) list.current?.animate([{ transform: `translateY(${String(ROW)}px)` }, { transform: 'none' }], { duration: 180, easing: OUT });
    was.current = first;
  }, [first]);
  return (
    <div className="lately">
      <ol ref={list}>
        {steps.length === 0 ? <li className="now">{t('正在开始')}</li> : null}
        {steps.map((call) => {
          const state = stateOf(call, true, asking);
          const going = state === 'running' || state === 'waiting';
          const { verb, object } = step(call, project, getPrefs().language, !going);
          return (
            <li key={call.id} className={going ? 'now' : undefined} data-state={state} data-new={stood.current.includes(call.id) ? undefined : ''}>
              <i className={state === 'waiting' ? (call.tool === 'ask' ? 'dot waiting answer' : 'dot waiting') : state === 'failed' ? 'dot bad' : 'mark'} />
              <span className="verb">{verb}</span>
              <span className="on" title={object}>
                {onServer(object)?.command ?? object}
              </span>
              {going ? after?.(call) : null}
            </li>
          );
        })}
      </ol>
    </div>
  );
}
