/**
 * The self-test in parts, for several computers at the same time (`selftest.mjs`, `part:1/4`): each area goes to one of
 * them, by how long it takes, so that they are done at about the same time.
 */

/** Seconds an area took on one computer. Only how they compare counts; one that is not here is taken for a middling one. */
const TAKES: Readonly<Record<string, number>> = {
  work: 206, line: 167, settings: 165, sessions: 159, schedules: 154, changes: 137, spine: 119, course: 117, talk: 116, there: 80, browser: 86, growth: 79, panels: 79, still: 75, enlarged: 60, extend: 67, side: 67, answer: 65, edit: 62, unsaved: 54, looks: 52, frame: 49, platform: 49, terminal: 47, tabs: 47, stage: 42, foot: 42, queue: 40, budget: 31, asking: 31, attached: 35, owncommands: 30, ends: 25, calls: 24, crew: 22, turns: 21, members: 17, import: 13, folders: 12, allowed: 11, choosing: 11, finished: 11, switching: 10, pressed: 9, heard: 8,
};
const MIDDLING = 40;
/** What only the first part walks: the window as a whole, and the areas in a start of their own. */
const FIRST_TAKES = 230;

export const takes = (area: string): number => TAKES[area] ?? MIDDLING;

/** The areas of each part, in the order given: the longest first, each to the part with the least so far. */
export function dealt(areas: readonly string[], parts: number): readonly (readonly string[])[] {
  const sums = Array.from({ length: parts }, (_, at): number => (at === 0 ? FIRST_TAKES : 0));
  const of = new Map<string, number>();
  for (const area of [...areas].sort((a, b) => takes(b) - takes(a))) {
    const least = sums.indexOf(Math.min(...sums));
    of.set(area, least);
    sums[least]! += takes(area);
  }
  return sums.map((_, at) => areas.filter((area) => of.get(area) === at));
}
