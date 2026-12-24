import type { CallView } from '@sccode/session/transcript';
import { describe, expect, it } from 'vitest';

import { receiptsOf } from './receipts.ts';

const call = (id: string, gate?: CallView['gate'], nested: readonly CallView[] = []): CallView => ({ id, tool: 'shell', args: { command: id }, nested, ...(gate === undefined ? {} : { gate }) });
const yes = (more: Partial<NonNullable<CallView['gate']>> = {}): CallView['gate'] => ({ allow: true, by: 'person', ...more });
const no = (words?: string): CallView['gate'] => ({ allow: false, by: 'person', ...(words === undefined ? {} : { words }) });

describe('what is left where the person answered', () => {
  it('nothing for what no one was asked about', () => {
    expect(receiptsOf([call('ls'), call('pnpm test', { allow: true, by: 'mode' }), call('git push', { allow: false, by: 'rule', rule: 'no-one-to-ask' })])).toEqual([]);
  });

  it('a yes for once leaves nothing here: its step says it; a yes that is kept, and a no with its reason, a line each', () => {
    const found = receiptsOf([call('a', yes()), call('b', yes({ kept: 'session' })), call('c', yes()), call('d', no('use pnpm')), call('e', yes({ kept: 'always' })), call('f', no())]);
    expect(found.map((one) => [one.kind, one.call.id, one.words])).toEqual([
      ['session', 'b', undefined],
      ['refused', 'd', 'use pnpm'],
      ['always', 'e', undefined],
      ['refused', 'f', undefined],
    ]);
  });

  it('what a script’s own calls were given or refused counts too', () => {
    expect(receiptsOf([call('a', undefined, [call('b', yes({ kept: 'session' })), call('c', no())])]).map((one) => one.call.id)).toEqual(['b', 'c']);
  });
});
