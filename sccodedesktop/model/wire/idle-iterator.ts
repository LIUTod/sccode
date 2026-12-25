import { APITimeoutError } from './errors.ts';

/**
 * Idle-stream watchdog.
 *
 * Without a watchdog a stream whose connection is gone hangs forever and the
 * user thinks the agent died. This wraps any async iterable with a per-item
 * idle deadline, turning a stalled stream into a retryable `APITimeoutError`.
 *
 * Deliberately narrow: no pre-response arming, no terminal grace iteration and
 * no per-provider env-var aliases. The core design — reuse one racer promise
 * across iterations (re-minted every 1024 races to bound retention) and
 * self-rearm a single timer per item — is all this needs.
 */

/**
 * How long a stream may give nothing, before its first piece and between two: as long as Node's own `fetch` waits for
 * a server's next byte. Shorter ends what is only slow, each time anew: a model that thinks without showing it, or one
 * whose service sends the arguments of a call in one piece (a long file), is silent for minutes.
 */
const DEFAULT_STREAM_IDLE_TIMEOUT_MS = 300_000;
const DEFAULT_STREAM_FIRST_ITEM_TIMEOUT_MS = 300_000;
const RACER_REMINT_INTERVAL = 1024;

/**
 * After the computer wakes from sleep, how long a stream that had nothing new
 * since before it slept may stay silent: a connection the
 * sleep broke is retried then, not after the rest of its idle deadline,
 * and a deadline that passed while it slept is noticed at once.
 */
export const RESUME_STALL_MS = 20_000;

/** The streams, and the requests not answered yet, being waited on, each told when the computer wakes. */
const watching = new Set<() => void>();

/** The computer woke from sleep: every stream waited on checks its deadline now (see RESUME_STALL_MS). */
export function noteSystemResume(): void {
  for (const nudge of [...watching]) nudge();
}

/** What a service answers a request with; given up RESUME_STALL_MS after the computer wakes, when it was asked before the sleep and nothing came since. */
export async function unlessAsleep<T>(answer: Promise<T>, message: string): Promise<T> {
  const { promise: woken, reject } = withResolvers<never>();
  let timer: NodeJS.Timeout | undefined;
  const nudge = (): void => {
    timer ??= setTimeout(() => reject(new StreamIdleTimeoutError('first-item', message)), RESUME_STALL_MS);
  };
  watching.add(nudge);
  try {
    return await Promise.race([answer, woken]);
  } finally {
    watching.delete(nudge);
    clearTimeout(timer);
  }
}

