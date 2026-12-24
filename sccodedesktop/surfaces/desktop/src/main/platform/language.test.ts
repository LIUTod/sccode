import { describe, expect, it } from 'vitest';

import { languageOf } from './language.ts';

describe('the language before one is chosen', () => {
  it('is the first the system prefers that the window speaks', () => {
    expect(languageOf(['zh-Hans-CN', 'en-US'])).toBe('zh');
    expect(languageOf(['zh_TW'])).toBe('zh');
    expect(languageOf(['en-GB', 'zh-Hans'])).toBe('en');
    expect(languageOf(['ja-JP', 'zh-Hans-JP', 'en-US'])).toBe('zh');
  });
  it('is English where the system prefers neither, or says nothing', () => {
    expect(languageOf(['de-DE', 'fr-FR'])).toBe('en');
    expect(languageOf([])).toBe('en');
  });
});
