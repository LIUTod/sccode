/**
 * The host's part of one area: moving over from the earlier app what it was set up with (`from-scream-code-setup.ts`).
 * The person sees what there is, and brings in what they choose, one kind at a time. A key goes from the old file into
 * this home's and nowhere else: a face is told only that there is one. Nothing that is here already is changed, and
 * schedules arrive set aside.
 */

import { addSchedule, changeModels, changeService, DEFAULT_RUN_BUDGET, homeModels, localZone, readSchedules, readServices, type Every, type ModelSettings, type ServiceSettings } from '@sccode/home/store';

import { goodName } from '../connecting.ts';
import { oldHome } from '../from-scream-code.ts';
import { oldSetup, type Old, type OldSetup, type OldWhy, type OldWithout } from '../from-scream-code-setup.ts';
import { hostAt } from '../keys.ts';
import type { SettingsView } from '../protocol.ts';
import type { HostArea, HostParts } from './kit.ts';

/** One thing the old app was set up with, as a face may show it. */
export interface OldView {
  readonly id: string;
  /** What it will be called here. */
  readonly name: string;
  /** Where it leads: a model and its host; a command, or a host, and the names of its variables; a project. */
  readonly about: readonly string[];
  /** `there`: here already, by this name or another. */
  readonly state: 'new' | 'there' | 'cannot';
  readonly why?: OldWhy;
  /** What of it does not come along. */
  readonly without?: readonly OldWithout[];
  /** A key comes with it. */
  readonly key?: true;
  /** It was turned off there. */
  readonly off?: true;
  /** When a schedule runs. */
  readonly every?: Every;
}
export interface OldSetupView {
  readonly connections: readonly OldView[];
  readonly services: readonly OldView[];
  readonly schedules: readonly OldView[];
  readonly problems: OldSetup['problems'];
}
export type SetupKind = 'connections' | 'services' | 'schedules';

export type Requests =
  /** What the earlier app was set up with. */
  | { readonly kind: 'old-setup' }
  /** Brings in the chosen ones of one kind (`ids`); those that cannot come, or are here already, are passed over. */
  | { readonly kind: 'import-setup'; readonly what: SetupKind; readonly ids: readonly string[] };
export type Answers =
  | { readonly setup: OldSetupView }
  /** `took`: the names of what was brought in; `settings`: as they then are, when they are connections. */
  | { readonly took: readonly string[]; readonly settings?: SettingsView };
export type Notices = never;

/** One that can come, by the name it will have; or how it stands. */
interface Ready<T> {
  readonly old: Old<T>;
  readonly name: string;
  readonly state: OldView['state'];
}

/** `name`, or the first of `name 2`, `name 3`, … that is not taken. */
function free(name: string, taken: ReadonlySet<string>, apart: string, most: number): string {
  if (!taken.has(name)) return name;
  for (let n = 2; ; n += 1) {
    const end = `${apart}${String(n)}`;
    const one = `${name.slice(0, most - end.length)}${end}`;
    if (!taken.has(one)) return one;
  }
}