function withResolvers<T>(): {
  promise: Promise<T>;
  resolve: (value: T) => void;
  reject: (reason?: unknown) => void;
} {
  let resolve!: (value: T) => void;
  let reject!: (reason?: unknown) => void;
  const promise = new Promise<T>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

function normalizeTimeoutMs(value: string | undefined, fallback: number): number | undefined {
  if (value === undefined) return fallback;
  const parsed = Number(value);
  if (!Number.isFinite(parsed)) return fallback;
  if (parsed <= 0) return undefined;
  return Math.trunc(parsed);
}

export function getStreamIdleTimeoutMs(fallback: number = DEFAULT_STREAM_IDLE_TIMEOUT_MS): number | undefined {
  return normalizeTimeoutMs(process.env['SCCODE_STREAM_IDLE_TIMEOUT_MS'], fallback);
}

export function getStreamFirstItemTimeoutMs(
  idleTimeoutMs?: number,
  fallback: number = DEFAULT_STREAM_FIRST_ITEM_TIMEOUT_MS,
): number | undefined {
  const floor = idleTimeoutMs === undefined ? fallback : Math.max(fallback, idleTimeoutMs);
  return normalizeTimeoutMs(process.env['SCCODE_STREAM_FIRST_ITEM_TIMEOUT_MS'], floor);
}

/**
 * Thrown when the stream stalls longer than the configured idle deadline.
 * Extends `APITimeoutError` so `isRetryableGenerateError` picks it up
 * automatically — the agent retries instead of dying.
 */
export class StreamIdleTimeoutError extends APITimeoutError {
  readonly phase: 'first-item' | 'idle';

  constructor(phase: 'first-item' | 'idle', message: string) {
    super(message);
    this.name = 'StreamIdleTimeoutError';
    this.phase = phase;
  }
}

export interface IdleTimeoutIteratorOptions {
  /** Max gap between progress items once streaming has started. */
  idleTimeoutMs?: number | undefined;
  /** Max wait for the first progress item (can be longer than idle). */
  firstItemTimeoutMs?: number | undefined;
  /** Message used when the idle (post-first-item) deadline fires. */
  errorMessage: string;
  /** Message used when the first-item deadline fires. Defaults to errorMessage. */
  firstItemErrorMessage?: string | undefined;
  /**
   * Optional semantic-progress predicate. Non-progress items are still yielded,
   * but they do not reset the idle deadline. Prevents provider keepalive/no-op
   * events from keeping a stalled stream alive forever.
   */
  isProgressItem?: (item: unknown) => boolean;
  /** Cancel iteration as soon as this signal aborts (ESC / caller abort). */
  abortSignal?: AbortSignal | undefined;
}

/**
 * Yields items from an async iterable while enforcing a maximum idle gap.
 *
 * The first item may use a longer timeout than the gaps after it.
 */
export async function* iterateWithIdleTimeout<T>(
  iterable: AsyncIterable<T>,
  options: IdleTimeoutIteratorOptions,
): AsyncGenerator<T> {
  const firstItemTimeoutMs = options.firstItemTimeoutMs ?? options.idleTimeoutMs;
  const firstItemDeadlineMs =
    firstItemTimeoutMs !== undefined && firstItemTimeoutMs > 0 ? Date.now() + firstItemTimeoutMs : undefined;
  const abortSignal = options.abortSignal;
  const iterator = iterable[Symbol.asyncIterator]();
  let iteratorClosed = false;

  const closeIterator = (): void => {
    if (iteratorClosed) return;
    iteratorClosed = true;
    const returnPromise = iterator.return?.();
    if (returnPromise) {
      void returnPromise.catch(() => {});
    }
  };

  if (abortSignal?.aborted) {
    closeIterator();
    throw abortReason(abortSignal);
  }

  const withRacy = <U>(promise: Promise<U>) =>
    promise.then(
      (result) => ({ kind: 'next' as const, result }),
      (error) => ({ kind: 'error' as const, error }),
    );

  let awaitingFirstItem = true;
  const isProgressItem = (item: T): boolean => {
    if (!options.isProgressItem) return true;
    try {
      return options.isProgressItem(item);
    } catch {
      return true;
    }
  };
  let lastProgressAt = Date.now();

  const noTimeoutEnforced =
    (firstItemTimeoutMs === undefined || firstItemTimeoutMs <= 0) &&
    (options.idleTimeoutMs === undefined || options.idleTimeoutMs <= 0);

  // Persistent racers hoisted out of the per-item loop. The abort promise can
  // only resolve once (abort latches), and a timeout resolution always precedes
  // a throw — so neither needs per-item re-creation. Re-minted every
  // RACER_REMINT_INTERVAL iterations to bound reaction-record retention.
  let abortPromise: Promise<{ kind: 'abort' }> | undefined;
  let abortListener: (() => void) | undefined;
  let resolveAbort: ((value: { kind: 'abort' }) => void) | undefined;
  if (abortSignal) {
    const { promise, resolve } = withResolvers<{ kind: 'abort' }>();
    resolveAbort = resolve;
    abortListener = () => resolveAbort?.({ kind: 'abort' });
    abortSignal.addEventListener('abort', abortListener, { once: true });
    abortPromise = promise;
  }

  let timeoutPromise: Promise<{ kind: 'timeout' }> | undefined;
  let resolveTimeout: ((value: { kind: 'timeout' }) => void) | undefined;
  let timeoutFired = false;
  let timer: NodeJS.Timeout | undefined;
  let timerFireAtMs = Infinity;

  // Set when the computer woke while this stream had nothing new since before (noteSystemResume).
  let resumeDeadlineMs: number | undefined;
  const ownDeadlineMs = (): number | undefined => {
    if (awaitingFirstItem) return firstItemDeadlineMs;
    if (options.idleTimeoutMs !== undefined && options.idleTimeoutMs > 0) {
      return lastProgressAt + options.idleTimeoutMs;
    }
    return undefined;
  };
  const currentDeadlineMs = (): number | undefined => {
    const own = ownDeadlineMs();
    if (resumeDeadlineMs === undefined) return own;
    return own === undefined ? undefined : Math.min(own, resumeDeadlineMs);
  };
  const onTimerFire = (): void => {
    timer = undefined;
    timerFireAtMs = Infinity;
    const deadlineMs = currentDeadlineMs();
    if (deadlineMs === undefined) return;
    const remainingMs = deadlineMs - Date.now();
    if (remainingMs > 0) {
      timerFireAtMs = deadlineMs;
      timer = setTimeout(onTimerFire, remainingMs);
      return;
    }
    timeoutFired = true;
    resolveTimeout?.({ kind: 'timeout' });
  };
  const armTimer = (deadlineMs: number): void => {
    if (timeoutPromise === undefined || timeoutFired) {
      const { promise, resolve } = withResolvers<{ kind: 'timeout' }>();
      timeoutPromise = promise;
      resolveTimeout = resolve;
      timeoutFired = false;
    }
    if (timer !== undefined) {
      if (timerFireAtMs <= deadlineMs) return;
      clearTimeout(timer);
    }
    timerFireAtMs = deadlineMs;
    timer = setTimeout(onTimerFire, Math.max(0, deadlineMs - Date.now()));
  };

  const nudge = (): void => {
    if (noTimeoutEnforced || timeoutFired) return;
    resumeDeadlineMs ??= Date.now() + RESUME_STALL_MS;
    const deadlineMs = currentDeadlineMs();
    if (deadlineMs === undefined || timeoutPromise === undefined) return;
    // Re-armed from the wall clock, whatever the timer had left: the deadline itself may not have moved while the
    // computer slept, only the clock past it, and the timer runs on its own count.
    if (timer !== undefined) {
      clearTimeout(timer);
      timer = undefined;
      timerFireAtMs = Infinity;
    }
    armTimer(deadlineMs);
  };
  watching.add(nudge);

  try {
    let raceCount = 0;
    while (true) {
      if (++raceCount % RACER_REMINT_INTERVAL === 0) {
        if (abortPromise !== undefined && !abortSignal!.aborted) {
          const { promise, resolve } = withResolvers<{ kind: 'abort' }>();
          resolveAbort = resolve;
          abortPromise = promise;
        }
        if (timeoutPromise !== undefined && !timeoutFired) {
          const { promise, resolve } = withResolvers<{ kind: 'timeout' }>();
          resolveTimeout = resolve;
          timeoutPromise = promise;
        }
      }
      let activeTimeoutMs: number | undefined;
      if (awaitingFirstItem) {
        if (firstItemDeadlineMs !== undefined) {
          activeTimeoutMs = firstItemDeadlineMs - Date.now();
          if (activeTimeoutMs <= 0) {
            closeIterator();
            throw new StreamIdleTimeoutError('first-item', options.firstItemErrorMessage ?? options.errorMessage);
          }
        }
      } else if (options.idleTimeoutMs !== undefined && options.idleTimeoutMs > 0) {
        activeTimeoutMs = options.idleTimeoutMs - (Date.now() - lastProgressAt);
        if (activeTimeoutMs <= 0) {
          closeIterator();
          throw new StreamIdleTimeoutError('idle', options.errorMessage);
        }
      }
      if (resumeDeadlineMs !== undefined && activeTimeoutMs !== undefined) {
        const sinceWake = resumeDeadlineMs - Date.now();
        if (sinceWake <= 0) {
          closeIterator();
          throw new StreamIdleTimeoutError(awaitingFirstItem ? 'first-item' : 'idle', options.errorMessage);
        }
        activeTimeoutMs = Math.min(activeTimeoutMs, sinceWake);
      }

      const nextResultPromise = withRacy(iterator.next());

      const racers: Array<
        Promise<
          | { kind: 'next'; result: IteratorResult<T> }
          | { kind: 'error'; error: unknown }
          | { kind: 'timeout' }
          | { kind: 'abort' }
        >
      > = [nextResultPromise];

      const enforceTimeout = !noTimeoutEnforced && activeTimeoutMs !== undefined && activeTimeoutMs > 0;
      if (enforceTimeout && activeTimeoutMs !== undefined) {
        armTimer(Date.now() + activeTimeoutMs);
        racers.push(timeoutPromise!);
      }
      if (abortPromise) {
        racers.push(abortPromise);
      }

      let continuing = false;
      try {
        const outcome = await Promise.race(racers);
        if (outcome.kind === 'abort') {
          closeIterator();
          throw abortReason(abortSignal!);
        }
        if (outcome.kind === 'timeout') {
          closeIterator();
          throw new StreamIdleTimeoutError(
            !awaitingFirstItem ? 'idle' : 'first-item',
            !awaitingFirstItem ? options.errorMessage : (options.firstItemErrorMessage ?? options.errorMessage),
          );
        }
        if (outcome.kind === 'error') {
          throw outcome.error;
        }
        if (outcome.result.done) {
          awaitingFirstItem = false;
          return;
        }
        const item = outcome.result.value;
        if (isProgressItem(item)) {
          awaitingFirstItem = false;
          lastProgressAt = Date.now();
          resumeDeadlineMs = undefined;
        }
        yield item;
        continuing = true;
      } finally {
        if (!continuing) closeIterator();
      }
    }
  } finally {
    watching.delete(nudge);
    if (timer !== undefined) clearTimeout(timer);
    resolveTimeout?.({ kind: 'timeout' });
    if (abortListener && abortSignal) {
      abortSignal.removeEventListener('abort', abortListener);
    }
    resolveAbort?.({ kind: 'abort' });
  }
}

function abortReason(signal: AbortSignal): Error {
  const reason = signal.reason;
  if (reason instanceof Error) return reason;
  if (typeof reason === 'string') return new Error(reason);
  return new Error('Request was aborted');
}
