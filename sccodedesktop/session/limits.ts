/**
 * How much a model service took, where that is less than its window is said to be: a window nobody set is taken for
 * 128,000 tokens, and some services stop short of their model's own. One refusal is enough: from there on every session
 * goes by what is left of it, so the working memory is handed on in time instead of after another refusal. Held while
 * the service runs, and asked anew once the connection is changed.
 */

/** Of what was refused, so much is taken to fit: how many tokens it was is near enough, not exact. */
const SHARE = 0.85;
/** Less than this is no window to go by: what the model is told would hardly fit, and each question would hand off again. */
const LEAST = 16_000;
/** Words of a refusal that is about the context; without them it may be the web server's, about the size of the request alone. */
const OF_CONTEXT = /context|token|prompt|上下文|词元/i;

export interface Limits {
  /** The window to go by for the model called so, `said` to be so large. */
  of(label: string | undefined, said: number): number;
  /** It refused a question of so many tokens as too long, in these words. */
  refused(label: string | undefined, said: number, tokens: number, words: string): void;
  /** The connection was changed: what it took before says nothing of it now. */
  forget(connection: string): void;
}

/** `learnt`: told of the model whose window is found to be smaller. */
export function openLimits(learnt?: (label: string) => void): Limits {
  const known = new Map<string, number>();
  const of = (label: string | undefined, said: number): number => Math.min(said, known.get(label ?? '') ?? said);
  return {
    of,
    refused(label, said, tokens, words) {
      const now = of(label, said);
      // Far below the window, only a refusal that names the context is about it.
      if (tokens >= now || (tokens < now / 2 && !OF_CONTEXT.test(words))) return;
      known.set(label ?? '', Math.max(LEAST, Math.floor(tokens * SHARE)));
      learnt?.(label ?? '');
    },
    forget(connection) {
      for (const label of known.keys()) if (label.startsWith(`${connection} (`)) known.delete(label);
    },
  };
}
