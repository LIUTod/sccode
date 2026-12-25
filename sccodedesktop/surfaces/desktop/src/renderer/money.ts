/** An amount as it is written: in the currency the service gave it in, never converted. */

import type { Money } from '@sccode/session/protocol';

const SIGNS: Readonly<Record<string, string>> = { CNY: '¥', USD: '$' };
const NUMBER = new Intl.NumberFormat('en', { minimumFractionDigits: 2, maximumFractionDigits: 2, roundingMode: 'floor' } as Intl.NumberFormatOptions);

/** ¥110.00, $1,234.50, −$0.12, <$0.01; a currency without a sign here by its code: EUR 3.00. */
export function written({ currency, amount }: Money): string {
  const sign = SIGNS[currency] ?? `${currency} `;
  if (amount > 0 && amount < 0.01) return `<${sign}0.01`;
  // Rounded down: never more than there is. What is owed is rounded up, by the same rule.
  const number = NUMBER.format(amount).replace('-', '');
  return `${amount < 0 && number !== '0.00' ? '−' : ''}${sign}${number}`;
}
export const balanceIn = (money: readonly Money[]): string => money.map(written).join(' + ');
