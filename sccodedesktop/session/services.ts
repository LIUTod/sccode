/**
 * A session's outside services: the person's (`mcp.json`) and those the project's own
 * `.mcp.json` names. Each is started when code first asks for it by name, never because something else was called, so
 * a slow one holds nothing back. The settings are read again each time: one changed in the window counts at once.
 *
 * What a repository brings is only words until the person said yes to its exact content: its commands would run on
 * this computer. The yes is asked for as a key, when one of them is first wanted, and kept in the home. The person's
 * own service of the same name stays theirs, and their rules about a project's hold for that project's alone.
 */

import { createHash } from 'node:crypto';
import { basename, dirname } from 'node:path';

import type { ToolDeclaration } from '@sccode/home/format';
import { approvalOf, approveServices, expandService, projectServices, readServices, readSignIn, variablesIn, writeSignIn, type Home, type ProjectServices, type Services, type ServiceSettings } from '@sccode/home/store';
import { callable, connectServer, endTogether, fenced, personsEnvironment, programMissed, withGrant, type Auth, type Environment, type Lock, type Offer, type Server, type ServerState, type Why } from '@sccode/hands';
import type { Hand } from '@sccode/kernel';

import { holdsKey } from './notes.ts';

export interface ServicesSetup {
  readonly home: Home;
  readonly project: string;
  /** The project's folders, from its repository's root down to it. */
  readonly folders: () => readonly string[];
  readonly files: string;
  readonly lock: Lock;
  /** `writes`: the folders a service's settings open to it besides. */
  readonly confine: (argv: readonly string[], writes: readonly string[]) => string[];
  readonly now: () => Date;
  readonly env?: Environment;
  readonly fetch?: typeof fetch;
  /** How long one caller waits for a service to start, and for an answer. */
  readonly waitMs?: number;
  readonly callMs?: number;
  /** Hears when one of them changes its state. */
  readonly changed?: (now: ServiceNow) => void;
}

/** One of them as it stands in this session. */
export interface ServiceNow {
  readonly name: string;
  /** The project's own. */
  readonly project: boolean;
  readonly state: ServerState;
  readonly why?: Why;
  readonly offers: readonly Offer[];
}

export interface SessionServices {
  /** What the model is told of them, a line each, when there are any: of the person's own, and of those this project names. */
  told(): { readonly own?: string; readonly project?: string };
  /**
   * Their tools, for `sccode list`: all, or those `which` names, whole or by how they begin. One that is not there has a line saying why.
   * A project's service named outright is asked for, if it was not yet; in the whole list it is only said.
   */
  list(which: string | undefined, signal: AbortSignal): Promise<ToolDeclaration[]>;
  /** The tool called `mcp.<service>.<tool>`; as text, why there is none. */
  find(name: string, signal: AbortSignal): Promise<Hand | string>;
  now(): readonly ServiceNow[];
  /** What it failed on may be mended: it is tried anew when it is next wanted, without the wait after a failure. */
  again(name: string): void;
  /** The settings were changed: one that is gone, turned off, set otherwise or said no to ends now, once what it has in hand is over, and not when a service is next wanted. */
  settle(): void;
  /** Ends them all; each is started anew when it is next wanted (the lock's table changed). */
  restart(): void;
  close(): void;
}

/** What a whole list waits for each service. */
const LIST_MS = 8_000;

