/**
 * What can be brought in from the other apps on this computer (`windows/bringin.tsx`): what each of them has, what of it
 * is chosen, and how far it is. Kept here, so that it goes on while the window is closed, and stands when it is opened
 * again. Nothing of theirs is changed: it is only read.
 *
 * A conversation whose folder is no longer there is not asked about on the way: they are gone through at the end, once
 * for each folder.
 */

import type { ImportOffers, ImportSource, Response } from '@sccode/session/protocol';

import { countOf, FIRST, howMany, picksOf, thingOf, type Choice, type Has, type Holds, type Item, type Kind, type Setup, type Thing } from './bringchoice.ts';
import { refusedWords } from './extendwords.ts';
import { live } from './live.ts';
import { actions, setSettings } from './store.ts';

/** How a bringing in goes, and what came of it. */
export interface Run {
  readonly source: string;
  readonly at: number;
  readonly of: number;
  readonly ended: boolean;
  readonly stopping: boolean;
  readonly came: Readonly<Partial<Record<Kind, number>>>;
  readonly failed: readonly { readonly name: string; readonly why: string }[];
  /** Conversations whose folder is no longer there, or that name none (''), by that folder. */
  readonly lost: readonly { readonly folder: string; readonly things: readonly Thing[] }[];
  /** The sessions that were made. */
  readonly made: readonly string[];
}

interface Bringing {
  readonly sources?: readonly ImportSource[];
  /** The list of apps could not be read. */
  readonly problem?: string | undefined;
  /** Files of what each was set up with that could not be read. */
  readonly broken: Readonly<Record<string, Setup['problems'] | ImportOffers['problems']>>;
  readonly holds: Readonly<Record<string, Holds>>;
  readonly choices: Readonly<Record<string, Choice>>;
  readonly run?: Run | undefined;
}
export const bringing = live<Bringing>({ holds: {}, choices: {}, broken: {} });

/** Our own earlier app, which has a setup and notes beside its conversations. */
export const OURS = 'scream-code';
const why = (answer: Response): string => ('error' in answer ? answer.error : '');
const hold = (source: string, more: Holds): void => bringing.set(({ holds }) => ({ holds: { ...holds, [source]: { ...holds[source], ...more } } }));
/** From the choice as it is now, not as it was drawn: two presses may come before it is drawn again. */
export const choose = (source: string, change: (now: Choice) => Choice): void => bringing.set(({ choices }) => ({ choices: { ...choices, [source]: change(choices[source] ?? FIRST) } }));

const itemsOf = (items: readonly Item[]): Has => ({ things: items.map((item) => ({ key: item.id, name: item.name, state: item.state, item })) });

/** The conversations of one: a very large list only once that app is opened. */
export async function readSessions(source: string): Promise<void> {
  const answer = await actions.ask({ kind: 'import-list', source });
  hold(source, { sessions: 'conversations' in answer ? { things: answer.conversations.map(thingOf), unread: answer.unread, older: answer.older } : { things: [], why: why(answer) } });
}
const brokenOf = (source: string, problems: Bringing['broken'][string]): void => bringing.set(({ broken }) => ({ broken: { ...broken, [source]: problems } }));
/** What else it has. */
async function readRest(source: string, others: number): Promise<void> {
  if (source !== OURS) {
    const answer = await actions.ask({ kind: 'import-offers', source });
    if (!('offers' in answer)) return;
    const { services, skills, problems } = answer.offers;
    hold(source, { services: itemsOf(services), skills: itemsOf(skills) });
    return brokenOf(source, problems);
  }
  const answer = await actions.ask({ kind: 'old-setup' });
  if (!('setup' in answer)) return;
  const { connections, services, schedules, problems } = answer.setup;
  const grown = others - connections.length - services.length - schedules.length;
  hold(source, { connections: itemsOf(connections), services: itemsOf(services), schedules: itemsOf(schedules), grown: { things: grown > 0 ? [{ key: 'grown', name: '', state: 'new', counts: grown }] : [] } });
  brokenOf(source, problems);
}

type Found = Extract<Response, { sources: unknown }>;
/** Ours is there also with nothing but what it was set up with. */
const appsOf = ({ sources, others }: Found): readonly ImportSource[] => (others === 0 || sources.some((one) => one.id === OURS) ? sources : [{ id: OURS, name: OURS }, ...sources]);

let found: Promise<readonly ImportSource[]> | undefined;
/** The apps alone, asked for once: for what leads to the import. None when they cannot be read, and then asked again. */
export const apps = (): Promise<readonly ImportSource[]> =>
  (found ??= actions.ask({ kind: 'import-sources' }).then((answer) => {
    if (!('sources' in answer)) return (found = undefined), [];
    const sources = appsOf(answer);
    if (bringing.get().sources === undefined) bringing.set({ sources });
    return sources;
  }));

/** What there is on this computer: the apps at once, then what each has, one after another, so that each is said as soon as it is known. */
export async function look(): Promise<void> {
  const answer = await actions.ask({ kind: 'import-sources' });
  if (!('sources' in answer)) return bringing.set({ problem: why(answer) });
  const sources = appsOf(answer);
  bringing.set({ sources, problem: undefined });
  for (const { id, large, empty } of sources) {
    await readRest(id, answer.others);
    if (empty === true) hold(id, { sessions: { things: [] } });
    else if (large !== true || bringing.get().holds[id]?.sessions !== undefined) await readSessions(id);
  }
}

