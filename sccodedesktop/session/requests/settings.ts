/** The host's part of one area: settings, models, the look of the window. */

import { existsSync, statSync } from 'node:fs';
import { isAbsolute, relative, resolve } from 'node:path';
import { isDeepStrictEqual } from 'node:util';

import { fromHome } from '@sccode/hands';
import { thereIn } from '@sccode/home/format';
import { connect, forgetAnswered, withoutKey } from '@sccode/model';
import { addRule, BadSettings, changeModels, homeModels, rulesNow, type Home, type ModelSettings, type RawModels, type Rule, type RulesNow } from '@sccode/home/store';

import { fetchJson, goodName, localModels, modelsAt, tryModel, type Listed, type Tried } from '../connecting.ts';
import { cleanKey, sameService, type Reached } from '../keys.ts';
import { clearCaches, copyHome, roomOf, type Room } from '../housekeeping.ts';
import type { RulesWrong, SettingsView } from '../protocol.ts';
import { openLevels } from '../levels.ts';
import type { Session } from '../session.ts';
import { connectionOf } from '../start.ts';
import type { HostArea, HostParts } from './kit.ts';
import { planned } from '../plan.ts';

/** A model service as the person sets it up: how it is reached, and what the catalogue said of it. */
export interface ConnectionSettings {
  readonly protocol: string;
  readonly model: string;
  readonly baseUrl?: string;
  readonly window?: number;
  readonly thinking?: string;
  readonly service?: string;
  /** It is of the plan the person signed in to (`plan.ts`), and has no key. */
  readonly plan?: 'chatgpt';
  readonly output?: number;
  readonly pictures?: boolean;
  readonly thinks?: boolean;
  readonly ways?: unknown;
}

/** One change to the connections in `models.json` and their keys. */
export type ConnectionChange =
  /**
   * A connection added, or set anew; `key`: a new one (for every connection that went by the one it had), null for none,
   * absent to leave it; `keyFrom`: the one another connection to the same service has. `add`: refused when the name is taken.
   */
  | { readonly put: string; readonly settings: ConnectionSettings; readonly key?: string | null; readonly keyFrom?: string; readonly add?: true }
  | { readonly remove: string }
  /** The one removed last put back as it was, its key too, while the service still runs. */
  | { readonly restore: string }
  /** All of them, in the order they are to be shown. */
  | { readonly order: readonly string[] }
  | { readonly default: string }
  /** Which does the small work in the background; null: the default does. */
  | { readonly background: string | null }
  /** Which answers when the one in use keeps failing; null: none. */
  | { readonly fallback: string | null };

/** Why a rule was not added. */
export type RuleWhy = 'empty' | 'chained' | 'not-absolute' | 'not-there' | 'home' | 'not-a-site' | 'same';

export type Requests =
  /** The connections changed; answered with the settings as they then are. */
  | ({ readonly kind: 'connections' } & { readonly change: ConnectionChange })
  /** One short question through settings not saved yet (with a saved connection's key, when `key` is absent and `name` is given: one to the same service). Spends a few tokens. */
  | { readonly kind: 'try-connection'; readonly settings: ConnectionSettings; readonly name?: string; readonly key?: string }
  /** Which models an address offers; without one, this computer's usual addresses are tried (when models are being added, and not before). */
  | { readonly kind: 'models-at'; readonly at?: { readonly protocol: string; readonly baseUrl?: string; readonly name?: string; readonly key?: string } }
  /** A rule of the person's written by hand, or one taken away put back in its place (`place`). */
  | { readonly kind: 'add-rule'; readonly rule: Rule; readonly place?: number }
  /**
   * What was allowed for a session ("for this session"); without one, for every session open. `remove`: taken back, asked
   * again from the next step on. `again`: one taken back here, put back; no other is taken.
   */
  | { readonly kind: 'session-rules'; readonly session?: string; readonly remove?: Rule; readonly again?: Rule }
  /** How much room the home takes, by kind; `clear`: what can be made again is cleared first. */
  | { readonly kind: 'room'; readonly clear?: true }
  /** The home copied into a new folder in `to`, without keys or sign-ins. */
  | { readonly kind: 'copy-home'; readonly to: string };

