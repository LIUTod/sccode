/**
 * Asking for something that may change all the time (what a session changed, while it works): one question at a time,
 * asked again only when something said it may have changed, after a rest that grows with how long the answer took. What
 * the person did here is not left unseen that long: it is asked at once. Nothing runs while nothing is wanted.
 */

const REST_MS = 800;
/** At most this share of the time goes on asking. */
const SHARE = 8;

export function latest<T>(ask: () => Promise<T>, take: (value: T) => void, failed: (error: unknown) => void): { /** `acted`: the person did something to it just now. */ want(acted?: boolean): void } {
  let state: 'still' | 'asking' | 'resting' = 'still';
  let again = false;
  /** Done while an answer was on its way: that one may be of before. */
  let anew = false;
  /** Asked this very moment: nothing was done since. */
  let just = false;
  let rest: ReturnType<typeof setTimeout> | undefined;
  const begin = (): void => {
    clearTimeout(rest);
    state = 'asking';
    again = anew = false;
    just = true;
    queueMicrotask(() => (just = false));
    const began = performance.now();
    void ask()
      .then(take, failed)
      .then(() => {
        if (anew) return begin();
        state = 'resting';
        rest = setTimeout(() => {
          state = 'still';
          if (again) begin();
        }, Math.max(REST_MS, (performance.now() - began) * SHARE));
      });
  };
  return {
    want(acted = false) {
      if (state === 'still' || (acted && state === 'resting')) return begin();
      again = true;
      anew ||= acted && !just;
    },
  };
}
