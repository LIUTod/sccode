/**
 * The skills' ruler: which turns used a skill, which wrote it, read from the record alone; whether the turns that
 * used it go clearly worse than the person's others, and whether its scripts no longer work.
 *
 * Used: its SKILL.md was read, or a file of its was named in a command or in code. It is read from the text of the
 * calls, a measurement, and can be wrong. Writing a skill is not using it; a turn that does both says nothing about how
 * the skill goes.
 *
 * Clearly worse: were the turns that used it no different from the others, a result as bad would come by luck less
 * than once in fifty. It is looked at after every use, so over forty uses a harmless skill is still set aside about
 * once in fifteen to twenty (at one bad turn in ten); one that adds thirty bad turns in a hundred is caught nearly always,
 * two times in three within its first sixteen uses. Smaller harm goes unseen for longer.
 *
 * Scripts no longer work: in three turns in a row that ran one. One failure is a wrong argument or a bad moment, and an
 * agent that sees its script fail mends it, which begins the count anew; three in a row are nobody mending it. At one run
 * in ten failing by chance that comes once in a thousand runs. Two things keep a sound skill from being set aside over a
 * bad day, when the network or a server is away: a version that has worked since it was written needs breaks on two
 * different days, and an end that does not say whose fault it was (`failed`: an exit code and no line of the script's own)
 * counts only while the version has never worked. What it cannot tell: a script that has never worked because of
 * something outside it is set aside after three turns too. It can be put back, and it did nothing for anyone meanwhile.
 */

import type { Line } from '@sccode/home/format';

/** Uses before anything is said about a skill, and the fewest bad turns among them. */
export const LEAST_USES = 8;
const LEAST_BAD = 3;
/** The person's other turns it is compared with: at least, and at most (the latest). */
export const LEAST_OTHERS = 8;
export const MOST_OTHERS = 40;
const LUCK = 0.02;
/** Turns in a row in which its scripts did not work, and on how many days when they did before. */
const LEAST_BROKE = 3;
const BROKE_DAYS = 2;

export interface Touch {
  readonly used: ReadonlySet<string>;
  readonly wrote: ReadonlySet<string>;
}

/** Text before a path that sends output into it: `>`, `>>`, `tee`. */
const INTO = /(?:>>?|\btee(?:\s+-a)?)\s*["']?[^\s"'>]*$/;

/**
 * By turn, the skills (by folder) its calls used and wrote. `marker`: where the skills are, as any path to them says
 * it, with `/`: the home's own folder name and `skills/` (`.sccode/skills/`).
 */
export function skillTouches(lines: readonly Line[], marker: string): Map<number, Touch> {
  const found = new Map<number, { used: Set<string>; wrote: Set<string> }>();
  let turn = 0;
  const note = (what: 'used' | 'wrote', skill: string): void => {
    const touch = found.get(turn) ?? found.set(turn, { used: new Set(), wrote: new Set() }).get(turn)!;
    touch[what].add(skill);
  };
  for (const line of lines) {
    if (line.kind === 'turn-start') turn = line.n;
    if (line.kind !== 'call') continue;
    const args = (line.args ?? {}) as { readonly path?: unknown; readonly command?: unknown; readonly code?: unknown };
    const given = line.tool === 'shell' ? args.command : line.tool === 'python' ? args.code : ['read', 'write', 'edit'].includes(line.tool) ? args.path : undefined;
    if (typeof given !== 'string') continue;
    const text = given.replaceAll('\\\\', '/').replaceAll('\\', '/');
    for (let from = text.indexOf(marker); from >= 0; from = text.indexOf(marker, from + marker.length)) {
      const inside = /^([^/\n"'`;&|<>()]{1,120})\/([^\s"'`;|&)]*)/.exec(text.slice(from + marker.length));
      if (inside === null) continue;
      const [, skill, file] = inside as unknown as [string, string, string];
      if (line.tool === 'write' || line.tool === 'edit' || (line.tool === 'shell' && INTO.test(text.slice(0, from)))) note('wrote', skill);
      else if (line.tool === 'read' ? file.toUpperCase() === 'SKILL.MD' : file !== '') note('used', skill);
    }
  }
  for (const touch of found.values()) for (const skill of touch.wrote) touch.used.delete(skill);
  return new Map([...found].filter(([, touch]) => touch.used.size + touch.wrote.size > 0));
}

/** How often at least `bad` of `turns` would go badly by luck, when each does with the chance `share`. */
export function byChance(bad: number, turns: number, share: number): number {
  let under = 0;
  let one = (1 - share) ** turns;
  for (let k = 0; k < bad; k += 1) {
    under += one;
    one *= ((turns - k) / (k + 1)) * (share / (1 - share));
  }
  return bad === 0 ? 1 : Math.max(0, 1 - under);
}

interface Counted {
  readonly turns: number;
  /** Things that went badly in them (`outcomes/`, `badThings`): one going back over three turns is one. */
  readonly bad: number;
}

/** Whether the turns that used it went clearly worse than the others. */
export function clearlyWorse(used: Counted, others: Counted): boolean {
  if (used.turns < LEAST_USES || used.bad < LEAST_BAD || others.turns < LEAST_OTHERS) return false;
  // None bad among a few others does not mean none ever is: one more bad one is allowed for.
  const share = (others.bad + 1) / (others.turns + 2);
  return used.bad / used.turns > share && byChance(used.bad, used.turns, share) < LUCK;
}

/** How a skill's scripts ended in one turn that ran them (`session/skillruns.ts`), and on which day. */
export interface RanIn {
  readonly went: 'worked' | 'failed' | 'broke';
  readonly day: string;
}

/** Of the turns that ran a version's scripts, in order: those in a row up to now in which they did not work. */
export function brokenSince<T extends RanIn>(turns: readonly T[]): readonly T[] {
  const worked = turns.some((turn) => turn.went === 'worked');
  const telling = worked ? turns.filter((turn) => turn.went !== 'failed') : turns;
  return telling.slice(telling.findLastIndex((turn) => turn.went === 'worked') + 1);
}

/** Whether a version's scripts no longer work. */
export function noLongerWorks(turns: readonly RanIn[]): boolean {
  const broken = brokenSince(turns);
  return broken.length >= LEAST_BROKE && (!turns.some((turn) => turn.went === 'worked') || new Set(broken.map((turn) => turn.day)).size >= BROKE_DAYS);
}