export function moving(parts: HostParts): HostArea<Requests, Answers> {
  const { home, setup } = parts;
  const read = (): OldSetup => oldSetup(setup.oldHome ?? oldHome(), parts.now(), setup.timeZone ?? localZone());

  /** Each by the name it will have, those that are here already told by what they are. */
  const named = <T>(all: readonly Old<T>[], here: ReadonlySet<string>, there: (is: T) => boolean, nameOf: (name: string, taken: ReadonlySet<string>) => string): Ready<T>[] => {
    const taken = new Set(here);
    return all.map((old) => {
      const state = typeof old.is === 'string' ? 'cannot' : there(old.is) ? 'there' : 'new';
      const name = nameOf(old.name, state === 'new' ? taken : new Set());
      if (state === 'new') taken.add(name);
      return { old, name, state };
    });
  };

  const connections = (all: OldSetup['connections']): Ready<ModelSettings>[] => {
    let mine: Readonly<Record<string, ModelSettings>> = {};
    try {
      mine = homeModels(home).models;
    } catch {
      // None yet; a file that cannot be read is said when something is written to it.
    }
    const mark = (one: ModelSettings): string => JSON.stringify([one.protocol, one.model, hostAt(one)]);
    const have = new Set(Object.values(mine).map(mark));
    return named(all, new Set(Object.keys(mine)), (is) => have.has(mark(is)), (name, taken) => {
      const plain = name.replace(/[()\n\r\t]+/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 60).trim();
      return free(goodName(plain) ? plain : `model ${plain}`.trim(), taken, ' ', 60);
    });
  };
  const services = (all: OldSetup['services']): Ready<ServiceSettings>[] => {
    const mine = readServices(home);
    const mark = ({ off: _off, ...is }: ServiceSettings): string => JSON.stringify(Object.entries(is).sort(([a], [b]) => a.localeCompare(b)));
    const have = new Set(Object.values(mine.services).map(mark));
    return named(all, new Set([...Object.keys(mine.services), ...Object.keys(mine.problems)]), (is) => have.has(mark(is)), (name, taken) => free(name, taken, '-', 64));
  };
  const schedules = (all: OldSetup['schedules']) => {
    const mark = (one: { readonly project: string; readonly task: string; readonly every: Every }): string => JSON.stringify([one.project, one.task, Object.entries(one.every)]);
    const have = new Set(readSchedules(home).map(mark));
    return named(all, new Set(), (is) => have.has(mark(is)), (name) => name);
  };

  const view = <T>({ old, name, state }: Ready<T>, more: (is: T) => Partial<OldView>): OldView => ({
    id: old.id,
    name,
    about: old.about,
    state,
    ...(typeof old.is === 'string' ? { why: old.is as OldWhy } : more(old.is as T)),
    ...(old.without.length === 0 ? {} : { without: old.without }),
    ...(old.off === undefined ? {} : { off: old.off }),
  });
  /** Whether a value of a service is a key itself, not where one is read from. */
  const holds = (is: ServiceSettings): boolean => Object.values(('url' in is ? is.headers : is.env) ?? {}).some((value) => value !== '' && !/^(?:Bearer )?\$\{\w+\}$/.test(value));

  const chosen = <T>(all: readonly Ready<T>[], ids: readonly string[]): { readonly name: string; readonly is: T; readonly old: Old<T> }[] => all.filter((one) => one.state === 'new' && ids.includes(one.old.id)).map(({ old, name }) => ({ name, is: old.is as T, old }));

  return {
    kinds: ['old-setup', 'import-setup'],
    handle(request) {
      const old = read();
      if (request.kind === 'old-setup') {
        return {
          setup: {
            connections: connections(old.connections).map((one) => view(one, (is) => (is.key === undefined ? {} : { key: true }))),
            services: services(old.services).map((one) => view(one, (is) => (holds(is) ? { key: true } : {}))),
            schedules: schedules(old.schedules).map((one) => view(one, ({ every }) => ({ every }))),
            problems: old.problems,
          },
        };
      }
      switch (request.what) {
        case 'connections': {
          const its = chosen(connections(old.connections), request.ids);
          if (its.length > 0) {
            changeModels(home, (settings, keys) => {
              for (const { name, is } of its) {
                const { key, ...plain } = is;
                settings.models[name] = plain;
                if (key !== undefined) keys[name] = key;
              }
              if (settings.default !== null && (settings.default === undefined || settings.models[settings.default] === undefined)) settings.default = (its.find((one) => one.old.id === old.chosen) ?? its[0]!).name;
            });
          }
          return { took: its.map((one) => one.name), settings: parts.settings() };
        }
        case 'services': {
          const its = chosen(services(old.services), request.ids);
          for (const { name, is, old: was } of its) changeService(home, name, was.off === true ? { ...is, off: true } : is);
          if (its.length > 0) parts.tell({ notice: 'services' });
          return { took: its.map((one) => one.name) };
        }
        case 'schedules': {
          const its = chosen(schedules(old.schedules), request.ids);
          const now = parts.now();
          for (const { name, is } of its) addSchedule(home, { project: is.project, name, task: is.task, every: is.every, budget: DEFAULT_RUN_BUDGET, timeZone: setup.timeZone ?? localZone(), paused: now.toISOString() }, now);
          if (its.length > 0) parts.tell({ notice: 'schedules-changed' });
          return { took: its.map((one) => one.name) };
        }
      }
    },
  };
}
