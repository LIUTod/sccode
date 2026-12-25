/** A draft asked of the model in JSON: asked once more when it is none, and what both questions cost. */

import { expect, it } from 'vitest';

import type { Cost } from '@sccode/kernel';

import { askForDraft } from './draft.ts';

it('what it cost is all that was asked for it: both questions, and what broke off before either was answered', async () => {
  const costs: Cost[] = [
    { in: 10, out: 1, ms: 5, before: { tries: 1, ms: 20, why: 'service', in: 7 } },
    { in: 20, out: 2, cacheRead: 3, ms: 6, before: { tries: 2, ms: 30, why: 'rate', in: 8, cacheRead: 1 } },
  ];
  const texts = ['no json', '{"a": 1}'];
  const ask = async () => ({ said: [{ type: 'text' as const, text: texts.shift()! }], calls: [], cost: costs.shift()!, finish: 'end' as const });
  const drafted = await askForDraft({ ask }, { system: 'S', text: 'T', source: 'test' }, new AbortController().signal, (json) => json);
  expect(drafted).toEqual({ draft: { a: 1 }, tokens: 52, cost: { in: 30, out: 3, cacheRead: 3, ms: 11, before: { tries: 3, ms: 50, why: 'rate', in: 15, cacheRead: 1 } } });
});
