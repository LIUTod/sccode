/** Watches the page's frames: what each cost, how far apart they came, what ran too long. Alone, so that it can be put into a page from outside (`clock.ts`). */

const at = (sorted: readonly number[], share: number): number => sorted[Math.min(sorted.length - 1, Math.floor(sorted.length * share))] ?? 0;
const round = (value: number): number => Math.round(value * 10) / 10;
const over = (all: readonly number[], limit: number): number => all.filter((ms) => ms > limit).length;

export interface Frames {
  readonly frames: number;
  /** Time from the start of a frame's work to its picture handed over (scripts, styles, layout, paint), in ms. */
  readonly work: { readonly p50: number; readonly p95: number; readonly p99: number; readonly max: number; readonly over16: number; readonly over33: number; readonly over50: number };
  /** Time between frames, in ms; `missed`: longer than a frame and a half. */
  readonly gap: { readonly p50: number; readonly p95: number; readonly max: number; readonly missed: number; readonly over33: number; readonly over50: number };
  /** Tasks over 50 ms: how many, the longest, all of them together. */
  readonly long: { readonly count: number; readonly max: number; readonly total: number };
}

/** Watches every frame until the returned function is called; `after` hears each one's time once it is drawn, outside of it. */
export function watchFrames(after?: (work: number) => void): () => Frames {
  const work: number[] = [];
  const gaps: number[] = [];
  const long: number[] = [];
  let going = true;
  let last: number | undefined;
  /** When the frame under way began: with its scroll events, which come before its callbacks, where there are any. */
  let began: number | undefined;
  const scrolled = (): void => void (began ??= performance.now());
  document.addEventListener('scroll', scrolled, { capture: true, passive: true });
  const heard = new MessageChannel();
  // Posted from the frame's first callback, it is heard once the frame has been drawn.
  heard.port1.onmessage = () => {
    const took = performance.now() - (began ?? performance.now());
    began = undefined;
    work.push(took);
    after?.(took);
  };
  const frame = (now: number): void => {
    if (!going) return;
    began ??= performance.now();
    if (last !== undefined) gaps.push(now - last);
    last = now;
    heard.port2.postMessage(0);
    requestAnimationFrame(frame);
  };
  requestAnimationFrame(frame);
  const tasks = new PerformanceObserver((list) => {
    for (const entry of list.getEntries()) long.push(entry.duration);
  });
  tasks.observe({ entryTypes: ['longtask'] });
  return () => {
    going = false;
    document.removeEventListener('scroll', scrolled, { capture: true });
    tasks.disconnect();
    heard.port1.close();
    const w = [...work].sort((a, b) => a - b);
    const g = [...gaps].sort((a, b) => a - b);
    return {
      frames: w.length,
      work: { p50: round(at(w, 0.5)), p95: round(at(w, 0.95)), p99: round(at(w, 0.99)), max: round(w.at(-1) ?? 0), over16: over(w, 16), over33: over(w, 33.4), over50: over(w, 50) },
      gap: { p50: round(at(g, 0.5)), p95: round(at(g, 0.95)), max: round(g.at(-1) ?? 0), missed: over(g, 25), over33: over(g, 34), over50: over(g, 51) },
      long: { count: long.length, max: round(Math.max(0, ...long)), total: round(long.reduce((sum, ms) => sum + ms, 0)) },
    };
  };
}
