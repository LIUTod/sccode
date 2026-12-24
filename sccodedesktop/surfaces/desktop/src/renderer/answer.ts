/** What the host answers, for a view that asks when it is shown. */

import { useEffect, useState } from 'react';

import type { Response } from '@sccode/session/protocol';

/** Asks the host once when shown; null while waiting, the answer when it comes. */
export function useAnswer<T>(ask: () => Promise<Response>, pick: (answer: Response) => T | undefined, again: unknown = undefined): T | null | undefined {
  const [value, setValue] = useState<T | null | undefined>(null);
  useEffect(() => {
    let live = true;
    setValue(null);
    void ask().then((answer) => live && setValue(pick(answer)));
    return () => {
      live = false;
    };
    // The request is asked again only when what it depends on changes.
  }, [again]);
  return value;
}
