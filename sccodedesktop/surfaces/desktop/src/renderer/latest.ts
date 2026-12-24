/**
 * Asking for something that may change all the time (what a session changed, while it works): one question at a time,
 * asked again only when something said it may have changed, after a rest that grows with how long the answer took.
 * Nothing runs while nothing is wanted.
 */

const REST_MS = 800;
/** At most this share of the time goes on asking. */
const SHARE = 8;

export function latest<T>(ask: () => Promise<T>, take: (value: T) => void, failed: (error: unknown) => void): { want(): void } {
  let state: 'still' | 'asking' | 'resting' = 'still';
  let again = false;
  const begin = (): void => {
    state = 'asking';
    again = false;
    const began = performance.now();
    void ask()
      .then(take, failed)
      .then(() => {
        state = 'resting';
        setTimeout(() => {
          state = 'still';
          if (again) begin();
        }, Math.max(REST_MS, (performance.now() - began) * SHARE));
      });
  };
  return {
    want() {
      if (state === 'still') begin();
      else again = true;
    },
  };
}
