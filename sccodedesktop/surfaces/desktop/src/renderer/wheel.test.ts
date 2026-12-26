import { describe, expect, it } from 'vitest';

import { counted } from './wheel.tsx';

describe('a number that grows while it is looked at', () => {
  it('has as many figures behind its point the whole time, and is rounded as the other numbers of the window are', () => {
    expect([0, 999, 8339, 9999].map((n) => counted(n, 'zh'))).toEqual(['0', '999', '8,339', '9,999']);
    expect([10_000, 11_500, 573_290, 99_500_000, 99_999_999, 124_000_000].map((n) => counted(n, 'zh'))).toEqual(['1.0 万', '1.2 万', '57.3 万', '9950.0 万', '1.00 亿', '1.24 亿']);
    expect([10_000, 999_999, 1_240_000, 2_000_000_000].map((n) => counted(n, 'en'))).toEqual(['10.0K', '1.00M', '1.24M', '2.00B']);
  });
});