const going = (): boolean => bringing.get().run?.ended === false;
const step = (change: (run: Run) => Partial<Run>): void => bringing.set(({ run }) => (run === undefined ? {} : { run: { ...run, ...change(run) } }));
const came = (kind: Kind, n: number) => (run: Run): Partial<Run> => ({ came: { ...run.came, [kind]: (run.came[kind] ?? 0) + n } });

async function takeSession(source: string, thing: Thing, project?: string): Promise<void> {
  const answer = await actions.ask({ kind: 'import', source, key: thing.entry!.key, ...(project === undefined ? {} : { project }) });
  if ('imported' in answer) step((run) => ({ ...came('sessions', 1)(run), made: [...run.made, answer.imported] }));
  else if ('nowhere' in answer)
    step(({ lost }) => {
      const its = lost.find((one) => one.folder === answer.nowhere);
      return { lost: its === undefined ? [...lost, { folder: answer.nowhere, things: [thing] }] : lost.map((one) => (one === its ? { ...one, things: [...one.things, thing] } : one)) };
    });
  else step(({ failed }) => ({ failed: [...failed, { name: thing.name, why: why(answer) }] }));
}
async function takeItems(source: string, kind: Kind, things: readonly Thing[]): Promise<void> {
  if (source !== OURS) {
    const answer = await actions.ask({ kind: 'import-take', source, what: kind as 'services' | 'skills', ids: things.map((one) => one.key) });
    if (!('brought' in answer)) return step(({ failed }) => ({ failed: [...failed, ...things.map(({ name }) => ({ name, why: why(answer) }))] }));
    const refused = (answer.failed ?? []).map((one) => ({ name: things.find(({ key }) => key === one.id)?.name ?? one.id, why: refusedWords(one) }));
    if (answer.brought.length > 0) step(came(kind, answer.brought.length));
    return step(({ failed }) => ({ failed: [...failed, ...refused] }));
  }
  const answer = kind === 'grown' ? await actions.ask({ kind: 'import-grown' }) : await actions.ask({ kind: 'import-setup', what: kind as 'connections' | 'services' | 'schedules', ids: things.map((one) => one.key) });
  if ('grown' in answer) step(came(kind, answer.grown.notes + answer.grown.skills));
  else if ('took' in answer) {
    if (answer.settings !== undefined) setSettings(answer.settings);
    step(came(kind, answer.took.length));
  } else step(({ failed }) => ({ failed: [...failed, ...things.map(({ name }) => ({ name, why: why(answer) }))] }));
}

/** Brings in what is chosen of one app. One at a time; stopped, what has come stays. */
export async function bring(source: string): Promise<void> {
  if (going()) return;
  const { holds, choices } = bringing.get();
  const picks = picksOf(holds[source] ?? {}, choices[source] ?? FIRST, Date.now());
  bringing.set({ run: { source, at: 0, of: howMany(picks), ended: false, stopping: false, came: {}, failed: [], lost: [], made: [] } });
  const stopped = (): boolean => bringing.get().run?.stopping === true;
  for (const { kind, things } of picks) {
    if (stopped()) break;
    if (kind !== 'sessions') {
      // A skill is copied and looked at, which takes its time: a few at once, so that it is seen to go on and can be stopped.
      const most = kind === 'skills' ? 5 : things.length;
      for (let from = 0; from < things.length && !stopped(); from += most) {
        const few = things.slice(from, from + most);
        await takeItems(source, kind, few);
        step(({ at }) => ({ at: at + countOf(few) }));
      }
      continue;
    }
    for (const thing of things) {
      if (stopped()) break;
      await takeSession(source, thing);
      step(({ at }) => ({ at: at + 1 }));
    }
  }
  await finish(source);
}
async function finish(source: string): Promise<void> {
  // What leads to the import asks anew whether there is still something to bring in.
  found = undefined;
  await readRest(source, await othersNow());
  if (bringing.get().sources?.find((one) => one.id === source)?.empty !== true) await readSessions(source);
  // What was chosen has come: the next choice begins anew.
  bringing.set(({ choices }) => ({ choices: Object.fromEntries(Object.entries(choices).filter(([id]) => id !== source)) }));
  step(() => ({ ended: true }));
}
const othersNow = async (): Promise<number> => ((answer) => ('sources' in answer ? answer.others : 0))(await actions.ask({ kind: 'import-sources' }));
export const stop = (): void => step(() => ({ stopping: true }));
/** What came of the last one was read. */
export const seen = (): void => bringing.set(({ run }) => (run?.ended === true ? { run: undefined } : {}));

/** Those of a folder that is gone, brought in where it is now. */
export async function bringTo(folder: string, project: string): Promise<void> {
  const run = bringing.get().run;
  const its = run?.lost.find((one) => one.folder === folder);
  if (run?.ended !== true || its === undefined) return;
  bringing.set({ run: { ...run, ended: false, stopping: false, at: 0, of: its.things.length, lost: run.lost.filter((one) => one !== its) } });
  for (const thing of its.things) {
    if (bringing.get().run?.stopping === true) break;
    await takeSession(run.source, thing, project);
    step(({ at }) => ({ at: at + 1 }));
  }
  await finish(run.source);
}
