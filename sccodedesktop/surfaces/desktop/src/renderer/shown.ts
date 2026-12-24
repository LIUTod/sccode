/** The pages a turn showed to the person, for the end of its answer, where files made are listed too (`turncard.tsx`). Pure. */

import type { CallView, Item } from '@sccode/session/transcript';

export type ShownPage = NonNullable<NonNullable<CallView['result']>['shown']>;

const each = function* (calls: readonly CallView[]): Generator<CallView> {
  for (const call of calls) {
    yield call;
    yield* each(call.nested);
  }
};

/** Each page once, as it was shown last, and each address once; in the order they were shown last. */
export function pagesShown(items: readonly Item[]): readonly ShownPage[] {
  const found: ShownPage[] = [];
  for (const item of items) {
    if (item.kind !== 'work') continue;
    for (const { result } of each(item.calls)) {
      const its = result?.shown;
      if (its === undefined) continue;
      const had = found.findIndex((one) => one.page === its.page || one.url === its.url);
      if (had >= 0) found.splice(had, 1);
      found.push(its);
    }
  }
  return found;
}

/** Which of the pages open now it is: itself, or another at its address; none when it is closed or went on elsewhere. */
export const stillOpen = <T extends { readonly page: number; readonly url: string }>(open: readonly T[] | undefined, { page, url }: ShownPage): T | undefined => {
  const there = (open ?? []).filter((one) => one.url === url);
  return there.find((one) => one.page === page) ?? there[0];
};
