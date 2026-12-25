import { describe, expect, it } from 'vitest';

import { balanceIn, written } from './money.ts';

describe('what is left to spend, written', () => {
  it('in the currency it was given in, never in another’s sign', () => {
    expect(written({ currency: 'CNY', amount: 110 })).toBe('¥110.00');
    expect(written({ currency: 'USD', amount: 12.345 })).toBe('$12.34');
    expect(written({ currency: 'EUR', amount: 3 })).toBe('EUR 3.00');
    expect(balanceIn([{ currency: 'CNY', amount: 1234.5 }, { currency: 'USD', amount: 2 }])).toBe('¥1,234.50 + $2.00');
    expect(balanceIn([])).toBe('');
  });
  it('nothing, next to nothing, and what is owed are told apart', () => {
    expect(written({ currency: 'USD', amount: 0 })).toBe('$0.00');
    expect(written({ currency: 'USD', amount: 0.004 })).toBe('<$0.01');
    expect(written({ currency: 'CNY', amount: -0.5 })).toBe('−¥0.50');
    expect(written({ currency: 'CNY', amount: -0.001 })).toBe('−¥0.01');
    expect(written({ currency: 'CNY', amount: 0.29 })).toBe('¥0.29');
    expect(written({ currency: 'CNY', amount: 110 })).toBe('¥110.00');
  });
});