export type Answers =
  | { readonly settings: SettingsView }
  | { readonly tried: Tried }
  | { readonly found: readonly (Listed & { readonly baseUrl?: string })[] }
  | ({ readonly rules: readonly Rule[]; readonly whyNot?: RuleWhy } & RulesWrong)
  | { readonly allowed: readonly { readonly session: string; readonly rules: readonly Rule[] }[] }
  | { readonly room: readonly Room[]; readonly freed?: number }
  | { readonly copied: string };

export type Notices = never;

/** The fields a connection is set by; anything else in its entry is the person's own, and kept. */
const FIELDS: readonly (keyof ConnectionSettings)[] = ['protocol', 'model', 'baseUrl', 'window', 'thinking', 'service', 'plan', 'output', 'pictures', 'thinks', 'ways'];

/** What of the rules file cannot be used, to be told; nothing when all of it can. */
export const wrongIn = ({ path, bad, problem }: RulesNow): RulesWrong => (problem !== undefined ? { path, problem } : bad.length > 0 ? { path, bad } : {});
/** The person's rules as they are answered. */
function rulesAnswer(home: Home): { readonly rules: readonly Rule[] } & RulesWrong {
  const now = rulesNow(home);
  return { rules: now.rules, ...wrongIn(now) };
}

/** Commands joined to others: a rule that allows never covers these (`hands/lock/rules.ts`). */
const CHAINED = /[;&|`\n]|\$\(/;

/** A rule as it would be kept, or why it cannot be: checked before it is written, so it does what it says. One put back (`again`) may be for a file, there or not. */
export function checkedRule(rule: Rule, home: string, again = false): Rule | RuleWhy {
  const kind = rule.allow ?? rule.deny;
  const at = rule.at ?? new Date().toISOString();
  if (kind === 'run') {
    const command = (rule.command ?? '').replace(/[ \t]+/g, ' ').trim();
    if (command === '') return 'empty';
    if (rule.allow !== undefined && CHAINED.test(command)) return 'chained';
    return { ...rule, command, at };
  }
  if (kind === 'write') {
    const given = (rule.path ?? '').trim();
    if (given === '') return 'empty';
    const open = fromHome(given);
    if (!isAbsolute(open)) return 'not-absolute';
    const path = resolve(open);
    // A rule about writing in sccode's own home would do nothing: the lock refuses that whatever the rules say.
    // What stands there for a server's file is that file (`home/store/far.ts`).
    const inside = thereIn(path) === undefined ? relative(home, path) : '..';
    if (inside === '' || (!inside.startsWith('..') && !isAbsolute(inside))) return 'home';
    if (rule.allow !== undefined && !again && !(existsSync(path) && statSync(path).isDirectory())) return 'not-there';
    return { ...rule, path, at };
  }
  if (kind === 'fetch') {
    const given = (rule.host ?? '').trim().toLowerCase();
    if (given === '') return 'empty';
    try {
      const { host } = new URL(/^[a-z]+:\/\//.test(given) ? given : `https://${given}`);
      if (host === '' || /[\s*]/.test(given)) return 'not-a-site';
      return { ...rule, host, at };
    } catch {
      return 'not-a-site';
    }
  }
  return { ...rule, at };
}

/** What a connection can be for beside the default. */
const ROLES = ['background', 'fallback'] as const;

