/** What is said beside a failure of when it began: a service that answered that it is busy was reached. */

import { describe, expect, it } from 'vitest';

import { sinceWords } from './failures.ts';

describe('since when it could not answer', () => {
  it('says of a busy service that it was asked again, and of one not reached that it was not', () => {
    for (const kind of ['overloaded', 'rate'] as const) expect(sinceWords(kind, '20:15')).toBe('自 20:15 起多次重试未成功。');
    for (const kind of ['unreachable', 'proxy', undefined] as const) expect(sinceWords(kind, '20:15')).toBe('自 20:15 起未能连接。');
  });
});
