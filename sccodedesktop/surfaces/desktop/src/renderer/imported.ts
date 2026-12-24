/** A conversation brought in from elsewhere: whose it is, and its messages as rows (`imported.tsx` draws them). */

import type { ImportSaid, SessionSummary } from '@sccode/session/protocol';

/** The session whose record says what was brought in: this one, or the first of those a fork carries on from. */
export function broughtWith(summaries: readonly SessionSummary[], id: string, carried?: readonly { readonly session: string }[]): SessionSummary | undefined {
  const first = carried?.[0]?.session ?? id;
  const found = summaries.find((one) => one.id === first);
  return found?.from !== undefined && 'imported' in found.from ? found : undefined;
}

export interface Part {
  /** Where it begins in the document. */
  readonly from: number;
  readonly said: readonly ImportSaid[];
}
export interface Reading {
  readonly parts: readonly Part[];
  /** Where the next part begins; undefined once all of it is here. */
  readonly next?: number | undefined;
  readonly problem?: string | undefined;
}

export interface Row {
  readonly key: string;
  readonly who: ImportSaid['who'];
  /** One message; or the tools used one after another. */
  readonly said: readonly ImportSaid[];
}
export function rowsIn(from: number, said: readonly ImportSaid[]): Row[] {
  const rows: { key: string; who: ImportSaid['who']; said: ImportSaid[] }[] = [];
  for (const [at, one] of said.entries()) {
    const last = rows.at(-1);
    if (one.who === 'tool' && last?.who === 'tool') last.said.push(one);
    else rows.push({ key: `i:${String(from)}:${String(at)}`, who: one.who, said: [one] });
  }
  return rows;
}
