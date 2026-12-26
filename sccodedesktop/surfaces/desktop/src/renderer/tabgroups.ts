/**
 * Tabs of one project stand together in the row. Only a tab that comes is placed, at the end of its project's; those
 * there stay where they are, so none moves from under the pointer. Pure; which project a tab is about is said by who
 * asks, undefined while it is not known.
 */

type Of = (id: string) => string | undefined;

/** The project each tab stands with: one not known stays with the tab before it. */
function stands(tabs: readonly string[], of: Of): readonly (string | undefined)[] {
  let last: string | undefined;
  return tabs.map((id) => (last = of(id) ?? last));
}

/** Those of one project brought together where its first one stands: for a row kept from before they did. */
export function grouped(tabs: readonly string[], of: Of): readonly string[] {
  const theirs = stands(tabs, of);
  return [...new Set(theirs)].flatMap((project) => tabs.filter((_, at) => theirs[at] === project));
}

/** The row with one more: at the end of its project's tabs, or `at` a place among them; of a project with none there, at the end, or as near after `at` as splits no other project's. */
export function placedIn(tabs: readonly string[], id: string, of: Of, at?: number): readonly string[] {
  const rest = tabs.filter((one) => one !== id);
  const theirs = stands(rest, of);
  const project = of(id);
  const [first, last] = [theirs.indexOf(project), theirs.lastIndexOf(project)];
  let place = at ?? rest.length;
  if (project !== undefined && first >= 0) place = at !== undefined && at >= first && at <= last + 1 ? at : last + 1;
  else while (place > 0 && place < rest.length && theirs[place - 1] === theirs[place]) place += 1;
  return [...rest.slice(0, place), id, ...rest.slice(place)];
}

/** Which tab each project's begin with; none where all of them are of one. */
export function heads(tabs: readonly string[], of: Of): ReadonlyMap<string, string> {
  const theirs = stands(tabs, of);
  const all = tabs.flatMap((id, at) => (theirs[at] !== undefined && theirs[at] !== theirs[at - 1] ? [[id, theirs[at]] as const] : []));
  return new Map(all.length > 1 ? all : []);
}
/** So wide a tab is still read well. */
const READ = 148;
/** Whether the projects' names leave the tabs too little: then their icons stand alone. By the widths of the whole names, whatever is shown, so that it does not go to and fro. */
export const crowded = (room: number, tabs: number, names: readonly number[]): boolean => names.length > 0 && tabs * READ + names.reduce((sum, one) => sum + one, 0) > room;
/** Whether a tab's project is written before its tabs, by what `heads` found: not that of a tab that has none, though other names stand in the row. */
export const headed = (found: ReadonlyMap<string, string>, project: string): boolean => [...found.values()].includes(project);