const whole = (part: string): string => (/[\s;,()"]/.test(part) ? JSON.stringify(part) : part);
/**
 * What starting a service does, in a line: the command or the address, the variables it is started with (by name: one
 * can change what a command does), those it reads of the person's, where it starts, the folders open to it, and whether
 * it is shut in. `clean` takes keys out of it: not for what the person is to say yes to for the first time, which they
 * see whole. `shown`: the variables or headers whose values are told, too: those that are given now.
 */
export function startsIn(name: string, settings: ServiceSettings, clean: (text: string) => string = (text) => text, shown: (name: string) => boolean = () => false): string {
  const what = 'url' in settings ? clean(settings.url) : [settings.command, ...(settings.args ?? []).map(clean)].map((part) => (/\s/.test(part) ? JSON.stringify(part) : part)).join(' ');
  const reads = variablesIn(settings);
  const [given, is] = 'command' in settings ? [settings.env, '='] : [settings.headers, ': '];
  const names = Object.entries(given ?? {}).map(([one, value]) => (shown(one) ? `${one}${is}${whole(clean(value))}` : one));
  const more = [
    ...(names.length === 0 ? [] : [`${'command' in settings ? 'sets' : 'sends'} ${names.join(', ')}`]),
    ...(reads.length === 0 ? [] : [`reads ${reads.join(', ')} from the environment`]),
    ...('command' in settings && settings.cwd !== undefined ? [`starts in ${settings.cwd}`] : []),
    ...('command' in settings && settings.writes !== undefined ? [`writes in ${settings.writes.join(', ')}`] : []),
    ...('command' in settings && settings.unconfined === true ? ['runs without the lock'] : []),
  ];
  return `${name}: ${what}${more.length === 0 ? '' : ` (${more.join('; ')})`}`;
}

/** What starting a project's services would do, a line each. */
export const whatItStarts = (project: ProjectServices): string =>
  Object.entries(project.services)
    .filter(([, settings]) => settings.off !== true)
    .map(([name, settings]) => startsIn(name, settings))
    .join('\n');

/** What the person's rules call a project's service: its name, and which project's. */
export const projectServiceName = (name: string, path: string): string => `${name}@${basename(dirname(path))}-${createHash('sha256').update(path).digest('hex').slice(0, 4)}`;

/** The keys of a service at an address, as the person signed in to it (`home/store/signins.ts`). */
export const keysOf = (home: Home, url: string, ask?: typeof fetch): Auth => withGrant({ read: () => readSignIn(home, url), write: (grant) => writeSignIn(home, url, grant) }, ask);

interface Known {
  readonly name: string;
  readonly settings: ServiceSettings;
  readonly of?: ProjectServices;
}

/** Every service turned on, by the name code calls it; the person's before a project's of that name. Two names may be written the same: each has its own. */
export function namedInCode(own: Services['services'], theirs: ProjectServices | undefined): ReadonlyMap<string, Known> {
  const known = new Map<string, Known>();
  const add = (one: Known): void => void known.set(callable(one.name, known), one);
  for (const [name, settings] of Object.entries(own)) if (settings.off !== true) add({ name, settings });
  const persons = new Set([...known.values()].map((one) => one.name));
  if (theirs !== undefined) for (const [name, settings] of Object.entries(theirs.services)) if (settings.off !== true && !persons.has(name)) add({ name, settings, of: theirs });
  return known;
}

export function openServices(setup: ServicesSetup): SessionServices {
  const { home, lock } = setup;
  /** Those started here, with the settings each was started with. */
  const servers = new Map<string, { readonly mark: string; readonly settings: string; readonly server: Server; readonly project: boolean; /** Where programs were looked for. */ readonly path: string | undefined }>();
  /** Those whose settings are others now, or that are turned off, finishing what they have in hand. */
  const leaving = new Set<Server>();
  /** Those another is there for, or is begun for when it is next wanted: who was waiting for one to start turns to that. */
  const replaced = new WeakSet<Server>();
  const retire = (server: Server): void => {
    replaced.add(server);
    leaving.add(server);
    server.retire(() => leaving.delete(server));
  };
  /** At once, whatever they have in hand. */
  const closeAll = (): void => {
    for (const server of [...leaving, ...[...servers.values()].map((one) => one.server)]) server.close();
    servers.clear();
  };
  let asking: Promise<true | string> | undefined;

  const project = (): ProjectServices | undefined => projectServices(setup.folders(), home);
  /** Every service there is now, and what of the person's file cannot be used. */
  const all = (): { readonly known: ReadonlyMap<string, Known>; readonly problem?: string } => {
    let own: Services['services'] = {};
    let problem: string | undefined;
    try {
      const read = readServices(home);
      own = read.services;
      for (const [name, why] of Object.entries(read.problems)) problem = `${problem === undefined ? '' : `${problem}; `}${name}: ${why}`;
    } catch (error) {
      problem = (error as Error).message;
    }
    return { known: namedInCode(own, project()), ...(problem === undefined ? {} : { problem }) };
  };

  /** The person's yes to the project's file as it stands, asked for when there is none; otherwise, why not. */
  const allowed = async (signal: AbortSignal): Promise<true | string> => {
    for (;;) {
      const theirs = project();
      if (theirs === undefined) return "this project's .mcp.json is no longer there";
      const said = approvalOf(home, theirs);
      if (said === 'yes') return true;
      if (said === 'no') return "The person said no to the outside services of this project's .mcp.json as it is; they can change that in the window.";
      // Several calls at once wait for one answer.
      asking ??= (async (): Promise<true | string> => {
        const decision = await lock.check({ kind: 'services', what: whatItStarts(theirs), changed: said === 'changed' }, signal);
        if (signal.aborted) return 'stopped';
        if (decision.by === 'person') approveServices(home, theirs, decision.allow, setup.now());
        if (decision.allow) return true;
        return decision.by === 'person' ? "The person said no to the outside services of this project's .mcp.json: none of them is started." : (decision.note ?? 'The lock said no.');
      })().finally(() => (asking = undefined));
      const answer = await asking;
      if (signal.aborted) return 'stopped';
      // The file may have changed while the person read: what they said yes to is what they were shown.
      if (answer === true || answer === 'stopped') continue;
      return answer;
    }
  };

  /** The one connection to a service in this session, begun anew when its settings changed: the one before finishes what it has in hand. */
  const connected = async (key: string, one: Known): Promise<Server | string> => {
    const env = setup.env ?? (await personsEnvironment());
    const { settings, missing } = expandService(one.settings, env);
    if (missing.length > 0) return `${one.name} needs ${missing.join(', ')}, which ${missing.length === 1 ? 'is' : 'are'} not set in the environment`;
    // One the person signed in to, or out of, is begun anew: what it said before no longer holds.
    const signedIn = 'url' in settings ? readSignIn(home, settings.url) : undefined;
    const mark = JSON.stringify([one.name, settings, one.of?.path, signedIn?.at]);
    const had = servers.get(key);
    const path = env['PATH'] ?? env['Path'];
    // One that was not found is looked for again where programs are now: it may have been installed since.
    if (had?.mark === mark && (had.server.state() !== 'failed' || had.path === path)) return had.server;
    if (had !== undefined) retire(had.server);
    const auth = 'url' in settings ? keysOf(home, settings.url, setup.fetch) : undefined;
    const server: Server = connectServer(one.name, settings, {
      lock,
      cwd: setup.project,
      files: setup.files,
      env,
      confine: setup.confine,
      isKey: holdsKey,
      called: key,
      ...(one.of === undefined ? {} : { ruleName: projectServiceName(one.name, one.of.path) }),
      ...(setup.waitMs === undefined ? {} : { waitMs: setup.waitMs }),
      ...(setup.callMs === undefined ? {} : { callMs: setup.callMs }),
      ...(setup.fetch === undefined ? {} : { fetch: setup.fetch }),
      ...(auth === undefined ? {} : { auth }),
      // One that is leaving is not what is told of the service.
      changed: () => {
        if (server.why()?.kind === 'no-command') programMissed();
        if (servers.get(key)?.server === server) setup.changed?.(view(one, server));
      },
    });
    servers.set(key, { mark, settings: JSON.stringify(one.settings), server, project: one.of !== undefined, path });
    return server;
  };
  const view = (one: { readonly name: string; readonly of?: ProjectServices }, server: Server): ServiceNow => {
    const why = server.why();
    return { name: one.name, project: one.of !== undefined, state: server.state(), ...(why === undefined ? {} : { why }), offers: server.offers() };
  };
  /** Those no longer in the settings, or turned off, take nothing new, and are ended. */
  const tidy = (known: ReadonlyMap<string, Known>): void => {
    for (const [key, { server }] of servers) {
      if (known.has(key)) continue;
      servers.delete(key);
      retire(server);
    }
  };
  const line = (name: string, description: string): ToolDeclaration => ({ name, description, parameters: { type: 'object' } });

  return {
    told() {
      const { known } = all();
      const called = ([key, { name }]: readonly [string, Known]): string => (key === name ? name : `${key} for ${name}`);
      const own = [...known].filter(([, one]) => one.of === undefined).map(called);
      const theirs = [...known].filter(([, one]) => one.of !== undefined);
      const names = theirs.map(called).join(', ');
      const how = "`sccode list mcp.<service>` shows one's tools with their arguments; a call's `data` (in Python, or with --json) is what the service gave, parsed";
      const reached = (which: string): string => `mcp.<service>.<tool>: the tools of the outside services ${which}. ${how}`;
      const said = theirs.length === 0 ? 'yes' : approvalOf(home, theirs[0]![1].of!);
      return {
        ...(own.length === 0 ? {} : { own: reached(`connected (${own.join(', ')})`) }),
        ...(theirs.length === 0
          ? {}
          : {
              project:
                said === 'yes'
                  ? own.length === 0
                    ? reached(`this project's .mcp.json names (${names})`)
                    : `mcp.<service>.<tool> reaches the services this project's .mcp.json names too: ${names}.`
                  : said === 'no'
                    ? `The person said no to the outside services this project's .mcp.json names (${names}).`
                    : `This project's .mcp.json names outside services (${names}), reached as mcp.<service>.<tool>; started only once the person says yes to them: asked when one is first used.`,
            }),
      };
    },
    async list(which, signal) {
      const beginning = which?.replace(/[.*]+$/, '');
      if (beginning !== undefined && !beginning.startsWith('mcp')) return [];
      const [, wanted, tool] = (beginning ?? 'mcp').split('.');
      const { known, problem } = all();
      tidy(known);
      const chosen = [...known].filter(([key]) => wanted === undefined || key === wanted || (tool === undefined && key.startsWith(wanted)));
      const its = async (key: string, one: Known | undefined): Promise<ToolDeclaration[]> => {
        if (one === undefined) return [];
        if (one.of !== undefined) {
          const said = approvalOf(home, one.of);
          if (key === wanted && said !== 'yes') {
            const may = await allowed(signal);
            if (may !== true) return [line(`mcp.${key}.*`, may)];
          } else if (said !== 'yes') return [line(`mcp.${key}.*`, said === 'no' ? "from this project's .mcp.json; the person said no to it" : "from this project's .mcp.json; not started until the person says yes, asked when it is first used")];
        }
        const server = await connected(key, one);
        if (typeof server === 'string') return [line(`mcp.${key}.*`, `not there: ${server}`)];
        const tools = await server.tools(beginning === undefined ? Math.min(LIST_MS, setup.waitMs ?? LIST_MS) : undefined);
        if (replaced.has(server)) return its(key, all().known.get(key));
        const why = tools.length > 0 ? undefined : server.why();
        if (why !== undefined) return [line(`mcp.${key}.*`, why.kind === 'starting' ? why.text : `not there: ${why.text}`)];
        // How it is used, in its own words, before its tools: once, where this one was asked for.
        const says = key === wanted && (tool ?? '') === '' ? server.instructions() : undefined;
        return [...(says === undefined ? [] : [line(`mcp.${key}.*`, `how it is used, as it says itself. ${fenced(`the outside service ${one.name}`, says)}`)]), ...tools.map(({ name, description, parameters }) => ({ name, description, parameters }))];
      };
      const found = await Promise.all(chosen.map(([key, one]) => its(key, one)));
      return [...found.flat().filter((entry) => beginning === undefined || entry.name.startsWith(beginning) || entry.name.endsWith('.*')), ...(problem === undefined || beginning !== undefined ? [] : [line('mcp.*', `some of the person's outside services cannot be used: ${problem}`)])];
    },
    async find(name, signal) {
      const [, key = '', tool = ''] = name.split('.');
      const { known, problem } = all();
      tidy(known);
      const one = known.get(key);
      if (one === undefined) return `there is no outside service ${key}; there is: ${[...known.keys()].join(', ') || 'none'}${problem === undefined ? '' : ` (${problem})`}`;
      if (one.of !== undefined) {
        const may = await allowed(signal);
        if (may !== true) return may;
      }
      const server = await connected(key, one);
      if (typeof server === 'string') return server;
      const tools = await server.tools();
      if (replaced.has(server)) return this.find(name, signal);
      const found = tools.find((hand) => hand.name === name);
      if (found !== undefined) return found;
      const why = server.why();
      if (tools.length === 0 && why !== undefined) return why.kind === 'sign-in' ? `${why.text}: the person signs in to it in sccode's window, under skills and services` : why.text;
      return `${one.name} has no tool ${tool}; it has: ${tools.map((hand) => hand.name.split('.').slice(2).join('.')).join(', ') || 'none'}`;
    },
    now: () => [...servers.values()].map(({ server, project: theirs }) => ({ ...view({ name: server.name }, server), project: theirs })),
    again(name) {
      for (const { server } of servers.values()) if (server.name === name) server.again();
    },
    settle() {
      const { known } = all();
      tidy(known);
      for (const [key, { settings, server }] of servers) {
        const one = known.get(key)!;
        if (JSON.stringify(one.settings) === settings && (one.of === undefined || approvalOf(home, one.of) !== 'no')) continue;
        servers.delete(key);
        retire(server);
      }
    },
    restart() {
      for (const { server } of servers.values()) replaced.add(server);
      closeAll();
    },
    close() {
      // Over when this returns, on Windows too: sccode itself may be about to end, and a program there holds the project's folder.
      endTogether(closeAll);
    },
  };
}