export function settings(parts: HostParts): HostArea<Requests, Answers> {
  const { home, setup } = parts;
  /** Connections removed while the service runs, as they were, so one can be put back; never told to a face. */
  const removed = new Map<string, { readonly entry: Record<string, unknown>; readonly key: string | undefined; /** The others that went by its key. */ readonly keyWith: readonly string[]; readonly place: number; /** It was the default, and what became that when it went. */ readonly defaultAfter?: string | null | undefined; readonly wasDefault: boolean; /** What else it was for, until another or none is chosen for it. */ readonly roles: Set<(typeof ROLES)[number]> }>();

  const named = (settings: RawModels, name: string): Record<string, unknown> => {
    const entry = settings.models[name];
    if (entry === undefined) throw new BadSettings(`there is no model "${name}"`);
    return entry;
  };
  const inOrder = (settings: RawModels, names: readonly string[]): void => {
    settings.models = Object.fromEntries(names.map((name) => [name, settings.models[name]!]));
  };

  /** The connections there are that go by a key; a name in the keys' file without a connection is none. */
  const goingBy = (settings: RawModels, keys: Readonly<Record<string, string>>, key: string | undefined): string[] => (key === undefined ? [] : Object.keys(settings.models).filter((name) => keys[name] === key));
  const reached = (entry: Record<string, unknown>): Reached => entry as unknown as Reached;
  /** Refused rather than sent where it does not belong. */
  const mustBeSame = (name: string, one: Reached, other: Reached): void => {
    if (!sameService(one, other)) throw new BadSettings(`the key of "${name}" is for another service`);
  };

  const change = (what: ConnectionChange): void => {
    /** The connections whose sessions ask anew from here on. */
    const touched = new Set<string>();
    changeModels(home, (settings, keys) => {
      if ('put' in what) {
        const name = what.put;
        if (!goodName(name)) throw new BadSettings(`"${name}" cannot be a connection's name`);
        if (what.add === true && settings.models[name] !== undefined) throw new BadSettings(`there already is a model "${name}"`);
        // Refused here rather than when a session asks: an interface or a level that does not exist.
        connectionOf(name, what.settings);
        const own = Object.fromEntries(Object.entries(settings.models[name] ?? {}).filter(([field]) => !(FIELDS as readonly string[]).includes(field)));
        const given = Object.fromEntries(FIELDS.flatMap((field) => (what.settings[field] === undefined ? [] : [[field, what.settings[field]]])));
        settings.models[name] = { ...given, ...own };
        touched.add(name);
        // What its service answered to pictures before is asked again: the person may have changed just that.
        forgetAnswered();
        const key = typeof what.key === 'string' ? cleanKey(what.key) : '';
        if (what.key === null) delete keys[name];
        else if (key !== '') {
          // One key is replaced in one place: whatever went by the old one goes by the new one.
          for (const other of goingBy(settings, keys, keys[name])) {
            keys[other] = key;
            touched.add(other);
          }
          keys[name] = key;
        } else if (what.keyFrom !== undefined) {
          mustBeSame(what.keyFrom, reached(named(settings, what.keyFrom)), what.settings);
          const from = keys[what.keyFrom];
          if (from === undefined) throw new BadSettings(`"${what.keyFrom}" has no key`);
          keys[name] = from;
        }
        if (settings.default !== null && (settings.default === undefined || settings.models[settings.default] === undefined)) settings.default = name;
      } else if ('remove' in what) {
        const entry = named(settings, what.remove);
        const key = keys[what.remove];
        const was = { entry, key, keyWith: goingBy(settings, keys, key).filter((name) => name !== what.remove), place: Object.keys(settings.models).indexOf(what.remove), wasDefault: settings.default === what.remove, roles: new Set(ROLES.filter((role) => settings[role] === what.remove)) };
        delete settings.models[what.remove];
        delete keys[what.remove];
        // The last that went by it: gone from the file, whatever else it was written under.
        if (key !== undefined && goingBy(settings, keys, key).length === 0) for (const name of Object.keys(keys)) if (keys[name] === key) delete keys[name];
        for (const role of was.roles) delete settings[role];
        // Never another in its place unasked: with one left there is nothing to choose, with more the person chooses.
        if (was.wasDefault || settings.default === null) {
          const [next, ...others] = Object.keys(settings.models);
          if (next === undefined) delete settings.default;
          else settings.default = others.length === 0 ? next : null;
        }
        removed.set(what.remove, { ...was, defaultAfter: settings.default });
        touched.add(what.remove);
      } else if ('restore' in what) {
        const was = removed.get(what.restore);
        if (was === undefined || settings.models[what.restore] !== undefined) throw new BadSettings(`"${what.restore}" cannot be put back`);
        const names = Object.keys(settings.models);
        names.splice(was.place, 0, what.restore);
        settings.models[what.restore] = was.entry;
        inOrder(settings, names);
        // The key may have been replaced since, at another that went by it.
        const now = was.keyWith.map((name) => (settings.models[name] === undefined ? undefined : keys[name])).find((key) => key !== undefined);
        if (was.key !== undefined) keys[what.restore] = now ?? was.key;
        if (was.wasDefault && settings.default === was.defaultAfter) settings.default = what.restore;
        for (const role of was.roles) settings[role] ??= what.restore;
        removed.delete(what.restore);
        touched.add(what.restore);
      } else if ('order' in what) {
        const have = Object.keys(settings.models);
        if (what.order.length !== have.length || have.some((name) => !what.order.includes(name))) throw new BadSettings('the order names every connection once');
        inOrder(settings, what.order);
      } else if ('default' in what) {
        named(settings, what.default);
        settings.default = what.default;
      } else {
        const [role, name] = 'background' in what ? (['background', what.background] as const) : (['fallback', what.fallback] as const);
        if (name === null) delete settings[role];
        else {
          named(settings, name);
          settings[role] = name;
        }
        for (const { roles } of removed.values()) roles.delete(role);
      }
    });
    // Those that began while there was no default have one now.
    parts.remake('');
    for (const name of touched) parts.remake(name, 'restore' in what);
  };

  /** The key a saved connection has, for a question to the same service. */
  const savedKey = (name: string | undefined, to: Reached): string | undefined => {
    if (name === undefined) return undefined;
    let saved: ModelSettings | undefined;
    try {
      saved = homeModels(home).models[name];
    } catch {
      // Settings that cannot be read have no key to give; what is wrong with them is said where they are shown.
    }
    if (saved?.key === undefined) return undefined;
    mustBeSame(name, saved, to);
    return saved.key;
  };
  /** One try, not the five a session's question gets: the person is waiting to be told. */
  const levels = openLevels(home);
  const once = setup.connect ?? ((name: string, given: ModelSettings) => ({ model: connect({ ...connectionOf(name, levels.filled(given)), ...planned(home, given) }, { retries: 0, sleep: async () => undefined }).model }));

  /** Rules taken back from a session open now: only these can be put back, so that nothing is allowed that was not asked. */
  const takenBack = new WeakMap<Session, readonly Rule[]>();

  return {
    kinds: ['connections', 'try-connection', 'models-at', 'add-rule', 'session-rules', 'room', 'copy-home'],
    async handle(request) {
      switch (request.kind) {
        case 'connections':
          change(request.change);
          return { settings: parts.settings() };
        case 'try-connection': {
          const key = request.key === undefined ? savedKey(request.name, request.settings) : cleanKey(request.key);
          const given: ModelSettings = { ...request.settings, ...(key === undefined || key === '' ? {} : { key }) };
          connectionOf(request.name ?? request.settings.model, given);
          const tried = await tryModel(once(request.name ?? request.settings.model, given).model);
          return { tried: tried.answered ? tried : { ...tried, detail: withoutKey(tried.detail, key) } };
        }
        case 'models-at': {
          const get = setup.fetchJson ?? fetchJson;
          if (request.at === undefined) return { found: await localModels(get) };
          const { protocol, baseUrl, name } = request.at;
          const key = request.at.key === undefined ? savedKey(name, { protocol, baseUrl }) : cleanKey(request.at.key);
          const listed = await modelsAt({ protocol, ...(baseUrl === undefined ? {} : { baseUrl }), ...(key === undefined || key === '' ? {} : { key }) }, get);
          return { found: [{ ...(baseUrl === undefined ? {} : { baseUrl }), ...listed }] };
        }
        case 'add-rule': {
          const rule = checkedRule(request.rule, home.root, request.place !== undefined);
          if (typeof rule === 'string') return { ...rulesAnswer(home), whyNot: rule };
          const added = addRule(home, rule, request.place);
          return { ...rulesAnswer(home), ...(added ? {} : { whyNot: 'same' as const }) };
        }
        case 'session-rules': {
          // A member works under its lead's.
          const session = request.session === undefined ? undefined : parts.known(parts.leadOf(request.session)?.lead ?? request.session);
          if (session !== undefined && request.remove !== undefined && session.disallow(request.remove)) takenBack.set(session, [...(takenBack.get(session) ?? []), request.remove]);
          if (session !== undefined && request.again !== undefined) {
            const taken = takenBack.get(session) ?? [];
            const at = taken.findIndex((one) => isDeepStrictEqual(one, request.again));
            if (at < 0) throw new Error('this was not allowed for the session before');
            takenBack.set(session, taken.toSpliced(at, 1));
            session.allow(taken[at]!);
          }
          const which = session === undefined ? parts.sessions().filter((one) => parts.leadOf(one.id) === undefined) : [session];
          return { allowed: which.flatMap((one) => (one.allowed().length === 0 ? [] : [{ session: one.id, rules: one.allowed() }])) };
        }
        case 'room': {
          const freed = request.clear === true ? await clearCaches(home, parts.now()) : undefined;
          return { room: await roomOf(home), ...(freed === undefined ? {} : { freed }) };
        }
        case 'copy-home':
          return { copied: await copyHome(home, request.to, parts.now()) };
      }
    },
  };
}
