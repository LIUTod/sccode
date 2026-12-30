/**
 * The library as every request carries it: not each of its entries, but each kind of thing there
 * is, in one line that says what it is for and how it begins. What else can be done with a page or a terminal is told
 * with the first answer that has one (`within`), when there is a use for it.
 *
 * Told a line for every entry, the model paid for all of them with every step of every task, 5,800 characters of
 * 17,800, and still looked for a browser of its own: the lines said what each does, none said when or where to begin.
 */

import { lineOf } from '@sccode/hands';
import type { ToolDeclaration } from '@sccode/home/format';

import { PRESETS } from './presets.ts';

interface Door {
  /** The entries it stands for: without one of them (a member has not all), each entry has its own line. */
  readonly entries: readonly string[];
  readonly says: string;
  /** The rest is told with the first answer. */
  readonly tells?: true;
}

const DOORS: Readonly<Record<string, Door>> = {
  browser: {
    entries: ['browser.open', 'browser.screenshot'],
    says: 'browser: a real browser, shown to the person as you work in it, with sign-ins of its own that stay. For a page whose scripts must run, for clicking and filling, for a look at a page you made (browser.screenshot gives you its picture). `sccode call browser.open \'{"url":"https://…"}\'` (or file://…) opens a page, and answers with what is on it and all that can be done there.',
    tells: true,
  },
  terminal: {
    entries: ['terminal.open', 'terminal.list'],
    says: 'terminal: an interactive terminal, seen by the person too. For programs that prompt for input, full-screen programs and servers to watch. `sccode call terminal.open \'{"command":"…"}\'` opens one, and answers with its screen and all that can be done there; terminal.list has the person\'s and yours.',
    tells: true,
  },
  schedule: {
    entries: ['schedule.add', 'schedule.change', 'schedule.list', 'schedule.remove'],
    says: 'schedule.add, schedule.change, schedule.list, schedule.remove: tasks run unwatched in this project at set times, hourly to monthly or once.',
  },
  service: {
    entries: ['service.list', 'service.add', 'service.change', 'service.test', 'service.remove'],
    says: `service.list, service.add, service.change, service.test, service.remove: the outside services (MCP): how each stands and why, connecting and changing them. Presets: ${PRESETS.map((one) => one.title).join(', ')}.`,
  },
  skill: { entries: ['skill.list', 'skill.restore'], says: 'skill.list, skill.restore: every skill and why one is not in use, its earlier versions, and restoring one.' },
  goal: {
    entries: ['goal.set', 'goal.done', 'goal.blocked'],
    says: 'goal.set, goal.done, goal.blocked: a task of this session worked on turn after turn with no one there, until it is done, needs the person, or reaches a limit it was given.',
  },
  jobs: { entries: ['jobs.list', 'jobs.stop'], says: 'jobs.list, jobs.stop {id}: your commands and Python in the background.' },
  member: { entries: ['member.list', 'member.stop'], says: 'member.list: how far each is, in the background too, and where recall reads its work; member.stop {member}.' },
};

/** `browser` of `browser.open`; a name without a dot is of no kind. */
export const kindOf = (name: string): string | undefined => (name.includes('.') ? name.slice(0, name.indexOf('.')) : undefined);

/** The library in lines: a kind of thing in one, whatever has no line of its kind in its own. */
export function doorsOf(entries: readonly ToolDeclaration[]): string[] {
  const names = new Set(entries.map((entry) => entry.name));
  const said = new Set<string>();
  return entries.flatMap((entry) => {
    const kind = kindOf(entry.name) ?? '';
    const door = Object.hasOwn(DOORS, kind) ? DOORS[kind] : undefined;
    if (door === undefined || !door.entries.every((name) => names.has(name))) return [lineOf(entry)];
    if (said.has(kind)) return [];
    said.add(kind);
    return [door.says];
  });
}

/** What can be done with the kind of thing `name` is one of, a line for each entry; undefined where its own line says it all. */
export function within(name: string, entries: readonly ToolDeclaration[]): string | undefined {
  const kind = kindOf(name) ?? '';
  if (!Object.hasOwn(DOORS, kind) || DOORS[kind]!.tells !== true) return undefined;
  const its = entries.filter((entry) => kindOf(entry.name) === kind);
  return [`What there is for the ${kind}, each called as this one was (\`sccode list <name>\` has the whole of it):`, ...its.map((entry) => `- ${lineOf(entry)}`)].join('\n');
}
