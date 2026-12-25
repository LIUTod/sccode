/** Facts that wait to be written, a record not having taken them: first what calls came to (`World.record`). */

import { Unsure, type Fact } from '@sccode/home/format';

/** For what is only to be in the record, nothing being done on it: thrown for only where it is not there. */
export const put =
  <F>(write: (fact: F) => unknown) =>
  (fact: F): void => {
    try {
      write(fact);
    } catch (error) {
      if (!(error instanceof Unsure)) throw error;
    }
  };

/** Writes these, in their order; throws at one that is refused. That one stays, unless it is there all the same. */
export function give(facts: Fact[], append: (fact: Fact) => unknown): void {
  while (facts.length > 0) {
    try {
      append(facts[0]!);
    } catch (error) {
      if (error instanceof Unsure) facts.shift();
      throw error;
    }
    facts.shift();
  }
}
