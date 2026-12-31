/**
 * An earlier task done again, without a skill and with it: which way went better, by what the records say of the runs.
 *
 * How a run ended comes first. A task whose tests passed without the skill and fail with it, or that no longer comes to
 * its end, went worse, however quick it was; one that never went right without it and did each time with it went better,
 * whatever it took. Leaving the tests out is no gain, and having them run is no harm: where no run without it ran any,
 * those that failed with it may have failed there unseen, and nothing is said; where more of its runs passed them, what
 * they took more does not count. Between runs that went right, the failed steps, the steps and the tokens count: each
 * only when the two sides are further apart than the runs of either side are among themselves, and by a third at least
 * (failed steps: by two), since so few runs say little of their spread. Counts that point both ways decide nothing.
 *
 * A task the skill is not about is there to show harm: it went the same or worse, never better. What it took less there
 * is chance, or something the skill does that no one asked of it. Sides of different numbers of runs (the purse ran out,
 * one did not count) are not judged, nor is one run a side: how far apart two runs of the same thing are, it does not say.
 *
 * What that can tell, and what it cannot (computed in the test, not measured: steps spread by 16% and tokens by 20%, as
 * the bench's runs of one task do, one failed step to a run, tests failing by themselves once in 25):
 *
 *   runs a side   changes nothing        takes a third less     takes half        takes half as much again
 *                 called better / worse  called better          called better     called worse
 *   2              5% / 14%              55%                    87%               70%
 *   3              1% / 12%              45%                    83%               61%
 *
 * So two runs a side tell a skill that halves the work from one that does nothing. A useless one is thrown out as harmful
 * more often than it is kept as good: that costs writing it anew, the other way about would leave it in use. A small gain
 * is mostly not seen: "same" means no clear difference, not that there is none.
 */

/** One way a task went, as the ruler counted it. */
export interface RunCount {
  readonly steps: number;
  readonly failed: number;
  readonly tokens: number;
  readonly ms: number;
  readonly tests: 'passed' | 'failed' | 'none';
  /** Stopped, out of budget or failed before the agent was done. */
  readonly unfinished?: true;
}
export type Came = 'better' | 'same' | 'worse';
/** An earlier task done again in a copy of its project, without the branch and with it. */
export interface RedoneTask {
  readonly words: string;
  readonly session: string;
  readonly turn: number;
  /** A task the branch is not about: it is to be no worse. */
  readonly other?: true;
  readonly without: readonly RunCount[];
  readonly with: readonly RunCount[];
  readonly came: Came;
}

/** The least two sides are apart, of what it took without the skill, for a count to say something. */
const APART = 1 / 3;
const FAILED_APART = 2;

const mean = (all: readonly number[]): number => all.reduce((sum, one) => sum + one, 0) / all.length;
const range = (all: readonly number[]): number => Math.max(...all) - Math.min(...all);
const badly = (run: RunCount): boolean => run.unfinished === true || run.tests === 'failed';
const well = (run: RunCount): boolean => !badly(run) && run.tests === 'passed';
const share = (runs: readonly RunCount[], is: (run: RunCount) => boolean): number => runs.filter(is).length / runs.length;

/** What a side's tests came to, in words. */
function ended(runs: readonly RunCount[], side: 'with' | 'without', tested: boolean): string {
  const some = (is: (run: RunCount) => boolean, words: string): string[] => (runs.some(is) ? [`${String(runs.filter(is).length)} ${words}`] : []);
  const rest = [
    ...some((run) => run.unfinished === true, 'did not come to an end'),
    ...some((run) => run.unfinished !== true && run.tests === 'failed', 'failed'),
    ...(tested ? some((run) => run.unfinished !== true && run.tests === 'none', 'ran none') : []),
  ];
  return `${String(runs.filter(well).length)} of ${String(runs.length)} ${side} it${rest.length === 0 ? '' : ` (${rest.join(', ')})`}`;
}

const COUNTS = [
  { of: 'failed', words: 'failed steps', least: () => FAILED_APART, said: String },
  { of: 'steps', words: 'steps', least: (was: number) => was * APART, said: String },
  { of: 'tokens', words: 'tokens', least: (was: number) => was * APART, said: (tokens: number) => `${String(Math.round(tokens / 1000))}k` },
] as const;

export interface About {
  /** The skill was, in a run at least; one that never was is owed nothing. */
  readonly opened?: boolean;
  /** The task is none the skill is about. */
  readonly other?: boolean;
}
/** Which way a task went better, and the facts it is judged by. `open`: there were too few runs to say, which counts as the same. */
export function judgeRedo(without: readonly RunCount[], withIt: readonly RunCount[], about: About = {}): { readonly came: Came; readonly why: readonly string[]; readonly open?: true } {
  const open = (why: string) => ({ came: 'same', why: [`not judged: ${why}`], open: true }) as const;
  if (without.length === 0 || withIt.length === 0) return open('one side has no run');
  if (without.length !== withIt.length) return open(`${String(without.length)} ${without.length === 1 ? 'run' : 'runs'} without it and ${String(withIt.length)} with it`);
  if (without.length === 1) return open('one run a side');
  const { came, why } = compared(without, withIt, about.opened ?? true);
  return about.other === true && came === 'better' ? { came: 'same', why: [...why, 'the skill is not about this task, so less is no gain'] } : { came, why };
}
function compared(without: readonly RunCount[], withIt: readonly RunCount[], opened: boolean): { readonly came: Came; readonly why: readonly string[] } {
  const both = [...without, ...withIt];
  const tested = both.some((run) => run.tests !== 'none');
  const why = [...(tested || both.some(badly) ? [`tests passed in ${ended(without, 'without', tested)}, in ${ended(withIt, 'with', tested)}`] : ['no test result']), ...(opened ? [] : ['the skill was opened in none of the runs with it'])];
  const unseen = without.every((run) => run.tests === 'none');
  const harmed = (run: RunCount): boolean => (unseen ? run.unfinished === true : badly(run));
  if (share(withIt, harmed) > share(without, harmed)) return { came: 'worse', why };
  if (!opened) return { came: 'same', why };
  if (unseen && withIt.some((run) => badly(run) && !harmed(run))) return { came: 'same', why: [...why, 'whether they would have failed without it as well is not known'] };
  if (without.every(badly) && withIt.every((run) => !badly(run) && (!tested || well(run)))) return { came: 'better', why };
  const [was, is] = [without.filter((run) => !badly(run)), withIt.filter((run) => !badly(run))];
  if (was.length === 0 || is.length === 0) return { came: 'same', why };
  let [less, more] = [false, false];
  for (const { of, words, least, said } of COUNTS) {
    const [a, b] = [was.map((run) => run[of]), is.map((run) => run[of])];
    const apart = mean(b) - mean(a);
    const clear = Math.abs(apart) > Math.max(range(a), range(b)) && Math.abs(apart) >= least(mean(a));
    if (clear && apart < 0) less = true;
    if (clear && apart > 0) more = true;
    why.push(`${words} ${a.map(said).join(', ')} → ${b.map(said).join(', ')}: ${clear ? (apart < 0 ? 'fewer' : 'more') : 'no clear difference'}`);
  }
  const [passed, passes] = [share(without, well), share(withIt, well)];
  if (more && !less) return passes > passed ? { came: 'same', why: [...why, 'more of its runs passed the tests, so more is no harm'] } : { came: 'worse', why };
  return { came: less && !more && passes >= passed ? 'better' : 'same', why };
}

/** Of several tasks: better when one went better and none worse. */
export const together = (came: readonly Came[]): Came => (came.includes('worse') ? 'worse' : came.includes('better') ? 'better' : 'same');
